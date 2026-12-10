import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { CompaniesView } from "@/components/companies/companies-view";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/panel";
import { can } from "@/domain/permissions";
import { loadCompaniesParams } from "@/lib/search-params";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { COMPANIES_PAGE_SIZE, getCompany360, listCompanies } from "@/server/repositories/companies";

export const metadata: Metadata = { title: "Companies" };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const context = await requireWorkspaceAccess();
  const params = await loadCompaniesParams(searchParams);
  const canWrite = can(context.role, "companies.write");

  const [list, inspected] = await Promise.all([
    listCompanies(context, { query: params.q, page: Math.max(1, params.page) }),
    params.inspect ? getCompany360(context, params.inspect) : null,
  ]);

  return (
    <div className="flex flex-col gap-4 p-6">
      <PageHeader
        title="Companies"
        subtitle={`${list.total} account${list.total === 1 ? "" : "s"}`}
        actions={
          canWrite ? (
            <LinkButton href="/companies?create=true" variant="primary" scroll={false}>
              New company
            </LinkButton>
          ) : null
        }
      />
      <CompaniesView
        rows={list.rows}
        total={list.total}
        pageSize={COMPANIES_PAGE_SIZE}
        inspected={inspected}
        now={new Date()}
        currency={context.workspace.defaultCurrency}
        permissions={{ write: canWrite, note: can(context.role, "activity.write"), followUp: can(context.role, "followups.write") }}
      />
    </div>
  );
}
