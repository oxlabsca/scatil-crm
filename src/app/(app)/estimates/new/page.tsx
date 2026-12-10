import type { Metadata } from "next";
import Link from "next/link";

import { EstimateComposer } from "@/components/estimates/composer";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/panel";
import { MARGIN_FLOOR_BPS } from "@/domain/money";
import { can } from "@/domain/permissions";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { listDealOptions } from "@/server/repositories/deals";

export const metadata: Metadata = { title: "New estimate" };

const DEFAULT_ASSUMPTIONS = [
  "- Client provides a product owner with decision authority.",
  "- Third-party licences and cloud consumption are billed at cost and are not included.",
  "- Two rounds of revisions per milestone are included.",
].join("\n");

export default async function NewEstimatePage({ searchParams }: { searchParams: Promise<{ deal?: string | string[] }> }) {
  const context = await requireWorkspaceAccess(["owner", "sales_lead", "architect"]);
  const { deal } = await searchParams;
  const requested = typeof deal === "string" ? deal : null;
  const deals = await listDealOptions(context);

  return (
    <div className="flex flex-col gap-5 p-6">
      <nav aria-label="Breadcrumb" className="text-caption text-fg-3">
        <Link href="/estimates" className="underline-offset-2 hover:text-fg hover:underline">
          Estimates
        </Link>
        <span aria-hidden> / </span>
        <span>New</span>
      </nav>
      <PageHeader title="New estimate" subtitle="Saved as a draft. Nothing reaches the client until it is approved and sent." />
      {deals.length === 0 ? (
        <EmptyState
          title="There are no open deals to estimate"
          description="An estimate always belongs to a deal. Convert a lead or create a deal first."
          action={
            <LinkButton href="/deals?create=true" variant="primary">
              New deal
            </LinkButton>
          }
        />
      ) : (
        <EstimateComposer
          mode={{ kind: "create" }}
          deals={deals}
          defaultDealId={deals.some((option) => option.id === requested) ? requested : null}
          currency={context.workspace.defaultCurrency}
          canViewCost={can(context.role, "estimates.viewCost")}
          marginFloorBps={MARGIN_FLOOR_BPS}
          initial={{
            title: "",
            executiveSummary: "",
            assumptionsAndExclusions: DEFAULT_ASSUMPTIONS,
            pricingModel: "fixed_milestone",
            discountBps: 0,
            taxBps: context.workspace.defaultTaxBps,
            contractMonths: 0,
            validUntil: "",
            lines: [],
          }}
        />
      )}
    </div>
  );
}
