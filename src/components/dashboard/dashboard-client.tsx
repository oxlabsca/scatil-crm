"use client";

import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";

import { DealStageBadge, Money } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, PillRow, Segmented } from "@/components/ui/pills";
import { formatBps } from "@/domain/money";
import { firstYearValueCents, idleDays, weightedValueCents } from "@/domain/pipeline-math";
import { addDays, formatDate, formatRelative, toIsoDate } from "@/lib/dates";
import { dashboardParams, scopeParams, URL_OPTIONS } from "@/lib/search-params";
import type { DealRow } from "@/server/repositories/deals";

export function ScopeToggle() {
  const [params, setParams] = useQueryStates(scopeParams, URL_OPTIONS);
  return (
    <Segmented
      label="Whose records to show"
      value={params.scope}
      onChange={(scope) => void setParams({ scope })}
      options={[
        { value: "team", label: "Team" },
        { value: "mine", label: "Mine" },
      ]}
    />
  );
}

const FOCUS_LABELS = { all: "All open", stale: "Stale", closing: "Closing in 30d", proposal: "Proposal out" } as const;

/** The live pipeline table: instant filter pills over the open deals already on the page. */
export function PipelineTable({
  deals,
  staleThresholdDays,
  now,
  currency,
}: {
  deals: readonly DealRow[];
  staleThresholdDays: number;
  now: Date;
  currency: string;
}) {
  const router = useRouter();
  const [params, setParams] = useQueryStates(dashboardParams, URL_OPTIONS);
  const today = toIsoDate(now);
  const horizon = toIsoDate(addDays(now, 30));

  const matches: Record<keyof typeof FOCUS_LABELS, (deal: DealRow) => boolean> = {
    all: () => true,
    stale: (deal) => idleDays(deal.lastActivityAt, now) > staleThresholdDays,
    closing: (deal) => deal.expectedCloseDate !== null && deal.expectedCloseDate <= horizon,
    proposal: (deal) => deal.stage === "proposal_sent" || deal.stage === "legal_negotiation",
  };
  const rows = deals
    .filter(matches[params.focus])
    .sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime())
    .slice(0, 12);

  const columns: Column<DealRow>[] = [
    {
      key: "deal",
      header: "Deal",
      cell: (deal) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{deal.title}</p>
          <p className="truncate text-caption text-fg-3">{deal.companyName}</p>
        </div>
      ),
    },
    { key: "stage", header: "Stage", cell: (deal) => <DealStageBadge stage={deal.stage} /> },
    { key: "fyv", header: "First-year value", align: "right", cell: (deal) => <Money cents={firstYearValueCents(deal)} currency={currency} /> },
    {
      key: "weighted",
      header: "Weighted",
      align: "right",
      cell: (deal) => (
        <span className="whitespace-nowrap">
          <Money cents={weightedValueCents(deal, deal.probabilityBps)} currency={currency} />
          <span className="text-fg-3"> · {formatBps(deal.probabilityBps)}</span>
        </span>
      ),
    },
    { key: "owner", header: "Owner", cell: (deal) => <span className="text-fg-2">{deal.ownerName ?? "Unowned"}</span> },
    {
      key: "close",
      header: "Expected close",
      align: "right",
      cell: (deal) =>
        deal.expectedCloseDate === null ? (
          <span className="text-fg-3">–</span>
        ) : deal.expectedCloseDate < today ? (
          <Badge tone="danger">{formatDate(deal.expectedCloseDate, now)}</Badge>
        ) : (
          formatDate(deal.expectedCloseDate, now)
        ),
    },
    {
      key: "activity",
      header: "Last activity",
      align: "right",
      cell: (deal) =>
        idleDays(deal.lastActivityAt, now) > staleThresholdDays ? (
          <Badge tone="warning">{formatRelative(deal.lastActivityAt, now)}</Badge>
        ) : (
          <span className="text-fg-3">{formatRelative(deal.lastActivityAt, now)}</span>
        ),
    },
  ];

  return (
    <section aria-labelledby="pipeline-table-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="pipeline-table-heading" className="text-dense font-semibold text-fg">
          Pipeline
        </h2>
        <PillRow label="Filter the pipeline table">
          {(["all", "stale", "closing", "proposal"] as const).map((focus) => (
            <Pill key={focus} pressed={params.focus === focus} count={deals.filter(matches[focus]).length} onToggle={() => void setParams({ focus })}>
              {FOCUS_LABELS[focus]}
            </Pill>
          ))}
        </PillRow>
      </div>
      <DataTable
        caption="Open pipeline"
        columns={columns}
        rows={rows}
        rowKey={(deal) => deal.id}
        onRowActivate={(deal) => router.push(`/deals?inspect=${deal.id}`)}
        empty={<EmptyState title="No deals match this filter" />}
      />
    </section>
  );
}
