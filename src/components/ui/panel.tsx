import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex min-h-8 flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-title font-semibold text-fg">{title}</h1>
        {subtitle ? <p className="num mt-0.5 text-dense text-fg-2">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Panel({
  title,
  actions,
  className,
  bodyClassName,
  children,
}: {
  title?: string;
  actions?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("min-w-0 rounded-lg border border-hairline bg-surface", className)}>
      {title ? (
        <header className="flex h-10 items-center justify-between gap-3 border-b border-hairline px-4">
          <h2 className="text-dense font-semibold text-fg">{title}</h2>
          {actions}
        </header>
      ) : null}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function MicroLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-micro font-medium text-fg-3 uppercase", className)}>{children}</p>;
}

/** Label/value pairs. A <dl> keeps the association available to screen readers. */
export function Facts({ items, columns = 2 }: { items: readonly { label: string; value: ReactNode }[]; columns?: 1 | 2 }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3", columns === 2 ? "grid-cols-2" : "grid-cols-1")}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-micro font-medium text-fg-3 uppercase">{item.label}</dt>
          <dd className="num mt-0.5 truncate text-dense text-fg">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
