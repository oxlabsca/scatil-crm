import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { OnboardingForm } from "@/components/auth/onboarding-form";
import { getSessionUser } from "@/lib/tenant-guard";
import { listMemberships } from "@/server/repositories/workspace";

export const metadata: Metadata = { title: "Set up your workspace" };

export default async function OnboardingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  // Someone who already belongs to a workspace has nothing to set up here.
  if ((await listMemberships(user.id)).length > 0) redirect("/dashboard");

  const firstName = user.name.split(/\s+/)[0] ?? "";
  return <OnboardingForm suggestedName={firstName ? `${firstName}'s agency` : ""} />;
}
