"use client";

import { Check, ChevronsUpDown, Search } from "lucide-react";
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { cn } from "@/lib/cn";

type SelectOption = { value: string; label: string; disabled: boolean };

type OptionProps = { value?: string | number; disabled?: boolean; children?: ReactNode };
type FragmentProps = { children?: ReactNode };

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<FragmentProps>(node)) return textOf(node.props.children);
  return "";
}

/**
 * Call sites describe their choices with ordinary <option> elements, exactly
 * as they would for a native select. They are read here and never rendered.
 */
function collectOptions(children: ReactNode): SelectOption[] {
  const options: SelectOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment && isValidElement<FragmentProps>(child)) {
      options.push(...collectOptions(child.props.children));
      return;
    }
    if (child.type === "option" && isValidElement<OptionProps>(child)) {
      const label = textOf(child.props.children);
      options.push({
        value: child.props.value === undefined ? label : String(child.props.value),
        label,
        disabled: child.props.disabled === true,
      });
    }
  });
  return options;
}

// "Zoë" is found by typing "zoe"; case and combining marks never block a match.
const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const POPOVER_GAP = 4;
const POPOVER_MAX_HEIGHT = 320;
const VIEWPORT_MARGIN = 8;

/**
 * A searchable single-select. The list lives in the browser's top layer
 * (the Popover API), so it is never clipped by a scrolling drawer or a modal
 * dialog, and Esc closes the list before it closes the dialog around it.
 */
export function Select({
  id,
  value,
  onValueChange,
  children,
  placeholder = "Select",
  searchPlaceholder = "Search",
  disabled = false,
  invalid = false,
  size = "md",
  autoFocus = false,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string | undefined;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  /** Shown on the trigger when no option matches `value`. */
  placeholder?: string | undefined;
  searchPlaceholder?: string | undefined;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  size?: "sm" | "md" | undefined;
  autoFocus?: boolean | undefined;
  className?: string | undefined;
  "aria-label"?: string | undefined;
}) {
  const generatedId = useId();
  const triggerId = id ?? `${generatedId}-trigger`;
  const popoverId = `${generatedId}-popover`;
  const listId = `${generatedId}-list`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const options = useMemo(() => collectOptions(children), [children]);
  const selected = options.find((option) => option.value === value);
  const matches = useMemo(() => {
    const needle = fold(query.trim());
    return needle === "" ? options : options.filter((option) => fold(option.label).includes(needle));
  }, [options, query]);

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;
    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - POPOVER_GAP - VIEWPORT_MARGIN;
    const above = rect.top - POPOVER_GAP - VIEWPORT_MARGIN;
    // Open downward unless the list would be cramped there and has more room above.
    const flip = below < Math.min(POPOVER_MAX_HEIGHT, 200) && above > below;
    const width = Math.max(rect.width, 208);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), window.innerWidth - width - VIEWPORT_MARGIN);
    popover.style.width = `${width}px`;
    popover.style.left = `${left}px`;
    popover.style.maxHeight = `${Math.max(120, Math.min(POPOVER_MAX_HEIGHT, flip ? above : below))}px`;
    if (flip) {
      popover.style.top = "auto";
      popover.style.bottom = `${window.innerHeight - rect.top + POPOVER_GAP}px`;
    } else {
      popover.style.bottom = "auto";
      popover.style.top = `${rect.bottom + POPOVER_GAP}px`;
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    // Capture phase: the trigger may sit inside any number of scroll containers.
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const item = listRef.current?.querySelector(`[data-index="${activeIndex}"]`);
    if (item instanceof HTMLElement) item.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const show = (seed = "") => {
    const popover = popoverRef.current;
    if (!popover || disabled || popover.matches(":popover-open")) return;
    setQuery(seed);
    const start = seed === "" ? options.findIndex((option) => option.value === value) : 0;
    setActiveIndex(Math.max(0, start));
    popover.showPopover();
  };

  const hide = () => {
    const popover = popoverRef.current;
    if (popover?.matches(":popover-open")) popover.hidePopover();
    triggerRef.current?.focus();
  };

  const choose = (option: SelectOption | undefined) => {
    if (!option || option.disabled) return;
    hide();
    if (option.value !== value) onValueChange(option.value);
  };

  const step = (direction: 1 | -1) => {
    if (matches.length === 0) return;
    let next = activeIndex;
    for (let attempts = 0; attempts < matches.length; attempts += 1) {
      next = (next + direction + matches.length) % matches.length;
      if (!matches[next]?.disabled) break;
    }
    setActiveIndex(next);
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(0, matches.length - 1));
    } else if (event.key === "Enter") {
      // Never let Enter fall through to the surrounding form's submit.
      event.preventDefault();
      choose(matches[activeIndex]);
    } else if (event.key === "Tab") {
      hide();
    }
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      show();
    } else if (event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // Typing on the closed control starts a search, as a native select would.
      event.preventDefault();
      show(event.key);
    }
  };

  const activeOptionId = matches[activeIndex] ? `${listId}-${activeIndex}` : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        disabled={disabled}
        autoFocus={autoFocus}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onTriggerKeyDown}
        className={cn(
          "transition-ui flex w-full min-w-0 items-center justify-between gap-2 rounded-sm border border-control bg-surface text-left text-fg hover:border-fg-3 disabled:cursor-not-allowed disabled:bg-sunken disabled:opacity-60 aria-expanded:border-accent aria-[invalid=true]:border-danger-fg",
          size === "sm" ? "h-7 px-2 text-caption" : "h-8 px-2.5 text-body",
          className,
        )}
      >
        <span className={cn("truncate", selected ? null : "text-fg-3")}>{selected ? selected.label : placeholder}</span>
        <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-fg-3" />
      </button>
      <div
        ref={popoverRef}
        id={popoverId}
        // "auto" gives outside-click and Esc dismissal from the platform, and
        // stacks correctly above a modal dialog that contains the trigger.
        popover="auto"
        onToggle={(event) => setOpen(event.newState === "open")}
        className="animate-enter fixed inset-auto m-0 flex-col overflow-hidden rounded-md border border-strong bg-overlay p-0 text-fg shadow-popover [&:popover-open]:flex"
      >
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-hairline px-2.5">
          <Search aria-hidden className="size-3.5 shrink-0 text-fg-3" />
          <input
            ref={searchRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            aria-label={searchPlaceholder}
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={searchPlaceholder}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onSearchKeyDown}
            className="h-full min-w-0 flex-1 bg-transparent text-dense text-fg outline-none placeholder:text-fg-3"
          />
        </div>
        <ul ref={listRef} id={listId} role="listbox" aria-labelledby={triggerId} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
          {matches.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                data-index={index}
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                onPointerMove={() => {
                  if (!option.disabled && index !== activeIndex) setActiveIndex(index);
                }}
                // Keep focus in the search field so the keyboard keeps working after a click.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
                className={cn(
                  "flex min-h-8 cursor-default items-center justify-between gap-3 rounded-xs px-2 py-1 text-dense",
                  option.disabled ? "text-fg-3" : "text-fg",
                  index === activeIndex && !option.disabled ? "bg-selected" : null,
                )}
              >
                <span className={cn("min-w-0 break-words", isSelected ? "font-medium" : null)}>{option.label}</span>
                {isSelected ? <Check aria-hidden className="size-3.5 shrink-0 text-accent" /> : null}
              </li>
            );
          })}
          {matches.length === 0 ? <li className="px-2 py-3 text-center text-dense text-fg-3">No matches</li> : null}
        </ul>
      </div>
    </>
  );
}
