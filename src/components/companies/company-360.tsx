import Link from "next/link";

import { AddFollowUpButton, NoteComposer } from "@/components/follow-ups/record-tools";
import { FollowUpRow } from "@/components/follow-ups/follow-up-row";
import { DealStageBadge, DealValue, EstimateStatusBadge, Money } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { Badge, Tag } from "@/components/ui/badge";
import { Facts, MicroLabel } from "@/components/ui/panel";
import { SERVICE_MODEL_LABELS, STAKEHOLDER_ROLE_LABELS } from "@/domain/labels";
import { firstYearValueCents } from "@/domain/pipeline-math";
import { effectiveEstimateStatus, isClosedStage } from "@/domain/state-machines";
import { formatDate, toIsoDate } from "@/lib/dates";
import type { Company360 } from "@/server/repositories/companies";

import { AddContactButton, EMPLOYEE_BAND_LABELS, REVENUE_BAND_LABELS } from "./company-forms";

/**
 * The 360 view of an account: who we know, what is open, what was proposed,
 * what is owed, and everything that has happened, in one scroll. Rendered both
 * inside the slide-over inspector and on the full company page.
 */
export function Company360View({
  data,
  now,
  currency,
  canWrite,
  canNote,
  canFollowUp,
}: {
  data: Company360;
  now: Date;
  currency: string;
  canWrite: boolean;
  canNote: boolean;
  canFollowUp: boolean;
}) {
  const { company } = data;
  const today = toIsoDate(now);
  const openDeals = data.deals.filter((deal) => !isClosedStage(deal.stage));
  const openPipeline = openDeals.reduce((total, deal) => total + firstYearValueCents(deal), 0);
  const won = data.deals
    .filter((deal) => deal.stage === "closed_won")
    .reduce((total, deal) => total + deal.oneTimeValueCents + deal.monthlyRetainerCents * deal.retainerMonths, 0);

  return (
    <div className="flex flex-col gap-6">
      <Facts
        items={[
          { label: "Open pipeline", value: <Money cents={openPipeline} currency={currency} /> },
          { label: "Won to date", value: <Money cents={won} currency={currency} /> },
          { label: "Domain", value: company.domain ?? "–" },
          { label: "Industry", value: company.industry ?? "–" },
          { label: "Employees", value: company.employeeBand ? EMPLOYEE_BAND_LABELS[company.employeeBand] : "–" },
          { label: "Annual revenue", value: company.annualRevenueBand ? REVENUE_BAND_LABELS[company.annualRevenueBand] : "–" },
          { label: "Account owner", value: data.ownerName ?? "Unowned" },
          { label: "Billing email", value: company.billingEmail ?? "–" },
        ]}
      />

      {company.techStackTags.length > 0 ? (
        <div>
          <MicroLabel>Tech stack</MicroLabel>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {company.techStackTags.map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </div>
        </div>
      ) : null}
      {company.notes ? (
        <div>
          <MicroLabel>Notes</MicroLabel>
          <p className="mt-1 text-dense whitespace-pre-line text-fg">{company.notes}</p>
        </div>
      ) : null}

      <section aria-labelledby="stakeholders-heading">
        <div className="mb-2 flex items-center justify-between">
          <MicroLabel>
            <span id="stakeholders-heading">Stakeholders · {data.contacts.length}</span>
          </MicroLabel>
          {canWrite ? <AddContactButton companyId={company.id} /> : null}
        </div>
        {data.contacts.length === 0 ? (
          <p className="text-dense text-fg-3">No contacts yet. A deal needs at least a champion and a budget holder.</p>
        ) : (
          <ul className="divide-y divide-hairline rounded-md border border-hairline">
            {data.contacts.map((contact) => (
              <li key={contact.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-dense font-medium text-fg">
                    {[contact.firstName, contact.lastName].filter(Boolean).join(" ")}
                    {contact.isPrimary ? <span className="ml-2 text-caption font-normal text-fg-3">Primary</span> : null}
                  </p>
                  <p className="truncate text-caption text-fg-3">{[contact.jobTitle, contact.email].filter(Boolean).join(" · ")}</p>
                </div>
                {contact.stakeholderRole ? (
                  <Badge tone="neutral" dot={false}>
                    {STAKEHOLDER_ROLE_LABELS[contact.stakeholderRole]}
                  </Badge>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="deals-heading">
        <MicroLabel className="mb-2">
          <span id="deals-heading">Deals · {data.deals.length}</span>
        </MicroLabel>
        {data.deals.length === 0 ? (
          <p className="text-dense text-fg-3">No deals with this company yet.</p>
        ) : (
          <ul className="divide-y divide-hairline rounded-md border border-hairline">
            {data.deals.map((deal) => (
              <li key={deal.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <Link href={`/deals?inspect=${deal.id}`} className="block truncate text-dense font-medium text-fg underline-offset-2 hover:underline">
                    {deal.title}
                  </Link>
                  <p className="truncate text-caption text-fg-3">
                    {SERVICE_MODEL_LABELS[deal.serviceModel]} · <DealValue {...deal} currency={currency} />
                  </p>
                </div>
                <DealStageBadge stage={deal.stage} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="estimates-heading">
        <MicroLabel className="mb-2">
          <span id="estimates-heading">Estimates · {data.estimates.length}</span>
        </MicroLabel>
        {data.estimates.length === 0 ? (
          <p className="text-dense text-fg-3">Nothing has been proposed yet.</p>
        ) : (
          <ul className="divide-y divide-hairline rounded-md border border-hairline">
            {data.estimates.map((estimate) => (
              <li key={estimate.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <Link href={`/estimates/${estimate.id}`} className="block truncate text-dense font-medium text-fg underline-offset-2 hover:underline">
                    {estimate.title}
                  </Link>
                  <p className="num truncate text-caption text-fg-3">
                    {estimate.estimateNumber} v{estimate.versionNumber} · <Money cents={estimate.totalContractValueCents} currency={estimate.currency} />
                    {estimate.validUntil ? ` · valid until ${formatDate(estimate.validUntil, now)}` : ""}
                  </p>
                </div>
                <EstimateStatusBadge status={effectiveEstimateStatus(estimate.status, estimate.validUntil, today)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="followups-heading">
        <div className="mb-2 flex items-center justify-between">
          <MicroLabel>
            <span id="followups-heading">Open follow-ups · {data.followUps.length}</span>
          </MicroLabel>
          {canFollowUp ? <AddFollowUpButton target={{ companyId: company.id }} defaultTitle={`Follow up with ${company.name}`} /> : null}
        </div>
        {data.followUps.length === 0 ? (
          <p className="text-dense text-fg-3">No next step is scheduled.</p>
        ) : (
          <ul className="rounded-md border border-hairline">
            {data.followUps.map((item) => (
              <FollowUpRow key={`${item.id}-${item.version}`} item={item} now={now} showAssignee canAct={canFollowUp} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="timeline-heading" className="border-t border-hairline pt-4">
        <MicroLabel className="mb-3">
          <span id="timeline-heading">Timeline</span>
        </MicroLabel>
        {canNote ? (
          <div className="mb-4">
            <NoteComposer entityType="company" entityId={company.id} />
          </div>
        ) : null}
        <Timeline items={data.timeline} currency={currency} now={now} />
      </section>
    </div>
  );
}
