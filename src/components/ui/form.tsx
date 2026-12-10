import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

// `border-control` (not the hairline) on anything a person types into or
// toggles: WCAG 1.4.11 requires 3:1 for the boundary of an input.
const control =
  "w-full rounded-sm border border-control bg-surface px-2.5 text-body text-fg placeholder:text-fg-3 transition-ui hover:border-fg-3 disabled:cursor-not-allowed disabled:bg-sunken disabled:opacity-60 aria-[invalid=true]:border-danger-fg";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, "h-8", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(control, "min-h-20 py-1.5 leading-5", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(control, "h-8 appearance-auto pr-1", className)} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({
  label,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode }) {
  return (
    <label className={cn("inline-flex min-h-6 cursor-pointer items-center gap-2 text-dense text-fg", className)}>
      <input type="checkbox" className="size-4 rounded-xs border-control accent-(--accent)" {...rest} />
      {label}
    </label>
  );
}

/**
 * Label, control and error as one unit. The error is linked with
 * aria-describedby by the caller passing the same `id`, and announced because
 * it renders inside role="alert".
 */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string | undefined;
  hint?: string | undefined;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-caption font-medium text-fg-2">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" id={`${htmlFor}-error`} className="text-caption text-danger-fg">
          {error}
        </p>
      ) : hint ? (
        <p className="text-caption text-fg-3">{hint}</p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-sm border border-danger-border bg-danger-bg px-2.5 py-1.5 text-dense text-danger-fg">
      {message}
    </p>
  );
}
