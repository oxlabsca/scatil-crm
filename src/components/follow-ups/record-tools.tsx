"use client";

import { CalendarPlus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Select } from "@/components/ui/select";
import type { ActivityEntityType, FollowUpType } from "@/db/schema";
import { FOLLOW_UP_TYPE_LABELS } from "@/domain/labels";
import { addDays, atWorkdayStart } from "@/lib/dates";
import { entriesOf, isKey } from "@/lib/options";
import { useAction } from "@/lib/use-action";
import { addNoteAction, createFollowUpAction } from "@/server/actions/follow-ups";

/** The note box at the top of every inspector timeline. */
export function NoteComposer({ entityType, entityId }: { entityType: ActivityEntityType; entityId: string }) {
  const [body, setBody] = useState("");
  const add = useAction(addNoteAction, { onSuccess: () => setBody("") });

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (body.trim() !== "") void add.run({ entityType, entityId, body });
      }}
    >
      <label htmlFor={`note-${entityId}`} className="sr-only">
        Add a note
      </label>
      <Textarea
        id={`note-${entityId}`}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") event.currentTarget.form?.requestSubmit();
        }}
        placeholder="Add a note. ⌘Enter to save."
        className="min-h-16"
        maxLength={4000}
      />
      <div className="flex justify-end">
        <Button type="submit" size="sm" pending={add.pending} disabled={body.trim() === ""}>
          Add note
        </Button>
      </div>
    </form>
  );
}

const DUE_OPTIONS: readonly { days: number; label: string }[] = [
  { days: 0, label: "Today" },
  { days: 1, label: "Tomorrow" },
  { days: 3, label: "In 3 days" },
  { days: 7, label: "In a week" },
  { days: 14, label: "In two weeks" },
];

export function AddFollowUpButton({
  target,
  defaultTitle,
}: {
  target: { leadId?: string; dealId?: string; companyId?: string; estimateId?: string };
  defaultTitle: string;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaultTitle);
  const [type, setType] = useState<FollowUpType>("general_touchpoint");
  const [days, setDays] = useState("1");
  const [priority, setPriority] = useState("2");
  const [brief, setBrief] = useState("");
  const create = useAction(createFollowUpAction, { successMessage: "Follow-up scheduled", onSuccess: () => setOpen(false) });

  const submit = () => {
    const offset = Number(days);
    // "Today" means now, so it lands in Due today; other options start the working day.
    const dueAt = offset === 0 ? new Date() : atWorkdayStart(addDays(new Date(), offset));
    void create.run({
      leadId: target.leadId ?? null,
      dealId: target.dealId ?? null,
      companyId: target.companyId ?? null,
      estimateId: target.estimateId ?? null,
      type,
      priority: Number(priority),
      title,
      contextBrief: brief,
      dueAt: dueAt.toISOString(),
      assignedToUserId: null,
    });
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <CalendarPlus aria-hidden className="size-3.5" />
        Follow-up
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Schedule a follow-up"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" pending={create.pending} onClick={submit}>
              Schedule
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Title" htmlFor="follow-up-title" error={create.fieldError("title")}>
            <Input id="follow-up-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} autoFocus />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Type" htmlFor="follow-up-type">
              <Select id="follow-up-type" value={type} onValueChange={(value) => {
                  if (isKey(FOLLOW_UP_TYPE_LABELS, value)) setType(value);
                }}>
                {entriesOf(FOLLOW_UP_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Due" htmlFor="follow-up-due">
              <Select id="follow-up-due" value={days} onValueChange={(value) => setDays(value)}>
                {DUE_OPTIONS.map((option) => (
                  <option key={option.days} value={option.days}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Priority" htmlFor="follow-up-priority">
              <Select id="follow-up-priority" value={priority} onValueChange={(value) => setPriority(value)}>
                <option value="1">High</option>
                <option value="2">Normal</option>
                <option value="3">Low</option>
              </Select>
            </Field>
          </div>
          <Field label="Context" htmlFor="follow-up-brief" hint="What your future self needs to know.">
            <Textarea id="follow-up-brief" value={brief} onChange={(event) => setBrief(event.target.value)} maxLength={2000} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}
