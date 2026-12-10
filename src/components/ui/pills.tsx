"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/** A filter that is on or off. `aria-pressed` tells assistive technology which. */
export function Pill({
  pressed,
  onToggle,
  count,
  children,
}: {
  pressed: boolean;
  onToggle: () => void;
  count?: number | undefined;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cn(
        "transition-ui inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-caption font-medium whitespace-nowrap",
        pressed
          ? "border-accent bg-selected text-fg"
          : "border-hairline bg-surface text-fg-2 hover:border-strong hover:text-fg",
      )}
    >
      {children}
      {count !== undefined ? <span className="num text-fg-3">{count}</span> : null}
    </button>
  );
}

export function PillRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {children}
    </div>
  );
}

export function Segmented<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-8 items-center rounded-sm border border-hairline bg-sunken p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            // 4px radius inside a 6px container with a 2px gap: concentric.
            "transition-ui h-full rounded-xs px-2.5 text-caption font-medium",
            option.value === value ? "bg-surface text-fg shadow-[0_0_0_1px_var(--border-hairline)]" : "text-fg-2 hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
