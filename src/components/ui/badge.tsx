import type { ReactNode } from "react";

import type { StatusTone } from "@/domain/labels";
import { cn } from "@/lib/cn";

// Each tone is a background / border / foreground triad from the token set.
// Meaning is never carried by colour alone: every badge has a text label and
// a leading dot whose shape is constant.
const tones: Record<StatusTone, string> = {
  neutral: "border-hairline bg-hover text-fg-2",
  info: "border-info-border bg-info-bg text-info-fg",
  warning: "border-warning-border bg-warning-bg text-warning-fg",
  success: "border-success-border bg-success-bg text-success-fg",
  danger: "border-danger-border bg-danger-bg text-danger-fg",
};

export function Badge({
  tone = "neutral",
  dot = true,
  swatch,
  className,
  children,
}: {
  tone?: StatusTone;
  dot?: boolean;
  /** A background class for the dot when it carries its own colour (a stage, a service model). */
  swatch?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "num inline-flex h-5 items-center gap-1 rounded-xs border px-1.5 text-caption font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden className={cn("size-1.5 rounded-full", swatch ?? "bg-current")} /> : null}
      {children}
    </span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center rounded-xs border border-hairline bg-sunken px-1.5 font-mono text-micro tracking-normal text-fg-2">
      {children}
    </span>
  );
}
