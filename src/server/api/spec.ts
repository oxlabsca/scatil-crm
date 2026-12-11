import "server-only";

import { z } from "zod";

import { API_SCOPES, type ApiKeyKind, type ApiScope } from "@/db/schema";

import { RATE_LIMITS } from "./http";
import {
  companySchema,
  createLeadBody,
  dealSchema,
  errorSchema,
  leadSchema,
  listCompaniesQuery,
  listDealsQuery,
  listLeadsQuery,
  listOf,
  principalSchema,
  type CompanyResource,
  type DealResource,
  type LeadResource,
} from "./schemas";

// One description of the API. The OpenAPI document, the reference page and
// docs/API.md are all rendered from this file, and its schemas are the same
// objects the route handlers validate with.

export const API_VERSION = "1.0.0";
export const API_BASE_PATH = "/api/v1";

export type JsonSchema = { [key: string]: unknown };

const isRecord = (value: unknown): value is JsonSchema => typeof value === "object" && value !== null && !Array.isArray(value);

/** Drops the long generated regexes that merely restate `format`, and moves named schemas to components. */
function tidy(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(tidy);
  if (!isRecord(node)) return node;
  const out: JsonSchema = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "pattern" && typeof node.format === "string") continue;
    if (key === "$ref" && typeof value === "string") {
      out[key] = value.replace("#/$defs/", "#/components/schemas/");
      continue;
    }
    out[key] = tidy(value);
  }
  return out;
}

/** JSON Schema for a Zod schema, with named sub-schemas collected into `defs`. */
export function jsonSchemaOf(schema: z.ZodType, io: "input" | "output"): { schema: JsonSchema; defs: Record<string, JsonSchema> } {
  const raw = z.toJSONSchema(schema, { target: "draft-2020-12", io, unrepresentable: "any" });
  const { $schema: _dialect, $defs, ...rest } = raw;
  const defs: Record<string, JsonSchema> = {};
  if (isRecord($defs)) {
    for (const [name, definition] of Object.entries($defs)) {
      const cleaned = tidy(definition);
      if (isRecord(cleaned)) defs[name] = cleaned;
    }
  }
  const cleaned = tidy(rest);
  return { schema: isRecord(cleaned) ? cleaned : {}, defs };
}

// --- Examples -----------------------------------------------------------------
// Typed against the response schemas, so an example that drifts from the
// contract stops compiling.

export const EXAMPLE_LEAD: LeadResource = {
  id: "5b0d5d0e-3c1b-4a53-9a55-1c6a1f1f7d2e",
  object: "lead",
  status: "unassigned",
  source: "inbound_website",
  service_model: "custom_build",
  contact: { name: "Ines Calder", email: "ines@harborline.io", job_title: "Head of Operations" },
  company: { name: "Harborline Logistics", domain: "harborline.io" },
  budget: { min_cents: 4000000, max_cents: 9000000, currency: "USD" },
  target_start_date: "2027-02-01",
  message: "We need a customs-document pipeline before Q2.",
  tags: ["python", "aws"],
  assigned_to: null,
  sla_due_at: "2026-12-12T09:14:03.000Z",
  first_contacted_at: null,
  converted_deal_id: null,
  created_at: "2026-12-11T09:14:03.000Z",
  updated_at: "2026-12-11T09:14:03.000Z",
};

export const EXAMPLE_COMPANY: CompanyResource = {
  id: "c3bfbb05-cabc-4f6b-89ed-c93bb29bf60c",
  object: "company",
  name: "Meridian Freight Systems",
  domain: "meridianfreight.io",
  industry: "Logistics",
  employee_band: "201_1000",
  annual_revenue_band: "50m_250m",
  website_url: "https://meridianfreight.io",
  tags: ["kotlin", "postgres", "aws"],
  owner: "Daniel Okafor",
  created_at: "2026-10-02T14:20:11.000Z",
  updated_at: "2026-12-04T23:06:40.000Z",
};

export const EXAMPLE_DEAL: DealResource = {
  id: "3bff5ff6-d083-4141-96f7-da39e83f8064",
  object: "deal",
  title: "Dispatch platform rebuild",
  stage: "proposal_sent",
  service_model: "custom_build",
  pricing_model: "fixed_milestone",
  probability_bps: 6000,
  value: { one_time_cents: 41200000, monthly_retainer_cents: 0, retainer_months: 0, first_year_cents: 41200000, currency: "USD" },
  expected_close_date: "2026-12-28",
  company: { id: EXAMPLE_COMPANY.id, name: EXAMPLE_COMPANY.name },
  owner: "Daniel Okafor",
  stage_entered_at: "2026-12-04T23:06:40.000Z",
  closed_at: null,
  created_at: "2026-11-12T10:02:00.000Z",
  updated_at: "2026-12-04T23:06:40.000Z",
};

const EXAMPLE_CURSOR = "WyIyMDI2LTEyLTExIDA5OjE0OjAzLjEyMzQ1NiswMCIsIjViMGQ1ZDBlLTNjMWItNGE1My05YTU1LTFjNmExZjFmN2QyZSJd";
const exampleList = (item: unknown) => ({ object: "list", data: [item], has_more: true, next_cursor: EXAMPLE_CURSOR });

// --- Endpoints ----------------------------------------------------------------

export type EndpointGroup = "Leads" | "Companies" | "Deals" | "API keys";

export interface EndpointDoc {
  id: string;
  group: EndpointGroup;
  method: "GET" | "POST";
  path: string;
  title: string;
  description: string;
  scope: ApiScope | null;
  keyKinds: readonly ApiKeyKind[];
  pathParams?: readonly { name: string; description: string }[];
  query?: z.ZodType;
  body?: { schema: z.ZodType; example: Record<string, unknown> };
  /** Request headers beyond Authorization. */
  headers?: readonly { name: string; description: string }[];
  success: { status: number; description: string; schema: z.ZodType; example: unknown };
  /** Additional documented outcomes for this endpoint; the common errors apply to all. */
  notes?: readonly string[];
}

export const ENDPOINTS: readonly EndpointDoc[] = [
  {
    id: "create-lead",
    group: "Leads",
    method: "POST",
    path: "/leads",
    title: "Create a lead",
    description:
      "Adds an enquiry to the triage queue. The lead appears in the CRM immediately as unassigned, a first-response follow-up is scheduled against the workspace's SLA, and the company domain is matched against existing companies. This is the endpoint a contact form posts to.",
    scope: "leads:write",
    keyKinds: ["secret", "publishable"],
    headers: [
      {
        name: "Idempotency-Key",
        description:
          "Optional. A unique value you generate per submission, up to 255 characters. Retrying with the same key and body returns the original lead with status 200 instead of creating a second one.",
      },
    ],
    body: {
      schema: createLeadBody,
      example: {
        contact_name: "Ines Calder",
        contact_email: "ines@harborline.io",
        company_name: "Harborline Logistics",
        service_model: "custom_build",
        budget_min_cents: 4000000,
        budget_max_cents: 9000000,
        message: "We need a customs-document pipeline before Q2.",
        tags: ["python", "aws"],
      },
    },
    success: { status: 201, description: "The lead was created.", schema: leadSchema, example: EXAMPLE_LEAD },
    notes: [
      "At least one of `contact_name`, `contact_email` or `company_name` is required.",
      "With a publishable key the response contains only `id`, `object` and `created_at`, because that key cannot read leads.",
      "A replayed idempotent request returns `200` with the header `Idempotent-Replayed: true`.",
      "If the honeypot field `hp` is non-empty the response is `202` and nothing is stored.",
    ],
  },
  {
    id: "list-leads",
    group: "Leads",
    method: "GET",
    path: "/leads",
    title: "List leads",
    description: "Returns leads, newest first. Archived leads are excluded.",
    scope: "leads:read",
    keyKinds: ["secret"],
    query: listLeadsQuery,
    success: { status: 200, description: "A page of leads.", schema: listOf(leadSchema), example: exampleList(EXAMPLE_LEAD) },
  },
  {
    id: "get-lead",
    group: "Leads",
    method: "GET",
    path: "/leads/{id}",
    title: "Retrieve a lead",
    description: "Returns one lead by id.",
    scope: "leads:read",
    keyKinds: ["secret"],
    pathParams: [{ name: "id", description: "The lead's id." }],
    success: { status: 200, description: "The lead.", schema: leadSchema, example: EXAMPLE_LEAD },
  },
  {
    id: "list-companies",
    group: "Companies",
    method: "GET",
    path: "/companies",
    title: "List companies",
    description: "Returns companies, newest first. Use `domain` to check whether an organisation is already a known account.",
    scope: "companies:read",
    keyKinds: ["secret"],
    query: listCompaniesQuery,
    success: { status: 200, description: "A page of companies.", schema: listOf(companySchema), example: exampleList(EXAMPLE_COMPANY) },
  },
  {
    id: "get-company",
    group: "Companies",
    method: "GET",
    path: "/companies/{id}",
    title: "Retrieve a company",
    description: "Returns one company by id.",
    scope: "companies:read",
    keyKinds: ["secret"],
    pathParams: [{ name: "id", description: "The company's id." }],
    success: { status: 200, description: "The company.", schema: companySchema, example: EXAMPLE_COMPANY },
  },
  {
    id: "list-deals",
    group: "Deals",
    method: "GET",
    path: "/deals",
    title: "List deals",
    description: "Returns deals, newest first, with one-time and recurring value kept separate. Internal cost, margin and win/loss notes are never exposed.",
    scope: "deals:read",
    keyKinds: ["secret"],
    query: listDealsQuery,
    success: { status: 200, description: "A page of deals.", schema: listOf(dealSchema), example: exampleList(EXAMPLE_DEAL) },
  },
  {
    id: "get-deal",
    group: "Deals",
    method: "GET",
    path: "/deals/{id}",
    title: "Retrieve a deal",
    description: "Returns one deal by id.",
    scope: "deals:read",
    keyKinds: ["secret"],
    pathParams: [{ name: "id", description: "The deal's id." }],
    success: { status: 200, description: "The deal.", schema: dealSchema, example: EXAMPLE_DEAL },
  },
  {
    id: "get-me",
    group: "API keys",
    method: "GET",
    path: "/me",
    title: "Inspect the current key",
    description: "Returns the key you authenticated with: its name, type, scopes and workspace. Use it to check that a key is valid and wired to the right workspace.",
    scope: null,
    keyKinds: ["secret", "publishable"],
    success: {
      status: 200,
      description: "The authenticated key.",
      schema: principalSchema,
      example: {
        object: "api_key",
        name: "Marketing site",
        kind: "secret",
        scopes: ["leads:write", "leads:read"],
        workspace: { name: "Northlight Labs", currency: "USD" },
      },
    },
  },
];

export const ENDPOINT_GROUPS: readonly EndpointGroup[] = ["Leads", "Companies", "Deals", "API keys"];

export const SCOPE_DESCRIPTIONS: Record<ApiScope, string> = {
  "leads:write": "Create leads.",
  "leads:read": "List and retrieve leads.",
  "companies:read": "List and retrieve companies.",
  "deals:read": "List and retrieve deals.",
};

export interface ErrorDoc {
  status: number;
  type: string;
  code: string;
  meaning: string;
}

export const ERRORS: readonly ErrorDoc[] = [
  { status: 400, type: "invalid_request_error", code: "validation_failed", meaning: "A field is missing or invalid. `fields` lists each problem by field name." },
  { status: 400, type: "invalid_request_error", code: "invalid_json", meaning: "The body is not a JSON object." },
  { status: 400, type: "invalid_request_error", code: "invalid_idempotency_key", meaning: "The Idempotency-Key header is too long or contains spaces." },
  { status: 401, type: "authentication_error", code: "missing_api_key", meaning: "No `Authorization: Bearer` header was sent." },
  { status: 401, type: "authentication_error", code: "invalid_api_key", meaning: "The key does not exist or has been revoked." },
  { status: 403, type: "permission_error", code: "insufficient_scope", meaning: "The key is valid but lacks the scope this endpoint needs." },
  { status: 403, type: "permission_error", code: "origin_not_allowed", meaning: "A publishable key was used from a web origin that is not on its list." },
  { status: 404, type: "not_found_error", code: "resource_not_found", meaning: "No record with that id exists in the key's workspace." },
  { status: 409, type: "idempotency_error", code: "idempotency_key_reused", meaning: "The Idempotency-Key was already used with a different body." },
  { status: 413, type: "invalid_request_error", code: "payload_too_large", meaning: "The body is larger than 64 KB." },
  { status: 415, type: "invalid_request_error", code: "unsupported_media_type", meaning: "The body was not sent as `application/json`." },
  { status: 429, type: "rate_limit_error", code: "rate_limited", meaning: "Too many requests this minute. Wait for the number of seconds in `Retry-After`." },
  { status: 500, type: "api_error", code: "internal_error", meaning: "An unexpected failure on the server. Safe to retry; quote `request_id` if it persists." },
];

export const LIMITS = RATE_LIMITS;

// --- OpenAPI ------------------------------------------------------------------

function parametersOf(endpoint: EndpointDoc): unknown[] {
  const parameters: unknown[] = (endpoint.pathParams ?? []).map((param) => ({
    name: param.name,
    in: "path",
    required: true,
    description: param.description,
    schema: { type: "string", format: "uuid" },
  }));
  if (endpoint.query) {
    const { schema } = jsonSchemaOf(endpoint.query, "input");
    const properties = isRecord(schema.properties) ? schema.properties : {};
    for (const [name, property] of Object.entries(properties)) {
      const { description, ...rest } = isRecord(property) ? property : {};
      parameters.push({ name, in: "query", required: false, ...(typeof description === "string" ? { description } : {}), schema: rest });
    }
  }
  for (const header of endpoint.headers ?? []) {
    parameters.push({ name: header.name, in: "header", required: false, description: header.description, schema: { type: "string", maxLength: 255 } });
  }
  return parameters;
}

/** The OpenAPI 3.1 document. `origin` is the deployment's public URL. */
export function buildOpenApiDocument(origin: string): JsonSchema {
  const components: Record<string, JsonSchema> = {};
  const collect = (schema: z.ZodType, io: "input" | "output"): JsonSchema => {
    const result = jsonSchemaOf(schema, io);
    Object.assign(components, result.defs);
    return result.schema;
  };
  const errorRef = collect(errorSchema, "output");
  const errorResponse = (description: string) => ({ description, content: { "application/json": { schema: errorRef } } });

  const paths: Record<string, Record<string, unknown>> = {};
  for (const endpoint of ENDPOINTS) {
    const operation: JsonSchema = {
      operationId: endpoint.id.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase()),
      summary: endpoint.title,
      description: [endpoint.description, ...(endpoint.notes ?? [])].join("\n\n"),
      tags: [endpoint.group],
      security: [{ bearerAuth: [] }],
      "x-required-scope": endpoint.scope,
      "x-key-kinds": endpoint.keyKinds,
      parameters: parametersOf(endpoint),
      responses: {
        [String(endpoint.success.status)]: {
          description: endpoint.success.description,
          content: { "application/json": { schema: collect(endpoint.success.schema, "output"), example: endpoint.success.example } },
        },
        "400": errorResponse("The request is malformed or failed validation."),
        "401": errorResponse("The API key is missing, unknown or revoked."),
        "403": errorResponse("The key lacks the required scope, or the origin is not allowed."),
        ...(endpoint.pathParams ? { "404": errorResponse("No such record in this workspace.") } : {}),
        "429": errorResponse("Rate limit exceeded."),
      },
    };
    if (endpoint.body) {
      operation.requestBody = {
        required: true,
        content: { "application/json": { schema: collect(endpoint.body.schema, "input"), example: endpoint.body.example } },
      };
    }
    (paths[endpoint.path] ??= {})[endpoint.method.toLowerCase()] = operation;
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Scatil CRM API",
      version: API_VERSION,
      description:
        "Create leads from your website and read leads, companies and deals from your own systems. Authenticate with an API key created in Settings.",
    },
    servers: [{ url: `${origin}${API_BASE_PATH}` }],
    tags: ENDPOINT_GROUPS.map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: `An API key. Scopes: ${API_SCOPES.join(", ")}.` },
      },
      schemas: components,
    },
  };
}
