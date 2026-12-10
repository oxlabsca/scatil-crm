"use server";

import { isIP } from "node:net";

import { headers } from "next/headers";

import { acceptEstimateInput, portalTokenInput, requestRevisionInput } from "@/domain/schemas";
import { isMemberOfWorkspace } from "@/lib/tenant-guard";
import { publicAction } from "@/server/action-kit";
import {
  acceptEstimate,
  getPublicEstimate,
  recordEstimateView,
  respondToEstimate,
} from "@/server/repositories/estimates";

// These actions are callable by anyone holding a share link. The 256-bit token
// is the credential: each action resolves the estimate from its hash and can
// touch nothing else.

async function clientIp(): Promise<string | null> {
  const forwarded = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return isIP(forwarded) === 0 ? null : forwarded;
}

export const recordEstimateViewAction = publicAction({
  name: "portal.view",
  input: portalTokenInput,
  handler: async ({ token }) => {
    const estimate = await getPublicEstimate(token);
    if (!estimate) return { recorded: false };
    // Staff previewing the client page must not look like client engagement.
    if (await isMemberOfWorkspace(estimate.workspaceId)) return { recorded: false };
    return { recorded: await recordEstimateView(token) };
  },
});

export const acceptEstimateAction = publicAction({
  name: "portal.accept",
  input: acceptEstimateInput,
  handler: async (input) =>
    acceptEstimate({
      token: input.token,
      signerName: input.signerName,
      signerEmail: input.signerEmail,
      signerIp: await clientIp(),
    }),
});

export const respondToEstimateAction = publicAction({
  name: "portal.respond",
  input: requestRevisionInput,
  handler: respondToEstimate,
});
