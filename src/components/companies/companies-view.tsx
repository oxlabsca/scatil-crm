"use client";

import { useQueryStates } from "nuqs";

import { Money } from "@/components/status";
import { Tag } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { SlideOverDrawer } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination, SearchField } from "@/components/ui/search-field";
import { companiesParams, INSPECT_OPTIONS, URL_OPTIONS } from "@/lib/search-params";
import type { Company360, CompanyRow } from "@/server/repositories/companies";

import { Company360View } from "./company-360";
import { CompanyFormDialog } from "./company-forms";

export function CompaniesView({
  rows,
  total,
  pageSize,
  inspected,
  now,
  currency,
  permissions,
}: {
  rows: readonly CompanyRow[];
  total: number;
  pageSize: number;
  inspected: Company360 | null;
  now: Date;
  currency: string;
  permissions: { write: boolean; note: boolean; followUp: boolean };
}) {
  const [params, setParams] = useQueryStates(companiesParams, URL_OPTIONS);

  const columns: Column<CompanyRow>[] = [
    {
      key: "company",
      header: "Company",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{row.name}</p>
          <p className="truncate text-caption text-fg-3">{[row.domain, row.industry].filter(Boolean).join(" · ")}</p>
        </div>
      ),
    },
    {
      key: "stack",
      header: "Tech stack",
      cell: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.techStackTags.slice(0, 3).map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
          {row.techStackTags.length > 3 ? <span className="num text-caption text-fg-3">+{row.techStackTags.length - 3}</span> : null}
        </div>
      ),
    },
    { key: "contacts", header: "Contacts", align: "right", cell: (row) => row.contactCount },
    { key: "deals", header: "Open deals", align: "right", cell: (row) => row.openDealCount },
    {
      key: "pipeline",
      header: "Open pipeline",
      align: "right",
      cell: (row) => (row.openPipelineCents > 0 ? <Money cents={row.openPipelineCents} currency={currency} /> : <span className="text-fg-3">–</span>),
    },
    {
      key: "won",
      header: "Won to date",
      align: "right",
      cell: (row) => (row.wonValueCents > 0 ? <Money cents={row.wonValueCents} currency={currency} /> : <span className="text-fg-3">–</span>),
    },
    { key: "owner", header: "Owner", cell: (row) => <span className="text-fg-2">{row.ownerName ?? "Unowned"}</span> },
  ];

  return (
    <div className="flex flex-col gap-3">
      <SearchField
        value={params.q}
        onChange={(q) => void setParams({ q, page: 1 })}
        label="Search companies"
        placeholder="Name, domain or tech tag"
      />
      <DataTable
        caption="Companies"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        selectedKey={params.inspect}
        onRowActivate={(row) => void setParams({ inspect: row.id }, INSPECT_OPTIONS)}
        footer={<Pagination page={params.page} pageSize={pageSize} total={total} onPage={(page) => void setParams({ page })} />}
        empty={<EmptyState title="No companies match" description="Companies are created when a lead is converted, or you can add one directly." />}
      />

      {inspected ? (
        <SlideOverDrawer
          open
          onClose={() => void setParams({ inspect: null }, INSPECT_OPTIONS)}
          title={inspected.company.name}
          description={inspected.company.domain ?? undefined}
          footer={
            <LinkButton href={`/companies/${inspected.company.id}`} variant="secondary">
              Open full page
            </LinkButton>
          }
        >
          <div className="p-5">
            <Company360View
              data={inspected}
              now={now}
              currency={currency}
              canWrite={permissions.write}
              canNote={permissions.note}
              canFollowUp={permissions.followUp}
            />
          </div>
        </SlideOverDrawer>
      ) : null}

      {permissions.write ? <CompanyFormDialog open={params.create} onClose={() => void setParams({ create: false })} /> : null}
    </div>
  );
}
