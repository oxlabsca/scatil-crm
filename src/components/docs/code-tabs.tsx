"use client";

import { Check, Copy } from "lucide-react";
import { useId, useState } from "react";

import { cn } from "@/lib/cn";

export interface CodeTab {
  label: string;
  code: string;
}

/** One or more code samples with a copy button. With several, they become tabs. */
export function CodeTabs({ tabs, className }: { tabs: readonly CodeTab[]; className?: string }) {
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(false);
  const baseId = useId();
  const current = tabs[active] ?? tabs[0];
  if (!current) return null;

  return (
    <div className={cn("overflow-hidden rounded-md border border-hairline bg-sunken", className)}>
      <div className="flex h-9 items-center justify-between gap-2 border-b border-hairline pr-1 pl-1">
        {tabs.length > 1 ? (
          <div role="tablist" aria-label="Code sample language" className="flex h-full items-stretch">
            {tabs.map((tab, index) => (
              <button
                key={tab.label}
                type="button"
                role="tab"
                id={`${baseId}-tab-${index}`}
                aria-selected={index === active}
                aria-controls={`${baseId}-panel`}
                tabIndex={index === active ? 0 : -1}
                onClick={() => {
                  setActive(index);
                  setCopied(false);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  const next = (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                  setActive(next);
                  document.getElementById(`${baseId}-tab-${next}`)?.focus();
                }}
                className={cn(
                  "transition-ui -mb-px border-b-2 px-2.5 text-caption font-medium",
                  index === active ? "border-accent text-fg" : "border-transparent text-fg-3 hover:text-fg",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="px-2.5 text-caption font-medium text-fg-2">{current.label}</span>
        )}
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(current.code);
            setCopied(true);
          }}
          className="transition-ui inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-caption text-fg-2 hover:bg-hover hover:text-fg"
        >
          {copied ? <Check aria-hidden className="size-3.5 text-success-fg" /> : <Copy aria-hidden className="size-3.5" />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre
        id={`${baseId}-panel`}
        role={tabs.length > 1 ? "tabpanel" : undefined}
        aria-labelledby={tabs.length > 1 ? `${baseId}-tab-${active}` : undefined}
        tabIndex={0}
        className="max-h-[28rem] overflow-auto p-3.5 font-mono text-[0.76rem] leading-[1.6] text-fg"
      >
        <code>{current.code}</code>
      </pre>
    </div>
  );
}
