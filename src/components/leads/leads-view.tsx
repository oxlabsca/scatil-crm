"use client";

import { useQueryStates } from "nuqs";

import { LeadStatusBadge, Money, ServiceBadge, SlaBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, PillRow } from "@/components/ui/pills";
import { Pagination, SearchField } from "@/components/ui/search-field";
import type { LeadSource, LeadStatus, ServiceModel } from "@/db/schema";
import { LEAD_SOURCE_LABELS, LEAD_STATUS_LABELS, SERVICE_MODEL_LABELS } from "@/domain/labels";
import { formatRelative } from "@/lib/dates";
import { entriesOf } from "@/lib/options";
import { INSPECT_OPTIONS, leadsParams, URL_OPTIONS } from "@/lib/search-params";
import type { LeadList, LeadRow } from "@/server/repositories/leads";

function toggled<Value>(values: readonly Value[], value: Value): Value[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

export function LeadsView({
  list,
  pageSize,
  slaWindowHours,
  now,
  canWrite,
}: {
  list: LeadList;
  pageSize: number;
  slaWindowHours: number;
  now: Date;
  canWrite: boolean;
}) {
  const [params, setParams] = useQueryStates(leadsParams, URL_OPTIONS);
  // Any filter change returns to the first page: page 3 of the old result set
  // means nothing in the new one.
  const filter = (patch: Partial<typeof params>) => void setParams({ ...patch, page: 1 });

  const columns: Column<LeadRow>[] = [
    {
      key: "lead",
      header: "Lead",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{row.companyName ?? row.contactName ?? row.contactEmail}</p>
          <p className="truncate text-caption text-fg-3">{[row.contactName, row.contactEmail].filter(Boolean).join(" · ")}</p>
        </div>
      ),
    },
    { key: "status", header: "Status", cell: (row) => <LeadStatusBadge status={row.status} /> },
    {
      key: "sla",
      header: "First response",
      cell: (row) =>
        row.status === "disqualified" || row.status === "qualified_converted" || row.status === "nurture" ? (
          <span className="text-fg-3">–</span>
        ) : (
          <SlaBadge slaDueAt={row.slaDueAt} firstContactedAt={row.firstContactedAt} slaWindowHours={slaWindowHours} now={now} />
        ),
    },
    { key: "source", header: "Source", cell: (row) => <span className="text-fg-2">{LEAD_SOURCE_LABELS[row.source]}</span> },
    {
      key: "service",
      header: "Service",
      cell: (row) => (row.serviceModel ? <ServiceBadge model={row.serviceModel} /> : <span className="text-fg-3">–</span>),
    },
    {
      key: "budget",
      header: "Stated budget",
      align: "right",
      cell: (row) =>
        row.estimatedBudgetMaxCents !== null ? (
          <span className="text-fg-2">
            {row.estimatedBudgetMinCents !== null ? (
              <>
                <Money cents={row.estimatedBudgetMinCents} format="compact" />–
              </>
            ) : null}
            <Money cents={row.estimatedBudgetMaxCents} format="compact" />
          </span>
        ) : (
          <span className="text-fg-3">–</span>
        ),
    },
    { key: "owner", header: "Assignee", cell: (row) => <span className="text-fg-2">{row.assigneeName ?? "Unassigned"}</span> },
    {
      key: "created",
      header: "Captured",
      align: "right",
      cell: (row) => <span className="text-fg-3">{formatRelative(row.createdAt, now)}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillRow label="Filter by status">
          <Pill pressed={params.status.length === 0} onToggle={() => filter({ status: [] })}>
            Open
          </Pill>
          {entriesOf(LEAD_STATUS_LABELS).map(([status, label]) => (
            <Pill
              key={status}
              pressed={params.status.includes(status)}
              count={list.statusCounts[status]}
              onToggle={() => filter({ status: toggled<LeadStatus>(params.status, status) })}
            >
              {label}
            </Pill>
          ))}
        </PillRow>
        <div className="flex items-center gap-2">
          <Pill pressed={params.mine} onToggle={() => filter({ mine: !params.mine })}>
            Assigned to me
          </Pill>
          <SearchField value={params.q} onChange={(q) => filter({ q })} label="Search leads" placeholder="Company, name or email" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PillRow label="Filter by source">
          {entriesOf(LEAD_SOURCE_LABELS).map(([source, label]) => (
            <Pill
              key={source}
              pressed={params.source.includes(source)}
              onToggle={() => filter({ source: toggled<LeadSource>(params.source, source) })}
            >
              {label}
            </Pill>
          ))}
        </PillRow>
        <span aria-hidden className="h-4 w-px bg-hairline" />
        <PillRow label="Filter by service model">
          {entriesOf(SERVICE_MODEL_LABELS).map(([service, label]) => (
            <Pill
              key={service}
              pressed={params.service.includes(service)}
              onToggle={() => filter({ service: toggled<ServiceModel>(params.service, service) })}
            >
              {label}
            </Pill>
          ))}
        </PillRow>
      </div>

      <DataTable
        caption="Leads"
        columns={columns}
        rows={list.rows}
        rowKey={(row) => row.id}
        selectedKey={params.inspect}
        onRowActivate={(row) => void setParams({ inspect: row.id }, INSPECT_OPTIONS)}
        footer={<Pagination page={params.page} pageSize={pageSize} total={list.total} onPage={(page) => void setParams({ page })} />}
        empty={
          <EmptyState
            title="No leads match these filters"
            description="Clear a filter, or capture a new enquiry."
            action={
              canWrite ? (
                <Button variant="primary" onClick={() => void setParams({ capture: true })}>
                  New lead
                </Button>
              ) : undefined
            }
          />
        }
      />
    </div>
  );
}
