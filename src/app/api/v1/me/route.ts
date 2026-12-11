import { apiPreflight, apiRoute } from "@/server/api/http";

export const GET = apiRoute({
  scope: null,
  handler: async ({ principal }) => ({
    body: {
      object: "api_key",
      name: principal.keyName,
      kind: principal.kind,
      scopes: principal.scopes,
      workspace: { name: principal.workspaceName, currency: principal.currency },
    },
  }),
});

export const OPTIONS = apiPreflight;
