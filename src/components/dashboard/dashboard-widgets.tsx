import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Money } from "@/components/status";
import { MicroLabel } from "@/components/ui/panel";
import type { DealStage } from "@/db/schema";
import { DEAL_STAGE_LABELS } from "@/domain/labels";
import { deltaBps, formatBps } from "@/domain/money";
import type { PipelineRollup } from "@/domain/pipeline-math";
import { cn } from "@/lib/cn";

// Four steps of one neutral ramp, lightest to darkest as a deal advances. The
// accent is reserved for interaction, so the chart stays calm and each segment
// is also labelled in text below it.
const STAGE_FILL: Partial<Record<DealStage, string>> = {
  discovery: "bg-fg-3/30",
  technical_scoping: "bg-fg-3/55",
  proposal_sent: "bg-fg-2/80",
  legal_negotiation: "bg-fg",
};

/**
 * The North Star band: what the open pipeline is worth once each deal is
 * weighted by its stage, beside the unweighted figure it is derived from.
 */
export function PipelineBand({ pipeline, currency }: { pipeline: PipelineRollup; currency: string }) {
  const total = pipeline.unweightedCents;
  return (
    <section aria-labelledby="pipeline-heading" className="rounded-lg border border-hairline bg-surface p-5">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <MicroLabel>
            <span id="pipeline-heading">Weighted pipeline</span>
          </MicroLabel>
          <p className="mt-1 text-hero font-semibold text-fg">
            <Money cents={pipeline.weightedCents} currency={currency} />
          </p>
          <p className="num mt-0.5 text-dense text-fg-2">
            of <Money cents={total} currency={currency} /> unweighted · {pipeline.dealCount} open deal{pipeline.dealCount === 1 ? "" : "s"}
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <Stat label="Risk-adjusted" hint="Weighted, then decayed for deals that have gone quiet">
            <Money cents={pipeline.riskAdjustedCents} currency={currency} />
          </Stat>
          <Stat label="Pipeline MRR" hint="Monthly retainer value across open deals">
            <Money cents={pipeline.mrrCents} currency={currency} />
          </Stat>
          <Stat label="Weighted MRR">
            <Money cents={pipeline.weightedMrrCents} currency={currency} />
          </Stat>
          <Stat label="Stale deals">
            <span className={cn(pipeline.staleCount > 0 && "text-warning-fg")}>{pipeline.staleCount}</span>
          </Stat>
        </dl>
      </div>

      {total === 0 ? (
        <p className="mt-5 rounded-sm border border-dashed border-strong px-3 py-4 text-center text-dense text-fg-3">
          No open deals. Convert a lead, or press D to create one.
        </p>
      ) : (
        <>
          <div className="mt-5 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-xs" role="img" aria-label="Unweighted pipeline by stage">
            {pipeline.stages
              .filter((stage) => stage.unweightedCents > 0)
              .map((stage) => (
                <span key={stage.stage} className={cn("h-full", STAGE_FILL[stage.stage])} style={{ width: `${(stage.unweightedCents / total) * 100}%` }} />
              ))}
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-4">
            {pipeline.stages.map((stage) => (
              <li key={stage.stage}>
                <Link href="/deals?view=table" className="transition-ui -m-1.5 block rounded-sm p-1.5 hover:bg-hover">
                  <p className="flex items-center gap-1.5 text-caption text-fg-2">
                    <span aria-hidden className={cn("size-2 rounded-[2px]", STAGE_FILL[stage.stage])} />
                    {DEAL_STAGE_LABELS[stage.stage]}
                    <span className="num text-fg-3">{stage.dealCount}</span>
                  </p>
                  <p className="num mt-0.5 text-dense font-medium text-fg">
                    <Money cents={stage.unweightedCents} currency={currency} />
                  </p>
                  <p className="num text-caption text-fg-3">
                    <Money cents={stage.weightedCents} currency={currency} /> weighted
                    {stage.staleCount > 0 ? <span className="text-warning-fg"> · {stage.staleCount} stale</span> : null}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Stat({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div title={hint}>
      <dt className="text-micro font-medium text-fg-3 uppercase">{label}</dt>
      <dd className="num mt-0.5 text-title-sm font-semibold text-fg">{children}</dd>
    </div>
  );
}

/** Period-over-period change. Direction is shown by an arrow and a sign, never by colour alone. */
function Delta({ current, previous, periodDays }: { current: number; previous: number; periodDays: number }) {
  const change = deltaBps(current, previous);
  if (change === null) {
    // No base to compare against: say so instead of showing an infinite percentage.
    return <span className="num text-caption text-fg-3">No prior-period baseline</span>;
  }
  const up = change >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("num inline-flex items-center gap-0.5 text-caption", up ? "text-success-fg" : "text-danger-fg")}>
      <Icon aria-hidden className="size-3" />
      {up ? "+" : "−"}
      {formatBps(Math.abs(change))}
      <span className="text-fg-3"> vs prior {periodDays}d</span>
    </span>
  );
}

export interface Kpi {
  label: string;
  href: string;
  value: ReactNode;
  detail: ReactNode;
  delta?: { current: number; previous: number };
  alert?: boolean;
}

/** Every card is a link to the list it summarises, filtered the same way. */
export function KpiCards({ kpis, periodDays }: { kpis: readonly Kpi[]; periodDays: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {kpis.map((kpi) => (
        <li key={kpi.label}>
          <Link
            href={kpi.href}
            className={cn(
              "transition-ui flex h-[124px] flex-col justify-between rounded-lg border bg-surface p-4 hover:border-strong",
              kpi.alert ? "border-danger-border" : "border-hairline",
            )}
          >
            <MicroLabel>{kpi.label}</MicroLabel>
            <p className="num text-display font-semibold text-fg">{kpi.value}</p>
            <div className="flex flex-col gap-0.5">
              <p className="num truncate text-caption text-fg-2">{kpi.detail}</p>
              {/* The line is always present so cards with and without a delta keep the same baseline. */}
              <p className="h-4 truncate">
                {kpi.delta ? <Delta current={kpi.delta.current} previous={kpi.delta.previous} periodDays={periodDays} /> : null}
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
