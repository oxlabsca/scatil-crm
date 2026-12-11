import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth/auth-form";
import { env } from "@/env";
import { getSessionUser } from "@/lib/tenant-guard";

export const metadata: Metadata = { title: "Sign in" };

export default async function Page() {
  if (await getSessionUser()) redirect("/dashboard");
  return <AuthForm mode="sign-in" signUpOpen={!env.DISABLE_SIGNUP} />;
}
