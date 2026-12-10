import { describeActivity } from "@/domain/activity-text";
import { ACTIVITY_EVENT_LABELS } from "@/domain/labels";
import { formatDateTime, formatRelative } from "@/lib/dates";
import type { TimelineItem } from "@/server/repositories/activities";

/**
 * The unified activity feed. One list regardless of what the events are
 * about; the caller decides the scope (a company, a deal, a single record).
 */
export function Timeline({ items, currency = "USD", now }: { items: readonly TimelineItem[]; currency?: string; now: Date }) {
  if (items.length === 0) {
    return <p className="text-dense text-fg-3">No activity recorded yet.</p>;
  }
  return (
    <ol className="relative flex flex-col">
      {items.map((item) => {
        const detail = describeActivity(item.metadata, currency);
        return (
          <li key={item.id} className="group relative flex gap-3 pb-4 last:pb-0">
            {/* The rail: a hairline joining consecutive events. */}
            <span aria-hidden className="absolute top-3 bottom-0 left-[3px] w-px bg-hairline group-last:hidden" />
            <span
              aria-hidden
              className={`relative mt-[7px] size-[7px] shrink-0 rounded-full border ${
                item.actorType === "client_share"
                  ? "border-info-fg bg-info-fg"
                  : item.actorType === "system"
                    ? "border-strong bg-surface"
                    : "border-fg-3 bg-fg-3"
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-dense text-fg">
                <span className="font-medium">{ACTIVITY_EVENT_LABELS[item.eventType]}</span>
                <span className="text-fg-3"> by {item.actorLabel}</span>
              </p>
              {detail ? <p className="mt-0.5 text-dense break-words whitespace-pre-line text-fg-2">{detail}</p> : null}
              <time
                dateTime={item.createdAt.toISOString()}
                title={formatDateTime(item.createdAt)}
                className="num mt-0.5 block text-caption text-fg-3"
              >
                {formatRelative(item.createdAt, now)}
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
