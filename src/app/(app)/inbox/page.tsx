import type { Metadata } from "next";
import Link from "next/link";
import type { SearchParams } from "nuqs/server";

import { ScopeToggle } from "@/components/dashboard/dashboard-client";
import { FollowUpRow } from "@/components/follow-ups/follow-up-row";
import { EstimateStatusBadge, Money } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Panel } from "@/components/ui/panel";
import { can } from "@/domain/permissions";
import { daysBetween, formatRelative } from "@/lib/dates";
import { loadScopeParams } from "@/lib/search-params";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { getInbox, type InboxItem } from "@/server/repositories/follow-ups";

export const metadata: Metadata = { title: "Inbox" };

function Queue({
  title,
  empty,
  items,
  now,
  showAssignee,
  canAct,
}: {
  title: string;
  empty: string;
  items: readonly InboxItem[];
  now: Date;
  showAssignee: boolean;
  canAct: boolean;
}) {
  return (
    <Panel title={`${title} · ${items.length}`} bodyClassName="p-0">
      {items.length === 0 ? (
        <p className="px-4 py-4 text-dense text-fg-3">{empty}</p>
      ) : (
        <ul>
          {items.map((item) => (
            // Keyed by version: after a snooze the row remounts with fresh state.
            <FollowUpRow key={`${item.id}-${item.version}`} item={item} now={now} showAssignee={showAssignee} canAct={canAct} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default async function InboxPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const context = await requireWorkspaceAccess();
  const { scope } = await loadScopeParams(searchParams);
  const now = new Date();
  // Buckets are assigned from timestamps at this moment, on every request.
  // Nothing here depends on the daily cron having run.
  const inbox = await getInbox(context, scope, now);
  const canAct = can(context.role, "followups.write");
  const team = scope === "team";
  const open = inbox.overdue.length + inbox.dueToday.length;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-6">
      <PageHeader
        title="Inbox"
        subtitle={
          open === 0
            ? `All clear. ${inbox.upcoming.length} upcoming.`
            : `${inbox.overdue.length} overdue · ${inbox.dueToday.length} due today · ${inbox.upcoming.length} upcoming`
        }
        actions={<ScopeToggle />}
      />

      <Queue title="Overdue" empty="Nothing is overdue." items={inbox.overdue} now={now} showAssignee={team} canAct={canAct} />
      <Queue title="Due today" empty="Nothing else is due today." items={inbox.dueToday} now={now} showAssignee={team} canAct={canAct} />
      <Queue title="Upcoming" empty="No follow-ups are scheduled." items={inbox.upcoming} now={now} showAssignee={team} canAct={canAct} />

      <Panel title={`Awaiting client · ${inbox.awaitingClient.length}`} bodyClassName="p-0">
        {inbox.awaitingClient.length === 0 ? (
          <p className="px-4 py-4 text-dense text-fg-3">No proposals are waiting on a client.</p>
        ) : (
          <ul>
            {inbox.awaitingClient.map((estimate) => {
              const daysLeft = estimate.validUntil ? daysBetween(now, new Date(`${estimate.validUntil}T23:59:59Z`)) : null;
              const expired = estimate.validUntil !== null && estimate.validUntil < now.toISOString().slice(0, 10);
              return (
                <li key={estimate.id} className="border-b border-hairline last:border-b-0">
                  <Link href={`/estimates/${estimate.id}`} className="transition-ui flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-hover">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-dense font-medium text-fg">{estimate.title}</span>
                      <span className="num block truncate text-caption text-fg-3">
                        {estimate.estimateNumber} v{estimate.versionNumber} · {estimate.companyName} · sent{" "}
                        {estimate.sentAt ? formatRelative(estimate.sentAt, now) : "–"} ·{" "}
                        {estimate.viewCount === 0 ? "not opened yet" : `opened ${estimate.viewCount}×`}
                      </span>
                    </span>
                    <span className="shrink-0 text-dense">
                      <Money cents={estimate.totalContractValueCents} currency={estimate.currency} />
                    </span>
                    <EstimateStatusBadge status={expired ? "expired" : estimate.status} />
                    {expired || daysLeft === null ? null : (
                      <Badge tone={daysLeft <= 3 ? "warning" : "neutral"} dot={false}>
                        {daysLeft === 0 ? "Expires today" : `${daysLeft}d left`}
                      </Badge>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
