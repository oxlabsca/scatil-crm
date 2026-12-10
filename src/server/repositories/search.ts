import "server-only";

import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { db } from "@/db";
import { companies, deals, estimates, leads } from "@/db/schema";
import { escapeLike } from "@/lib/normalize";
import type { WorkspaceContext } from "@/lib/tenant-guard";

export interface SearchHit {
  kind: "company" | "lead" | "deal" | "estimate";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

const PER_KIND = 5;

/**
 * Matches a substring (ILIKE, served by the trigram GIN index) or a fuzzy
 * word match (`<%`, tolerant of a typo or transposition inside one word of a
 * longer name), ranked by word similarity. Queries under three characters cannot form a trigram and fall
 * back to a prefix match.
 */
function matcher(column: AnyPgColumn | SQL, query: string): { where: SQL; rank: SQL } {
  if (query.length < 3) {
    // Shorter names first: for a prefix match, less remaining text is a closer hit.
    return { where: sql`${column} ilike ${`${escapeLike(query)}%`}`, rank: sql`-length(${column})` };
  }
  return {
    where: sql`(${column} ilike ${`%${escapeLike(query)}%`} or ${query} <% ${column})`,
    rank: sql`word_similarity(${query}, ${column})`,
  };
}

export async function searchWorkspace(context: WorkspaceContext, query: string): Promise<SearchHit[]> {
  if (query === "") return [];
  const company = matcher(companies.name, query);
  const lead = matcher(sql`coalesce(${leads.companyName}, ${leads.contactName}, '')`, query);
  const deal = matcher(deals.title, query);
  const estimate = matcher(estimates.title, query);

  const [companyRows, leadRows, dealRows, estimateRows] = await Promise.all([
    db
      .select({ id: companies.id, title: companies.name, subtitle: companies.domain })
      .from(companies)
      .where(and(eq(companies.workspaceId, context.workspaceId), isNull(companies.archivedAt), company.where))
      .orderBy(desc(company.rank), companies.name)
      .limit(PER_KIND),
    db
      .select({
        id: leads.id,
        title: sql<string>`coalesce(${leads.companyName}, ${leads.contactName}, ${leads.contactEmail}, 'Lead')`,
        subtitle: leads.contactEmail,
      })
      .from(leads)
      .where(
        and(
          eq(leads.workspaceId, context.workspaceId),
          isNull(leads.archivedAt),
          sql`${leads.status} <> 'qualified_converted'`,
          lead.where,
        ),
      )
      .orderBy(desc(lead.rank), desc(leads.createdAt))
      .limit(PER_KIND),
    db
      .select({ id: deals.id, title: deals.title, subtitle: companies.name })
      .from(deals)
      .innerJoin(companies, eq(companies.id, deals.companyId))
      .where(and(eq(deals.workspaceId, context.workspaceId), isNull(deals.archivedAt), deal.where))
      .orderBy(desc(deal.rank), desc(deals.lastActivityAt))
      .limit(PER_KIND),
    db
      .select({
        id: estimates.id,
        title: estimates.title,
        subtitle: sql<string>`${estimates.estimateNumber} || ' v' || ${estimates.versionNumber}`,
      })
      .from(estimates)
      .where(
        and(
          eq(estimates.workspaceId, context.workspaceId),
          eq(estimates.isLatestVersion, true),
          sql`(${estimate.where} or ${estimates.estimateNumber} ilike ${`%${escapeLike(query)}%`})`,
        ),
      )
      .orderBy(desc(estimate.rank), desc(estimates.updatedAt))
      .limit(PER_KIND),
  ]);

  return [
    ...companyRows.map((row) => ({ kind: "company" as const, ...row, href: `/companies/${row.id}` })),
    ...dealRows.map((row) => ({ kind: "deal" as const, ...row, href: `/deals?inspect=${row.id}` })),
    ...leadRows.map((row) => ({ kind: "lead" as const, ...row, href: `/leads?inspect=${row.id}` })),
    ...estimateRows.map((row) => ({ kind: "estimate" as const, ...row, href: `/estimates/${row.id}` })),
  ];
}
