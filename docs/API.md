# Scatil CRM API reference

Generated from `src/server/api/spec.ts` by `pnpm docs:api`. Do not edit by hand.

## Introduction

The API lets your website and your other systems work with the CRM: post enquiries straight into the triage queue, and read leads, companies and deals. It is a JSON API over HTTPS with predictable resource URLs, standard status codes and one error format.

|   |   |
| --- | --- |
| Base URL | `https://crm.example.com/api/v1` |
| Format | JSON in, JSON out, UTF-8 |
| OpenAPI 3.1 | `https://crm.example.com/api/v1/openapi.json` |

- Field names are `snake_case`.
- Timestamps are ISO 8601 in UTC, for example `2026-12-11T09:14:03.000Z`. Dates without a time are `YYYY-MM-DD`.
- Money is an integer in minor units beside a currency code: `4000000` with `USD` is $40,000.00. There are no floating-point amounts.
- A field with no value is `null`. Response fields are never omitted.

## Quickstart

Create a key in the CRM under Settings, API keys. Then check it works:

```bash
export CRM_API_KEY="crm_sk_..."

curl "https://crm.example.com/api/v1/me" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

A `200` response names the key and its workspace. From there, `POST /leads` creates your first lead.

## Authentication

Every request carries an API key in the `Authorization` header as a bearer token. A key belongs to one workspace and can only see that workspace's records. Keys are shown once when created; the CRM stores only a hash, so a lost key is replaced, not recovered.

```bash
Authorization: Bearer crm_sk_3Jm0...
```

| Key type | Prefix | Where it lives | What it can do |
| --- | --- | --- | --- |
| Secret | `crm_sk_` | Your server, in an environment variable | Whatever scopes you grant it |
| Publishable | `crm_pk_` | In a web page, visible to visitors | Create leads only, from the websites you list |

A secret key is granted one or more scopes when it is created:

| Scope | Allows |
| --- | --- |
| `leads:write` | Create leads. |
| `leads:read` | List and retrieve leads. |
| `companies:read` | List and retrieve companies. |
| `deals:read` | List and retrieve deals. |

> Never put a secret key in browser code, a mobile app or a public repository. Responses to secret keys carry no CORS headers, so a browser will refuse to read them. If a key leaks, revoke it in Settings; it stops working immediately.

## Website forms

To send a contact form to the CRM without a server of your own, use a publishable key. It is safe to ship in your page because it is limited three ways: it can only create leads, browsers may only use it from the origins you listed when creating it, and it is rate limited per visitor.

```html
<form id="contact">
  <input name="name" autocomplete="name" required>
  <input name="email" type="email" autocomplete="email" required>
  <input name="company" autocomplete="organization">
  <textarea name="message" required></textarea>
  <!-- Honeypot: hidden from people, irresistible to bots. -->
  <input name="hp" tabindex="-1" autocomplete="off" aria-hidden="true"
         style="position:absolute;left:-9999px">
  <button>Send</button>
  <p id="contact-status" role="status"></p>
</form>

<script>
  const form = document.getElementById("contact");
  const status = document.getElementById("contact-status");
  // One key per page load: a double click or a retry cannot create two leads.
  const idempotencyKey = crypto.randomUUID();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    status.textContent = "Sending…";
    const response = await fetch("https://crm.example.com/api/v1/leads", {
      method: "POST",
      headers: {
        Authorization: "Bearer crm_pk_your_publishable_key",
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        contact_name: data.get("name"),
        contact_email: data.get("email"),
        company_name: data.get("company"),
        message: data.get("message"),
        hp: data.get("hp"),
      }),
    });
    if (response.ok) {
      form.reset();
      status.textContent = "Thanks. We will reply within one working day.";
    } else if (response.status === 400) {
      const { error } = await response.json();
      status.textContent = Object.values(error.fields ?? {}).flat()[0] ?? "Check the form and try again.";
    } else {
      status.textContent = "We could not send that. Try again in a minute.";
    }
  });
</script>
```

- The response to a publishable key contains only `id`, `object` and `created_at`. It never returns the lead's contents.
- Bind the `hp` field to an input people cannot see. When it arrives filled in, the API answers `202` and stores nothing.
- An origin is a scheme and host with no path, such as `https://www.example.com`. `https://example.com` and `https://www.example.com` are different origins; list both if you serve both.
- The origin list is enforced for browsers. It does not stop someone copying the key into a script, which is why the key can do nothing but create leads. If you need stronger guarantees, post from your own server with a secret key.

## Errors

A status in the 2xx range means the request worked. 4xx means the request was wrong and repeating it unchanged will fail the same way. 5xx means the server failed and the request can be retried. Every error has the same body:

```json
{
  "error": {
    "type": "invalid_request_error",
    "code": "validation_failed",
    "message": "The request did not pass validation. See `fields`.",
    "fields": {
      "contact_email": [
        "Must be a valid email address"
      ]
    },
    "request_id": "req_mLAuwLAPHLONBVZN"
  }
}
```

Branch on `type` or `code`, never on `message`, which may be reworded. `request_id` is also returned in the `X-Request-Id` header of every response, successful or not; include it when reporting a problem.

| Status | Type | Code | Meaning |
| --- | --- | --- | --- |
| 400 | `invalid_request_error` | `validation_failed` | A field is missing or invalid. `fields` lists each problem by field name. |
| 400 | `invalid_request_error` | `invalid_json` | The body is not a JSON object. |
| 400 | `invalid_request_error` | `invalid_idempotency_key` | The Idempotency-Key header is too long or contains spaces. |
| 401 | `authentication_error` | `missing_api_key` | No `Authorization: Bearer` header was sent. |
| 401 | `authentication_error` | `invalid_api_key` | The key does not exist or has been revoked. |
| 403 | `permission_error` | `insufficient_scope` | The key is valid but lacks the scope this endpoint needs. |
| 403 | `permission_error` | `origin_not_allowed` | A publishable key was used from a web origin that is not on its list. |
| 404 | `not_found_error` | `resource_not_found` | No record with that id exists in the key's workspace. |
| 409 | `idempotency_error` | `idempotency_key_reused` | The Idempotency-Key was already used with a different body. |
| 413 | `invalid_request_error` | `payload_too_large` | The body is larger than 64 KB. |
| 415 | `invalid_request_error` | `unsupported_media_type` | The body was not sent as `application/json`. |
| 429 | `rate_limit_error` | `rate_limited` | Too many requests this minute. Wait for the number of seconds in `Retry-After`. |
| 500 | `api_error` | `internal_error` | An unexpected failure on the server. Safe to retry; quote `request_id` if it persists. |

## Rate limits

Limits are counted per key in fixed one-minute windows.

| Key type | Limit |
| --- | --- |
| Secret | 120 requests per minute |
| Publishable | 60 requests per minute across all visitors, and 10 per minute from one IP address |

Every authenticated response reports where you stand:

| Header | Meaning |
| --- | --- |
| `RateLimit-Limit` | Requests allowed in the current window |
| `RateLimit-Remaining` | Requests left in the current window |
| `RateLimit-Reset` | Seconds until the window resets |
| `Retry-After` | On a `429` only: seconds to wait before retrying |

On `429`, wait for `Retry-After` seconds and try again. Requests rejected for a bad key or a missing scope are not counted.

## Pagination

List endpoints return records newest first, `limit` at a time (default 25, maximum 100). When `has_more` is `true`, pass `next_cursor` back as `cursor` to get the following page. Cursors are opaque: store and send them, do not build or edit them. Paging with a cursor is stable while records are being added; nothing is skipped or repeated.

```javascript
async function* allLeads() {
  let cursor;
  do {
    const url = new URL("https://crm.example.com/api/v1/leads");
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.CRM_API_KEY}` },
    });
    const page = await response.json();
    yield* page.data;
    cursor = page.next_cursor;
  } while (cursor);
}
```

## Idempotent requests

Networks fail in the gap between a request being processed and its response arriving. To retry `POST /leads` safely, send an `Idempotency-Key` header with a unique value, such as a UUID, generated once per submission. If the same key arrives again with the same body, the API returns the lead it created the first time, with status `200` and the header `Idempotent-Replayed: true`, and creates nothing new.

- Reusing a key with a different body is refused with `409 idempotency_key_reused`.
- Keys are scoped to the API key that sent them and are remembered for at least 24 hours.
- Two simultaneous requests with the same key produce one lead.

## Versioning

The version is in the path: `/api/v1`. Within a version, changes are additive only: new endpoints, new optional request fields, new response fields and new enum values may appear. Write clients that ignore fields they do not recognise. Removing or renaming a field, or changing its meaning, would ship as `/api/v2`.

## Endpoints

### Create a lead

`POST /api/v1/leads`

Adds an enquiry to the triage queue. The lead appears in the CRM immediately as unassigned, a first-response follow-up is scheduled against the workspace's SLA, and the company domain is matched against existing companies. This is the endpoint a contact form posts to.

Requires the `leads:write` scope. Key types: secret, publishable.

Headers

| Name | Description |
| --- | --- |
| `Idempotency-Key` | Optional. A unique value you generate per submission, up to 255 characters. Retrying with the same key and body returns the original lead with status 200 instead of creating a second one. |

Body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `contact_name` | string or null | no | Full name of the person enquiring. |
| `contact_email` | string or null | no | Email address of the person enquiring. |
| `contact_job_title` | string or null | no | Their role, for example `CTO`. |
| `company_name` | string or null | no | Organisation the enquiry is from. |
| `company_domain` | string or null | no | Company website or domain. Derived from the email address when omitted. |
| `source` | enum | no | How the lead reached you. Defaults to `inbound_website`. One of: `inbound_website`, `referral`, `outbound_abm`, `clutch_directory`, `linkedin`, `partner`, `repeat_client`, `other`. Default "inbound_website". |
| `service_model` | enum or null | no | The service the prospect asked about. One of: `custom_build`, `ai_cloud_retainer`, `ui_ux_engagement`, `staff_augmentation`, `discovery_sprint`. |
| `budget_min_cents` | integer or null | no | Lower bound of the stated budget, in minor units. |
| `budget_max_cents` | integer or null | no | Upper bound of the stated budget, in minor units. |
| `target_start_date` | string (date) or null | no | Desired start date, `YYYY-MM-DD`. |
| `message` | string or null | no | Free text from the form: what they need built or solved. |
| `tags` | array of string | no | Up to 20 lower-case labels, for example technologies mentioned. Default []. |
| `hp` | string or null | no | Honeypot. Bind it to a form field hidden from people. If it arrives non-empty the request is accepted and discarded, so bots get no signal. |

- At least one of `contact_name`, `contact_email` or `company_name` is required.
- With a publishable key the response contains only `id`, `object` and `created_at`, because that key cannot read leads.
- A replayed idempotent request returns `200` with the header `Idempotent-Replayed: true`.
- If the honeypot field `hp` is non-empty the response is `202` and nothing is stored.

```bash
curl -X POST "https://crm.example.com/api/v1/leads" \
  -H "Authorization: Bearer $CRM_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{
  "contact_name": "Ines Calder",
  "contact_email": "ines@harborline.io",
  "company_name": "Harborline Logistics",
  "service_model": "custom_build",
  "budget_min_cents": 4000000,
  "budget_max_cents": 9000000,
  "message": "We need a customs-document pipeline before Q2.",
  "tags": [
    "python",
    "aws"
  ]
}'
```

Response `201`: The lead was created.

```json
{
  "id": "5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e",
  "object": "lead",
  "status": "unassigned",
  "source": "inbound_website",
  "service_model": "custom_build",
  "contact": {
    "name": "Ines Calder",
    "email": "ines@harborline.io",
    "job_title": "Head of Operations"
  },
  "company": {
    "name": "Harborline Logistics",
    "domain": "harborline.io"
  },
  "budget": {
    "min_cents": 4000000,
    "max_cents": 9000000,
    "currency": "USD"
  },
  "target_start_date": "2027-02-01",
  "message": "We need a customs-document pipeline before Q2.",
  "tags": [
    "python",
    "aws"
  ],
  "assigned_to": null,
  "sla_due_at": "2026-12-12T09:14:03.000Z",
  "first_contacted_at": null,
  "converted_deal_id": null,
  "created_at": "2026-12-11T09:14:03.000Z",
  "updated_at": "2026-12-11T09:14:03.000Z"
}
```

### List leads

`GET /api/v1/leads`

Returns leads, newest first. Archived leads are excluded.

Requires the `leads:read` scope. Key types: secret.

Query parameters

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `limit` | integer | no | Page size, 1 to 100. Defaults to 25. Default 25. |
| `cursor` | string | no | The `next_cursor` from the previous page. |
| `status` | enum | no | Only leads in this status. One of: `unassigned`, `attempting_contact`, `discovery_scheduled`, `qualified_converted`, `disqualified`, `nurture`. |
| `source` | enum | no | Only leads from this source. One of: `inbound_website`, `referral`, `outbound_abm`, `clutch_directory`, `linkedin`, `partner`, `repeat_client`, `other`. |
| `email` | string | no | Only leads whose contact email matches exactly, ignoring case. |
| `created_after` | string (timestamp) | no | Only leads created after this instant. |

```bash
curl "https://crm.example.com/api/v1/leads?status=unassigned&limit=25" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

Response `200`: A page of leads.

```json
{
  "object": "list",
  "data": [
    {
      "id": "5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e",
      "object": "lead",
      "status": "unassigned",
      "source": "inbound_website",
      "service_model": "custom_build",
      "contact": {
        "name": "Ines Calder",
        "email": "ines@harborline.io",
        "job_title": "Head of Operations"
      },
      "company": {
        "name": "Harborline Logistics",
        "domain": "harborline.io"
      },
      "budget": {
        "min_cents": 4000000,
        "max_cents": 9000000,
        "currency": "USD"
      },
      "target_start_date": "2027-02-01",
      "message": "We need a customs-document pipeline before Q2.",
      "tags": [
        "python",
        "aws"
      ],
      "assigned_to": null,
      "sla_due_at": "2026-12-12T09:14:03.000Z",
      "first_contacted_at": null,
      "converted_deal_id": null,
      "created_at": "2026-12-11T09:14:03.000Z",
      "updated_at": "2026-12-11T09:14:03.000Z"
    }
  ],
  "has_more": true,
  "next_cursor": "WyIyMDI2LTEyLTExIDA5OjE0OjAzLjEyMzQ1NiswMCIsIjViMGQ1ZDBlLTNjMWItNGE1My05YTU1LTFjNmExZjFmN2QyZSJd"
}
```

### Retrieve a lead

`GET /api/v1/leads/{id}`

Returns one lead by id.

Requires the `leads:read` scope. Key types: secret.

Path parameters

| Name | Description |
| --- | --- |
| `id` | The lead's id. |

```bash
curl "https://crm.example.com/api/v1/leads/5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

Response `200`: The lead.

```json
{
  "id": "5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e",
  "object": "lead",
  "status": "unassigned",
  "source": "inbound_website",
  "service_model": "custom_build",
  "contact": {
    "name": "Ines Calder",
    "email": "ines@harborline.io",
    "job_title": "Head of Operations"
  },
  "company": {
    "name": "Harborline Logistics",
    "domain": "harborline.io"
  },
  "budget": {
    "min_cents": 4000000,
    "max_cents": 9000000,
    "currency": "USD"
  },
  "target_start_date": "2027-02-01",
  "message": "We need a customs-document pipeline before Q2.",
  "tags": [
    "python",
    "aws"
  ],
  "assigned_to": null,
  "sla_due_at": "2026-12-12T09:14:03.000Z",
  "first_contacted_at": null,
  "converted_deal_id": null,
  "created_at": "2026-12-11T09:14:03.000Z",
  "updated_at": "2026-12-11T09:14:03.000Z"
}
```

### List companies

`GET /api/v1/companies`

Returns companies, newest first. Use `domain` to check whether an organisation is already a known account.

Requires the `companies:read` scope. Key types: secret.

Query parameters

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `limit` | integer | no | Page size, 1 to 100. Defaults to 25. Default 25. |
| `cursor` | string | no | The `next_cursor` from the previous page. |
| `domain` | string | no | Only the company with exactly this domain. |
| `q` | string | no | Case-insensitive match on the company name. |

```bash
curl "https://crm.example.com/api/v1/companies?limit=25" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

Response `200`: A page of companies.

```json
{
  "object": "list",
  "data": [
    {
      "id": "c3bfbb05-cabc-4f6b-89ed-c93bb29bf60c",
      "object": "company",
      "name": "Meridian Freight Systems",
      "domain": "meridianfreight.io",
      "industry": "Logistics",
      "employee_band": "201_1000",
      "annual_revenue_band": "50m_250m",
      "website_url": "https://meridianfreight.io",
      "tags": [
        "kotlin",
        "postgres",
        "aws"
      ],
      "owner": "Daniel Okafor",
      "created_at": "2026-10-02T14:20:11.000Z",
      "updated_at": "2026-12-04T23:06:40.000Z"
    }
  ],
  "has_more": true,
  "next_cursor": "WyIyMDI2LTEyLTExIDA5OjE0OjAzLjEyMzQ1NiswMCIsIjViMGQ1ZDBlLTNjMWItNGE1My05YTU1LTFjNmExZjFmN2QyZSJd"
}
```

### Retrieve a company

`GET /api/v1/companies/{id}`

Returns one company by id.

Requires the `companies:read` scope. Key types: secret.

Path parameters

| Name | Description |
| --- | --- |
| `id` | The company's id. |

```bash
curl "https://crm.example.com/api/v1/companies/5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

Response `200`: The company.

```json
{
  "id": "c3bfbb05-cabc-4f6b-89ed-c93bb29bf60c",
  "object": "company",
  "name": "Meridian Freight Systems",
  "domain": "meridianfreight.io",
  "industry": "Logistics",
  "employee_band": "201_1000",
  "annual_revenue_band": "50m_250m",
  "website_url": "https://meridianfreight.io",
  "tags": [
    "kotlin",
    "postgres",
    "aws"
  ],
  "owner": "Daniel Okafor",
  "created_at": "2026-10-02T14:20:11.000Z",
  "updated_at": "2026-12-04T23:06:40.000Z"
}
```

### List deals

`GET /api/v1/deals`

Returns deals, newest first, with one-time and recurring value kept separate. Internal cost, margin and win/loss notes are never exposed.

Requires the `deals:read` scope. Key types: secret.

Query parameters

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `limit` | integer | no | Page size, 1 to 100. Defaults to 25. Default 25. |
| `cursor` | string | no | The `next_cursor` from the previous page. |
| `stage` | enum | no | Only deals in this stage. One of: `discovery`, `technical_scoping`, `proposal_sent`, `legal_negotiation`, `closed_won`, `closed_lost`. |
| `company_id` | string (UUID) | no | Only deals for this company. |

```bash
curl "https://crm.example.com/api/v1/deals?limit=25" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

Response `200`: A page of deals.

```json
{
  "object": "list",
  "data": [
    {
      "id": "3bff5ff6-d083-4141-96f7-da39e83f8064",
      "object": "deal",
      "title": "Dispatch platform rebuild",
      "stage": "proposal_sent",
      "service_model": "custom_build",
      "pricing_model": "fixed_milestone",
      "probability_bps": 6000,
      "value": {
        "one_time_cents": 41200000,
        "monthly_retainer_cents": 0,
        "retainer_months": 0,
        "first_year_cents": 41200000,
        "currency": "USD"
      },
      "expected_close_date": "2026-12-28",
      "company": {
        "id": "c3bfbb05-cabc-4f6b-89ed-c93bb29bf60c",
        "name": "Meridian Freight Systems"
      },
      "owner": "Daniel Okafor",
      "stage_entered_at": "2026-12-04T23:06:40.000Z",
      "closed_at": null,
      "created_at": "2026-11-12T10:02:00.000Z",
      "updated_at": "2026-12-04T23:06:40.000Z"
    }
  ],
  "has_more": true,
  "next_cursor": "WyIyMDI2LTEyLTExIDA5OjE0OjAzLjEyMzQ1NiswMCIsIjViMGQ1ZDBlLTNjMWItNGE1My05YTU1LTFjNmExZjFmN2QyZSJd"
}
```

### Retrieve a deal

`GET /api/v1/deals/{id}`

Returns one deal by id.

Requires the `deals:read` scope. Key types: secret.

Path parameters

| Name | Description |
| --- | --- |
| `id` | The deal's id. |

```bash
curl "https://crm.example.com/api/v1/deals/5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

Response `200`: The deal.

```json
{
  "id": "3bff5ff6-d083-4141-96f7-da39e83f8064",
  "object": "deal",
  "title": "Dispatch platform rebuild",
  "stage": "proposal_sent",
  "service_model": "custom_build",
  "pricing_model": "fixed_milestone",
  "probability_bps": 6000,
  "value": {
    "one_time_cents": 41200000,
    "monthly_retainer_cents": 0,
    "retainer_months": 0,
    "first_year_cents": 41200000,
    "currency": "USD"
  },
  "expected_close_date": "2026-12-28",
  "company": {
    "id": "c3bfbb05-cabc-4f6b-89ed-c93bb29bf60c",
    "name": "Meridian Freight Systems"
  },
  "owner": "Daniel Okafor",
  "stage_entered_at": "2026-12-04T23:06:40.000Z",
  "closed_at": null,
  "created_at": "2026-11-12T10:02:00.000Z",
  "updated_at": "2026-12-04T23:06:40.000Z"
}
```

### Inspect the current key

`GET /api/v1/me`

Returns the key you authenticated with: its name, type, scopes and workspace. Use it to check that a key is valid and wired to the right workspace.

Requires any valid key. Key types: secret, publishable.

```bash
curl "https://crm.example.com/api/v1/me" \
  -H "Authorization: Bearer $CRM_API_KEY"
```

Response `200`: The authenticated key.

```json
{
  "object": "api_key",
  "name": "Marketing site",
  "kind": "secret",
  "scopes": [
    "leads:write",
    "leads:read"
  ],
  "workspace": {
    "name": "Northlight Labs",
    "currency": "USD"
  }
}
```
