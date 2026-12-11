"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/form";
import { authClient } from "@/lib/auth-client";

// Must match INVITE_TOKEN_HEADER in src/lib/auth.ts, which is server-only and cannot be imported here.
const INVITE_TOKEN_HEADER = "x-invite-token";

export interface InviteContext {
  token: string;
  email: string;
  workspaceName: string;
  roleLabel: string;
}

export function AuthForm({
  mode,
  signUpOpen,
  invite,
}: {
  mode: "sign-in" | "sign-up";
  /** Whether to offer the "create an account" link. False when sign-up is invitation-only. */
  signUpOpen: boolean;
  invite?: InviteContext | undefined;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signUp = mode === "sign-up";

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();
    setPending(true);
    setError(null);

    const result = signUp
      ? await authClient.signUp.email(
          { email, password, name },
          invite ? { headers: { [INVITE_TOKEN_HEADER]: invite.token } } : undefined,
        )
      : await authClient.signIn.email({ email, password });

    if (result.error) {
      setPending(false);
      setError(result.error.message ?? (signUp ? "Could not create the account." : "Email or password is incorrect."));
      return;
    }
    // The dashboard guard sends a member with no workspace on to onboarding.
    router.push("/dashboard");
    router.refresh();
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate={false}>
      <div>
        <h1 className="text-title font-semibold text-fg">{signUp ? "Create your account" : "Sign in"}</h1>
        <p className="mt-1 text-dense text-fg-2">
          {invite
            ? `You have been invited to join ${invite.workspaceName} as ${invite.roleLabel}.`
            : signUp
              ? "You will set up or join a workspace next."
              : "Use the email and password for your workspace."}
        </p>
      </div>
      {signUp ? (
        <Field label="Full name" htmlFor="name">
          <Input id="name" name="name" autoComplete="name" required maxLength={120} />
        </Field>
      ) : null}
      <Field label="Work email" htmlFor="email" hint={invite ? "The invitation is tied to this address." : undefined}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={invite?.email}
          readOnly={invite !== undefined}
          className={invite ? "bg-sunken" : undefined}
        />
      </Field>
      <Field label="Password" htmlFor="password" hint={signUp ? "At least 10 characters." : undefined}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={signUp ? "new-password" : "current-password"}
          minLength={signUp ? 10 : undefined}
          required
        />
      </Field>
      <FormError message={error} />
      <Button type="submit" variant="primary" pending={pending}>
        {signUp ? "Create account" : "Sign in"}
      </Button>
      {signUp || signUpOpen ? (
        <p className="text-dense text-fg-2">
          {signUp ? "Already have an account? " : "New here? "}
          <Link href={signUp ? "/sign-in" : "/sign-up"} className="font-medium text-accent-text underline-offset-2 hover:underline">
            {signUp ? "Sign in" : "Create an account"}
          </Link>
        </p>
      ) : (
        <p className="text-dense text-fg-3">New accounts are created from an invitation sent by a workspace owner.</p>
      )}
    </form>
  );
}
