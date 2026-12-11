import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { SERVICE_FILL, STAGE_FILL } from "@/components/data-colors";
import { BarList, Funnel, ReportTable, StackedColumns } from "@/components/reports/charts";
import { ReportPeriodToggle } from "@/components/reports/period-toggle";
import { Money } from "@/components/status";
import { PageHeader, Panel } from "@/components/ui/panel";
import { DEAL_STAGE_LABELS, LEAD_SOURCE_LABELS, SERVICE_MODEL_LABELS } from "@/domain/labels";
import { formatBps } from "@/domain/money";
import { formatMonthKey } from "@/lib/dates";
import { loadReportsParams } from "@/lib/search-params";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { getReports } from "@/server/repositories/reports";

export const metadata: Metadata = { title: "Reports" };

const rate = (bps: number | null) => (bps === null ? "–" : formatBps(bps));

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const context = await requireWorkspaceAccess();
  const { period } = await loadReportsParams(searchParams);
  const currency = context.workspace.defaultCurrency;
  const data = await getReports(context, Number(period), new Date());

  const closedEnough = data.closedCount >= 5;
  const maxWon = Math.max(0, ...data.serviceModels.map((row) => row.wonValueCents));
  const maxSource = Math.max(0, ...data.sources.map((row) => row.wonValueCents));
  const maxLoss = Math.max(0, ...data.lossReasons.map((row) => row.valueCents));
  const cashTotal = data.cashflow.reduce(
    (sum, month) => sum + month.wonFixedCents + month.wonRetainerCents + month.weightedFixedCents + month.weightedRetainerCents,
    0,
  );
  const committed = data.cashflow.reduce((sum, month) => sum + month.wonFixedCents + month.wonRetainerCents, 0);

  return (
    <div className="flex flex-col gap-5 p-6">
      <PageHeader
        title="Reports"
        subtitle={`${data.dealCount} deals in the last ${data.periodDays} days · ${data.closedCount} closed`}
        actions={<ReportPeriodToggle />}
      />

      {closedEnough ? null : (
        <p className="rounded-sm border border-info-border bg-info-bg px-3 py-2 text-dense text-info-fg">
          Fewer than five deals closed in this period. Rates below are shown, but treat them as counts, not trends.
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Funnel: stage conversion and velocity">
          <Funnel label="Deals that reached each stage" stages={data.funnel.map((stage) => ({ key: stage.stage, label: DEAL_STAGE_LABELS[stage.stage], value: stage.reached, fill: STAGE_FILL[stage.stage] }))} />
          <div className="mt-4">
            <ReportTable
              caption="Stage conversion and average days in stage"
              head={[{ label: "Stage" }, { label: "Reached", numeric: true }, { label: "From previous", numeric: true }, { label: "Avg days in stage", numeric: true }]}
              rows={data.funnel.map((stage) => ({
                key: stage.stage,
                cells: [DEAL_STAGE_LABELS[stage.stage], stage.reached, rate(stage.conversionBps), stage.avgDaysInStage === null ? "–" : `${stage.avgDaysInStage}d`],
              }))}
            />
          </div>
        </Panel>

        <Panel title="Projected cashflow: next 6 months">
          <p className="num mb-3 text-dense text-fg-2">
            <Money cents={cashTotal} currency={currency} className="font-semibold text-fg" /> projected, of which{" "}
            <Money cents={committed} currency={currency} className="font-medium text-fg" /> is already won.
          </p>
          <StackedColumns
            label="Projected cashflow by month, split into won and stage-weighted open revenue"
            currency={currency}
            legend={["Won retainer", "Won fixed fee", "Weighted retainer", "Weighted fixed fee"]}
            months={data.cashflow.map((month) => ({
              month: month.month,
              segments: [month.wonRetainerCents, month.wonFixedCents, month.weightedRetainerCents, month.weightedFixedCents],
            }))}
          />
          <div className="mt-4">
            <ReportTable
              caption="Projected cashflow by month"
              head={[{ label: "Month" }, { label: "Won retainer", numeric: true }, { label: "Won fixed", numeric: true }, { label: "Weighted retainer", numeric: true }, { label: "Weighted fixed", numeric: true }]}
              rows={data.cashflow.map((month) => ({
                key: month.month,
                cells: [
                  formatMonthKey(month.month),
                  <Money key="a" cents={month.wonRetainerCents} currency={currency} />,
                  <Money key="b" cents={month.wonFixedCents} currency={currency} />,
                  <Money key="c" cents={month.weightedRetainerCents} currency={currency} />,
                  <Money key="d" cents={month.weightedFixedCents} currency={currency} />,
                ],
              }))}
            />
          </div>
        </Panel>

        <Panel title="Win rate and revenue by service model">
          {data.serviceModels.length === 0 ? (
            <p className="text-dense text-fg-3">No deals in this period.</p>
          ) : (
            <>
              <BarList
                label="Won revenue by service model"
                max={maxWon}
                rows={data.serviceModels.map((row) => ({
                  key: row.serviceModel,
                  fill: SERVICE_FILL[row.serviceModel],
                  label: SERVICE_MODEL_LABELS[row.serviceModel],
                  value: row.wonValueCents,
                  display: <Money cents={row.wonValueCents} currency={currency} />,
                  note: `${row.won} won · ${row.lost} lost · ${row.open} open · win rate ${rate(row.winRateBps)}`,
                }))}
              />
              <div className="mt-4">
                <ReportTable
                  caption="Win rate and revenue by service model"
                  head={[{ label: "Service model" }, { label: "Won", numeric: true }, { label: "Lost", numeric: true }, { label: "Win rate", numeric: true }, { label: "Won TCV", numeric: true }, { label: "New MRR", numeric: true }, { label: "Avg cycle", numeric: true }]}
                  rows={data.serviceModels.map((row) => ({
                    key: row.serviceModel,
                    cells: [
                      SERVICE_MODEL_LABELS[row.serviceModel],
                      row.won,
                      row.lost,
                      rate(row.winRateBps),
                      <Money key="tcv" cents={row.wonValueCents} currency={currency} />,
                      <Money key="mrr" cents={row.wonMrrCents} currency={currency} />,
                      row.avgCycleDays === null ? "–" : `${row.avgCycleDays}d`,
                    ],
                  }))}
                />
              </div>
            </>
          )}
        </Panel>

        <Panel title="Lead source yield">
          {data.sources.length === 0 ? (
            <p className="text-dense text-fg-3">No leads were captured in this period.</p>
          ) : (
            <>
              <BarList
                label="Won revenue by lead source"
                max={maxSource}
                rows={data.sources.map((row) => ({
                  key: row.source,
                  label: LEAD_SOURCE_LABELS[row.source],
                  value: row.wonValueCents,
                  display: <Money cents={row.wonValueCents} currency={currency} />,
                  note: `${row.leads} leads · ${row.converted} converted (${rate(row.conversionBps)}) · ${row.wonDeals} won`,
                }))}
              />
              <p className="mt-3 text-caption text-fg-3">
                Yield is won contract value attributed to the source of the originating lead. Acquisition cost is not tracked, so this is return, not ROI.
              </p>
            </>
          )}
        </Panel>

        <Panel title="Why deals were lost" className="xl:col-span-2">
          {data.lossReasons.length === 0 ? (
            <p className="text-dense text-fg-3">No deals were lost in this period.</p>
          ) : (
            <BarList
              label="Lost contract value by reason"
              max={maxLoss}
              rows={data.lossReasons.map((row) => ({
                key: row.reason,
                label: row.reason,
                value: row.valueCents,
                display: <Money cents={row.valueCents} currency={currency} />,
                note: `${row.count} deal${row.count === 1 ? "" : "s"}`,
              }))}
            />
          )}
        </Panel>
      </div>
    </div>
  );
}
