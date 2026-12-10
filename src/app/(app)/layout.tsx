import type { ReactNode } from "react";

import { AppShell } from "@/components/shell/app-shell";
import { requireWorkspaceAccess } from "@/lib/tenant-guard";
import { getAttentionCounts } from "@/server/repositories/follow-ups";
import { listMemberships } from "@/server/repositories/workspace";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // Every authenticated screen passes through this guard: no session goes to
  // sign-in, no workspace goes to onboarding.
  const context = await requireWorkspaceAccess();
  const [memberships, attention] = await Promise.all([
    listMemberships(context.userId),
    getAttentionCounts(context),
  ]);

  return (
    <AppShell
      user={{ name: context.userName, email: context.userEmail }}
      workspace={{ id: context.workspaceId, name: context.workspace.name }}
      role={context.role}
      memberships={memberships}
      attention={attention}
    >
      {children}
    </AppShell>
  );
}
