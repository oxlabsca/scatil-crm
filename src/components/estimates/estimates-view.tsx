"use client";

import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";

import { EstimateStatusBadge, Money } from "@/components/status";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, PillRow } from "@/components/ui/pills";
import { SearchField } from "@/components/ui/search-field";
import type { EstimateStatus } from "@/db/schema";
import { ESTIMATE_STATUS_LABELS, PRICING_MODEL_LABELS } from "@/domain/labels";
import { formatDate, formatRelative } from "@/lib/dates";
import { estimatesParams, URL_OPTIONS } from "@/lib/search-params";
import type { EstimateRow } from "@/server/repositories/estimates";

const FILTERS: readonly EstimateStatus[] = ["draft", "internal_review", "sent", "client_viewed", "revision_requested", "accepted_signed", "declined", "expired"];

export function EstimatesView({ rows, now }: { rows: readonly EstimateRow[]; now: Date }) {
  const router = useRouter();
  const [params, setParams] = useQueryStates(estimatesParams, URL_OPTIONS);

  const columns: Column<EstimateRow>[] = [
    {
      key: "number",
      header: "Estimate",
      cell: (row) => (
        <span className="num font-mono text-caption text-fg-2">
          {row.estimateNumber} v{row.versionNumber}
        </span>
      ),
    },
    {
      key: "title",
      header: "Proposal",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{row.title}</p>
          <p className="truncate text-caption text-fg-3">{row.companyName}</p>
        </div>
      ),
    },
    { key: "status", header: "Status", cell: (row) => <EstimateStatusBadge status={row.status} /> },
    { key: "pricing", header: "Pricing", cell: (row) => <span className="text-fg-2">{PRICING_MODEL_LABELS[row.pricingModel]}</span> },
    {
      key: "one-time",
      header: "One-time",
      align: "right",
      cell: (row) => (row.totalOneTimeCents > 0 ? <Money cents={row.totalOneTimeCents} currency={row.currency} /> : <span className="text-fg-3">–</span>),
    },
    {
      key: "mrr",
      header: "Monthly",
      align: "right",
      cell: (row) => (row.totalMrrCents > 0 ? <Money cents={row.totalMrrCents} currency={row.currency} /> : <span className="text-fg-3">–</span>),
    },
    { key: "tcv", header: "Contract value", align: "right", cell: (row) => <Money cents={row.totalContractValueCents} currency={row.currency} className="font-medium text-fg" /> },
    { key: "views", header: "Views", align: "right", cell: (row) => (row.sentAt ? row.viewCount : <span className="text-fg-3">–</span>) },
    {
      key: "valid",
      header: "Valid until",
      align: "right",
      cell: (row) => (row.validUntil ? formatDate(row.validUntil, now) : <span className="text-fg-3">–</span>),
    },
    { key: "updated", header: "Updated", align: "right", cell: (row) => <span className="text-fg-3">{formatRelative(row.updatedAt, now)}</span> },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillRow label="Filter by status">
          <Pill pressed={params.status.length === 0} onToggle={() => void setParams({ status: [] })}>
            All
          </Pill>
          {FILTERS.map((status) => (
            <Pill
              key={status}
              pressed={params.status.includes(status)}
              onToggle={() =>
                void setParams({
                  status: params.status.includes(status) ? params.status.filter((item: EstimateStatus) => item !== status) : [...params.status, status],
                })
              }
            >
              {ESTIMATE_STATUS_LABELS[status]}
            </Pill>
          ))}
        </PillRow>
        <SearchField value={params.q} onChange={(q) => void setParams({ q })} label="Search estimates" placeholder="Title, number or company" />
      </div>
      <DataTable
        caption="Estimates"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        onRowActivate={(row) => router.push(`/estimates/${row.id}`)}
        empty={<EmptyState title="No estimates match" description="Draft one from a deal: the deal inspector has a New estimate button." />}
      />
    </div>
  );
}
