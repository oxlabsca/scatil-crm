"use client";

import { Check, Copy } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { MicroLabel } from "@/components/ui/panel";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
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
  revokeInvitationAction,
  updateWorkspaceAction,
  type AddMemberResult,
} from "@/server/actions/workspace";
import type { PendingInvitation } from "@/server/repositories/invitations";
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

export function MembersPanel({
  members,
  invitations,
  currentUserId,
  canManage,
  signUpDisabled,
}: {
  members: readonly MemberRow[];
  invitations: readonly PendingInvitation[];
  currentUserId: string;
  canManage: boolean;
  signUpDisabled: boolean;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkspaceRole>("sales_lead");
  const [invited, setInvited] = useState<Extract<AddMemberResult, { outcome: "invited" }> | null>(null);
  const [copied, setCopied] = useState(false);
  const { notify } = useToast();
  const add = useAction(addMemberAction, {
    toastErrors: false,
    onSuccess: (result) => {
      setEmail("");
      if (result.outcome === "invited") {
        setCopied(false);
        setInvited(result);
      } else {
        notify("Member added", "success");
      }
    },
  });
  const change = useAction(changeMemberRoleAction, { successMessage: "Role updated" });
  const remove = useAction(removeMemberAction, { successMessage: "Member removed. Their open follow-ups are now yours." });
  const revoke = useAction(revokeInvitationAction, { successMessage: "Invitation revoked" });

  return (
    <div className="flex flex-col gap-5">
      <ul className="divide-y divide-hairline rounded-md border border-hairline">
        {members.map((member) => (
          <li key={member.memberId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={member.name} size="md" />
              <div className="min-w-0">
                <p className="truncate text-dense font-medium text-fg">
                  {member.name}
                  {member.userId === currentUserId ? <span className="ml-2 text-caption font-normal text-fg-3">You</span> : null}
                </p>
                <p className="num truncate text-caption text-fg-3">
                  {member.email} · joined {formatDateLong(member.joinedAt)}
                </p>
              </div>
            </div>
            {canManage ? (
              <div className="flex items-center gap-2">
                <div className="w-48">
                  <Select
                    value={member.role}
                    aria-label={`Role for ${member.name}`}
                    searchPlaceholder="Search roles"
                    onValueChange={(value) => {
                      if (isKey(WORKSPACE_ROLE_LABELS, value)) void change.run({ memberId: member.memberId, role: value });
                    }}
                  >
                    {entriesOf(WORKSPACE_ROLE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  variant="ghost"
                  className="w-20"
                  disabled={remove.pending || member.userId === currentUserId}
                  title={member.userId === currentUserId ? "You cannot remove yourself" : undefined}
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

      {invitations.length > 0 ? (
        <div className="flex flex-col gap-2">
          <MicroLabel>Pending invitations · {invitations.length}</MicroLabel>
          <ul className="divide-y divide-hairline rounded-md border border-hairline">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-dense font-medium text-fg">{invitation.email}</p>
                  <p className="num truncate text-caption text-fg-3">
                    {WORKSPACE_ROLE_LABELS[invitation.role]} · invited by {invitation.invitedByName} · expires {formatDateLong(invitation.expiresAt)}
                  </p>
                </div>
                {canManage ? (
                  <Button variant="ghost" className="w-20" disabled={revoke.pending} onClick={() => revoke.run({ invitationId: invitation.id })}>
                    Revoke
                  </Button>
                ) : (
                  <Badge tone="info">Invited</Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canManage ? (
        <form
          className="flex flex-col gap-2 border-t border-hairline pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void add.run({ email, role });
          }}
        >
          {/* One grid row for the three controls, so their boxes share a top and
              bottom edge; the hint and any error sit below the row, not inside it. */}
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
            <Field label="Invite or add by email" htmlFor="member-email" error={add.fieldError("email")}>
              <Input id="member-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" required />
            </Field>
            <Field label="Role" htmlFor="member-role">
              <Select
                id="member-role"
                value={role}
                searchPlaceholder="Search roles"
                onValueChange={(value) => {
                  if (isKey(WORKSPACE_ROLE_LABELS, value)) setRole(value);
                }}
              >
                {entriesOf(WORKSPACE_ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="primary" pending={add.pending} className={add.fieldError("email") ? "sm:mb-5.5" : undefined}>
              Send invitation
            </Button>
          </div>
          <p className="text-caption text-fg-3">
            Someone who already has an account is added straight away. Anyone else is emailed a single-use link to create one.
            {signUpDisabled ? " Public sign-up is off, so an invitation is the only way in." : null}
          </p>
          <FormError message={add.error && Object.keys(add.error.fieldErrors).length === 0 ? add.error.message : null} />
        </form>
      ) : null}

      <Dialog
        open={invited !== null}
        onClose={() => setInvited(null)}
        title="Invitation created"
        description={invited ? `For ${invited.email}. The link works once and expires in 7 days.` : undefined}
        footer={
          <Button variant="primary" onClick={() => setInvited(null)}>
            Done
          </Button>
        }
      >
        {invited ? (
          <div className="flex flex-col gap-4">
            <p
              className={`rounded-sm border px-3 py-2 text-dense ${
                invited.emailed ? "border-success-border bg-success-bg text-success-fg" : "border-warning-border bg-warning-bg text-warning-fg"
              }`}
            >
              {invited.emailed
                ? "The invitation email was handed to the mail provider."
                : `The email could not be sent (${invited.emailError ?? "unknown reason"}). Share the link below yourself.`}
            </p>
            <Field label="Invitation link" htmlFor="invite-link" hint="Copy it now. Only a hash is stored, so it cannot be shown again; inviting the same address again replaces it.">
              <div className="flex gap-2">
                <Input id="invite-link" value={invited.inviteUrl} readOnly onFocus={(event) => event.currentTarget.select()} className="font-mono text-caption" />
                <Button
                  onClick={async () => {
                    await navigator.clipboard.writeText(invited.inviteUrl);
                    setCopied(true);
                  }}
                >
                  {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </Field>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
