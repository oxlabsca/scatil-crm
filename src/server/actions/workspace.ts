"use server";

import {
  addMemberInput,
  changeMemberRoleInput,
  createWorkspaceInput,
  removeMemberInput,
  searchInput,
  switchWorkspaceInput,
  updateWorkspaceInput,
} from "@/domain/schemas";
import { userAction, workspaceAction } from "@/server/action-kit";
import { searchWorkspace } from "@/server/repositories/search";
import {
  addMemberByEmail,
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

export const addMemberAction = workspaceAction({
  name: "member.add",
  capability: "workspace.manage",
  input: addMemberInput,
  handler: addMemberByEmail,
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

export const searchWorkspaceAction = workspaceAction({
  name: "workspace.search",
  capability: "records.read",
  input: searchInput,
  handler: (context, input) => searchWorkspace(context, input.query),
});
