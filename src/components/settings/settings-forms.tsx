"use client";

import { useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input, Select } from "@/components/ui/form";
import type { WorkspaceRole } from "@/db/schema";
import { WORKSPACE_ROLE_LABELS } from "@/domain/labels";
import { bpsToInputValue, parsePercentToBps } from "@/domain/money";
import { formatDateLong } from "@/lib/dates";
import { entriesOf, isKey } from "@/lib/options";
import type { WorkspaceSettings } from "@/lib/tenant-guard";
import { useAction } from "@/lib/use-action";
import {
  addMemberAction,
  changeMemberRoleAction,
  removeMemberAction,
  updateWorkspaceAction,
} from "@/server/actions/workspace";
import type { MemberRow } from "@/server/repositories/workspace";

export function WorkspaceSettingsForm({ workspace, canManage }: { workspace: WorkspaceSettings; canManage: boolean }) {
  const [taxError, setTaxError] = useState<string | undefined>();
  const update = useAction(updateWorkspaceAction, { toastErrors: false, successMessage: "Workspace settings saved" });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const defaultTaxBps = parsePercentToBps(text("tax") || "0");
    if (defaultTaxBps === null) {
      setTaxError("Enter a percentage from 0 to 100");
      return;
    }
    setTaxError(undefined);
    void update.run({
      name: text("name"),
      defaultCurrency: text("currency"),
      defaultTaxBps,
      slaResponseHours: Number(text("sla")),
      staleDealThresholdDays: Number(text("stale")),
    });
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <fieldset disabled={!canManage} className="grid gap-4 sm:grid-cols-2">
        <Field label="Workspace name" htmlFor="ws-name" error={update.fieldError("name")} className="sm:col-span-2">
          <Input id="ws-name" name="name" defaultValue={workspace.name} required maxLength={80} />
        </Field>
        <Field label="Default currency" htmlFor="ws-currency" error={update.fieldError("defaultCurrency")} hint="ISO 4217 code. Applies to new estimates only.">
          <Input id="ws-currency" name="currency" defaultValue={workspace.defaultCurrency} maxLength={3} className="num uppercase" />
        </Field>
        <Field label="Default tax %" htmlFor="ws-tax" error={taxError} hint="Prefilled on new estimates.">
          <Input id="ws-tax" name="tax" inputMode="decimal" defaultValue={bpsToInputValue(workspace.defaultTaxBps)} className="num" />
        </Field>
        <Field label="First-response SLA (hours)" htmlFor="ws-sla" error={update.fieldError("slaResponseHours")} hint="A lead not contacted within this window is flagged as breached.">
          <Input id="ws-sla" name="sla" type="number" min={1} max={720} defaultValue={workspace.slaResponseHours} className="num" />
        </Field>
        <Field label="Stale deal threshold (days)" htmlFor="ws-stale" error={update.fieldError("staleDealThresholdDays")} hint="Open deals idle longer than this are flagged and discounted in the risk-adjusted forecast.">
          <Input id="ws-stale" name="stale" type="number" min={1} max={365} defaultValue={workspace.staleDealThresholdDays} className="num" />
        </Field>
      </fieldset>
      <FormError message={update.error && Object.keys(update.error.fieldErrors).length === 0 ? update.error.message : null} />
      {canManage ? (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" pending={update.pending}>
            Save settings
          </Button>
        </div>
      ) : (
        <p className="text-caption text-fg-3">Only an owner can change workspace settings.</p>
      )}
    </form>
  );
}

export function MembersPanel({ members, currentUserId, canManage }: { members: readonly MemberRow[]; currentUserId: string; canManage: boolean }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkspaceRole>("sales_lead");
  const add = useAction(addMemberAction, { toastErrors: false, successMessage: "Member added", onSuccess: () => setEmail("") });
  const change = useAction(changeMemberRoleAction, { successMessage: "Role updated" });
  const remove = useAction(removeMemberAction, { successMessage: "Member removed. Their open follow-ups are now yours." });

  return (
    <div className="flex flex-col gap-4">
      <ul className="divide-y divide-hairline rounded-md border border-hairline">
        {members.map((member) => (
          <li key={member.memberId} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-dense font-medium text-fg">
                {member.name}
                {member.userId === currentUserId ? <span className="ml-2 text-caption font-normal text-fg-3">You</span> : null}
              </p>
              <p className="num truncate text-caption text-fg-3">
                {member.email} · joined {formatDateLong(member.joinedAt)}
              </p>
            </div>
            {canManage ? (
              <div className="flex items-center gap-2">
                <label>
                  <span className="sr-only">Role for {member.name}</span>
                  <Select
                    value={member.role}
                    disabled={change.pending}
                    onChange={(event) => {
                      if (isKey(WORKSPACE_ROLE_LABELS, event.target.value)) void change.run({ memberId: member.memberId, role: event.target.value });
                    }}
                    className="h-7 w-44 text-caption"
                  >
                    {entriesOf(WORKSPACE_ROLE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={remove.pending || member.userId === currentUserId}
                  onClick={() => remove.run({ memberId: member.memberId })}
                >
                  Remove
                </Button>
              </div>
            ) : (
              <Badge tone="neutral" dot={false}>
                {WORKSPACE_ROLE_LABELS[member.role]}
              </Badge>
            )}
          </li>
        ))}
      </ul>

      {canManage ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void add.run({ email, role });
          }}
        >
          <Field label="Add a member by email" htmlFor="member-email" error={add.fieldError("email")} hint="They need an account first: ask them to sign up, then add them here." className="min-w-64 flex-1">
            <Input id="member-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>
          <Field label="Role" htmlFor="member-role" className="w-48">
            <Select
              id="member-role"
              value={role}
              onChange={(event) => {
                if (isKey(WORKSPACE_ROLE_LABELS, event.target.value)) setRole(event.target.value);
              }}
            >
              {entriesOf(WORKSPACE_ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" variant="primary" pending={add.pending} className="mb-5">
            Add member
          </Button>
          <div className="w-full">
            <FormError message={add.error && Object.keys(add.error.fieldErrors).length === 0 ? add.error.message : null} />
          </div>
        </form>
      ) : null}
    </div>
  );
}
