import type { WorkspaceRole } from "@/db/schema";

// One table answers "may this role do that" for server actions, route handlers
// and the UI alike. The server always enforces it; the UI only reads it to
// avoid offering controls that would be refused.

export const CAPABILITIES = {
  "records.read": ["owner", "sales_lead", "architect", "read_only"],
  "activity.write": ["owner", "sales_lead", "architect"],
  "followups.write": ["owner", "sales_lead", "architect"],
  "leads.write": ["owner", "sales_lead"],
  "companies.write": ["owner", "sales_lead", "architect"],
  "deals.write": ["owner", "sales_lead"],
  "estimates.write": ["owner", "sales_lead", "architect"],
  // Sending commits the agency commercially, so it is a sales decision.
  "estimates.send": ["owner", "sales_lead"],
  // Internal cost and margin are withheld from read-only seats (contractors,
  // finance observers) at the repository layer, not merely hidden in the UI.
  "estimates.viewCost": ["owner", "sales_lead", "architect"],
  "reports.read": ["owner", "sales_lead", "architect", "read_only"],
  "workspace.manage": ["owner"],
} as const satisfies Record<string, readonly WorkspaceRole[]>;

export type Capability = keyof typeof CAPABILITIES;

export function can(role: WorkspaceRole, capability: Capability): boolean {
  const allowed: readonly WorkspaceRole[] = CAPABILITIES[capability];
  return allowed.includes(role);
}

export function rolesFor(capability: Capability): readonly WorkspaceRole[] {
  return CAPABILITIES[capability];
}
