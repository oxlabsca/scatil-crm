import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-title-sm font-semibold text-fg">Scatil CRM</p>
        <div className="rounded-lg border border-hairline bg-surface p-6">{children}</div>
      </div>
    </div>
  );
}
