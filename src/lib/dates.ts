const MS_PER_DAY = 86_400_000;

/** "2026-12-11" in UTC. Date-only columns (valid_until, expected_close_date) compare as strings. */
export const toIsoDate = (date: Date): string => date.toISOString().slice(0, 10);

export const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * MS_PER_DAY);

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** 09:00 UTC on the given day: a working-hours default for scheduled follow-ups. */
export function atWorkdayStart(date: Date): Date {
  return new Date(startOfUtcDay(date).getTime() + 9 * 3_600_000);
}

export function nextMonday(from: Date): Date {
  const day = from.getUTCDay();
  const daysAhead = day === 0 ? 1 : 8 - day;
  return atWorkdayStart(addDays(from, daysAhead));
}

const dateFormatter = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dateWithYearFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const monthFormatter = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

const asDate = (value: Date | string): Date =>
  typeof value === "string" ? new Date(value.length === 10 ? `${value}T00:00:00Z` : value) : value;

/** "12 Mar", or "12 Mar 2027" when the year differs from the reference year. */
export function formatDate(value: Date | string, now: Date = new Date()): string {
  const date = asDate(value);
  return date.getUTCFullYear() === now.getUTCFullYear()
    ? dateFormatter.format(date)
    : dateWithYearFormatter.format(date);
}

export const formatDateLong = (value: Date | string): string => dateWithYearFormatter.format(asDate(value));

export const formatDateTime = (value: Date | string): string => `${dateTimeFormatter.format(asDate(value))} UTC`;

/** "2026-12" -> "Dec 26" */
export const formatMonthKey = (key: string): string => monthFormatter.format(new Date(`${key}-01T00:00:00Z`));

/** Compact relative time: "in 3h", "2d ago", "now". */
export function formatRelative(value: Date | string, now: Date = new Date()): string {
  const diffMs = asDate(value).getTime() - now.getTime();
  const abs = Math.abs(diffMs);
  const future = diffMs > 0;
  const wrap = (amount: number, unit: string) => (future ? `in ${amount}${unit}` : `${amount}${unit} ago`);
  if (abs < 60_000) return "now";
  if (abs < 3_600_000) return wrap(Math.floor(abs / 60_000), "m");
  if (abs < MS_PER_DAY) return wrap(Math.floor(abs / 3_600_000), "h");
  if (abs < 60 * MS_PER_DAY) return wrap(Math.floor(abs / MS_PER_DAY), "d");
  return formatDate(value, now);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY));
}
