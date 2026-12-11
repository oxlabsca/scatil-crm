import { apiRoute, notFoundError, readId } from "@/server/api/http";
import { apiGetCompany } from "@/server/repositories/api-resources";

export const GET = apiRoute<{ id: string }>({
  scope: "companies:read",
  handler: async ({ principal, params }) => {
    const company = await apiGetCompany(principal, readId(params.id, "company"));
    if (!company) throw notFoundError("company");
    return { body: company };
  },
});
