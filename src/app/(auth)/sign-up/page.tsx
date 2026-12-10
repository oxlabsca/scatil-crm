import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth/auth-form";
import { getSessionUser } from "@/lib/tenant-guard";

export const metadata: Metadata = { title: "Create account" };

export default async function Page() {
  if (await getSessionUser()) redirect("/dashboard");
  return <AuthForm mode="sign-up" />;
}
