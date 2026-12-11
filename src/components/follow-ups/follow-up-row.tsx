"use client";

import { Check, Clock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Select } from "@/components/ui/select";
import { FOLLOW_UP_TYPE_LABELS, PRIORITY_LABELS } from "@/domain/labels";
import type { SnoozePreset } from "@/domain/schemas";
import { formatDate, formatDateTime, formatRelative } from "@/lib/dates";
import { useAction } from "@/lib/use-action";
import { completeFollowUpAction, snoozeFollowUpAction } from "@/server/actions/follow-ups";
import type { InboxItem } from "@/server/repositories/follow-ups";

const SNOOZES: readonly { preset: SnoozePreset; label: string; title: string }[] = [
  { preset: "1d", label: "+1d", title: "Snooze until tomorrow 09:00 UTC" },
  { preset: "3d", label: "+3d", title: "Snooze for three days" },
  { preset: "next_monday", label: "Mon", title: "Snooze until next Monday" },
];

const NEXT_STEPS: readonly { value: string; label: string }[] = [
  { value: "", label: "No next step" },
  { value: "1", label: "Tomorrow" },
  { value: "3", label: "In 3 days" },
  { value: "7", label: "In a week" },
  { value: "14", label: "In two weeks" },
];

function DueBadge({ dueAt, now }: { dueAt: Date; now: Date }) {
  // Derived from the timestamp on every render: an item becomes overdue the
  // moment its due time passes, with no job needed to flip a flag.
  const overdue = dueAt.getTime() < now.getTime();
  const sameDay = dueAt.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
  if (overdue) return <Badge tone="danger">Overdue {formatRelative(dueAt, now).replace(" ago", "")}</Badge>;
  if (sameDay) return <Badge tone="warning">Due {formatRelative(dueAt, now)}</Badge>;
  return <Badge tone="neutral" dot={false}>{formatDate(dueAt, now)}</Badge>;
}

export function FollowUpRow({
  item,
  now,
  showAssignee,
  canAct,
}: {
  item: InboxItem;
  now: Date;
  showAssignee: boolean;
  canAct: boolean;
}) {
  const [completing, setCompleting] = useState(false);
  const snooze = useAction(snoozeFollowUpAction, { successMessage: "Snoozed" });

  return (
    <li className="@container border-b border-hairline last:border-b-0">
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
      <div className="min-w-0 flex-1 basis-full @xl:basis-0">
        <p className="truncate text-dense font-medium text-fg">{item.title}</p>
        <p className="num mt-0.5 flex min-w-0 items-center gap-1.5 text-caption text-fg-3">
          <span className="shrink-0">{FOLLOW_UP_TYPE_LABELS[item.type]}</span>
          <span aria-hidden>·</span>
          <Link href={item.target.href} className="truncate text-fg-2 underline-offset-2 hover:text-fg hover:underline">
            {item.target.label}
          </Link>
          {showAssignee ? (
            <>
              <span aria-hidden>·</span>
              <span className="shrink-0">{item.assigneeName}</span>
            </>
          ) : null}
          {item.priority === 1 ? (
            <>
              <span aria-hidden>·</span>
              <span className="shrink-0 font-medium text-warning-fg">{PRIORITY_LABELS[1]} priority</span>
            </>
          ) : null}
        </p>
      </div>
      <span title={formatDateTime(item.effectiveDueAt)} className="shrink-0">
        <DueBadge dueAt={item.effectiveDueAt} now={now} />
      </span>
      {canAct ? (
        <div className="flex shrink-0 items-center gap-1">
          <div role="group" aria-label={`Snooze ${item.title}`} className="flex items-center gap-0.5">
            <Clock aria-hidden className="mr-0.5 size-3.5 text-fg-3" />
            {SNOOZES.map((option) => (
              <Button
                key={option.preset}
                size="sm"
                variant="ghost"
                title={option.title}
                aria-label={option.title}
                disabled={snooze.pending}
                onClick={() => snooze.run({ id: item.id, version: item.version, preset: option.preset })}
                className="num px-1.5"
              >
                {option.label}
              </Button>
            ))}
          </div>
          <Button size="sm" onClick={() => setCompleting(true)}>
            <Check aria-hidden className="size-3.5" />
            Done
          </Button>
        </div>
      ) : null}
      <CompleteFollowUpDialog item={item} open={completing} onClose={() => setCompleting(false)} />
      </div>
    </li>
  );
}

/** Logging the outcome and scheduling the next touch are one decision, so they are one form and one transaction. */
function CompleteFollowUpDialog({ item, open, onClose }: { item: InboxItem; open: boolean; onClose: () => void }) {
  const [outcome, setOutcome] = useState("");
  const [nextInDays, setNextInDays] = useState("3");
  const [nextTitle, setNextTitle] = useState("");
  const complete = useAction(completeFollowUpAction, {
    successMessage: (data) => (data.nextFollowUpId ? "Logged. Next step scheduled." : "Logged."),
    onSuccess: onClose,
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Log outcome"
      description={item.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            pending={complete.pending}
            onClick={() =>
              complete.run({
                id: item.id,
                version: item.version,
                outcomeSummary: outcome,
                nextInDays: nextInDays === "" ? null : Number(nextInDays),
                nextTitle,
              })
            }
          >
            Mark done
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="What happened" htmlFor={`outcome-${item.id}`} error={complete.fieldError("outcomeSummary")}>
          <Textarea
            id={`outcome-${item.id}`}
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
            placeholder="Spoke to Helena. Budget confirmed for phase 1."
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Next step" htmlFor={`next-${item.id}`}>
            <Select id={`next-${item.id}`} value={nextInDays} onValueChange={(value) => setNextInDays(value)}>
              {NEXT_STEPS.map((step) => (
                <option key={step.value} value={step.value}>
                  {step.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Next step title" htmlFor={`next-title-${item.id}`} hint="Leave blank to reuse this title.">
            <Input
              id={`next-title-${item.id}`}
              value={nextTitle}
              onChange={(event) => setNextTitle(event.target.value)}
              disabled={nextInDays === ""}
              maxLength={200}
            />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
