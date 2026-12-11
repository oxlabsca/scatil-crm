import { CircleDot, FileText, Timer, TrendingUp, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { SearchParams } from "nuqs/server";

import { PipelineTable, ScopeToggle } from "@/components/dashboard/dashboard-client";
import { KpiCards, PipelineBand, type Kpi } from "@/components/dashboard/dashboard-widgets";
import { FollowUpRow } from "@/components/follow-ups/follow-up-row";
import { DealStageBadge, Money, SlaBadge } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { MicroLabel, PageHeader, Panel } from "@/components/ui/panel";
import { can } from "@/domain/permissions";
import { loadDashboardParams } from "@/lib/search-params";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { DASHBOARD_PERIOD_DAYS, getDashboard } from "@/server/repositories/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const context = await requireWorkspaceAccess();
  const params = await loadDashboardParams(searchParams);
  const now = new Date();
  const currency = context.workspace.defaultCurrency;
  const data = await getDashboard(context, params.scope, now);
  const { kpis, attention } = data;
  const attentionCount = attention.followUps.length + attention.slaLeads.length + attention.staleDeals.length;

  const cards: Kpi[] = [
    {
      label: "Active leads",
      icon: CircleDot,
      tone: "accent",
      href: "/leads",
      value: kpis.activeLeads.count,
      detail: `${kpis.activeLeads.createdCurrent} new`,
      delta: { current: kpis.activeLeads.createdCurrent, previous: kpis.activeLeads.createdPrevious },
    },
    {
      label: "SLA triage queue",
      icon: Timer,
      tone: "warning",
      href: "/leads?status=unassigned",
      value: kpis.slaQueue.untriaged,
      detail: kpis.slaQueue.breached > 0 ? `${kpis.slaQueue.breached} past the ${context.workspace.slaResponseHours}h SLA` : `All inside the ${context.workspace.slaResponseHours}h SLA`,
      alert: kpis.slaQueue.breached > 0,
    },
    {
      label: "Proposals out",
      icon: FileText,
      tone: "accent",
      href: "/estimates?status=sent,client_viewed",
      value: kpis.proposalsOut.count,
      detail: (
        <>
          <Money cents={kpis.proposalsOut.valueCents} currency={currency} format="compact" /> · {kpis.proposalsOut.unviewed} unviewed
        </>
      ),
      delta: { current: kpis.proposalsOut.sentCurrent, previous: kpis.proposalsOut.sentPrevious },
    },
    {
      label: `Won, last ${DASHBOARD_PERIOD_DAYS}d`,
      icon: Trophy,
      tone: "success",
      href: "/deals?closed=true&view=table",
      value: <Money cents={kpis.won.tcvCents} currency={currency} format="compact" />,
      detail: (
        <>
          {kpis.won.count} deal{kpis.won.count === 1 ? "" : "s"} · <Money cents={kpis.won.mrrCents} currency={currency} format="compact" /> MRR
        </>
      ),
      delta: { current: kpis.won.tcvCents, previous: kpis.won.previousTcvCents },
    },
    {
      label: "Weighted forecast",
      icon: TrendingUp,
      tone: "accent",
      href: "/deals?view=table",
      value: <Money cents={kpis.forecast.weightedCents} currency={currency} format="compact" />,
      detail: (
        <>
          <Money cents={kpis.forecast.riskAdjustedCents} currency={currency} format="compact" /> risk-adjusted
        </>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5 p-6">
      <PageHeader
        title="Dashboard"
        subtitle={`${context.workspace.name} · ${params.scope === "mine" ? "your records" : "whole team"}`}
        actions={
          <>
            <ScopeToggle />
            {can(context.role, "deals.write") ? (
              <LinkButton href="/deals?create=true">New deal</LinkButton>
            ) : null}
          </>
        }
      />

      <PipelineBand pipeline={data.pipeline} currency={currency} />
      <KpiCards kpis={cards} periodDays={DASHBOARD_PERIOD_DAYS} />

      <Panel
        title={`Needs attention today${attentionCount > 0 ? ` · ${attentionCount}` : ""}`}
        actions={
          <Link href="/inbox" className="text-caption font-medium text-accent underline-offset-2 hover:underline">
            Open inbox
          </Link>
        }
        bodyClassName="p-0"
      >
        {attentionCount === 0 ? (
          <p className="px-4 py-6 text-center text-dense text-fg-3">Nothing is overdue, breached or stale.</p>
        ) : (
          <div className="grid divide-y divide-hairline lg:grid-cols-2">
            <section aria-label="Overdue follow-ups" className="min-w-0 lg:col-span-2">
              <MicroLabel className="px-4 pt-3 pb-1">Overdue follow-ups · {attention.followUps.length}</MicroLabel>
              {attention.followUps.length === 0 ? (
                <p className="px-4 pb-3 text-dense text-fg-3">None.</p>
              ) : (
                <ul>
                  {attention.followUps.map((item) => (
                    <FollowUpRow
                      key={`${item.id}-${item.version}`}
                      item={item}
                      now={now}
                      showAssignee={params.scope === "team"}
                      canAct={can(context.role, "followups.write")}
                    />
                  ))}
                </ul>
              )}
            </section>
            <section aria-label="Leads past the response SLA" className="min-w-0 lg:border-r lg:border-hairline">
              <MicroLabel className="px-4 pt-3 pb-1">SLA breached · {attention.slaLeads.length}</MicroLabel>
              {attention.slaLeads.length === 0 ? (
                <p className="px-4 pb-3 text-dense text-fg-3">Every lead was answered in time.</p>
              ) : (
                <ul>
                  {attention.slaLeads.map((lead) => (
                    <li key={lead.id} className="border-b border-hairline last:border-b-0">
                      <Link href={`/leads?inspect=${lead.id}`} className="transition-ui flex min-h-12 items-center justify-between gap-3 px-4 py-2 hover:bg-hover">
                        <span className="min-w-0">
                          <span className="block truncate text-dense font-medium text-fg">{lead.label}</span>
                          <span className="block truncate text-caption text-fg-3">{lead.assigneeName ?? "Unassigned"}</span>
                        </span>
                        <SlaBadge slaDueAt={lead.slaDueAt} firstContactedAt={null} slaWindowHours={context.workspace.slaResponseHours} now={now} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-label="Stale deals" className="min-w-0">
              <MicroLabel className="px-4 pt-3 pb-1">Stale deals · {attention.staleDeals.length}</MicroLabel>
              {attention.staleDeals.length === 0 ? (
                <p className="px-4 pb-3 text-dense text-fg-3">Every open deal has recent activity.</p>
              ) : (
                <ul>
                  {attention.staleDeals.map((deal) => (
                    <li key={deal.id} className="border-b border-hairline last:border-b-0">
                      <Link href={`/deals?inspect=${deal.id}`} className="transition-ui flex min-h-12 items-center justify-between gap-3 px-4 py-2 hover:bg-hover">
                        <span className="min-w-0">
                          <span className="block truncate text-dense font-medium text-fg">{deal.title}</span>
                          <span className="num block truncate text-caption text-fg-3">
                            {deal.companyName} · <Money cents={deal.firstYearValueCents} currency={currency} format="compact" />
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <DealStageBadge stage={deal.stage} />
                          <Badge tone="warning">{deal.idleDays}d idle</Badge>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </Panel>

      <PipelineTable deals={data.openDeals} staleThresholdDays={context.workspace.staleDealThresholdDays} now={now} currency={currency} />
    </div>
  );
}
