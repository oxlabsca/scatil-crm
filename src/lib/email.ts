import "server-only";

import { Resend } from "resend";

import { env } from "@/env";

const resend = new Resend(env.RESEND_API_KEY);

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain-text paragraphs. Rendered as both the text part and a minimal HTML part. */
  paragraphs: string[];
  action?: { label: string; url: string };
  /**
   * Passed to Resend so a retry of the same logical send (cron re-run, action
   * replay) is de-duplicated by the provider instead of reaching the inbox twice.
   */
  idempotencyKey: string;
}

export type EmailOutcome = { delivered: true; id: string } | { delivered: false; reason: string };

/**
 * Sends one transactional email. Never throws: email is a side effect of a
 * committed business change, and a provider outage must not turn a successful
 * save into an error. Callers decide what to tell the user from the outcome.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailOutcome> {
  const text = [...message.paragraphs, message.action ? `${message.action.label}: ${message.action.url}` : ""]
    .filter((part) => part !== "")
    .join("\n\n");
  const html = [
    '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:22px;color:#15191d;max-width:560px">',
    ...message.paragraphs.map(
      (paragraph) => `<p style="margin:0 0 14px">${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`,
    ),
    message.action
      ? `<p style="margin:20px 0"><a href="${escapeHtml(message.action.url)}" style="display:inline-block;padding:8px 14px;border-radius:6px;background:#245fd4;color:#ffffff;text-decoration:none;font-weight:600">${escapeHtml(message.action.label)}</a></p>`
      : "",
    "</div>",
  ].join("");

  try {
    const { data, error } = await resend.emails.send(
      { from: env.EMAIL_FROM, to: message.to, subject: message.subject, text, html },
      { idempotencyKey: message.idempotencyKey },
    );
    if (error || !data) {
      const reason = error?.message ?? "No response from the email provider";
      console.error(JSON.stringify({ level: "warn", event: "email.failed", subject: message.subject, reason }));
      return { delivered: false, reason };
    }
    return { delivered: true, id: data.id };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown email error";
    console.error(JSON.stringify({ level: "warn", event: "email.failed", subject: message.subject, reason }));
    return { delivered: false, reason };
  }
}
