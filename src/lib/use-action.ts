"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";

import type { DomainError, Result } from "@/domain/result";
import { useToast } from "@/components/ui/toast";

interface Options<T> {
  onSuccess?: (data: T) => void;
  successMessage?: string | ((data: T) => string);
  /** Field-level errors are shown inline by the form, so the toast is redundant there. */
  toastErrors?: boolean;
}

/**
 * Runs a Server Action and handles the parts every caller needs: a pending
 * flag, the typed error for inline display, a toast, and a router refresh so
 * server-rendered data on the page reflects the change.
 */
export function useAction<Input, T>(action: (input: Input) => Promise<Result<T>>, options: Options<T> = {}) {
  const router = useRouter();
  const { notify } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<DomainError | null>(null);
  const { onSuccess, successMessage, toastErrors = true } = options;

  const run = useCallback(
    (input: Input): Promise<Result<T>> =>
      new Promise((resolve) => {
        startTransition(async () => {
          const result = await action(input);
          if (result.ok) {
            setError(null);
            if (successMessage) {
              notify(typeof successMessage === "function" ? successMessage(result.data) : successMessage, "success");
            }
            onSuccess?.(result.data);
            router.refresh();
          } else {
            setError(result.error);
            if (toastErrors) {
              const reference = result.error.code === "INTERNAL_ERROR" && result.error.requestId ? ` Reference ${result.error.requestId.slice(0, 8)}.` : "";
              notify(`${result.error.message}${reference}`, "danger");
            }
            // A stale version means the screen is out of date: reload the data
            // so the next attempt carries the current version.
            if (result.error.code === "CONFLICT_STALE_VERSION") router.refresh();
          }
          resolve(result);
        });
      }),
    [action, notify, onSuccess, router, successMessage, toastErrors],
  );

  const fieldError = useCallback((name: string): string | undefined => error?.fieldErrors[name]?.[0], [error]);

  return { run, pending, error, fieldError, clearError: () => setError(null) };
}
