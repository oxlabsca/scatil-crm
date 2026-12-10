"use client";

import { Check, Copy, Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Button, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Textarea } from "@/components/ui/form";
import { useAction } from "@/lib/use-action";
import {
  createEstimateRevisionAction,
  returnEstimateToDraftAction,
  sendEstimateAction,
} from "@/server/actions/estimates";

export function PdfLink({ href }: { href: string }) {
  return (
    // A plain link, not a fetch: the browser streams the PDF straight to disk.
    <a href={href} className={buttonClass("secondary")} download>
      <Download aria-hidden className="size-3.5" />
      PDF
    </a>
  );
}

/**
 * Approve and send. On success the share link is shown exactly once: the
 * server keeps only its hash, so this dialog is the only place to copy it.
 */
export function SendEstimateButton({
  id,
  version,
  label,
  available,
  recipientEmail,
  recipientName,
}: {
  id: string;
  version: number;
  label: string;
  /** False once the estimate has left internal review; the trigger hides but an open result dialog stays. */
  available: boolean;
  recipientEmail: string | null;
  recipientName: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(recipientEmail ?? "");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState<{ url: string; emailed: boolean; emailError: string | null } | null>(null);
  const send = useAction(sendEstimateAction, { toastErrors: false, onSuccess: setSent });

  const close = () => {
    setOpen(false);
    setSent(null);
    setCopied(false);
  };

  return (
    <>
      {available ? (
        <Button variant="primary" onClick={() => setOpen(true)}>
          Approve and send
        </Button>
      ) : null}
      <Dialog
        open={open}
        onClose={close}
        title={sent ? "Proposal sent" : `Send ${label}`}
        description={
          sent
            ? "This version is now locked. Changes from here are a new version."
            : "Sending locks this version. The client gets a private link to review, download, accept or request changes."
        }
        footer={
          sent ? (
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" pending={send.pending} onClick={() => send.run({ id, version, recipientEmail: email, message })}>
                {email.trim() === "" ? "Lock and get link" : `Send to ${email.trim()}`}
              </Button>
            </>
          )
        }
      >
        {sent ? (
          <div className="flex flex-col gap-4">
            <p
              className={`rounded-sm border px-3 py-2 text-dense ${
                sent.emailed ? "border-success-border bg-success-bg text-success-fg" : "border-warning-border bg-warning-bg text-warning-fg"
              }`}
            >
              {sent.emailed
                ? "The email was handed to the mail provider."
                : sent.emailError
                  ? `The email could not be sent (${sent.emailError}). Share the link below yourself.`
                  : "No email was sent. Share the link below yourself."}
            </p>
            <Field label="Client link" htmlFor="share-link" hint="Copy it now. Only a hash is stored, so it cannot be shown again.">
              <div className="flex gap-2">
                <Input id="share-link" value={sent.url} readOnly onFocus={(event) => event.currentTarget.select()} className="font-mono text-caption" />
                <Button
                  onClick={async () => {
                    await navigator.clipboard.writeText(sent.url);
                    setCopied(true);
                  }}
                >
                  {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </Field>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field
              label="Recipient email"
              htmlFor="send-email"
              error={send.fieldError("recipientEmail")}
              hint={recipientName ? `Primary contact: ${recipientName}. Leave blank to get the link without sending an email.` : "Leave blank to get the link without sending an email."}
            >
              <Input id="send-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoFocus />
            </Field>
            <Field label="Message" htmlFor="send-message" hint="Optional. Placed above the summary in the email.">
              <Textarea id="send-message" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} />
            </Field>
            <FormError message={send.error && Object.keys(send.error.fieldErrors).length === 0 ? send.error.message : null} />
          </div>
        )}
      </Dialog>
    </>
  );
}

export function ReturnToDraftButton({ id, version }: { id: string; version: number }) {
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");
  const back = useAction(returnEstimateToDraftAction, { successMessage: "Returned to draft", onSuccess: () => setOpen(false) });
  return (
    <>
      <Button onClick={() => setOpen(true)}>Request changes</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Return to draft"
        description="The author can edit it again. Your comment is added to the timeline."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" pending={back.pending} onClick={() => back.run({ id, version, comment })}>
              Return to draft
            </Button>
          </>
        }
      >
        <Field label="What needs to change" htmlFor="return-comment">
          <Textarea id="return-comment" value={comment} onChange={(event) => setComment(event.target.value)} maxLength={1000} autoFocus />
        </Field>
      </Dialog>
    </>
  );
}

/** Cuts the next version. The current one becomes superseded and is kept, unchanged, as history. */
export function ReviseEstimateButton({ id, version, nextVersionNumber }: { id: string; version: number; nextVersionNumber: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  // Stable across re-renders so a double click cannot create v2 and v3.
  const idempotencyKey = useRef(crypto.randomUUID());
  const revise = useAction(createEstimateRevisionAction, {
    successMessage: (revision) => `v${revision.versionNumber} created as a draft`,
    onSuccess: (revision) => {
      setOpen(false);
      router.push(`/estimates/${revision.id}`);
    },
  });

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        Create v{nextVersionNumber}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Create version ${nextVersionNumber}`}
        description="This version stays exactly as the client saw it and is marked superseded. Its link will say a newer version is on the way."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" pending={revise.pending} onClick={() => revise.run({ id, version, reason, idempotencyKey: idempotencyKey.current })}>
              Create draft v{nextVersionNumber}
            </Button>
          </>
        }
      >
        <Field label="Reason for the revision" htmlFor="revise-reason" hint="Recorded on the timeline.">
          <Input id="revise-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Client asked to phase the data platform work" autoFocus />
        </Field>
      </Dialog>
    </>
  );
}
