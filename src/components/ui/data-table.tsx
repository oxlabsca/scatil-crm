"use client";

import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "@/lib/cn";

export interface Column<Row> {
  key: string;
  header: string;
  /** Numeric columns are right-aligned, header included, so digits line up. */
  align?: "left" | "right";
  className?: string;
  cell: (row: Row) => ReactNode;
}

interface DataTableProps<Row> {
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  onRowActivate?: (row: Row) => void;
  selectedKey?: string | null;
  footer?: ReactNode;
  empty?: ReactNode;
}

/**
 * A dense, keyboard-operable table. Rows are focusable: J/K or the arrow keys
 * move between them and Enter or Space opens the focused row, so a list can be
 * worked without a pointer.
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  onRowActivate,
  selectedKey = null,
  footer,
  empty,
}: DataTableProps<Row>) {
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: Row) => {
    if (event.target !== event.currentTarget) return;
    const current = event.currentTarget;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onRowActivate?.(row);
    } else if (event.key === "ArrowDown" || event.key === "j") {
      event.preventDefault();
      if (current.nextElementSibling instanceof HTMLElement) current.nextElementSibling.focus();
    } else if (event.key === "ArrowUp" || event.key === "k") {
      event.preventDefault();
      if (current.previousElementSibling instanceof HTMLElement) current.previousElementSibling.focus();
    }
  };

  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <div className="overflow-hidden rounded-lg border border-hairline bg-surface">
      <div className="scroll-under-header overflow-x-auto">
        <table className="w-full border-collapse text-dense">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-hairline bg-sunken">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    "h-9 px-3 text-micro font-medium whitespace-nowrap text-fg-3 uppercase",
                    column.align === "right" ? "text-right" : "text-left",
                    column.className,
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = rowKey(row);
              const selected = key === selectedKey;
              return (
                <tr
                  key={key}
                  tabIndex={onRowActivate ? 0 : undefined}
                  aria-selected={onRowActivate ? selected : undefined}
                  onClick={onRowActivate ? () => onRowActivate(row) : undefined}
                  onKeyDown={onRowActivate ? (event) => onKeyDown(event, row) : undefined}
                  className={cn(
                    "transition-ui h-9 border-b border-hairline last:border-b-0",
                    onRowActivate && "cursor-pointer hover:bg-hover focus-visible:bg-hover focus-visible:outline-offset-[-2px]",
                    selected && "bg-selected hover:bg-selected",
                  )}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cn(
                        "px-3 py-1.5 align-middle",
                        column.align === "right" ? "num text-right" : "text-left",
                        column.className,
                      )}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footer ? <div className="border-t border-hairline bg-sunken px-3 py-2 text-caption text-fg-2">{footer}</div> : null}
    </div>
  );
}
