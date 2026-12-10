import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { EstimatesView } from "@/components/estimates/estimates-view";
import { Money } from "@/components/status";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/panel";
import { can } from "@/domain/permissions";
import { loadEstimatesParams } from "@/lib/search-params";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { listEstimates } from "@/server/repositories/estimates";

export const metadata: Metadata = { title: "Estimates" };

export default async function EstimatesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const context = await requireWorkspaceAccess();
  const params = await loadEstimatesParams(searchParams);
  const rows = await listEstimates(context, { statuses: params.status, query: params.q });
  const out = rows.filter((row) => row.status === "sent" || row.status === "client_viewed");
  const outValue = out.reduce((total, row) => total + row.totalContractValueCents, 0);

  return (
    <div className="flex flex-col gap-4 p-6">
      <PageHeader
        title="Estimates"
        subtitle={
          <>
            {out.length} with clients · <Money cents={outValue} currency={context.workspace.defaultCurrency} /> awaiting a decision
          </>
        }
        actions={
          can(context.role, "estimates.write") ? (
            <LinkButton href="/estimates/new" variant="primary">
              New estimate
            </LinkButton>
          ) : null
        }
      />
      <EstimatesView rows={rows} now={new Date()} />
    </div>
  );
}
