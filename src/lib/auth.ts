import "server-only";

import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements, ownerAc } from "better-auth/plugins/organization/access";

import { db } from "@/db";
import * as schema from "@/db/schema";
import { env } from "@/env";
import { acceptInvitation, decideSignUp } from "@/server/repositories/invitations";

// Better Auth's organization endpoints authorise against this table. Only the
// owner role may manage the workspace, its members and invitations; CRM
// capabilities are a separate concern and live in src/domain/permissions.ts.
const accessControl = createAccessControl(defaultStatements);

const workspaceRoles = {
  owner: accessControl.newRole({ ...ownerAc.statements }),
  sales_lead: accessControl.newRole({ organization: [], member: [], invitation: [] }),
  architect: accessControl.newRole({ organization: [], member: [], invitation: [] }),
  read_only: accessControl.newRole({ organization: [], member: [], invitation: [] }),
};

/** The sign-up form sends the invitation token from its link in this header. */
export const INVITE_TOKEN_HEADER = "x-invite-token";

const inviteTokenOf = (context: { headers?: Headers | undefined; request?: Request | undefined } | null): string | null => {
  const value = context?.headers?.get(INVITE_TOKEN_HEADER) ?? context?.request?.headers.get(INVITE_TOKEN_HEADER) ?? null;
  return value !== null && value.trim() !== "" ? value.trim() : null;
};

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  // Preview deployments resolve BETTER_AUTH_URL to their own hostname (see
  // src/env.ts), so the origin check stays strict on every environment.
  trustedOrigins: [env.BETTER_AUTH_URL],
  database: drizzleAdapter(db, {
    provider: "pg",
    // Tables are exported as users, sessions, accounts, ... (plural).
    usePlural: true,
    schema,
    // The Neon HTTP driver has no interactive transactions. Better Auth's
    // Postgres code paths are single statements, so nothing is lost.
    transaction: false,
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    autoSignIn: true,
  },
  databaseHooks: {
    user: {
      create: {
        // Runs for every account creation path, so the invitation rule cannot
        // be bypassed by calling the auth API directly instead of the form.
        before: async (user, context) => {
          const decision = await decideSignUp({
            email: user.email,
            inviteToken: inviteTokenOf(context),
            signUpDisabled: env.DISABLE_SIGNUP,
          });
          if (!decision.allowed) throw new APIError("FORBIDDEN", { message: decision.reason });
        },
        after: async (user, context) => {
          const inviteToken = inviteTokenOf(context);
          if (inviteToken) await acceptInvitation({ userId: user.id, email: user.email, inviteToken });
        },
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 14,
    updateAge: 60 * 60 * 24,
  },
  plugins: [
    organization({
      ac: accessControl,
      roles: workspaceRoles,
      creatorRole: "owner",
    }),
    // Must stay last: it forwards Set-Cookie headers produced by the plugins
    // above when auth runs inside a Server Action.
    nextCookies(),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
