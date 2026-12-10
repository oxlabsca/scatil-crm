import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Schema modules deliberately omit `import "server-only"`: drizzle-kit loads
// them in a plain Node process where that import throws, and client code needs
// their inferred row types. They contain definitions only; the modules that
// hold a connection (src/db/index.ts) and secrets (src/env.ts) carry the guard.

// Declared here, not in crm.ts, because `members` and `invitations` use it as a
// column type and crm.ts already imports this module. Importing in the other
// direction would create an evaluation cycle in which the enum is still
// undefined when these tables are constructed.
export const workspaceRoleEnum = pgEnum("workspace_role", [
  "owner",
  "sales_lead",
  "architect",
  "read_only",
]);

export const invitationStatusEnum = pgEnum("invitation_status", [
  "pending",
  "accepted",
  "rejected",
  "canceled",
]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// Identifiers are text because Better Auth generates opaque string ids for
// every model it owns. CRM tables reference them as text foreign keys.

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Better Auth lower-cases emails before writing, but the database is the
    // last line of defence against two identities that differ only by case.
    uniqueIndex("users_email_lower_uq").on(sql`lower(${t.email})`),
  ],
);

export const organizations = pgTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    logo: text("logo"),
    defaultCurrency: text("default_currency").notNull().default("USD"),
    defaultTaxBps: integer("default_tax_bps").notNull().default(0),
    slaResponseHours: integer("sla_response_hours").notNull().default(24),
    staleDealThresholdDays: integer("stale_deal_threshold_days").notNull().default(14),
    // Better Auth serialises organization metadata to a JSON string itself;
    // a jsonb column would double-encode it.
    metadata: text("metadata"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("organizations_slug_uq").on(t.slug),
    check("organizations_slug_format_ck", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("organizations_default_currency_ck", sql`${t.defaultCurrency} ~ '^[A-Z]{3}$'`),
    check("organizations_default_tax_bps_ck", sql`${t.defaultTaxBps} between 0 and 10000`),
    // Upper bounds keep SLA and stale-deal interval arithmetic inside sane
    // ranges: 30 days to first response, one year of deal inactivity.
    check("organizations_sla_response_hours_ck", sql`${t.slaResponseHours} between 1 and 720`),
    check(
      "organizations_stale_deal_threshold_days_ck",
      sql`${t.staleDealThresholdDays} between 1 and 365`,
    ),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    // The active workspace travels with the session row, so resolving the
    // tenant for a request costs no query beyond the session lookup itself.
    // SET NULL: deleting a workspace must not sign its members out of their
    // other workspaces.
    activeOrganizationId: text("active_organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("sessions_token_uq").on(t.token),
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
    index("sessions_active_organization_id_idx").on(t.activeOrganizationId),
  ],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("accounts_provider_account_uq").on(t.providerId, t.accountId),
    index("accounts_user_id_idx").on(t.userId),
  ],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("verifications_identifier_idx").on(t.identifier),
    index("verifications_expires_at_idx").on(t.expiresAt),
  ],
);

export const members = pgTable(
  "members",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // An enum column means exactly one role per membership. Better Auth can
    // store several comma-separated roles in this field; this product does not
    // use that, and the enum makes an unknown or compound role unrepresentable.
    // Least privilege is the default so a missed assignment fails closed.
    role: workspaceRoleEnum("role").notNull().default("read_only"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("members_organization_user_uq").on(t.organizationId, t.userId),
    index("members_user_id_idx").on(t.userId),
    index("members_organization_role_idx").on(t.organizationId, t.role),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: workspaceRoleEnum("role").notNull().default("read_only"),
    status: invitationStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("invitations_organization_status_idx").on(t.organizationId, t.status, t.expiresAt),
    index("invitations_email_status_idx").on(sql`lower(${t.email})`, t.status),
    index("invitations_inviter_id_idx").on(t.inviterId),
    // One open invitation per address per workspace: a second invite must
    // cancel or reuse the first, never race it with a different role.
    uniqueIndex("invitations_pending_email_uq")
      .on(t.organizationId, sql`lower(${t.email})`)
      .where(sql`${t.status} = 'pending'`),
  ],
);
