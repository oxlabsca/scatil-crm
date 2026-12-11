import { cn } from "@/lib/cn";

// Five tints drawn from the series hues. A person's tint is derived from their
// name, so the same person is the same colour on every screen and every visit.
const TINTS = [
  "bg-[color-mix(in_oklch,var(--series-1)_20%,var(--bg-surface))]",
  "bg-[color-mix(in_oklch,var(--series-2)_20%,var(--bg-surface))]",
  "bg-[color-mix(in_oklch,var(--series-3)_22%,var(--bg-surface))]",
  "bg-[color-mix(in_oklch,var(--series-4)_24%,var(--bg-surface))]",
  "bg-[color-mix(in_oklch,var(--series-5)_22%,var(--bg-surface))]",
] as const;

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

function tintOf(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 9973;
  return TINTS[hash % TINTS.length] ?? TINTS[0];
}

/** Initials on a tint. Decorative: the person's name is always printed beside it. */
export function Avatar({ name, size = "sm", className }: { name: string; size?: "xs" | "sm" | "md"; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-fg select-none",
        size === "xs" ? "size-4.5 text-[0.5625rem]" : size === "sm" ? "size-6 text-[0.625rem]" : "size-8 text-caption",
        tintOf(name),
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
