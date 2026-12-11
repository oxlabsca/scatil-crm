import { apiRoute, notFoundError, readId } from "@/server/api/http";
import { apiGetLead } from "@/server/repositories/api-resources";

export const GET = apiRoute<{ id: string }>({
  scope: "leads:read",
  handler: async ({ principal, params }) => {
    const lead = await apiGetLead(principal, readId(params.id, "lead"));
    if (!lead) throw notFoundError("lead");
    return { body: lead };
  },
});
