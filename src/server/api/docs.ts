import "server-only";

import type { z } from "zod";

import { API_SCOPES } from "@/db/schema";

import {
  API_BASE_PATH,
  ENDPOINTS,
  ERRORS,
  LIMITS,
  SCOPE_DESCRIPTIONS,
  jsonSchemaOf,
  type EndpointDoc,
  type JsonSchema,
} from "./spec";

// Everything the reference needs beyond the endpoint list: the field tables
// derived from the schemas, the code samples, and the guide text. The web page
// and docs/API.md both render from here.

const isRecord = (value: unknown): value is JsonSchema => typeof value === "object" && value !== null && !Array.isArray(value);

export interface FieldRow {
  name: string;
  type: string;
  required: boolean;
  description: string;
  defaultValue: string | null;
  values: string[];
}

function describeType(node: JsonSchema): { type: string; values: string[] } {
  if (Array.isArray(node.anyOf)) {
    const variants = node.anyOf.filter(isRecord);
    const nullable = variants.some((variant) => variant.type === "null");
    const first = variants.find((variant) => variant.type !== "null");
    const inner = first ? describeType(first) : { type: "any", values: [] };
    return { type: nullable ? `${inner.type} or null` : inner.type, values: inner.values };
  }
  if (Array.isArray(node.enum)) return { type: "enum", values: node.enum.map(String) };
  if (node.const !== undefined) return { type: "string", values: [String(node.const)] };
  if (node.type === "array") {
    const items = isRecord(node.items) ? describeType(node.items) : { type: "any", values: [] };
    return { type: `array of ${items.type}`, values: items.values };
  }
  if (node.type === "string" && typeof node.format === "string") {
    const formats: Record<string, string> = { uuid: "string (UUID)", date: "string (date)", "date-time": "string (timestamp)" };
    return { type: formats[node.format] ?? "string", values: [] };
  }
  return { type: typeof node.type === "string" ? node.type : "object", values: [] };
}

function rowsOf(node: JsonSchema, defs: Record<string, JsonSchema>, prefix: string, parentRequired: boolean): FieldRow[] {
  const target = typeof node.$ref === "string" ? (defs[node.$ref.split("/").pop() ?? ""] ?? {}) : node;
  const properties = isRecord(target.properties) ? target.properties : {};
  const required = Array.isArray(target.required) ? target.required.map(String) : [];
  const rows: FieldRow[] = [];
  for (const [name, raw] of Object.entries(properties)) {
    if (!isRecord(raw)) continue;
    const path = `${prefix}${name}`;
    const isRequired = parentRequired && required.includes(name) && raw.default === undefined;
    if (raw.type === "object" && isRecord(raw.properties)) {
      rows.push(...rowsOf(raw, defs, `${path}.`, isRequired));
      continue;
    }
    const { type, values } = describeType(raw);
    rows.push({
      name: path,
      type,
      required: isRequired,
      description: typeof raw.description === "string" ? raw.description : "",
      defaultValue: raw.default === undefined ? null : JSON.stringify(raw.default),
      values,
    });
  }
  return rows;
}

/** One row per leaf field, with nested objects flattened to dotted names. */
export function fieldRows(schema: z.ZodType, io: "input" | "output"): FieldRow[] {
  const { schema: root, defs } = jsonSchemaOf(schema, io);
  return rowsOf(root, defs, "", true);
}

// --- Code samples -------------------------------------------------------------

export interface CodeSample {
  label: string;
  language: "bash" | "javascript" | "python" | "html" | "json";
  code: string;
}

const samplePath = (endpoint: EndpointDoc): string => endpoint.path.replace("{id}", "5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e");

const sampleQuery = (endpoint: EndpointDoc): string => (endpoint.query && endpoint.id === "list-leads" ? "?status=unassigned&limit=25" : endpoint.query ? "?limit=25" : "");

export function requestSamples(endpoint: EndpointDoc, origin: string): CodeSample[] {
  const url = `${origin}${API_BASE_PATH}${samplePath(endpoint)}${sampleQuery(endpoint)}`;
  const body = endpoint.body ? JSON.stringify(endpoint.body.example, null, 2) : null;
  const idempotent = (endpoint.headers ?? []).some((header) => header.name === "Idempotency-Key");

  const curl = [
    `curl ${endpoint.method === "POST" ? "-X POST " : ""}"${url}" \\`,
    `  -H "Authorization: Bearer $CRM_API_KEY"${body || idempotent ? " \\" : ""}`,
    ...(body ? [`  -H "Content-Type: application/json" \\`] : []),
    ...(idempotent ? [`  -H "Idempotency-Key: $(uuidgen)" \\`] : []),
    ...(body ? [`  -d '${body.replace(/'/g, "'\\''")}'`] : []),
  ].join("\n");

  const indented = (text: string, spaces: number) => text.split("\n").join(`\n${" ".repeat(spaces)}`);

  const javascript = [
    `const response = await fetch("${url}", {`,
    ...(endpoint.method === "POST" ? [`  method: "POST",`] : []),
    `  headers: {`,
    `    Authorization: \`Bearer \${process.env.CRM_API_KEY}\`,`,
    ...(body ? [`    "Content-Type": "application/json",`] : []),
    ...(idempotent ? [`    "Idempotency-Key": crypto.randomUUID(),`] : []),
    `  },`,
    ...(body ? [`  body: JSON.stringify(${indented(body, 2)}),`] : []),
    `});`,
    ``,
    `if (!response.ok) {`,
    `  const { error } = await response.json();`,
    `  throw new Error(\`\${error.code}: \${error.message} (\${error.request_id})\`);`,
    `}`,
    `const ${endpoint.method === "POST" ? "lead" : "result"} = await response.json();`,
  ].join("\n");

  const pythonBody = body
    ? body.replace(/: null/g, ": None").replace(/: true/g, ": True").replace(/: false/g, ": False")
    : null;
  const python = [
    `import os${idempotent ? ", uuid" : ""}`,
    `import requests`,
    ``,
    `response = requests.${endpoint.method.toLowerCase()}(`,
    `    "${url}",`,
    `    headers={`,
    `        "Authorization": f"Bearer {os.environ['CRM_API_KEY']}",`,
    ...(idempotent ? [`        "Idempotency-Key": str(uuid.uuid4()),`] : []),
    `    },`,
    ...(pythonBody ? [`    json=${indented(pythonBody, 4)},`] : []),
    `    timeout=10,`,
    `)`,
    `response.raise_for_status()`,
    `${endpoint.method === "POST" ? "lead" : "result"} = response.json()`,
  ].join("\n");

  return [
    { label: "cURL", language: "bash", code: curl },
    { label: "JavaScript", language: "javascript", code: javascript },
    { label: "Python", language: "python", code: python },
  ];
}

export const responseSample = (endpoint: EndpointDoc): CodeSample => ({
  label: `Response · ${endpoint.success.status}`,
  language: "json",
  code: JSON.stringify(endpoint.success.example, null, 2),
});

// --- Guide --------------------------------------------------------------------

export type GuideBlock =
  | { kind: "p"; text: string }
  | { kind: "list"; items: readonly string[] }
  | { kind: "table"; head: readonly string[]; rows: readonly (readonly string[])[] }
  | { kind: "code"; samples: readonly CodeSample[] }
  | { kind: "note"; text: string };

export interface GuideSection {
  id: string;
  title: string;
  blocks: readonly GuideBlock[];
}

/** Guide text uses `backticks` for code; both renderers understand them. */
export function buildGuide(origin: string): GuideSection[] {
  const base = `${origin}${API_BASE_PATH}`;
  const formSnippet = `<form id="contact">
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
    const response = await fetch("${base}/leads", {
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
</script>`;

  return [
    {
      id: "introduction",
      title: "Introduction",
      blocks: [
        {
          kind: "p",
          text: "The API lets your website and your other systems work with the CRM: post enquiries straight into the triage queue, and read leads, companies and deals. It is a JSON API over HTTPS with predictable resource URLs, standard status codes and one error format.",
        },
        { kind: "table", head: ["", ""], rows: [["Base URL", `\`${base}\``], ["Format", "JSON in, JSON out, UTF-8"], ["OpenAPI 3.1", `\`${base}/openapi.json\``]] },
        {
          kind: "list",
          items: [
            "Field names are `snake_case`.",
            "Timestamps are ISO 8601 in UTC, for example `2026-12-11T09:14:03.000Z`. Dates without a time are `YYYY-MM-DD`.",
            "Money is an integer in minor units beside a currency code: `4000000` with `USD` is $40,000.00. There are no floating-point amounts.",
            "A field with no value is `null`. Response fields are never omitted.",
          ],
        },
      ],
    },
    {
      id: "quickstart",
      title: "Quickstart",
      blocks: [
        { kind: "p", text: "Create a key in the CRM under Settings, API keys. Then check it works:" },
        {
          kind: "code",
          samples: [{ label: "cURL", language: "bash", code: `export CRM_API_KEY="crm_sk_..."\n\ncurl "${base}/me" \\\n  -H "Authorization: Bearer $CRM_API_KEY"` }],
        },
        { kind: "p", text: "A `200` response names the key and its workspace. From there, `POST /leads` creates your first lead." },
      ],
    },
    {
      id: "authentication",
      title: "Authentication",
      blocks: [
        {
          kind: "p",
          text: "Every request carries an API key in the `Authorization` header as a bearer token. A key belongs to one workspace and can only see that workspace's records. Keys are shown once when created; the CRM stores only a hash, so a lost key is replaced, not recovered.",
        },
        { kind: "code", samples: [{ label: "Header", language: "bash", code: `Authorization: Bearer crm_sk_3Jm0...` }] },
        {
          kind: "table",
          head: ["Key type", "Prefix", "Where it lives", "What it can do"],
          rows: [
            ["Secret", "`crm_sk_`", "Your server, in an environment variable", "Whatever scopes you grant it"],
            ["Publishable", "`crm_pk_`", "In a web page, visible to visitors", "Create leads only, from the websites you list"],
          ],
        },
        { kind: "p", text: "A secret key is granted one or more scopes when it is created:" },
        { kind: "table", head: ["Scope", "Allows"], rows: API_SCOPES.map((scope) => [`\`${scope}\``, SCOPE_DESCRIPTIONS[scope]]) },
        {
          kind: "note",
          text: "Never put a secret key in browser code, a mobile app or a public repository. Responses to secret keys carry no CORS headers, so a browser will refuse to read them. If a key leaks, revoke it in Settings; it stops working immediately.",
        },
      ],
    },
    {
      id: "website-forms",
      title: "Website forms",
      blocks: [
        {
          kind: "p",
          text: "To send a contact form to the CRM without a server of your own, use a publishable key. It is safe to ship in your page because it is limited three ways: it can only create leads, browsers may only use it from the origins you listed when creating it, and it is rate limited per visitor.",
        },
        { kind: "code", samples: [{ label: "HTML", language: "html", code: formSnippet }] },
        {
          kind: "list",
          items: [
            "The response to a publishable key contains only `id`, `object` and `created_at`. It never returns the lead's contents.",
            "Bind the `hp` field to an input people cannot see. When it arrives filled in, the API answers `202` and stores nothing.",
            "An origin is a scheme and host with no path, such as `https://www.example.com`. `https://example.com` and `https://www.example.com` are different origins; list both if you serve both.",
            "The origin list is enforced for browsers. It does not stop someone copying the key into a script, which is why the key can do nothing but create leads. If you need stronger guarantees, post from your own server with a secret key.",
          ],
        },
      ],
    },
    {
      id: "errors",
      title: "Errors",
      blocks: [
        {
          kind: "p",
          text: "A status in the 2xx range means the request worked. 4xx means the request was wrong and repeating it unchanged will fail the same way. 5xx means the server failed and the request can be retried. Every error has the same body:",
        },
        {
          kind: "code",
          samples: [
            {
              label: "Error · 400",
              language: "json",
              code: JSON.stringify(
                {
                  error: {
                    type: "invalid_request_error",
                    code: "validation_failed",
                    message: "The request did not pass validation. See `fields`.",
                    fields: { contact_email: ["Must be a valid email address"] },
                    request_id: "req_mLAuwLAPHLONBVZN",
                  },
                },
                null,
                2,
              ),
            },
          ],
        },
        {
          kind: "p",
          text: "Branch on `type` or `code`, never on `message`, which may be reworded. `request_id` is also returned in the `X-Request-Id` header of every response, successful or not; include it when reporting a problem.",
        },
        { kind: "table", head: ["Status", "Type", "Code", "Meaning"], rows: ERRORS.map((error) => [String(error.status), `\`${error.type}\``, `\`${error.code}\``, error.meaning]) },
      ],
    },
    {
      id: "rate-limits",
      title: "Rate limits",
      blocks: [
        { kind: "p", text: "Limits are counted per key in fixed one-minute windows." },
        {
          kind: "table",
          head: ["Key type", "Limit"],
          rows: [
            ["Secret", `${LIMITS.secret} requests per minute`],
            ["Publishable", `${LIMITS.publishable} requests per minute across all visitors, and ${LIMITS.publishablePerIp} per minute from one IP address`],
          ],
        },
        { kind: "p", text: "Every authenticated response reports where you stand:" },
        {
          kind: "table",
          head: ["Header", "Meaning"],
          rows: [
            ["`RateLimit-Limit`", "Requests allowed in the current window"],
            ["`RateLimit-Remaining`", "Requests left in the current window"],
            ["`RateLimit-Reset`", "Seconds until the window resets"],
            ["`Retry-After`", "On a `429` only: seconds to wait before retrying"],
          ],
        },
        { kind: "p", text: "On `429`, wait for `Retry-After` seconds and try again. Requests rejected for a bad key or a missing scope are not counted." },
      ],
    },
    {
      id: "pagination",
      title: "Pagination",
      blocks: [
        {
          kind: "p",
          text: "List endpoints return records newest first, `limit` at a time (default 25, maximum 100). When `has_more` is `true`, pass `next_cursor` back as `cursor` to get the following page. Cursors are opaque: store and send them, do not build or edit them. Paging with a cursor is stable while records are being added; nothing is skipped or repeated.",
        },
        {
          kind: "code",
          samples: [
            {
              label: "JavaScript",
              language: "javascript",
              code: `async function* allLeads() {\n  let cursor;\n  do {\n    const url = new URL("${base}/leads");\n    url.searchParams.set("limit", "100");\n    if (cursor) url.searchParams.set("cursor", cursor);\n    const response = await fetch(url, {\n      headers: { Authorization: \`Bearer \${process.env.CRM_API_KEY}\` },\n    });\n    const page = await response.json();\n    yield* page.data;\n    cursor = page.next_cursor;\n  } while (cursor);\n}`,
            },
          ],
        },
      ],
    },
    {
      id: "idempotency",
      title: "Idempotent requests",
      blocks: [
        {
          kind: "p",
          text: "Networks fail in the gap between a request being processed and its response arriving. To retry `POST /leads` safely, send an `Idempotency-Key` header with a unique value, such as a UUID, generated once per submission. If the same key arrives again with the same body, the API returns the lead it created the first time, with status `200` and the header `Idempotent-Replayed: true`, and creates nothing new.",
        },
        {
          kind: "list",
          items: [
            "Reusing a key with a different body is refused with `409 idempotency_key_reused`.",
            "Keys are scoped to the API key that sent them and are remembered for at least 24 hours.",
            "Two simultaneous requests with the same key produce one lead.",
          ],
        },
      ],
    },
    {
      id: "versioning",
      title: "Versioning",
      blocks: [
        {
          kind: "p",
          text: "The version is in the path: `/api/v1`. Within a version, changes are additive only: new endpoints, new optional request fields, new response fields and new enum values may appear. Write clients that ignore fields they do not recognise. Removing or renaming a field, or changing its meaning, would ship as `/api/v2`.",
        },
      ],
    },
  ];
}

export const endpointAnchor = (endpoint: EndpointDoc): string => endpoint.id;

// --- Markdown -----------------------------------------------------------------

const mdTable = (head: readonly string[], rows: readonly (readonly string[])[]): string =>
  [
    `| ${head.map((cell) => (cell === "" ? " " : cell)).join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map((cell) => cell.replace(/\|/g, "\\|")).join(" | ")} |`),
  ].join("\n");

const mdFields = (rows: readonly FieldRow[]): string =>
  mdTable(
    ["Field", "Type", "Required", "Description"],
    rows.map((row) => [
      `\`${row.name}\``,
      row.type,
      row.required ? "yes" : "no",
      [row.description, row.values.length > 0 ? `One of: ${row.values.map((value) => `\`${value}\``).join(", ")}.` : "", row.defaultValue ? `Default ${row.defaultValue}.` : ""]
        .filter((part) => part !== "")
        .join(" "),
    ]),
  );

/** The whole reference as one Markdown document, for docs/API.md. */
export function renderMarkdown(origin: string): string {
  const out: string[] = ["# Scatil CRM API reference", "", "Generated from `src/server/api/spec.ts` by `pnpm docs:api`. Do not edit by hand.", ""];
  for (const section of buildGuide(origin)) {
    out.push(`## ${section.title}`, "");
    for (const block of section.blocks) {
      if (block.kind === "p") out.push(block.text, "");
      else if (block.kind === "note") out.push(`> ${block.text}`, "");
      else if (block.kind === "list") out.push(...block.items.map((item) => `- ${item}`), "");
      else if (block.kind === "table") out.push(mdTable(block.head, block.rows), "");
      else for (const sample of block.samples) out.push(`\`\`\`${sample.language}`, sample.code, "```", "");
    }
  }
  out.push("## Endpoints", "");
  for (const endpoint of ENDPOINTS) {
    out.push(`### ${endpoint.title}`, "", `\`${endpoint.method} ${API_BASE_PATH}${endpoint.path}\``, "", endpoint.description, "");
    out.push(
      `Requires ${endpoint.scope ? `the \`${endpoint.scope}\` scope` : "any valid key"}. Key types: ${endpoint.keyKinds.join(", ")}.`,
      "",
    );
    if (endpoint.pathParams) out.push("Path parameters", "", mdTable(["Name", "Description"], endpoint.pathParams.map((param) => [`\`${param.name}\``, param.description])), "");
    if (endpoint.headers) out.push("Headers", "", mdTable(["Name", "Description"], endpoint.headers.map((header) => [`\`${header.name}\``, header.description])), "");
    if (endpoint.query) out.push("Query parameters", "", mdFields(fieldRows(endpoint.query, "input")), "");
    if (endpoint.body) out.push("Body", "", mdFields(fieldRows(endpoint.body.schema, "input")), "");
    if (endpoint.notes) out.push(...endpoint.notes.map((note) => `- ${note}`), "");
    const [curl] = requestSamples(endpoint, origin);
    if (curl) out.push("```bash", curl.code, "```", "");
    out.push(`Response \`${endpoint.success.status}\`: ${endpoint.success.description}`, "", "```json", JSON.stringify(endpoint.success.example, null, 2), "```", "");
  }
  return `${out.join("\n").trimEnd()}\n`;
}
