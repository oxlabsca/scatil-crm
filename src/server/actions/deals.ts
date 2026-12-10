"use server";

import { z } from "zod";

import { createDealInput, moveDealStageInput, updateDealInput } from "@/domain/schemas";
import { workspaceAction } from "@/server/action-kit";
import { listContactOptions } from "@/server/repositories/companies";
import { createDeal, moveDealStage, updateDeal } from "@/server/repositories/deals";

export const createDealAction = workspaceAction({
  name: "deal.create",
  capability: "deals.write",
  input: createDealInput,
  handler: createDeal,
});

export const moveDealStageAction = workspaceAction({
  name: "deal.move_stage",
  capability: "deals.write",
  input: moveDealStageInput,
  handler: moveDealStage,
});

export const updateDealAction = workspaceAction({
  name: "deal.update",
  capability: "deals.write",
  input: updateDealInput,
  handler: updateDeal,
});

/** Read used by the New deal dialog to populate contacts once a company is chosen. */
export const listContactOptionsAction = workspaceAction({
  name: "contact.options",
  capability: "records.read",
  input: z.object({ companyId: z.uuid() }),
  handler: (context, input) => listContactOptions(context, input.companyId),
});
