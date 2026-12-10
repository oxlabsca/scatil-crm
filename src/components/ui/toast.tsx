"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

import type { StatusTone } from "@/domain/labels";
import { cn } from "@/lib/cn";

interface Toast {
  id: number;
  tone: StatusTone;
  message: string;
}

interface ToastApi {
  notify: (message: string, tone?: StatusTone) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const toneClass: Record<StatusTone, string> = {
  neutral: "border-strong",
  info: "border-info-border",
  success: "border-success-border",
  warning: "border-warning-border",
  danger: "border-danger-border",
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const notify = useCallback((message: string, tone: StatusTone = "neutral") => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-2), { id, tone, message }]);
    // Errors stay longer: they usually need to be read twice.
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), tone === "danger" ? 8000 : 5000);
  }, []);

  const api = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        // A polite live region: messages are announced without stealing focus.
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === "danger" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto animate-enter rounded-md border bg-overlay px-3 py-2 text-dense text-fg shadow-popover",
              toneClass[toast.tone],
            )}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside <ToastProvider>");
  return api;
}
