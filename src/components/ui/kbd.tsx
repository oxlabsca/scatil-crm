import type { ReactNode } from "react";

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-xs border border-hairline bg-sunken px-1 font-mono text-micro tracking-normal text-fg-3">
      {children}
    </kbd>
  );
}
