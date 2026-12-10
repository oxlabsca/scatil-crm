import { cn } from "@/lib/cn";

/**
 * A placeholder with the exact footprint of the content it stands in for.
 * Callers size it with the same height and width classes as the real element,
 * so nothing moves when data arrives.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse-soft rounded-xs bg-hover", className)} />;
}

export function TableSkeleton({ rows = 10, columns = 6 }: { rows?: number; columns?: number }) {
  return (
    <div className="overflow-hidden rounded-lg border border-hairline bg-surface" role="status" aria-label="Loading">
      <div className="flex h-9 items-center gap-4 border-b border-hairline bg-sunken px-3">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex h-9 items-center gap-4 border-b border-hairline px-3 last:border-b-0">
          {Array.from({ length: columns }, (_, index) => (
            <Skeleton key={index} className="h-3 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton({ cards = 0, rows = 10 }: { cards?: number; rows?: number }) {
  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex h-8 items-center justify-between">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-8 w-28" />
      </div>
      {cards > 0 ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: cards }, (_, index) => (
            <Skeleton key={index} className="h-[124px] rounded-lg" />
          ))}
        </div>
      ) : null}
      <TableSkeleton rows={rows} />
    </div>
  );
}
