// Personal mailbox providers. An enquiry from one of these says nothing about
// which company it belongs to, so it must never be used to match an account.
const FREE_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "gmx.com",
  "hey.com",
]);

const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Reduces whatever a person typed ("https://www.Acme.com/pricing") to the form
 * the companies.domain CHECK accepts ("acme.com"). Returns null when the input
 * is not a hostname.
 */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^[^@/]*@/, "")
    .replace(/[/?#:].*$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
  return DOMAIN_PATTERN.test(host) ? host : null;
}

export function companyDomainFromEmail(email: string | null | undefined): string | null {
  const domain = normalizeDomain(email?.split("@")[1]);
  return domain !== null && !FREE_MAIL_DOMAINS.has(domain) ? domain : null;
}

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Escapes LIKE wildcards so user search text is matched literally. */
export const escapeLike = (input: string): string => input.replace(/[\\%_]/g, (char) => `\\${char}`);

export function splitName(fullName: string): { firstName: string; lastName: string | null } {
  const parts = fullName.trim().split(/\s+/);
  const firstName = parts[0] ?? "";
  const rest = parts.slice(1).join(" ");
  return { firstName, lastName: rest === "" ? null : rest };
}
