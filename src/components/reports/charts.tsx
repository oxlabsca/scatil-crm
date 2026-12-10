import type { ReactNode } from "react";

import { formatCentsCompact } from "@/domain/money";
import { formatMonthKey } from "@/lib/dates";

// Charts are plain server-rendered SVG: no chart library, no client JavaScript.
// Every chart sits above a table of the same numbers, so the figures are
// available to screen readers and to anyone who wants the exact value.

/** Horizontal bars for a ranked or ordered list. `max` sets the full-width value. */
export function BarList({
  rows,
  max,
  label,
}: {
  rows: readonly { key: string; label: string; value: number; display: ReactNode; note?: ReactNode }[];
  max: number;
  label: string;
}) {
  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between gap-3 text-dense">
            <span className="truncate text-fg">{row.label}</span>
            <span className="num shrink-0 font-medium text-fg">{row.display}</span>
          </div>
          <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="mt-1 h-1.5 w-full" aria-hidden>
            <rect x="0" y="0" width="100" height="4" rx="1" className="fill-hover" />
            <rect x="0" y="0" width={max === 0 ? 0 : Math.max(0.5, (row.value / max) * 100)} height="4" rx="1" className="fill-fg-2" />
          </svg>
          {row.note ? <p className="num mt-0.5 text-caption text-fg-3">{row.note}</p> : null}
        </li>
      ))}
    </ul>
  );
}

export interface StackedMonth {
  month: string;
  segments: readonly number[];
}

const SEGMENT_FILL = ["fill-fg", "fill-fg-2", "fill-fg-3", "fill-strong"] as const;

/** Stacked columns per month. Segment order and labels are given by `legend`. */
export function StackedColumns({
  months,
  legend,
  currency,
  label,
}: {
  months: readonly StackedMonth[];
  legend: readonly string[];
  currency: string;
  label: string;
}) {
  const width = 640;
  const height = 200;
  const top = 12;
  const bottom = 26;
  const left = 52;
  const plotHeight = height - top - bottom;
  const totals = months.map((month) => month.segments.reduce((sum, value) => sum + value, 0));
  const max = Math.max(1, ...totals);
  const step = (width - left) / Math.max(1, months.length);
  const barWidth = Math.min(56, step * 0.56);
  const ticks = [0, 0.5, 1];

  return (
    <figure>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={label}>
        {ticks.map((tick) => {
          const y = top + plotHeight * (1 - tick);
          return (
            <g key={tick}>
              <line x1={left} x2={width} y1={y} y2={y} className="stroke-hairline" strokeWidth="1" />
              <text x={left - 8} y={y + 3} textAnchor="end" className="num fill-fg-3" fontSize="10">
                {formatCentsCompact(Math.round(max * tick), currency)}
              </text>
            </g>
          );
        })}
        {months.map((month, index) => {
          const x = left + step * index + (step - barWidth) / 2;
          let offset = 0;
          return (
            <g key={month.month}>
              {month.segments.map((value, segment) => {
                const barHeight = (value / max) * plotHeight;
                const y = top + plotHeight - offset - barHeight;
                offset += barHeight;
                // A 1px gap between segments keeps adjacent greys distinguishable.
                return barHeight > 0 ? (
                  <rect key={segment} x={x} y={y + 0.5} width={barWidth} height={Math.max(0, barHeight - 1)} rx="1.5" className={SEGMENT_FILL[segment] ?? "fill-fg-3"}>
                    <title>{`${formatMonthKey(month.month)} · ${legend[segment] ?? ""}: ${formatCentsCompact(value, currency)}`}</title>
                  </rect>
                ) : null;
              })}
              <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" className="num fill-fg-3" fontSize="10">
                {formatMonthKey(month.month)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-fg-2">
        {legend.map((name, index) => (
          <span key={name} className="inline-flex items-center gap-1.5">
            <svg viewBox="0 0 8 8" className="size-2" aria-hidden>
              <rect width="8" height="8" rx="1.5" className={SEGMENT_FILL[index] ?? "fill-fg-3"} />
            </svg>
            {name}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** A funnel drawn as centred bars whose widths are each stage's share of the first. */
export function Funnel({ stages, label }: { stages: readonly { key: string; label: string; value: number }[]; label: string }) {
  const first = stages[0]?.value ?? 0;
  const rowHeight = 34;
  const width = 640;
  const labelWidth = 150;
  const plot = width - labelWidth - 56;
  return (
    <svg viewBox={`0 0 ${width} ${stages.length * rowHeight}`} className="h-auto w-full" role="img" aria-label={label}>
      {stages.map((stage, index) => {
        const share = first === 0 ? 0 : stage.value / first;
        const barWidth = Math.max(2, plot * share);
        const y = index * rowHeight;
        return (
          <g key={stage.key}>
            <text x="0" y={y + 20} className="fill-fg-2" fontSize="12">
              {stage.label}
            </text>
            <rect x={labelWidth} y={y + 7} width={plot} height={18} rx="2" className="fill-hover" />
            <rect x={labelWidth} y={y + 7} width={barWidth} height={18} rx="2" className="fill-fg-2" />
            <text x={labelWidth + plot + 10} y={y + 20} className="num fill-fg" fontSize="12" fontWeight="600">
              {stage.value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ReportTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: readonly { label: string; numeric?: boolean }[];
  rows: readonly { key: string; cells: readonly ReactNode[] }[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-dense">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-hairline">
            {head.map((column) => (
              <th key={column.label} scope="col" className={`h-8 px-2 text-micro font-medium whitespace-nowrap text-fg-3 uppercase ${column.numeric ? "text-right" : "text-left"}`}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-hairline last:border-b-0">
              {row.cells.map((cell, index) => (
                <td key={index} className={`h-8 px-2 ${head[index]?.numeric ? "num text-right text-fg" : "text-left text-fg-2"}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
