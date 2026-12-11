import { SERVICE_BG, STAGE_BG } from "@/components/data-colors";
import { Badge } from "@/components/ui/badge";
import type { DealStage, EstimateStatus, LeadStatus, ServiceModel } from "@/db/schema";
import {
  DEAL_STAGE_LABELS,
  DEAL_STAGE_TONES,
  ESTIMATE_STATUS_LABELS,
  ESTIMATE_STATUS_TONES,
  LEAD_STATUS_LABELS,
  LEAD_STATUS_TONES,
  SERVICE_MODEL_LABELS,
} from "@/domain/labels";
import { formatCents, formatCentsCompact, formatCentsExact } from "@/domain/money";
import { evaluateSla } from "@/domain/pipeline-math";
import { cn } from "@/lib/cn";

export const LeadStatusBadge = ({ status }: { status: LeadStatus }) => (
  <Badge tone={LEAD_STATUS_TONES[status]}>{LEAD_STATUS_LABELS[status]}</Badge>
);

// Won and lost keep their semantic tone; the four open stages share a neutral
// chip and are told apart by the stage colour of the dot plus the label.
export const DealStageBadge = ({ stage }: { stage: DealStage }) =>
  stage === "closed_won" || stage === "closed_lost" ? (
    <Badge tone={DEAL_STAGE_TONES[stage]}>{DEAL_STAGE_LABELS[stage]}</Badge>
  ) : (
    <Badge tone="neutral" swatch={STAGE_BG[stage]} className="bg-surface text-fg">
      {DEAL_STAGE_LABELS[stage]}
    </Badge>
  );

export const ServiceBadge = ({ model }: { model: ServiceModel }) => (
  <Badge tone="neutral" swatch={SERVICE_BG[model]} className="bg-surface text-fg-2">
    {SERVICE_MODEL_LABELS[model]}
  </Badge>
);

export const EstimateStatusBadge = ({ status }: { status: EstimateStatus }) => (
  <Badge tone={ESTIMATE_STATUS_TONES[status]}>{ESTIMATE_STATUS_LABELS[status]}</Badge>
);

/**
 * The triage SLA, computed from timestamps at the moment of rendering. There
 * is no stored "breached" flag to go stale between cron runs.
 */
export function SlaBadge({
  slaDueAt,
  firstContactedAt,
  slaWindowHours,
  now,
}: {
  slaDueAt: Date;
  firstContactedAt: Date | null;
  slaWindowHours: number;
  now: Date;
}) {
  const sla = evaluateSla(slaDueAt, firstContactedAt, slaWindowHours, now);
  if (sla.state === "met") return <Badge tone="success">Responded</Badge>;
  const hours = Math.abs(sla.hoursRemaining ?? 0);
  const span = hours >= 48 ? `${Math.floor(hours / 24)}d` : `${hours}h`;
  if (sla.state === "breached") return <Badge tone="danger">Breached {span}</Badge>;
  if (sla.state === "due_soon") return <Badge tone="warning">Due in {span}</Badge>;
  return <Badge tone="neutral">{span} left</Badge>;
}

export function Money({
  cents,
  currency = "USD",
  format = "whole",
  className,
}: {
  cents: number;
  currency?: string;
  format?: "whole" | "exact" | "compact";
  className?: string;
}) {
  const text =
    format === "exact"
      ? formatCentsExact(cents, currency)
      : format === "compact"
        ? formatCentsCompact(cents, currency)
        : formatCents(cents, currency);
  return <span className={cn("num", className)}>{text}</span>;
}

/** "$48,000 + $26,000/mo x 12": one-time and recurring value are never blended into one figure. */
export function DealValue({
  oneTimeValueCents,
  monthlyRetainerCents,
  retainerMonths,
  currency = "USD",
}: {
  oneTimeValueCents: number;
  monthlyRetainerCents: number;
  retainerMonths: number;
  currency?: string;
}) {
  const parts: string[] = [];
  if (oneTimeValueCents > 0 || monthlyRetainerCents === 0) parts.push(formatCents(oneTimeValueCents, currency));
  if (monthlyRetainerCents > 0) parts.push(`${formatCents(monthlyRetainerCents, currency)}/mo × ${retainerMonths}`);
  return <span className="num">{parts.join(" + ")}</span>;
}
