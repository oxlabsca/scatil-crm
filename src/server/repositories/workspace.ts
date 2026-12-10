import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";
import type { z } from "zod";

import { db, withTransaction } from "@/db";
import { followUps, members, organizations, sessions, users, type WorkspaceRole } from "@/db/schema";
import { DomainException, notFound } from "@/domain/result";
import type { updateWorkspaceInput } from "@/domain/schemas";
import { slugify } from "@/lib/normalize";
import type { SessionUser, WorkspaceContext } from "@/lib/tenant-guard";

export interface WorkspaceMembership {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
}

export async function listMemberships(userId: string): Promise<WorkspaceMembership[]> {
  return db
    .select({ id: organizations.id, name: organizations.name, slug: organizations.slug, role: members.role })
    .from(members)
    .innerJoin(organizations, eq(organizations.id, members.organizationId))
    .where(eq(members.userId, userId))
    .orderBy(asc(organizations.name));
}

/**
 * Creates a workspace, makes the caller its owner and activates it on their
 * session, as one transaction: there is never a workspace without an owner or
 * an owner whose session points somewhere else.
 */
export async function createWorkspace(user: SessionUser, name: string): Promise<{ id: string; slug: string }> {
  return withTransaction(async (tx) => {
    const base = slugify(name) || "workspace";
    // Slugs are globally unique. Append a short random suffix on collision
    // instead of failing the signup of the second "Acme".
    const [taken] = await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, base))
      .limit(1);
    const slug = taken ? `${base}-${crypto.randomUUID().slice(0, 6)}` : base;
    const id = crypto.randomUUID();

    await tx.insert(organizations).values({ id, name, slug });
    await tx.insert(members).values({ id: crypto.randomUUID(), organizationId: id, userId: user.id, role: "owner" });
    await tx
      .update(sessions)
      .set({ activeOrganizationId: id })
      .where(and(eq(sessions.id, user.sessionId), eq(sessions.userId, user.id)));
    return { id, slug };
  });
}

export async function switchWorkspace(user: SessionUser, workspaceId: string): Promise<void> {
  const [membership] = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.organizationId, workspaceId), eq(members.userId, user.id)))
    .limit(1);
  // Same answer for "does not exist" and "not yours": workspace ids are not confirmable.
  if (!membership) throw notFound("Workspace");
  await db
    .update(sessions)
    .set({ activeOrganizationId: workspaceId })
    .where(and(eq(sessions.id, user.sessionId), eq(sessions.userId, user.id)));
}

export async function updateWorkspaceSettings(
  context: WorkspaceContext,
  input: z.output<typeof updateWorkspaceInput>,
): Promise<void> {
  await db
    .update(organizations)
    .set({
      name: input.name,
      defaultCurrency: input.defaultCurrency,
      defaultTaxBps: input.defaultTaxBps,
      slaResponseHours: input.slaResponseHours,
      staleDealThresholdDays: input.staleDealThresholdDays,
    })
    .where(eq(organizations.id, context.workspaceId));
}

export interface MemberRow {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: Date;
}

export async function listMembers(context: WorkspaceContext): Promise<MemberRow[]> {
  return db
    .select({
      memberId: members.id,
      userId: users.id,
      name: users.name,
      email: users.email,
      role: members.role,
      joinedAt: members.createdAt,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.organizationId, context.workspaceId))
    .orderBy(asc(users.name));
}

export async function addMemberByEmail(
  context: WorkspaceContext,
  input: { email: string; role: WorkspaceRole },
): Promise<void> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, input.email))
    .limit(1);
  if (!user) {
    throw new DomainException(
      "VALIDATION_ERROR",
      "No account uses that email yet. Ask them to sign up first, then add them here.",
      { email: ["No account with this email"] },
    );
  }
  await db
    .insert(members)
    .values({ id: crypto.randomUUID(), organizationId: context.workspaceId, userId: user.id, role: input.role });
}

async function assertNotLastOwner(
  tx: Parameters<Parameters<typeof withTransaction>[0]>[0],
  workspaceId: string,
  memberId: string,
) {
  // Locking every owner row serialises two concurrent demotions, which could
  // otherwise each see the other as the remaining owner.
  const owners = await tx
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.organizationId, workspaceId), eq(members.role, "owner")))
    .for("update");
  if (owners.length === 1 && owners[0]?.id === memberId) {
    throw new DomainException(
      "INVALID_STATE_TRANSITION",
      "A workspace needs at least one owner. Promote someone else first.",
    );
  }
}

export async function changeMemberRole(
  context: WorkspaceContext,
  input: { memberId: string; role: WorkspaceRole },
): Promise<void> {
  await withTransaction(async (tx) => {
    const [member] = await tx
      .select()
      .from(members)
      .where(and(eq(members.organizationId, context.workspaceId), eq(members.id, input.memberId)))
      .for("update");
    if (!member) throw notFound("Member");
    if (member.role === "owner" && input.role !== "owner") {
      await assertNotLastOwner(tx, context.workspaceId, member.id);
    }
    await tx.update(members).set({ role: input.role }).where(eq(members.id, member.id));
  });
}

export async function removeMember(context: WorkspaceContext, memberId: string): Promise<void> {
  await withTransaction(async (tx) => {
    const [member] = await tx
      .select()
      .from(members)
      .where(and(eq(members.organizationId, context.workspaceId), eq(members.id, memberId)))
      .for("update");
    if (!member) throw notFound("Member");
    if (member.role === "owner") await assertNotLastOwner(tx, context.workspaceId, member.id);

    // Open commitments must not vanish with the seat: they move to whoever is
    // removing the member, who can then redistribute them from the inbox.
    await tx
      .update(followUps)
      .set({ assignedToUserId: context.userId, version: sql`${followUps.version} + 1` })
      .where(
        and(
          eq(followUps.workspaceId, context.workspaceId),
          eq(followUps.assignedToUserId, member.userId),
          eq(followUps.status, "pending"),
        ),
      );
    await tx.delete(members).where(eq(members.id, member.id));
    await tx
      .update(sessions)
      .set({ activeOrganizationId: null })
      .where(and(eq(sessions.userId, member.userId), eq(sessions.activeOrganizationId, context.workspaceId)));
  });
}

export async function listAssignableMembers(
  context: WorkspaceContext,
): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: users.id, name: users.name })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.organizationId, context.workspaceId), sql`${members.role} <> 'read_only'`))
    .orderBy(asc(users.name));
}
