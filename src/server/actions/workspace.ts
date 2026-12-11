"use server";

import {
  addMemberInput,
  changeMemberRoleInput,
  createApiKeyInput,
  revokeApiKeyInput,
  createWorkspaceInput,
  removeMemberInput,
  revokeInvitationInput,
  searchInput,
  switchWorkspaceInput,
  updateWorkspaceInput,
} from "@/domain/schemas";
import { env } from "@/env";
import { WORKSPACE_ROLE_LABELS } from "@/domain/labels";
import { sendEmail } from "@/lib/email";
import { userAction, workspaceAction } from "@/server/action-kit";
import { createApiKey, revokeApiKey } from "@/server/repositories/api-keys";
import { addOrInviteMember, revokeInvitation } from "@/server/repositories/invitations";
import { searchWorkspace } from "@/server/repositories/search";
import {
  changeMemberRole,
  createWorkspace,
  removeMember,
  switchWorkspace,
  updateWorkspaceSettings,
} from "@/server/repositories/workspace";

export const createWorkspaceAction = userAction({
  name: "workspace.create",
  input: createWorkspaceInput,
  handler: (user, input) => createWorkspace(user, input.name),
});

export const switchWorkspaceAction = userAction({
  name: "workspace.switch",
  input: switchWorkspaceInput,
  handler: (user, input) => switchWorkspace(user, input.workspaceId),
});

export const updateWorkspaceAction = workspaceAction({
  name: "workspace.update",
  capability: "workspace.manage",
  input: updateWorkspaceInput,
  handler: updateWorkspaceSettings,
});

export type AddMemberResult =
  | { outcome: "added" }
  | { outcome: "invited"; email: string; inviteUrl: string; emailed: boolean; emailError: string | null };

export const addMemberAction = workspaceAction({
  name: "member.add",
  capability: "workspace.manage",
  input: addMemberInput,
  handler: async (context, input): Promise<AddMemberResult> => {
    const result = await addOrInviteMember(context, input);
    if (result.outcome === "added") return { outcome: "added" };

    const inviteUrl = `${env.BETTER_AUTH_URL}/sign-up?invite=${result.token}`;
    const email = await sendEmail({
      to: result.email,
      subject: `${context.userName} invited you to ${context.workspace.name}`,
      paragraphs: [
        `${context.userName} has invited you to join the ${context.workspace.name} workspace as ${WORKSPACE_ROLE_LABELS[input.role]}.`,
        "Create your account with the link below. It works once, only for this email address, and expires in 7 days.",
      ],
      action: { label: "Accept invitation", url: inviteUrl },
      idempotencyKey: `workspace-invite/${context.workspaceId}/${result.expiresAt.getTime()}/${result.email}`,
    });
    return {
      outcome: "invited",
      email: result.email,
      inviteUrl,
      emailed: email.delivered,
      emailError: email.delivered ? null : email.reason,
    };
  },
});

export const revokeInvitationAction = workspaceAction({
  name: "member.revoke_invitation",
  capability: "workspace.manage",
  input: revokeInvitationInput,
  handler: (context, input) => revokeInvitation(context, input.invitationId),
});

export const changeMemberRoleAction = workspaceAction({
  name: "member.change_role",
  capability: "workspace.manage",
  input: changeMemberRoleInput,
  handler: changeMemberRole,
});

export const removeMemberAction = workspaceAction({
  name: "member.remove",
  capability: "workspace.manage",
  input: removeMemberInput,
  handler: (context, input) => removeMember(context, input.memberId),
});

export const createApiKeyAction = workspaceAction({
  name: "api_key.create",
  capability: "workspace.manage",
  input: createApiKeyInput,
  handler: createApiKey,
});

export const revokeApiKeyAction = workspaceAction({
  name: "api_key.revoke",
  capability: "workspace.manage",
  input: revokeApiKeyInput,
  handler: (context, input) => revokeApiKey(context, input.id),
});

export const searchWorkspaceAction = workspaceAction({
  name: "workspace.search",
  capability: "records.read",
  input: searchInput,
  handler: (context, input) => searchWorkspace(context, input.query),
});
