"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";

export interface NavGroup {
  title: string;
  items: readonly { id: string; label: string; method?: "GET" | "POST" }[];
}

const METHOD_TONE = { GET: "text-info-fg", POST: "text-success-fg" } as const;

/** The section list, with the entry for whatever is on screen marked as current. */
export function DocsNav({ groups }: { groups: readonly NavGroup[] }) {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const ids = groups.flatMap((group) => group.items.map((item) => item.id));
    const sections = ids.map((id) => document.getElementById(id)).filter((element) => element !== null);
    // A section counts as current once its heading passes the top fifth of the viewport.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setCurrent(entry.target.id);
        }
      },
      { rootMargin: "-15% 0px -75% 0px" },
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, [groups]);

  return (
    <nav aria-label="API reference sections" className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.title}>
          <p className="px-2 text-caption font-semibold text-fg">{group.title}</p>
          <ul className="mt-1 flex flex-col">
            {group.items.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  aria-current={current === item.id ? "location" : undefined}
                  className={cn(
                    "transition-ui flex min-h-7 items-center justify-between gap-2 rounded-sm px-2 py-1 text-dense",
                    current === item.id ? "bg-accent-soft font-medium text-fg" : "text-fg-2 hover:bg-hover hover:text-fg",
                  )}
                >
                  <span className="truncate">{item.label}</span>
                  {item.method ? <span className={cn("font-mono text-[0.625rem] font-semibold", METHOD_TONE[item.method])}>{item.method}</span> : null}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
