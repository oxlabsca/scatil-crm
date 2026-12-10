import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Company360View } from "@/components/companies/company-360";
import { EditCompanyButton } from "@/components/companies/company-forms";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/panel";
import { can } from "@/domain/permissions";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { getCompany360 } from "@/server/repositories/companies";

export const metadata: Metadata = { title: "Company" };

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireWorkspaceAccess();
  const { id } = await params;
  // A malformed id is simply "not found"; it never reaches a uuid column.
  const data = /^[0-9a-f-]{36}$/i.test(id) ? await getCompany360(context, id) : null;
  if (!data) notFound();
  const canWrite = can(context.role, "companies.write");

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 p-6">
      <nav aria-label="Breadcrumb" className="text-caption text-fg-3">
        <Link href="/companies" className="underline-offset-2 hover:text-fg hover:underline">
          Companies
        </Link>
        <span aria-hidden> / </span>
        <span>{data.company.name}</span>
      </nav>
      <PageHeader
        title={data.company.name}
        subtitle={data.company.websiteUrl ?? data.company.domain ?? undefined}
        actions={
          <>
            {canWrite ? <EditCompanyButton company={data.company} /> : null}
            {can(context.role, "deals.write") ? (
              <LinkButton href={`/deals?create=true&company=${data.company.id}`} variant="primary">
                New deal
              </LinkButton>
            ) : null}
          </>
        }
      />
      <div className="rounded-lg border border-hairline bg-surface p-5">
        <Company360View
          data={data}
          now={new Date()}
          currency={context.workspace.defaultCurrency}
          canWrite={canWrite}
          canNote={can(context.role, "activity.write")}
          canFollowUp={can(context.role, "followups.write")}
        />
      </div>
    </div>
  );
}
