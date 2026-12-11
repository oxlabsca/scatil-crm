"use client";

import {
  BarChart3,
  Building2,
  ChevronsUpDown,
  CircleDot,
  FileText,
  Inbox,
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Target,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { Kbd } from "@/components/ui/kbd";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { WorkspaceRole } from "@/db/schema";
import { WORKSPACE_ROLE_LABELS } from "@/domain/labels";
import { can } from "@/domain/permissions";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { useAction } from "@/lib/use-action";
import { createWorkspaceAction, switchWorkspaceAction } from "@/server/actions/workspace";
import type { AttentionCounts } from "@/server/repositories/follow-ups";
import type { WorkspaceMembership } from "@/server/repositories/workspace";

import { CommandPalette, type PaletteAction } from "./command-palette";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  chord: string;
}

const NAV: readonly NavItem[] = [
  { href: "/inbox", label: "Inbox", icon: Inbox, chord: "i" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, chord: "d" },
  { href: "/leads", label: "Leads", icon: CircleDot, chord: "l" },
  { href: "/deals", label: "Deals", icon: Target, chord: "p" },
  { href: "/companies", label: "Companies", icon: Building2, chord: "c" },
  { href: "/estimates", label: "Estimates", icon: FileText, chord: "e" },
  { href: "/reports", label: "Reports", icon: BarChart3, chord: "r" },
  { href: "/settings", label: "Settings", icon: Settings, chord: "s" },
];

const SHORTCUTS: readonly { label: string; keys: readonly string[] }[] = [
  { label: "Command palette", keys: ["⌘", "K"] },
  { label: "Search", keys: ["/"] },
  { label: "New lead", keys: ["C"] },
  { label: "New deal", keys: ["D"] },
  { label: "Go to a section", keys: ["G", "then its letter"] },
  { label: "Next / previous row", keys: ["J", "K"] },
  { label: "Open the focused row", keys: ["Enter"] },
  { label: "Collapse sidebar", keys: ["⌘", "\\"] },
  { label: "Show this list", keys: ["?"] },
  { label: "Close", keys: ["Esc"] },
];

const SIDEBAR_STORAGE_KEY = "crm-sidebar-collapsed";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function AppShell({
  user,
  workspace,
  role,
  memberships,
  attention,
  children,
}: {
  user: { name: string; email: string };
  workspace: { id: string; name: string };
  role: WorkspaceRole;
  memberships: readonly WorkspaceMembership[];
  attention: AttentionCounts;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const chordStartedAt = useRef(0);

  const canWriteLeads = can(role, "leads.write");
  const canWriteDeals = can(role, "deals.write");

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1");
    } catch {
      // Storage unavailable: keep the default expanded sidebar.
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((current) => {
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, current ? "0" : "1");
      } catch {
        // The preference simply does not persist.
      }
      return !current;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Cmd/Ctrl+K works everywhere, including inside inputs.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((current) => !current);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      // Single-key shortcuts must never fire while someone is typing or while
      // a dialog owns the keyboard (WCAG 2.1.4 Character Key Shortcuts).
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target) || document.querySelector("dialog[open]")) return;

      const key = event.key.toLowerCase();
      const now = Date.now();
      if (now - chordStartedAt.current < 1000) {
        chordStartedAt.current = 0;
        const target = NAV.find((item) => item.chord === key);
        if (target) {
          event.preventDefault();
          router.push(target.href);
        }
        return;
      }
      if (key === "g") {
        chordStartedAt.current = now;
      } else if (key === "/") {
        event.preventDefault();
        setPaletteOpen(true);
      } else if (key === "c" && canWriteLeads) {
        event.preventDefault();
        router.push("/leads?capture=true");
      } else if (key === "d" && canWriteDeals) {
        event.preventDefault();
        router.push("/deals?create=true");
      } else if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canWriteDeals, canWriteLeads, router, toggleSidebar]);

  const paletteActions: PaletteAction[] = [
    ...(canWriteLeads ? [{ id: "new-lead", label: "New lead", keys: ["C"], href: "/leads?capture=true" }] : []),
    ...(canWriteDeals ? [{ id: "new-deal", label: "New deal", keys: ["D"], href: "/deals?create=true" }] : []),
    ...(can(role, "estimates.write") ? [{ id: "new-estimate", label: "New estimate", href: "/estimates/new" }] : []),
    ...(can(role, "companies.write") ? [{ id: "new-company", label: "New company", href: "/companies?create=true" }] : []),
    ...NAV.map((item) => ({ id: `go-${item.href}`, label: `Go to ${item.label}`, keys: ["G", item.chord.toUpperCase()], href: item.href })),
  ];

  const attentionTotal = attention.overdueFollowUps + attention.slaBreachedLeads;

  return (
    <div className="flex min-h-dvh bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-sm focus:bg-overlay focus:px-3 focus:py-1.5 focus:text-dense"
      >
        Skip to content
      </a>

      <nav
        aria-label="Primary"
        className={cn(
          "transition-ui sticky top-0 flex h-dvh shrink-0 flex-col border-r border-hairline bg-sidebar",
          collapsed ? "w-13" : "w-60",
        )}
      >
        <div className="flex h-12 items-center border-b border-hairline px-2">
          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            aria-label={`Workspace: ${workspace.name}. Switch workspace`}
            className="transition-ui flex h-8 min-w-0 flex-1 items-center gap-2 rounded-sm px-1.5 text-left hover:bg-hover"
          >
            <span
              aria-hidden
              className="flex size-5 shrink-0 items-center justify-center rounded-xs bg-accent text-micro font-semibold tracking-normal text-accent-fg"
            >
              {workspace.name.charAt(0).toUpperCase()}
            </span>
            {collapsed ? null : (
              <>
                <span className="min-w-0 flex-1 truncate text-dense font-semibold text-fg">{workspace.name}</span>
                <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-fg-3" />
              </>
            )}
          </button>
        </div>

        <div className="p-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search or run a command"
            className="transition-ui flex h-8 w-full items-center gap-2 rounded-sm border border-hairline bg-surface px-2 text-dense text-fg-3 hover:border-strong"
          >
            <Search aria-hidden className="size-3.5 shrink-0" />
            {collapsed ? null : (
              <>
                <span className="flex-1 text-left">Search</span>
                <Kbd>⌘K</Kbd>
              </>
            )}
          </button>
        </div>

        <ul className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            const count = item.href === "/inbox" ? attention.overdueFollowUps : item.href === "/leads" ? attention.slaBreachedLeads : 0;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    "transition-ui flex h-8 items-center gap-2.5 rounded-sm px-2 text-dense",
                    active ? "bg-accent-soft font-medium text-fg" : "text-fg-2 hover:bg-hover hover:text-fg",
                  )}
                >
                  <Icon aria-hidden className={cn("size-4 shrink-0", active ? "text-accent-text" : null)} strokeWidth={1.75} />
                  {collapsed ? (
                    count > 0 ? <span className="sr-only">{count} need attention</span> : null
                  ) : (
                    <>
                      <span className="flex-1 truncate">{item.label}</span>
                      {count > 0 ? (
                        <Badge tone="danger" dot={false}>
                          {count}
                          <span className="sr-only"> need attention</span>
                        </Badge>
                      ) : null}
                    </>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col gap-2 border-t border-hairline p-2">
          {collapsed ? null : (
            <div className="flex min-w-0 items-center gap-2 px-1.5">
              <Avatar name={user.name} size="md" />
              <div className="min-w-0">
                <p className="truncate text-dense font-medium text-fg">{user.name}</p>
                <p className="truncate text-caption text-fg-3">{WORKSPACE_ROLE_LABELS[role]}</p>
              </div>
            </div>
          )}
          <div className={cn("flex items-center gap-1", collapsed && "flex-col")}>
            <ThemeToggle />
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              className="transition-ui inline-flex size-7 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"
            >
              <PanelLeft aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Sign out"
              onClick={async () => {
                await authClient.signOut();
                router.push("/sign-in");
                router.refresh();
              }}
              className="transition-ui inline-flex size-7 items-center justify-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg"
            >
              <LogOut aria-hidden className="size-4" />
            </button>
          </div>
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-10 flex h-12 items-center justify-between gap-3 border-b border-hairline bg-canvas px-6">
          {/* The SLA / overdue indicator: always visible, always current, one click from the work. */}
          {attentionTotal > 0 ? (
            <Link
              href={attention.overdueFollowUps > 0 ? "/inbox" : "/leads?status=unassigned"}
              className="transition-ui num inline-flex h-7 items-center gap-2 rounded-sm border border-danger-border bg-danger-bg px-2 text-caption font-medium text-danger-fg hover:border-danger-fg"
            >
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {[
                attention.overdueFollowUps > 0 ? `${attention.overdueFollowUps} overdue` : null,
                attention.slaBreachedLeads > 0 ? `${attention.slaBreachedLeads} SLA breached` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Link>
          ) : (
            <span className="num inline-flex h-7 items-center gap-2 rounded-sm border border-hairline px-2 text-caption text-fg-3">
              <span aria-hidden className="size-1.5 rounded-full bg-success-fg" />
              Nothing overdue
            </span>
          )}
          <div className="flex items-center gap-2">
            {canWriteLeads ? (
              <LinkButton href="/leads?capture=true" variant="primary">
                <Plus aria-hidden className="size-3.5" />
                New lead
                <span className="sr-only">(shortcut C)</span>
              </LinkButton>
            ) : null}
          </div>
        </div>
        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} actions={paletteActions} />
      <WorkspaceSwitcher
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        activeId={workspace.id}
        memberships={memberships}
      />
      <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts">
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-dense">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.label} className="contents">
              <dt className="text-fg-2">{shortcut.label}</dt>
              <dd className="flex justify-end gap-1">
                {shortcut.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </div>
  );
}

function WorkspaceSwitcher({
  open,
  onClose,
  activeId,
  memberships,
}: {
  open: boolean;
  onClose: () => void;
  activeId: string;
  memberships: readonly WorkspaceMembership[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const afterChange = () => {
    onClose();
    // A different tenant: every cached screen is now wrong, so start clean.
    router.push("/dashboard");
    router.refresh();
  };
  const switcher = useAction(switchWorkspaceAction, { onSuccess: afterChange });
  const creator = useAction(createWorkspaceAction, { onSuccess: afterChange, successMessage: "Workspace created" });

  return (
    <Dialog open={open} onClose={onClose} title="Workspaces" description="Each workspace has its own pipeline, members and settings.">
      <ul className="flex flex-col gap-1">
        {memberships.map((membership) => (
          <li key={membership.id}>
            <button
              type="button"
              disabled={switcher.pending || membership.id === activeId}
              onClick={() => switcher.run({ workspaceId: membership.id })}
              className={cn(
                "transition-ui flex h-10 w-full items-center justify-between gap-3 rounded-sm border px-3 text-left text-dense",
                membership.id === activeId ? "border-accent bg-selected" : "border-hairline hover:bg-hover",
              )}
            >
              <span className="truncate font-medium text-fg">{membership.name}</span>
              <span className="shrink-0 text-caption text-fg-3">
                {membership.id === activeId ? "Current · " : ""}
                {WORKSPACE_ROLE_LABELS[membership.role]}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-5 flex flex-col gap-3 border-t border-hairline pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void creator.run({ name });
        }}
      >
        <Field label="Create a workspace" htmlFor="new-workspace-name" error={creator.fieldError("name")}>
          <Input
            id="new-workspace-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Agency name"
            maxLength={80}
            required
          />
        </Field>
        <FormError message={creator.error && Object.keys(creator.error.fieldErrors).length === 0 ? creator.error.message : null} />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" pending={creator.pending}>
            Create workspace
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
