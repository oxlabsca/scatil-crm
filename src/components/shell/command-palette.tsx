"use client";

import { Building2, CircleDot, FileText, Search, Target, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/cn";
import { searchWorkspaceAction } from "@/server/actions/workspace";
import type { SearchHit } from "@/server/repositories/search";

export interface PaletteAction {
  id: string;
  label: string;
  keys?: string[];
  href: string;
}

const HIT_ICONS: Record<SearchHit["kind"], LucideIcon> = {
  company: Building2,
  deal: Target,
  lead: CircleDot,
  estimate: FileText,
};

const HIT_LABELS: Record<SearchHit["kind"], string> = {
  company: "Company",
  deal: "Deal",
  lead: "Lead",
  estimate: "Estimate",
};

interface Row {
  id: string;
  label: string;
  hint: string | null;
  href: string;
  icon: LucideIcon | null;
  keys: string[];
}

/**
 * Global jump-and-act palette, built on the ARIA combobox pattern: focus stays
 * in the input while aria-activedescendant tracks the highlighted option, so
 * arrow keys never move the caret out of the query.
 */
export function CommandPalette({
  open,
  onClose,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  actions: readonly PaletteAction[];
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setQuery("");
      setHits([]);
      setActive(0);
      inputRef.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Debounced server search. `cancelled` discards a slow response that would
  // otherwise overwrite the results of a newer query. Previous results stay on
  // screen while the next set loads, so the list does not flicker.
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === "") {
      setHits([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const result = await searchWorkspaceAction({ query: trimmed });
      if (cancelled) return;
      setHits(result.ok ? result.data : []);
      setSearching(false);
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase();
    const matchedActions = actions
      .filter((action) => needle === "" || action.label.toLowerCase().includes(needle))
      .map((action) => ({ id: action.id, label: action.label, hint: null, href: action.href, icon: null, keys: action.keys ?? [] }));
    const records = hits.map((hit) => ({
      id: `${hit.kind}-${hit.id}`,
      label: hit.title,
      hint: [HIT_LABELS[hit.kind], hit.subtitle].filter(Boolean).join(" · "),
      href: hit.href,
      icon: HIT_ICONS[hit.kind],
      keys: [],
    }));
    // Records first once the person is searching; actions first on an empty query.
    return needle === "" ? matchedActions : [...records, ...matchedActions];
  }, [actions, hits, query]);

  useEffect(() => {
    setActive((current) => Math.min(current, Math.max(0, rows.length - 1)));
  }, [rows.length]);

  const go = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    router.push(row.href);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command palette"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className="mx-auto mt-[12vh] mb-auto w-[calc(100%-2rem)] max-w-[640px] rounded-lg border border-hairline bg-overlay p-0 text-fg shadow-modal open:animate-enter"
    >
      <div className="flex h-12 items-center gap-2.5 border-b border-hairline px-4">
        <Search aria-hidden className="size-4 shrink-0 text-fg-3" />
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={rows[active] ? `${listId}-${rows[active].id}` : undefined}
          aria-autocomplete="list"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((current) => (rows.length === 0 ? 0 : (current + 1) % rows.length));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((current) => (rows.length === 0 ? 0 : (current - 1 + rows.length) % rows.length));
            } else if (event.key === "Enter") {
              event.preventDefault();
              go(rows[active]);
            }
          }}
          placeholder="Search companies, leads, deals, estimates, or run a command"
          className="h-full min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-fg-3"
        />
        <Kbd>Esc</Kbd>
      </div>
      <ul id={listId} role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-1.5">
        {rows.length === 0 ? (
          <li className="px-3 py-6 text-center text-dense text-fg-3" role="presentation">
            {searching ? "Searching" : `Nothing matches "${query.trim()}"`}
          </li>
        ) : (
          rows.map((row, index) => {
            const Icon = row.icon;
            return (
              <li
                key={row.id}
                id={`${listId}-${row.id}`}
                role="option"
                aria-selected={index === active}
                onMouseMove={() => setActive(index)}
                onClick={() => go(row)}
                className={cn(
                  "flex h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-dense",
                  index === active ? "bg-selected text-fg" : "text-fg-2",
                )}
              >
                {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-fg-3" /> : <span aria-hidden className="size-4 shrink-0" />}
                <span className="min-w-0 flex-1 truncate text-fg">{row.label}</span>
                {row.hint ? <span className="num shrink-0 truncate text-caption text-fg-3">{row.hint}</span> : null}
                {row.keys.length > 0 ? (
                  <span className="flex shrink-0 items-center gap-1">
                    {row.keys.map((key) => (
                      <Kbd key={key}>{key}</Kbd>
                    ))}
                  </span>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </dialog>
  );
}
