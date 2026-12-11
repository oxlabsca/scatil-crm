"use client";

import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { useOptimistic, useState, useTransition, type DragEvent } from "react";

import { STAGE_BG } from "@/components/data-colors";
import { DealStageBadge, DealValue, Money, ServiceBadge } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Select } from "@/components/ui/select";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, PillRow, Segmented } from "@/components/ui/pills";
import { SearchField } from "@/components/ui/search-field";
import { useToast } from "@/components/ui/toast";
import type { DealStage, ServiceModel } from "@/db/schema";
import { DEAL_STAGE_LABELS, SERVICE_MODEL_LABELS } from "@/domain/labels";
import { formatBps } from "@/domain/money";
import { firstYearValueCents, idleDays, weightedValueCents } from "@/domain/pipeline-math";
import {
  DEAL_TRANSITIONS,
  DEFAULT_STAGE_PROBABILITY_BPS,
  isClosedStage,
  OPEN_DEAL_STAGES,
} from "@/domain/state-machines";
import { cn } from "@/lib/cn";
import { daysBetween, formatDate, toIsoDate } from "@/lib/dates";
import { entriesOf, isKey } from "@/lib/options";
import { dealsParams, INSPECT_OPTIONS, URL_OPTIONS } from "@/lib/search-params";
import { moveDealStageAction } from "@/server/actions/deals";
import type { DealRow } from "@/server/repositories/deals";

import { CloseDealDialog, NewDealDialog, type CloseRequest } from "./deal-dialogs";

const BOARD_STAGES: readonly DealStage[] = [...OPEN_DEAL_STAGES, "closed_won", "closed_lost"];

interface Move {
  id: string;
  to: DealStage;
}

export function DealsView({
  deals,
  companies,
  staleThresholdDays,
  now,
  currency,
  canWrite,
}: {
  deals: readonly DealRow[];
  companies: readonly { id: string; name: string }[];
  staleThresholdDays: number;
  now: Date;
  currency: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [params, setParams] = useQueryStates(dealsParams, URL_OPTIONS);
  const [closing, setClosing] = useState<CloseRequest | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [isMoving, startMove] = useTransition();

  // The card moves the instant it is dropped. The reducer applies the same
  // stage and default probability the server will, so column totals are right
  // before the round trip finishes. When the transition ends React discards
  // this state and shows the refreshed server rows: on success they agree, on
  // failure the card is back where it started.
  const [optimisticDeals, applyMove] = useOptimistic(deals, (state: readonly DealRow[], move: Move) =>
    state.map((deal) =>
      deal.id === move.id
        ? { ...deal, stage: move.to, probabilityBps: DEFAULT_STAGE_PROBABILITY_BPS[move.to], stageEnteredAt: now, lastActivityAt: now }
        : deal,
    ),
  );

  const commit = (deal: DealRow, to: DealStage, details?: { winLossReason: string; winLossNotes: string; competitorName: string }) => {
    startMove(async () => {
      applyMove({ id: deal.id, to });
      const result = await moveDealStageAction({
        id: deal.id,
        // Optimistic concurrency: the server rejects this move if another
        // person changed the deal after this board was rendered.
        version: deal.version,
        to,
        winLossReason: details?.winLossReason ?? null,
        winLossNotes: details?.winLossNotes ?? null,
        competitorName: details?.competitorName ?? null,
      });
      if (result.ok) {
        setClosing(null);
      } else {
        notify(result.error.message, "danger");
      }
      router.refresh();
    });
  };

  const requestMove = (deal: DealRow, to: DealStage) => {
    if (deal.stage === to) return;
    // The same rules as the server's state machine, checked first so an
    // impossible move never flickers across the board.
    if (!DEAL_TRANSITIONS[deal.stage].includes(to)) {
      notify(`A deal cannot move from ${DEAL_STAGE_LABELS[deal.stage]} to ${DEAL_STAGE_LABELS[to]}.`, "warning");
      return;
    }
    if (to === "proposal_sent" && deal.stage === "technical_scoping" && !deal.hasClientFacingEstimate) {
      notify("Send an estimate to move this deal to Proposal sent.", "warning");
      return;
    }
    if (to === "closed_won" || to === "closed_lost") {
      setClosing({ dealId: deal.id, title: `${deal.companyName}: ${deal.title}`, to });
      return;
    }
    commit(deal, to);
  };

  const inspect = (id: string) => void setParams({ inspect: id }, INSPECT_OPTIONS);
  const closingDeal = closing ? optimisticDeals.find((deal) => deal.id === closing.dealId) : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="View"
            value={params.view}
            onChange={(view) => void setParams({ view })}
            options={[
              { value: "board", label: "Board" },
              { value: "table", label: "Forecast grid" },
            ]}
          />
          <PillRow label="Filter by service model">
            {entriesOf(SERVICE_MODEL_LABELS).map(([service, label]) => (
              <Pill
                key={service}
                pressed={params.service.includes(service)}
                onToggle={() =>
                  void setParams({
                    service: params.service.includes(service)
                      ? params.service.filter((item: ServiceModel) => item !== service)
                      : [...params.service, service],
                  })
                }
              >
                {label}
              </Pill>
            ))}
          </PillRow>
        </div>
        <div className="flex items-center gap-2">
          <Pill pressed={params.mine} onToggle={() => void setParams({ mine: !params.mine })}>
            My deals
          </Pill>
          <Pill pressed={params.closed} onToggle={() => void setParams({ closed: !params.closed })}>
            Show closed
          </Pill>
          <SearchField value={params.q} onChange={(q) => void setParams({ q })} label="Search deals" placeholder="Deal or company" />
        </div>
      </div>

      {optimisticDeals.length === 0 ? (
        <EmptyState title="No deals match these filters" description="Convert a lead, or press D to create a deal on an existing company." />
      ) : params.view === "board" ? (
        <div
          aria-busy={isMoving}
          className="grid auto-cols-[minmax(17rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2"
        >
          {BOARD_STAGES.map((stage) => (
            <BoardColumn
              key={stage}
              stage={stage}
              deals={optimisticDeals.filter((deal) => deal.stage === stage)}
              draggingDeal={dragging ? optimisticDeals.find((deal) => deal.id === dragging) : undefined}
              staleThresholdDays={staleThresholdDays}
              now={now}
              currency={currency}
              canWrite={canWrite}
              selectedId={params.inspect}
              onInspect={inspect}
              onDragStart={setDragging}
              onDragEnd={() => setDragging(null)}
              onDropDeal={(dealId) => {
                const deal = optimisticDeals.find((candidate) => candidate.id === dealId);
                setDragging(null);
                if (deal) requestMove(deal, stage);
              }}
              onMove={requestMove}
            />
          ))}
        </div>
      ) : (
        <ForecastGrid
          deals={optimisticDeals}
          staleThresholdDays={staleThresholdDays}
          now={now}
          currency={currency}
          selectedId={params.inspect}
          onInspect={inspect}
        />
      )}

      <CloseDealDialog
        request={closing}
        pending={isMoving}
        onCancel={() => setClosing(null)}
        onConfirm={(details) => {
          if (closing && closingDeal) commit(closingDeal, closing.to, details);
        }}
      />
      {canWrite ? (
        <NewDealDialog
          open={params.create}
          onClose={() => void setParams({ create: false, company: null })}
          onCreated={(dealId) => void setParams({ create: false, company: null, inspect: dealId })}
          companies={companies}
          defaultCompanyId={params.company}
        />
      ) : null}
    </div>
  );
}

function BoardColumn({
  stage,
  deals,
  draggingDeal,
  staleThresholdDays,
  now,
  currency,
  canWrite,
  selectedId,
  onInspect,
  onDragStart,
  onDragEnd,
  onDropDeal,
  onMove,
}: {
  stage: DealStage;
  deals: readonly DealRow[];
  draggingDeal: DealRow | undefined;
  staleThresholdDays: number;
  now: Date;
  currency: string;
  canWrite: boolean;
  selectedId: string | null;
  onInspect: (id: string) => void;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onDropDeal: (id: string) => void;
  onMove: (deal: DealRow, to: DealStage) => void;
}) {
  const [over, setOver] = useState(false);
  const unweighted = deals.reduce((total, deal) => total + firstYearValueCents(deal), 0);
  const weighted = deals.reduce((total, deal) => total + weightedValueCents(deal, deal.probabilityBps), 0);
  // While a card is in the air, columns that would refuse it are dimmed.
  const accepts = draggingDeal ? draggingDeal.stage !== stage && DEAL_TRANSITIONS[draggingDeal.stage].includes(stage) : false;

  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (!accepts) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setOver(true);
  };

  return (
    <section
      aria-label={`${DEAL_STAGE_LABELS[stage]}: ${deals.length} deals`}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onDropDeal(event.dataTransfer.getData("text/plain"));
      }}
      className={cn(
        "transition-ui flex min-h-40 flex-col rounded-lg border bg-sunken",
        over ? "border-accent" : "border-hairline",
        draggingDeal && !accepts && draggingDeal.stage !== stage && "opacity-50",
      )}
    >
      <header className="flex flex-col gap-0.5 border-b border-hairline px-3 py-2">
        <h2 className="flex items-center gap-1.5 text-dense font-semibold text-fg">
          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", STAGE_BG[stage])} />
          <span className="truncate">{DEAL_STAGE_LABELS[stage]}</span>
          <span className="num font-normal text-fg-3">{deals.length}</span>
        </h2>
        <p className="num truncate text-caption text-fg-2" title="First-year value, with the stage-weighted figure after the slash">
          <Money cents={unweighted} currency={currency} format="compact" />
          {isClosedStage(stage) ? null : (
            <span className="text-fg-3">
              {" · "}
              <Money cents={weighted} currency={currency} format="compact" /> weighted
            </span>
          )}
        </p>
      </header>
      <ul className="flex flex-1 flex-col gap-2 p-2">
        {deals.map((deal) => {
          const idle = idleDays(deal.lastActivityAt, now);
          const stale = !isClosedStage(deal.stage) && idle > staleThresholdDays;
          const atRisk = !isClosedStage(deal.stage) && deal.expectedCloseDate !== null && deal.expectedCloseDate < toIsoDate(now);
          const targets = DEAL_TRANSITIONS[deal.stage];
          return (
            <li
              key={deal.id}
              draggable={canWrite}
              onDragStart={(event) => {
                event.dataTransfer.setData("text/plain", deal.id);
                event.dataTransfer.effectAllowed = "move";
                onDragStart(deal.id);
              }}
              onDragEnd={onDragEnd}
              className={cn(
                // 8px card inside a 12px column with 8px padding: radii stay concentric.
                "transition-ui group rounded-md border bg-surface p-3",
                selectedId === deal.id ? "border-accent" : "border-hairline hover:border-strong",
                canWrite && "cursor-grab active:cursor-grabbing",
              )}
            >
              <button type="button" onClick={() => onInspect(deal.id)} className="block w-full rounded-xs text-left">
                <span className="block truncate text-caption text-fg-3">{deal.companyName}</span>
                <span className="mt-0.5 line-clamp-2 block text-dense font-medium text-fg">{deal.title}</span>
                <span className="mt-1.5 block text-dense text-fg">
                  <DealValue {...deal} currency={currency} />
                </span>
              </button>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <ServiceBadge model={deal.serviceModel} />
                {stale ? <Badge tone="warning">Stale {idle}d</Badge> : null}
                {atRisk ? <Badge tone="danger">Past close date</Badge> : null}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-caption text-fg-3">
                <span className="flex min-w-0 items-center gap-1.5">
                  {deal.ownerName ? <Avatar name={deal.ownerName} size="xs" /> : null}
                  <span className="truncate">{deal.ownerName ?? "Unowned"}</span>
                </span>
                <span className="num shrink-0">{daysBetween(deal.stageEnteredAt, now)}d in stage</span>
              </div>
              {canWrite && targets.length > 0 ? (
                // The keyboard and touch equivalent of dragging (WCAG 2.5.7):
                // every move the board allows is also reachable from this menu.
                <div className="mt-2">
                  <Select
                    size="sm"
                    value=""
                    placeholder="Move to…"
                    searchPlaceholder="Search stages"
                    aria-label={`Move ${deal.title} to another stage`}
                    onValueChange={(value) => {
                      if (isKey(DEAL_STAGE_LABELS, value)) onMove(deal, value);
                    }}
                    className="border-hairline bg-sunken text-fg-2 hover:border-strong"
                  >
                    {targets.map((target) => (
                      <option key={target} value={target}>
                        {DEAL_STAGE_LABELS[target]}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
            </li>
          );
        })}
        {deals.length === 0 ? (
          <li className="px-1 py-3 text-center text-caption text-fg-3">{isClosedStage(stage) ? "Drop a deal here to close it" : "No deals"}</li>
        ) : null}
      </ul>
    </section>
  );
}

function ForecastGrid({
  deals,
  staleThresholdDays,
  now,
  currency,
  selectedId,
  onInspect,
}: {
  deals: readonly DealRow[];
  staleThresholdDays: number;
  now: Date;
  currency: string;
  selectedId: string | null;
  onInspect: (id: string) => void;
}) {
  const open = deals.filter((deal) => !isClosedStage(deal.stage));
  const totalUnweighted = open.reduce((total, deal) => total + firstYearValueCents(deal), 0);
  const totalWeighted = open.reduce((total, deal) => total + weightedValueCents(deal, deal.probabilityBps), 0);
  const totalMrr = open.reduce((total, deal) => total + deal.monthlyRetainerCents, 0);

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
    { key: "service", header: "Service", cell: (deal) => <ServiceBadge model={deal.serviceModel} /> },
    { key: "fyv", header: "First-year value", align: "right", cell: (deal) => <Money cents={firstYearValueCents(deal)} currency={currency} /> },
    {
      key: "mrr",
      header: "MRR",
      align: "right",
      cell: (deal) => (deal.monthlyRetainerCents > 0 ? <Money cents={deal.monthlyRetainerCents} currency={currency} /> : <span className="text-fg-3">–</span>),
    },
    { key: "probability", header: "Prob.", align: "right", cell: (deal) => formatBps(deal.probabilityBps) },
    {
      key: "weighted",
      header: "Weighted",
      align: "right",
      cell: (deal) => <Money cents={weightedValueCents(deal, deal.probabilityBps)} currency={currency} />,
    },
    { key: "owner", header: "Owner", cell: (deal) => <span className="text-fg-2">{deal.ownerName ?? "Unowned"}</span> },
    {
      key: "close",
      header: "Expected close",
      align: "right",
      cell: (deal) => (deal.expectedCloseDate ? formatDate(deal.expectedCloseDate, now) : <span className="text-fg-3">–</span>),
    },
    {
      key: "idle",
      header: "Idle",
      align: "right",
      cell: (deal) => {
        const idle = idleDays(deal.lastActivityAt, now);
        return !isClosedStage(deal.stage) && idle > staleThresholdDays ? <Badge tone="warning">{idle}d</Badge> : <span className="text-fg-3">{idle}d</span>;
      },
    },
  ];

  return (
    <DataTable
      caption="Deals forecast"
      columns={columns}
      rows={deals}
      rowKey={(deal) => deal.id}
      selectedKey={selectedId}
      onRowActivate={(deal) => onInspect(deal.id)}
      footer={
        <div className="num flex flex-wrap justify-end gap-x-6 gap-y-1">
          <span>
            {open.length} open · unweighted <Money cents={totalUnweighted} currency={currency} className="font-medium text-fg" />
          </span>
          <span>
            weighted <Money cents={totalWeighted} currency={currency} className="font-medium text-fg" />
          </span>
          <span>
            pipeline MRR <Money cents={totalMrr} currency={currency} className="font-medium text-fg" />
          </span>
        </div>
      }
    />
  );
}
