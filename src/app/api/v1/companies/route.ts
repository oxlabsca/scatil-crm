import { apiRoute, list, readQuery } from "@/server/api/http";
import { listCompaniesQuery } from "@/server/api/schemas";
import { apiListCompanies } from "@/server/repositories/api-resources";

export const GET = apiRoute({
  scope: "companies:read",
  handler: async ({ principal, url }) => list(await apiListCompanies(principal, readQuery(url, listCompaniesQuery))),
});
