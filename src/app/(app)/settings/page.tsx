import type { Metadata } from "next";

import { MembersPanel, WorkspaceSettingsForm } from "@/components/settings/settings-forms";
import { PageHeader, Panel } from "@/components/ui/panel";
import { WORKSPACE_ROLE_LABELS } from "@/domain/labels";
import { can, CAPABILITIES } from "@/domain/permissions";
import { entriesOf } from "@/lib/options";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { listMembers } from "@/server/repositories/workspace";

export const metadata: Metadata = { title: "Settings" };

const CAPABILITY_LABELS: Record<keyof typeof CAPABILITIES, string> = {
  "records.read": "View records and dashboard",
  "activity.write": "Add notes",
  "followups.write": "Manage follow-ups",
  "leads.write": "Capture, triage and convert leads",
  "companies.write": "Create and edit companies and contacts",
  "deals.write": "Create deals and move stages",
  "estimates.write": "Draft and revise estimates",
  "estimates.send": "Approve and send estimates",
  "estimates.viewCost": "See internal cost and margin",
  "reports.read": "View reports",
  "workspace.manage": "Manage settings and members",
};

export default async function SettingsPage() {
  const context = await requireWorkspaceAccess();
  const members = await listMembers(context);
  const canManage = can(context.role, "workspace.manage");
  const roles = ["owner", "sales_lead", "architect", "read_only"] as const;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 p-6">
      <PageHeader title="Settings" subtitle={`${context.workspace.name} · you are ${WORKSPACE_ROLE_LABELS[context.role].toLowerCase()}`} />
      <Panel title="Workspace">
        <WorkspaceSettingsForm workspace={context.workspace} canManage={canManage} />
      </Panel>
      <Panel title={`Members · ${members.length}`}>
        <MembersPanel members={members} currentUserId={context.userId} canManage={canManage} />
      </Panel>
      <Panel title="What each role can do">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-dense">
            <caption className="sr-only">Permissions by role</caption>
            <thead>
              <tr className="border-b border-hairline">
                <th scope="col" className="h-8 px-2 text-left text-micro font-medium text-fg-3 uppercase">Capability</th>
                {roles.map((role) => (
                  <th key={role} scope="col" className="h-8 px-2 text-center text-micro font-medium text-fg-3 uppercase">
                    {WORKSPACE_ROLE_LABELS[role]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Rendered from the same table the server enforces, so this can never drift from reality. */}
              {entriesOf(CAPABILITY_LABELS).map(([capability, label]) => (
                <tr key={capability} className="border-b border-hairline last:border-b-0">
                  <th scope="row" className="h-8 px-2 text-left font-normal text-fg">
                    {label}
                  </th>
                  {roles.map((role) => (
                    <td key={role} className="h-8 px-2 text-center text-fg-2">
                      {can(role, capability) ? "Yes" : <span className="text-fg-3">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
