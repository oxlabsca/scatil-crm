"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * A filter box that writes to the URL. Typing updates local state at once;
 * the URL (and therefore the server query) follows after a short pause, so a
 * fast typist triggers one request, not one per keystroke.
 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
}) {
  const [text, setText] = useState(value);
  const committed = useRef(value);

  // Follow external changes (Back button, a cleared filter) without fighting
  // the person's own in-progress typing.
  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setText(value);
    }
  }, [value]);

  useEffect(() => {
    if (text === committed.current) return;
    const timer = window.setTimeout(() => {
      committed.current = text;
      onChange(text);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [onChange, text]);

  return (
    <label className="relative block w-56">
      <span className="sr-only">{label}</span>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-3" />
      <input
        type="search"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        className="transition-ui h-8 w-full rounded-sm border border-control bg-surface pr-2 pl-8 text-dense text-fg placeholder:text-fg-3 hover:border-fg-3"
      />
    </label>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  const button = "transition-ui h-6 rounded-xs border border-hairline bg-surface px-2 text-caption text-fg-2 hover:bg-hover disabled:opacity-40";
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="num">
        {first}–{last} of {total}
      </span>
      <div className="flex gap-1">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button type="button" className={button} disabled={last >= total} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
