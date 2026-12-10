"use client";

import Link from "next/link";
import { useQueryStates } from "nuqs";

import { FollowUpRow } from "@/components/follow-ups/follow-up-row";
import { AddFollowUpButton, NoteComposer } from "@/components/follow-ups/record-tools";
import { DealStageBadge, EstimateStatusBadge, Money } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { SlideOverDrawer } from "@/components/ui/dialog";
import { Facts, MicroLabel } from "@/components/ui/panel";
import { PRICING_MODEL_LABELS, SERVICE_MODEL_LABELS } from "@/domain/labels";
import { formatBps } from "@/domain/money";
import { firstYearValueCents, idleDays, totalContractValueCents, weightedValueCents } from "@/domain/pipeline-math";
import { effectiveEstimateStatus, isClosedStage } from "@/domain/state-machines";
import { daysBetween, formatDate, toIsoDate } from "@/lib/dates";
import { dealsParams, INSPECT_OPTIONS } from "@/lib/search-params";
import type { Deal360 } from "@/server/repositories/deals";

import { EditDealButton } from "./deal-dialogs";

export function DealInspector({
  data,
  staleThresholdDays,
  now,
  currency,
  permissions,
}: {
  data: Deal360;
  staleThresholdDays: number;
  now: Date;
  currency: string;
  permissions: { write: boolean; note: boolean; followUp: boolean; estimate: boolean };
}) {
  const { deal } = data;
  const [, setParams] = useQueryStates(dealsParams, INSPECT_OPTIONS);
  const closed = isClosedStage(deal.stage);
  const idle = idleDays(deal.lastActivityAt, now);
  const today = toIsoDate(now);

  return (
    <SlideOverDrawer open onClose={() => void setParams({ inspect: null })} title={deal.title} description={data.companyName}>
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <DealStageBadge stage={deal.stage} />
          {!closed && idle > staleThresholdDays ? <Badge tone="warning">Stale {idle}d</Badge> : null}
          {!closed && deal.expectedCloseDate !== null && deal.expectedCloseDate < today ? <Badge tone="danger">Past close date</Badge> : null}
          <span className="num text-caption text-fg-3">
            {closed && deal.closedAt ? `Closed ${formatDate(deal.closedAt, now)}` : `${daysBetween(deal.stageEnteredAt, now)}d in stage`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permissions.estimate && deal.stage !== "closed_lost" ? (
            <LinkButton href={`/estimates/new?deal=${deal.id}`} variant="primary" size="sm">
              New estimate
            </LinkButton>
          ) : null}
          {permissions.write && !closed ? <EditDealButton key={deal.version} deal={deal} /> : null}
          {permissions.followUp && !closed ? <AddFollowUpButton target={{ dealId: deal.id }} defaultTitle={`Follow up: ${deal.title}`} /> : null}
          <LinkButton href={`/companies/${deal.companyId}`} variant="ghost" size="sm">
            Open company
          </LinkButton>
        </div>

        <Facts
          items={[
            { label: "First-year value", value: <Money cents={firstYearValueCents(deal)} currency={currency} /> },
            { label: "Weighted", value: <><Money cents={weightedValueCents(deal, deal.probabilityBps)} currency={currency} /> at {formatBps(deal.probabilityBps)}</> },
            { label: "One-time", value: <Money cents={deal.oneTimeValueCents} currency={currency} /> },
            {
              label: "Retainer",
              value: deal.monthlyRetainerCents > 0 ? <><Money cents={deal.monthlyRetainerCents} currency={currency} />/mo × {deal.retainerMonths}</> : "–",
            },
            { label: "Total contract value", value: <Money cents={totalContractValueCents(deal)} currency={currency} /> },
            { label: "Expected close", value: deal.expectedCloseDate ? formatDate(deal.expectedCloseDate, now) : "–" },
            { label: "Service model", value: SERVICE_MODEL_LABELS[deal.serviceModel] },
            { label: "Pricing model", value: PRICING_MODEL_LABELS[deal.pricingModel] },
            { label: "Owner", value: data.ownerName ?? "Unowned" },
            {
              label: "Primary contact",
              value: data.primaryContact ? `${data.primaryContact.name}${data.primaryContact.jobTitle ? `, ${data.primaryContact.jobTitle}` : ""}` : "–",
            },
          ]}
        />

        {closed && deal.winLossReason ? (
          <div>
            <MicroLabel>{deal.stage === "closed_won" ? "Won because" : "Lost because"}</MicroLabel>
            <p className="mt-1 text-dense text-fg">
              {deal.winLossReason}
              {deal.competitorName ? ` (to ${deal.competitorName})` : ""}
            </p>
            {deal.winLossNotes ? <p className="mt-1 text-dense whitespace-pre-line text-fg-2">{deal.winLossNotes}</p> : null}
          </div>
        ) : null}

        <section aria-label="Estimates">
          <MicroLabel className="mb-2">Estimates · {data.estimates.length}</MicroLabel>
          {data.estimates.length === 0 ? (
            <p className="text-dense text-fg-3">No estimate yet. Sending one moves the deal to Proposal sent.</p>
          ) : (
            <ul className="divide-y divide-hairline rounded-md border border-hairline">
              {data.estimates.map((estimate) => (
                <li key={estimate.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <Link href={`/estimates/${estimate.id}`} className="block truncate text-dense font-medium text-fg underline-offset-2 hover:underline">
                      {estimate.estimateNumber} v{estimate.versionNumber}
                    </Link>
                    <p className="num truncate text-caption text-fg-3">
                      <Money cents={estimate.totalContractValueCents} currency={estimate.currency} />
                      {estimate.viewCount > 0 ? ` · viewed ${estimate.viewCount}×` : ""}
                    </p>
                  </div>
                  <EstimateStatusBadge status={effectiveEstimateStatus(estimate.status, estimate.validUntil, today)} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Open follow-ups">
          <MicroLabel className="mb-2">Open follow-ups · {data.followUps.length}</MicroLabel>
          {data.followUps.length === 0 ? (
            <p className="text-dense text-fg-3">{closed ? "Nothing outstanding." : "No next step is scheduled for this deal."}</p>
          ) : (
            <ul className="rounded-md border border-hairline">
              {data.followUps.map((item) => (
                <FollowUpRow key={`${item.id}-${item.version}`} item={item} now={now} showAssignee canAct={permissions.followUp} />
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Timeline" className="border-t border-hairline pt-4">
          <MicroLabel className="mb-3">Timeline</MicroLabel>
          {permissions.note ? (
            <div className="mb-4">
              <NoteComposer entityType="deal" entityId={deal.id} />
            </div>
          ) : null}
          <Timeline items={data.timeline} currency={currency} now={now} />
        </section>
      </div>
    </SlideOverDrawer>
  );
}
