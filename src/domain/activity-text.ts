import type { ActivityMetadata } from "@/db/schema";

import {
  DEAL_STAGE_LABELS,
  FOLLOW_UP_TYPE_LABELS,
  LEAD_SOURCE_LABELS,
  LEAD_STATUS_LABELS,
  STAKEHOLDER_ROLE_LABELS,
} from "./labels";
import { formatCents } from "./money";
import { firstYearValueCents } from "./pipeline-math";

const ref = (m: { estimateNumber: string; versionNumber: number }) => `${m.estimateNumber} v${m.versionNumber}`;

/**
 * One sentence of detail for a timeline row, derived from the typed payload.
 * The switch is exhaustive: adding an event kind to ActivityMetadata without a
 * case here is a compile error, so no event can render blank.
 */
export function describeActivity(metadata: ActivityMetadata, currency = "USD"): string | null {
  switch (metadata.kind) {
    case "lead.created":
      return `Source: ${LEAD_SOURCE_LABELS[metadata.source]}${metadata.capturedVia === "api" || metadata.capturedVia === "web_form" ? ", received through the API" : ""}`;
    case "lead.assigned":
      return metadata.toUserId === null ? "Unassigned" : "Assignee changed";
    case "lead.status_changed":
      return `${LEAD_STATUS_LABELS[metadata.from]} to ${LEAD_STATUS_LABELS[metadata.to]}${metadata.reason ? `: ${metadata.reason}` : ""}`;
    case "lead.converted":
      return `${metadata.companyWasCreated ? "New company" : "Matched existing company"}, ${metadata.contactWasCreated ? "new contact" : "existing contact"}, deal created`;
    case "company.created":
      return metadata.domain ?? metadata.name;
    case "company.updated":
    case "contact.updated":
      return `Changed: ${metadata.changedFields.join(", ")}`;
    case "company.archived":
      return metadata.reason;
    case "contact.created":
      return `${metadata.fullName}${metadata.stakeholderRole ? ` (${STAKEHOLDER_ROLE_LABELS[metadata.stakeholderRole]})` : ""}`;
    case "deal.created":
      return `First-year value ${formatCents(firstYearValueCents(metadata), currency)}`;
    case "deal.stage_changed":
      return `${DEAL_STAGE_LABELS[metadata.from]} to ${DEAL_STAGE_LABELS[metadata.to]} after ${metadata.daysInPreviousStage}d`;
    case "deal.value_changed":
      return `${formatCents(firstYearValueCents(metadata.previous), currency)} to ${formatCents(firstYearValueCents(metadata.next), currency)}`;
    case "deal.owner_changed":
      return "Owner changed";
    case "deal.closed_won":
      return `Sales cycle ${metadata.salesCycleDays}d`;
    case "deal.closed_lost":
      return `${metadata.reason}${metadata.competitorName ? `, to ${metadata.competitorName}` : ""}`;
    case "estimate.created":
    case "estimate.approved":
    case "estimate.superseded":
      return ref(metadata);
    case "estimate.version_created":
      return `${ref(metadata)}${metadata.reason ? `: ${metadata.reason}` : ""}`;
    case "estimate.submitted_for_review":
      return `${ref(metadata)}, ${formatCents(metadata.totalContractValueCents, currency)}`;
    case "estimate.sent":
      return `${ref(metadata)}, ${formatCents(metadata.totalContractValueCents, currency)} to ${metadata.recipientEmail}`;
    case "estimate.client_viewed":
      return `${ref(metadata)}, view ${metadata.viewCount}`;
    case "estimate.revision_requested":
    case "estimate.declined":
      return `${ref(metadata)}${metadata.note ? `: ${metadata.note}` : ""}`;
    case "estimate.accepted_signed":
      return `${ref(metadata)} signed by ${metadata.signerName}`;
    case "estimate.expired":
      return ref(metadata);
    case "follow_up.created":
      return FOLLOW_UP_TYPE_LABELS[metadata.type];
    case "follow_up.completed":
      return metadata.outcomeSummary ?? FOLLOW_UP_TYPE_LABELS[metadata.type];
    case "follow_up.snoozed":
    case "follow_up.cancelled":
      return FOLLOW_UP_TYPE_LABELS[metadata.type];
    case "follow_up.digest_sent":
      return `${metadata.itemCount} item${metadata.itemCount === 1 ? "" : "s"}`;
    case "note.added":
      return metadata.body;
    case "call.logged":
      return [metadata.durationMinutes ? `${metadata.durationMinutes} min` : null, metadata.summary].filter(Boolean).join(". ");
    case "email.logged":
      return `${metadata.subject}${metadata.summary ? `. ${metadata.summary}` : ""}`;
    case "meeting.logged":
      return metadata.summary;
  }
}
