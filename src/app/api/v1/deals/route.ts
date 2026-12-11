import { apiRoute, list, readQuery } from "@/server/api/http";
import { listDealsQuery } from "@/server/api/schemas";
import { apiListDeals } from "@/server/repositories/api-resources";

export const GET = apiRoute({
  scope: "deals:read",
  handler: async ({ principal, url }) => list(await apiListDeals(principal, readQuery(url, listDealsQuery))),
});
