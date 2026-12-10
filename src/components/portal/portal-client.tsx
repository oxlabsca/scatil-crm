"use client";

import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { EstimateBreakdown } from "@/components/estimates/estimate-breakdown";
import { Money } from "@/components/status";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Textarea } from "@/components/ui/form";
import { computeEstimateTotals } from "@/domain/money";
import type { DomainError } from "@/domain/result";
import { acceptEstimateAction, recordEstimateViewAction, respondToEstimateAction } from "@/server/actions/portal";
import type { PublicEstimate } from "@/server/repositories/estimates";

/**
 * Records one client view after the page has been visible for three seconds.
 * A link-preview bot or mail scanner fetches the HTML but never runs this, so
 * "Client viewed" means a person actually had the proposal on screen.
 */
function useViewBeacon(token: string, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        timer = window.setTimeout(() => void recordEstimateViewAction({ token }), 3000);
      }
    };
    arm();
    document.addEventListener("visibilitychange", arm);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", arm);
    };
  }, [enabled, token]);
}

export function PortalProposal({
  token,
  estimate,
  actionable,
  children,
}: {
  token: string;
  estimate: PublicEstimate;
  actionable: boolean;
  /** Rendered between the pricing and the action bar (assumptions and terms). */
  children?: ReactNode;
}) {
  const router = useRouter();
  useViewBeacon(token, actionable);

  // Optional add-ons can be toggled to explore the price. This is a local
  // what-if only: the sent version is immutable, so nothing here is saved.
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(estimate.lines.filter((line) => line.optionalItem).map((line) => [line.id, line.isSelected])),
  );
  const lines = useMemo(
    () => estimate.lines.map((line) => (line.optionalItem ? { ...line, isSelected: selected[line.id] ?? line.isSelected } : line)),
    [estimate.lines, selected],
  );
  const exploring = lines.some((line, index) => line.isSelected !== estimate.lines[index]?.isSelected);
  const previewTotals = useMemo(
    () => computeEstimateTotals(lines.map((line) => ({ ...line, internalUnitCostCents: 0 })), estimate),
    [estimate, lines],
  );
  const hasOptional = estimate.lines.some((line) => line.optionalItem);

  const [dialog, setDialog] = useState<"accept" | "revise" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<DomainError | null>(null);

  const finish = (failure: DomainError | null) => {
    setPending(false);
    setError(failure);
    if (!failure) {
      setDialog(null);
      router.refresh();
    }
  };

  const onAccept = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("agreed") !== "on") {
      setError({ code: "VALIDATION_ERROR", message: "Confirm that you are authorised to accept.", fieldErrors: {}, requestId: null });
      return;
    }
    setPending(true);
    const result = await acceptEstimateAction({
      token,
      signerName: String(form.get("signerName") ?? ""),
      signerEmail: String(form.get("signerEmail") ?? ""),
      agreed: true,
    });
    finish(result.ok ? null : result.error);
  };

  const onRespond = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const native = event.nativeEvent;
    const submitter = native instanceof SubmitEvent ? native.submitter : null;
    setPending(true);
    const result = await respondToEstimateAction({
      token,
      note: String(form.get("note") ?? ""),
      decline: submitter instanceof HTMLButtonElement && submitter.value === "decline",
    });
    finish(result.ok ? null : result.error);
  };

  return (
    <>
      <EstimateBreakdown
        lines={lines}
        totals={previewTotals}
        currency={estimate.currency}
        discountBps={estimate.discountBps}
        taxBps={estimate.taxBps}
        contractMonths={estimate.contractMonths}
        {...(actionable && hasOptional ? { onToggleOptional: (lineId: string, value: boolean) => setSelected((current) => ({ ...current, [lineId]: value })) } : {})}
      />
      {exploring ? (
        <p role="status" className="mt-3 rounded-sm border border-info-border bg-info-bg px-3 py-2 text-dense text-info-fg">
          You are previewing a different selection of optional items. The proposal as sent totals{" "}
          <Money cents={estimate.totals.totalContractValueCents} currency={estimate.currency} format="exact" className="font-medium" />. To change what is
          included, use Request changes and we will issue an updated version.
        </p>
      ) : null}

      {children}

      <div className="sticky bottom-0 mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas py-4">
        <a href={`/p/${token}/pdf`} className={buttonClass("secondary")} download>
          <Download aria-hidden className="size-3.5" />
          Download PDF
        </a>
        {actionable ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => { setError(null); setDialog("revise"); }}>Request changes</Button>
            <Button variant="primary" onClick={() => { setError(null); setDialog("accept"); }}>
              Accept proposal
            </Button>
          </div>
        ) : null}
      </div>

      <Dialog
        open={dialog === "accept"}
        onClose={() => setDialog(null)}
        title="Accept this proposal"
        description={`${estimate.estimateNumber} v${estimate.versionNumber} for ${estimate.companyName}`}
      >
        <form onSubmit={onAccept} className="flex flex-col gap-4">
          <p className="rounded-sm border border-hairline bg-sunken px-3 py-2 text-dense text-fg-2">
            Total contract value{" "}
            <Money cents={estimate.totals.totalContractValueCents} currency={estimate.currency} format="exact" className="font-semibold text-fg" />
            {exploring ? ". Your optional-item preview is not part of this acceptance." : "."}
          </p>
          <Field label="Your full name" htmlFor="signer-name" error={error?.fieldErrors["signerName"]?.[0]}>
            <Input id="signer-name" name="signerName" autoComplete="name" required maxLength={160} autoFocus />
          </Field>
          <Field label="Your work email" htmlFor="signer-email" error={error?.fieldErrors["signerEmail"]?.[0]}>
            <Input id="signer-email" name="signerEmail" type="email" autoComplete="email" required />
          </Field>
          <Checkbox name="agreed" label={`I am authorised to accept this proposal on behalf of ${estimate.companyName}.`} />
          <p className="text-caption text-fg-3">Your name, email, the time and your network address are recorded with the acceptance.</p>
          <FormError message={error && Object.keys(error.fieldErrors).length === 0 ? error.message : null} />
          <div className="flex justify-end gap-2 border-t border-hairline pt-4">
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" pending={pending}>
              Accept proposal
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={dialog === "revise"}
        onClose={() => setDialog(null)}
        title="Request changes"
        description="Tell us what to change. You will receive an updated version."
      >
        <form onSubmit={onRespond} className="flex flex-col gap-4">
          <Field label="What should change" htmlFor="revision-note" error={error?.fieldErrors["note"]?.[0]}>
            <Textarea id="revision-note" name="note" required maxLength={2000} className="min-h-28" autoFocus />
          </Field>
          <FormError message={error && Object.keys(error.fieldErrors).length === 0 ? error.message : null} />
          <div className="flex flex-wrap justify-between gap-2 border-t border-hairline pt-4">
            <Button type="submit" variant="ghost" value="decline" pending={pending}>
              Decline the proposal instead
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" value="revise" pending={pending}>
                Send request
              </Button>
            </div>
          </div>
        </form>
      </Dialog>
    </>
  );
}
