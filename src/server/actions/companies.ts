"use server";

import { createCompanyInput, createContactInput, updateCompanyInput } from "@/domain/schemas";
import { workspaceAction } from "@/server/action-kit";
import { createCompany, createContact, updateCompany } from "@/server/repositories/companies";

export const createCompanyAction = workspaceAction({
  name: "company.create",
  capability: "companies.write",
  input: createCompanyInput,
  handler: createCompany,
});

export const updateCompanyAction = workspaceAction({
  name: "company.update",
  capability: "companies.write",
  input: updateCompanyInput,
  handler: updateCompany,
});

export const createContactAction = workspaceAction({
  name: "contact.create",
  capability: "companies.write",
  input: createContactInput,
  handler: createContact,
});
