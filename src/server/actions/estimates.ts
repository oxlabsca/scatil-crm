"use server";

import {
  createEstimateInput,
  estimateRefInput,
  returnEstimateInput,
  reviseEstimateInput,
  saveEstimateInput,
  sendEstimateInput,
} from "@/domain/schemas";
import { formatCentsExact } from "@/domain/money";
import { env } from "@/env";
import { formatDateLong } from "@/lib/dates";
import { sendEmail } from "@/lib/email";
import { workspaceAction } from "@/server/action-kit";
import {
  createEstimate,
  createEstimateRevision,
  returnEstimateToDraft,
  saveEstimateDraft,
  sendEstimate,
  submitEstimateForReview,
} from "@/server/repositories/estimates";

export const createEstimateAction = workspaceAction({
  name: "estimate.create",
  capability: "estimates.write",
  input: createEstimateInput,
  handler: createEstimate,
});

export const saveEstimateDraftAction = workspaceAction({
  name: "estimate.save_draft",
  capability: "estimates.write",
  input: saveEstimateInput,
  handler: saveEstimateDraft,
});

export const submitEstimateForReviewAction = workspaceAction({
  name: "estimate.submit_for_review",
  capability: "estimates.write",
  input: estimateRefInput,
  handler: submitEstimateForReview,
});

export const returnEstimateToDraftAction = workspaceAction({
  name: "estimate.return_to_draft",
  capability: "estimates.send",
  input: returnEstimateInput,
  handler: returnEstimateToDraft,
});

export const sendEstimateAction = workspaceAction({
  name: "estimate.send",
  capability: "estimates.send",
  input: sendEstimateInput,
  handler: async (context, input) => {
    const sent = await sendEstimate(context, input);
    // The raw token exists only in this response and in the email below. It is
    // not stored, so this is the one moment the link can be shown or copied.
    const url = `${env.BETTER_AUTH_URL}/p/${sent.token}`;

    // After commit: the proposal is sent whether or not the email goes out.
    // The outcome is reported so the rep knows to share the link by hand.
    const email =
      input.recipientEmail === null
        ? null
        : await sendEmail({
            to: input.recipientEmail,
            subject: `${context.workspace.name}: proposal ${sent.estimateNumber} for ${sent.companyName}`,
            paragraphs: [
              ...(input.message ? [input.message] : []),
              `${context.userName} at ${context.workspace.name} has sent you a proposal: ${sent.title}.`,
              `Total contract value: ${formatCentsExact(sent.totalContractValueCents, sent.currency)}. Valid until ${formatDateLong(sent.validUntil)}.`,
              "You can review the full scope, download a PDF, accept it or request changes from the link below.",
            ],
            action: { label: "Review proposal", url },
            idempotencyKey: `estimate-sent/${input.id}/${sent.versionNumber}`,
          });

    return {
      url,
      emailed: email?.delivered ?? false,
      emailError: email && !email.delivered ? email.reason : null,
    };
  },
});

export const createEstimateRevisionAction = workspaceAction({
  name: "estimate.revise",
  capability: "estimates.write",
  input: reviseEstimateInput,
  handler: createEstimateRevision,
});
