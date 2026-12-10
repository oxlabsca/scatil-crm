import "server-only";

import { and, asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { db } from "@/db";
import { members, organizations, sessions, type WorkspaceRole } from "@/db/schema";
import { can, type Capability } from "@/domain/permissions";
import { err, ok, type Result } from "@/domain/result";
import { auth } from "@/lib/auth";

export interface WorkspaceSettings {
  id: string;
  name: string;
  slug: string;
  defaultCurrency: string;
  defaultTaxBps: number;
  slaResponseHours: number;
  staleDealThresholdDays: number;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  sessionId: string;
}

export interface WorkspaceContext {
  workspaceId: string;
  userId: string;
  userName: string;
  userEmail: string;
  sessionId: string;
  role: WorkspaceRole;
  workspace: WorkspaceSettings;
}

type Resolution =
  | { kind: "anonymous" }
  | { kind: "no_workspace"; user: SessionUser }
  | { kind: "ready"; context: WorkspaceContext };

const workspaceColumns = {
  id: organizations.id,
  name: organizations.name,
  slug: organizations.slug,
  defaultCurrency: organizations.defaultCurrency,
  defaultTaxBps: organizations.defaultTaxBps,
  slaResponseHours: organizations.slaResponseHours,
  staleDealThresholdDays: organizations.staleDealThresholdDays,
};

/**
 * Resolves who is calling and which workspace they are acting in.
 *
 * The workspace id comes from the session row and is confirmed against
 * `members` on every request. It is never read from a URL, form field or
 * header, so a caller cannot name a tenant they do not belong to.
 *
 * Wrapped in React `cache`: a page, its layout and its nested components share
 * one resolution per request instead of repeating the lookups.
 */
const resolve = cache(async (): Promise<Resolution> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return { kind: "anonymous" };

  const user: SessionUser = {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    sessionId: session.session.id,
  };
  const activeId = session.session.activeOrganizationId ?? null;

  const memberships = await db
    .select({ role: members.role, workspace: workspaceColumns })
    .from(members)
    .innerJoin(organizations, eq(organizations.id, members.organizationId))
    .where(eq(members.userId, user.id))
    .orderBy(asc(members.createdAt));

  const membership =
    memberships.find((candidate) => candidate.workspace.id === activeId) ?? memberships[0];
  if (!membership) return { kind: "no_workspace", user };

  // Bootstrap: a first sign-in, or a session whose active workspace was
  // deleted or left, adopts the member's oldest workspace. Persisting it means
  // the next request resolves on the fast path.
  if (membership.workspace.id !== activeId) {
    await db
      .update(sessions)
      .set({ activeOrganizationId: membership.workspace.id })
      .where(and(eq(sessions.id, user.sessionId), eq(sessions.userId, user.id)));
  }

  return {
    kind: "ready",
    context: {
      workspaceId: membership.workspace.id,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      sessionId: user.sessionId,
      role: membership.role,
      workspace: membership.workspace,
    },
  };
});

/**
 * Page and layout guard. Redirects anonymous visitors to sign-in and members
 * without a workspace to onboarding; redirects to the dashboard when the
 * caller's role is not in `allowedRoles`.
 */
export async function requireWorkspaceAccess(
  allowedRoles?: readonly WorkspaceRole[],
): Promise<WorkspaceContext> {
  const resolution = await resolve();
  if (resolution.kind === "anonymous") redirect("/sign-in");
  if (resolution.kind === "no_workspace") redirect("/onboarding");
  if (allowedRoles && !allowedRoles.includes(resolution.context.role)) redirect("/dashboard");
  return resolution.context;
}

/**
 * Server Action and Route Handler guard. Returns a typed Result so the caller
 * can answer with a structured error instead of a redirect.
 */
export async function authorizeWorkspace(capability: Capability): Promise<Result<WorkspaceContext>> {
  const resolution = await resolve();
  if (resolution.kind === "anonymous") return err("UNAUTHORIZED", "Sign in to continue.");
  if (resolution.kind === "no_workspace") {
    return err("UNAUTHORIZED", "Create or join a workspace to continue.");
  }
  if (!can(resolution.context.role, capability)) {
    return err("FORBIDDEN_ROLE", "Your role does not allow this action.");
  }
  return ok(resolution.context);
}

/** For auth and onboarding pages, which must work before a workspace exists. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const resolution = await resolve();
  if (resolution.kind === "anonymous") return null;
  if (resolution.kind === "no_workspace") return resolution.user;
  const { context } = resolution;
  return {
    id: context.userId,
    name: context.userName,
    email: context.userEmail,
    sessionId: context.sessionId,
  };
}

/** True when the request carries a session that belongs to `workspaceId`. */
export async function isMemberOfWorkspace(workspaceId: string): Promise<boolean> {
  const resolution = await resolve();
  if (resolution.kind === "anonymous") return false;
  const rows = await db
    .select({ id: members.id })
    .from(members)
    .where(
      and(
        eq(members.organizationId, workspaceId),
        eq(members.userId, resolution.kind === "ready" ? resolution.context.userId : resolution.user.id),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
