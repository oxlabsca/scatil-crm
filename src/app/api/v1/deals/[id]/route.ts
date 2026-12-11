import { apiRoute, notFoundError, readId } from "@/server/api/http";
import { apiGetDeal } from "@/server/repositories/api-resources";

export const GET = apiRoute<{ id: string }>({
  scope: "deals:read",
  handler: async ({ principal, params }) => {
    const deal = await apiGetDeal(principal, readId(params.id, "deal"));
    if (!deal) throw notFoundError("deal");
    return { body: deal };
  },
});
