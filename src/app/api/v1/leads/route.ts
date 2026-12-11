import { apiPreflight, apiRoute, list, readIdempotencyKey, readJson, readQuery } from "@/server/api/http";
import { createLeadBody, listLeadsQuery } from "@/server/api/schemas";
import { apiCreateLead, apiListLeads } from "@/server/repositories/api-resources";

export const GET = apiRoute({
  scope: "leads:read",
  handler: async ({ principal, url }) => list(await apiListLeads(principal, readQuery(url, listLeadsQuery))),
});

export const POST = apiRoute({
  scope: "leads:write",
  handler: async ({ principal, request }) => {
    const body = await readJson(request, createLeadBody);
    // A filled honeypot means a bot. It is told the submission worked, so it
    // has nothing to adapt to, and nothing is stored.
    if (body.hp !== null && body.hp !== undefined && body.hp.trim() !== "") {
      return { status: 202, body: { object: "lead", accepted: true } };
    }
    const { lead, replayed } = await apiCreateLead(principal, body, readIdempotencyKey(request));
    // A publishable key cannot read leads, so its response confirms receipt
    // without echoing the record back to whoever holds the page's key.
    const payload = principal.kind === "publishable" ? { id: lead.id, object: "lead", created_at: lead.created_at } : lead;
    return {
      status: replayed ? 200 : 201,
      body: payload,
      headers: replayed ? { "Idempotent-Replayed": "true" } : { Location: `/api/v1/leads/${lead.id}` },
    };
  },
});

export const OPTIONS = apiPreflight;
