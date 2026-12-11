import "server-only";

import { and, count, desc, eq, gt, sql } from "drizzle-orm";

import { db } from "@/db";
import { invitations, members, organizations, users, type WorkspaceRole } from "@/db/schema";
import { DomainException, notFound } from "@/domain/result";
import type { WorkspaceContext } from "@/lib/tenant-guard";
import { generateShareToken, hashShareToken } from "@/lib/tokens";

const INVITATION_TTL_DAYS = 7;

export interface PendingInvitation {
  id: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: Date;
  invitedByName: string;
}

export interface InvitationPreview {
  email: string;
  role: WorkspaceRole;
  workspaceName: string;
}

export type AddOrInviteResult =
  | { outcome: "added" }
  /** `token` exists only in this return value; the row stores its SHA-256 hash as the id. */
  | { outcome: "invited"; token: string; email: string; expiresAt: Date };

export async function hasAnyUser(): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).limit(1);
  return row !== undefined;
}

export async function listPendingInvitations(context: WorkspaceContext): Promise<PendingInvitation[]> {
  return db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      invitedByName: users.name,
    })
    .from(invitations)
    .innerJoin(users, eq(users.id, invitations.inviterId))
    .where(
      and(
        eq(invitations.organizationId, context.workspaceId),
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(invitations.createdAt));
}

/**
 * Someone who already has an account joins immediately. Anyone else gets an
 * invitation: a single-use link that lets that one address create an account,
 * which is the only way in while public sign-up is switched off.
 */
export async function addOrInviteMember(
  context: WorkspaceContext,
  input: { email: string; role: WorkspaceRole },
): Promise<AddOrInviteResult> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, input.email))
    .limit(1);

  if (user) {
    const [existing] = await db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.organizationId, context.workspaceId), eq(members.userId, user.id)))
      .limit(1);
    if (existing) {
      throw new DomainException("VALIDATION_ERROR", "That person is already a member of this workspace.", {
        email: ["Already a member"],
      });
    }
    await db
      .insert(members)
      .values({ id: crypto.randomUUID(), organizationId: context.workspaceId, userId: user.id, role: input.role });
    return { outcome: "added" };
  }

  const { token, hash } = generateShareToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000);
  // One statement each, in this order: the partial unique index allows a single
  // pending invitation per address, so the earlier one is retired first. Its
  // link stops working, which is what re-inviting someone should do.
  await db
    .update(invitations)
    .set({ status: "canceled" })
    .where(
      and(
        eq(invitations.organizationId, context.workspaceId),
        eq(sql`lower(${invitations.email})`, input.email),
        eq(invitations.status, "pending"),
      ),
    );
  await db.insert(invitations).values({
    id: hash,
    organizationId: context.workspaceId,
    email: input.email,
    role: input.role,
    expiresAt,
    inviterId: context.userId,
  });
  return { outcome: "invited", token, email: input.email, expiresAt };
}

export async function revokeInvitation(context: WorkspaceContext, invitationId: string): Promise<void> {
  const revoked = await db
    .update(invitations)
    .set({ status: "canceled" })
    .where(
      and(
        eq(invitations.organizationId, context.workspaceId),
        eq(invitations.id, invitationId),
        eq(invitations.status, "pending"),
      ),
    )
    .returning({ id: invitations.id });
  if (revoked.length === 0) throw notFound("Invitation");
}

async function findUsableInvitation(token: string) {
  const [row] = await db
    .select({
      id: invitations.id,
      organizationId: invitations.organizationId,
      email: invitations.email,
      role: invitations.role,
      workspaceName: organizations.name,
    })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .where(
      and(
        eq(invitations.id, hashShareToken(token)),
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** What the sign-up page shows for an invitation link. Null when the link is unknown, used, revoked or expired. */
export async function previewInvitation(token: string): Promise<InvitationPreview | null> {
  const invitation = await findUsableInvitation(token);
  return invitation ? { email: invitation.email, role: invitation.role, workspaceName: invitation.workspaceName } : null;
}

export type SignUpDecision = { allowed: true } | { allowed: false; reason: string };

/**
 * The single rule for who may create an account.
 *
 * A valid invitation admits exactly the address it was issued to. Without one,
 * sign-up is open unless DISABLE_SIGNUP is set; when it is set, only the very
 * first account (the person installing the CRM) can be created without an
 * invitation.
 */
export async function decideSignUp(input: {
  email: string;
  inviteToken: string | null;
  signUpDisabled: boolean;
}): Promise<SignUpDecision> {
  if (input.inviteToken) {
    const invitation = await findUsableInvitation(input.inviteToken);
    if (!invitation) {
      return { allowed: false, reason: "This invitation link is no longer valid. Ask a workspace owner to send a new one." };
    }
    if (invitation.email.toLowerCase() !== input.email.trim().toLowerCase()) {
      return { allowed: false, reason: `This invitation was issued to ${invitation.email}. Sign up with that address.` };
    }
    return { allowed: true };
  }
  if (!input.signUpDisabled) return { allowed: true };
  const [row] = await db.select({ total: count() }).from(users);
  if ((row?.total ?? 0) === 0) return { allowed: true };
  return { allowed: false, reason: "Sign-up is by invitation only. Ask a workspace owner to invite this email address." };
}

/**
 * Turns the invitation into a membership once the account exists. The status
 * flip is the claim: only the request that changes `pending` to `accepted`
 * inserts the membership, so a replayed link cannot add a second seat.
 */
export async function acceptInvitation(input: { userId: string; email: string; inviteToken: string }): Promise<void> {
  const [claimed] = await db
    .update(invitations)
    .set({ status: "accepted" })
    .where(
      and(
        eq(invitations.id, hashShareToken(input.inviteToken)),
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, new Date()),
        eq(sql`lower(${invitations.email})`, input.email.trim().toLowerCase()),
      ),
    )
    .returning({ organizationId: invitations.organizationId, role: invitations.role });
  if (!claimed) return;
  await db
    .insert(members)
    .values({ id: crypto.randomUUID(), organizationId: claimed.organizationId, userId: input.userId, role: claimed.role });
}
