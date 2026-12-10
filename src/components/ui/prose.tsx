import type { ReactNode } from "react";

/**
 * Renders the small subset of Markdown that proposals use: paragraphs and
 * "- " bullet lists. Text is emitted as React text nodes, never as HTML, so
 * nothing a person types can inject markup into a client-facing page.
 */
export function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  let paragraph: string[] = [];

  const flush = () => {
    if (bullets.length > 0) {
      blocks.push(
        <ul key={blocks.length} className="list-disc space-y-1 pl-5">
          {bullets.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>,
      );
      bullets = [];
    }
    if (paragraph.length > 0) {
      blocks.push(<p key={blocks.length}>{paragraph.join(" ")}</p>);
      paragraph = [];
    }
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (paragraph.length > 0) flush();
      bullets.push(bullet[1] ?? "");
    } else if (line === "") {
      flush();
    } else {
      if (bullets.length > 0) flush();
      paragraph.push(line);
    }
  }
  flush();

  return <div className="flex max-w-prose flex-col gap-3 text-body leading-6 text-fg-2">{blocks}</div>;
}
