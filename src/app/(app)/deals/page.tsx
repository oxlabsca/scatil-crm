import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import { DealInspector } from "@/components/deals/deal-inspector";
import { DealsView } from "@/components/deals/deals-view";
import { Money } from "@/components/status";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/panel";
import { can } from "@/domain/permissions";
import { rollupPipeline } from "@/domain/pipeline-math";
import { loadDealsParams } from "@/lib/search-params";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { listCompanyOptions } from "@/server/repositories/companies";
import { getDeal360, listDeals } from "@/server/repositories/deals";

export const metadata: Metadata = { title: "Deals" };

export default async function DealsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const context = await requireWorkspaceAccess();
  const params = await loadDealsParams(searchParams);
  const now = new Date();
  const canWrite = can(context.role, "deals.write");
  const currency = context.workspace.defaultCurrency;

  const [deals, inspected, companies] = await Promise.all([
    listDeals(context, { query: params.q, serviceModels: params.service, mine: params.mine, includeClosed: params.closed }),
    params.inspect ? getDeal360(context, params.inspect) : null,
    canWrite ? listCompanyOptions(context) : [],
  ]);
  const pipeline = rollupPipeline(deals, context.workspace.staleDealThresholdDays, now);

  return (
    <div className="flex flex-col gap-4 p-6">
      <PageHeader
        title="Deals"
        subtitle={
          <>
            {pipeline.dealCount} open · <Money cents={pipeline.weightedCents} currency={currency} /> weighted of{" "}
            <Money cents={pipeline.unweightedCents} currency={currency} /> · {pipeline.staleCount} stale
          </>
        }
        actions={
          canWrite ? (
            <LinkButton href="/deals?create=true" variant="primary" scroll={false}>
              New deal
            </LinkButton>
          ) : null
        }
      />
      <DealsView
        deals={deals}
        companies={companies}
        staleThresholdDays={context.workspace.staleDealThresholdDays}
        now={now}
        currency={currency}
        canWrite={canWrite}
      />
      {inspected ? (
        <DealInspector
          key={`${inspected.deal.id}-${inspected.deal.version}`}
          data={inspected}
          staleThresholdDays={context.workspace.staleDealThresholdDays}
          now={now}
          currency={currency}
          permissions={{
            write: canWrite,
            note: can(context.role, "activity.write"),
            followUp: can(context.role, "followups.write"),
            estimate: can(context.role, "estimates.write"),
          }}
        />
      ) : null}
    </div>
  );
}
