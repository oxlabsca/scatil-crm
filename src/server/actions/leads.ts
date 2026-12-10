"use server";

import { assignLeadInput, convertLeadInput, createLeadInput, transitionLeadInput } from "@/domain/schemas";
import { workspaceAction } from "@/server/action-kit";
import { assignLead, convertLead, createLead, transitionLead } from "@/server/repositories/leads";

export const createLeadAction = workspaceAction({
  name: "lead.create",
  capability: "leads.write",
  input: createLeadInput,
  handler: createLead,
});

export const transitionLeadAction = workspaceAction({
  name: "lead.transition",
  capability: "leads.write",
  input: transitionLeadInput,
  handler: transitionLead,
});

export const assignLeadAction = workspaceAction({
  name: "lead.assign",
  capability: "leads.write",
  input: assignLeadInput,
  handler: assignLead,
});

export const convertLeadToDealAction = workspaceAction({
  name: "lead.convert",
  capability: "leads.write",
  input: convertLeadInput,
  handler: convertLead,
});
