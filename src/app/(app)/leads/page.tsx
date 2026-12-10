import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { LeadInspector } from "@/components/leads/lead-inspector";
import { LeadsView } from "@/components/leads/leads-view";
import { QuickCaptureDrawer } from "@/components/leads/quick-capture";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/panel";
import { can } from "@/domain/permissions";
import { loadLeadsParams } from "@/lib/search-params";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { getLeadDetail, LEADS_PAGE_SIZE, listLeads } from "@/server/repositories/leads";

export const metadata: Metadata = { title: "Leads" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const context = await requireWorkspaceAccess();
  const params = await loadLeadsParams(searchParams);
  const now = new Date();
  const canWrite = can(context.role, "leads.write");

  // The inspector's record is loaded alongside the list, in the same render:
  // opening it is a URL change, so the table stays mounted and keeps its scroll.
  const [list, inspected] = await Promise.all([
    listLeads(context, {
      statuses: params.status,
      sources: params.source,
      serviceModels: params.service,
      query: params.q,
      mine: params.mine,
      page: Math.max(1, params.page),
    }),
    params.inspect ? getLeadDetail(context, params.inspect) : null,
  ]);

  const open = list.statusCounts.unassigned + list.statusCounts.attempting_contact + list.statusCounts.discovery_scheduled;
  return (
    <div className="flex flex-col gap-4 p-6">
      <PageHeader
        title="Leads"
        subtitle={`${open} in triage · ${list.statusCounts.unassigned} untriaged · first response within ${context.workspace.slaResponseHours}h`}
        actions={
          canWrite ? (
            <LinkButton href="/leads?capture=true" variant="primary" scroll={false}>
              New lead
            </LinkButton>
          ) : null
        }
      />
      <LeadsView list={list} pageSize={LEADS_PAGE_SIZE} slaWindowHours={context.workspace.slaResponseHours} now={now} canWrite={canWrite} />
      {inspected ? (
        <LeadInspector
          key={`${inspected.lead.id}-${inspected.lead.version}`}
          detail={inspected}
          slaWindowHours={context.workspace.slaResponseHours}
          now={now}
          currentUserId={context.userId}
          canWrite={canWrite}
          canNote={can(context.role, "activity.write")}
        />
      ) : null}
      {canWrite ? <QuickCaptureDrawer /> : null}
    </div>
  );
}
