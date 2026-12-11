import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth/auth-form";
import { WORKSPACE_ROLE_LABELS } from "@/domain/labels";
import { env } from "@/env";
import { getSessionUser } from "@/lib/tenant-guard";
import { hasAnyUser, previewInvitation } from "@/server/repositories/invitations";

export const metadata: Metadata = { title: "Create account" };

export default async function Page({ searchParams }: { searchParams: Promise<{ invite?: string | string[] }> }) {
  if (await getSessionUser()) redirect("/dashboard");

  const { invite } = await searchParams;
  const token = typeof invite === "string" && invite.trim() !== "" ? invite.trim() : null;

  if (token) {
    const invitation = await previewInvitation(token);
    if (!invitation) {
      return (
        <Notice title="This invitation link is no longer valid">
          It may have been used already, replaced by a newer invitation, revoked or left for more than 7 days. Ask a workspace owner to send a new one.
        </Notice>
      );
    }
    return (
      <AuthForm
        mode="sign-up"
        signUpOpen
        invite={{ token, email: invitation.email, workspaceName: invitation.workspaceName, roleLabel: WORKSPACE_ROLE_LABELS[invitation.role] }}
      />
    );
  }

  // With sign-up switched off, the form stays available only until the first
  // account exists: that is how the person installing the CRM gets in.
  if (env.DISABLE_SIGNUP && (await hasAnyUser())) {
    return (
      <Notice title="Sign-up is by invitation">
        New accounts are created from an invitation link sent by a workspace owner. If you were invited, open the link in that email.
      </Notice>
    );
  }
  return <AuthForm mode="sign-up" signUpOpen />;
}

function Notice({ title, children }: { title: string; children: string }) {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-title font-semibold text-fg">{title}</h1>
      <p className="text-dense text-fg-2">{children}</p>
      <p className="text-dense text-fg-2">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-accent-text underline-offset-2 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
