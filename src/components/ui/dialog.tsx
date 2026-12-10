"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { cn } from "@/lib/cn";

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/**
 * Both overlays are a native <dialog> opened with showModal(). The platform
 * then provides what a hand-rolled modal usually gets wrong: focus is trapped
 * inside, the page behind is inert to pointer and assistive technology, Escape
 * closes it, and focus returns to the element that opened it.
 */
function useModal(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

function Header({ id, title, description, onClose }: { id: string; title: string; description?: string | undefined; onClose: () => void }) {
  return (
    <header className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-3.5">
      <div className="min-w-0">
        <h2 id={id} className="truncate text-title-sm font-semibold text-fg">
          {title}
        </h2>
        {description ? <p className="mt-0.5 text-dense text-fg-2">{description}</p> : null}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="transition-ui -mr-1.5 inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"
      >
        <X aria-hidden className="size-4" />
      </button>
    </header>
  );
}

export function Dialog({ open, onClose, title, description, children, footer, className }: OverlayProps) {
  const ref = useModal(open);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      // A click that lands on the <dialog> element itself is a click on the
      // backdrop: the content lives in a child that covers the whole box.
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={cn(
        "m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-hairline bg-overlay p-0 text-fg shadow-modal open:animate-enter",
        className,
      )}
    >
      {open ? (
        <div className="flex max-h-[calc(100dvh-4rem)] flex-col">
          <Header id={titleId} title={title} description={description} onClose={onClose} />
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? (
            <footer className="flex items-center justify-end gap-2 border-t border-hairline px-5 py-3">{footer}</footer>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}

/** A right-edge panel for inspecting a record without leaving the list behind it. */
export function SlideOverDrawer({ open, onClose, title, description, children, footer, className }: OverlayProps) {
  const ref = useModal(open);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={cn(
        "my-0 mr-0 ml-auto h-dvh max-h-dvh w-full max-w-[520px] border-l border-hairline bg-surface p-0 text-fg shadow-modal open:animate-slide-in",
        className,
      )}
    >
      {open ? (
        <div className="flex h-full flex-col">
          <Header id={titleId} title={title} description={description} onClose={onClose} />
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          {footer ? (
            <footer className="flex items-center justify-end gap-2 border-t border-hairline px-5 py-3">{footer}</footer>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}
