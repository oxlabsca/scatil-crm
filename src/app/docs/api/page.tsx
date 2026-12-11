import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { CodeTabs } from "@/components/docs/code-tabs";
import { DocsNav, type NavGroup } from "@/components/docs/docs-nav";
import { LinkButton } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { env } from "@/env";
import { cn } from "@/lib/cn";
import {
  buildGuide,
  fieldRows,
  requestSamples,
  responseSample,
  type FieldRow,
  type GuideBlock,
} from "@/server/api/docs";
import { companySchema, dealSchema, leadSchema } from "@/server/api/schemas";
import {
  API_BASE_PATH,
  API_VERSION,
  ENDPOINT_GROUPS,
  ENDPOINTS,
  EXAMPLE_COMPANY,
  EXAMPLE_DEAL,
  EXAMPLE_LEAD,
  type EndpointDoc,
  type EndpointGroup,
} from "@/server/api/spec";

export const metadata: Metadata = {
  title: "API reference",
  description: "Create leads from your website and read leads, companies and deals from your own systems.",
};

// Rendered from the same registry the route handlers and the OpenAPI document
// use, so a change to an endpoint changes this page in the same commit.

const RESOURCES: Partial<Record<EndpointGroup, { id: string; title: string; intro: string; rows: FieldRow[]; example: unknown }>> = {
  Leads: {
    id: "lead-object",
    title: "The lead object",
    intro: "An enquiry that has not been qualified yet. Leads are triaged against a first-response SLA and, once qualified, converted into a company, a contact and a deal.",
    rows: fieldRows(leadSchema, "output"),
    example: EXAMPLE_LEAD,
  },
  Companies: {
    id: "company-object",
    title: "The company object",
    intro: "An organisation you sell to. Companies are unique per domain within a workspace.",
    rows: fieldRows(companySchema, "output"),
    example: EXAMPLE_COMPANY,
  },
  Deals: {
    id: "deal-object",
    title: "The deal object",
    intro: "A qualified opportunity. One-time fees and monthly retainers are separate fields because they forecast differently.",
    rows: fieldRows(dealSchema, "output"),
    example: EXAMPLE_DEAL,
  },
};

/** Guide text marks code with backticks; this turns each span into a <code>. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split("`").map((part, index) =>
        index % 2 === 1 ? (
          <code key={index} className="rounded-xs border border-hairline bg-sunken px-1 py-px font-mono text-[0.86em] text-fg">
            {part}
          </code>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function Table({ head, rows }: { head: readonly string[]; rows: readonly (readonly string[])[] }) {
  const headless = head.every((cell) => cell === "");
  return (
    <div className="overflow-x-auto rounded-md border border-hairline">
      <table className="w-full border-collapse text-left text-dense">
        {headless ? null : (
          <thead>
            <tr className="border-b border-hairline bg-sunken">
              {head.map((cell) => (
                <th key={cell} scope="col" className="px-3 py-2 text-caption font-semibold whitespace-nowrap text-fg-2">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-hairline align-top last:border-b-0">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className={cn("px-3 py-2", cellIndex === 0 ? "font-medium whitespace-nowrap text-fg" : "text-fg-2")}>
                  <Inline text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Fields({ title, rows, showRequired }: { title: string; rows: readonly FieldRow[]; showRequired: boolean }) {
  return (
    <div>
      <h4 className="text-dense font-semibold text-fg">{title}</h4>
      <dl className="mt-2 divide-y divide-hairline border-y border-hairline">
        {rows.map((row) => (
          <div key={row.name} className="py-3">
            <dt className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <code className="font-mono text-dense font-semibold text-fg">{row.name}</code>
              <span className="text-caption text-fg-3">{row.type}</span>
              {showRequired && row.required ? <span className="text-caption font-medium text-danger-fg">required</span> : null}
              {showRequired && !row.required ? <span className="text-caption text-fg-3">optional</span> : null}
            </dt>
            {row.description || row.values.length > 0 || row.defaultValue ? (
              <dd className="mt-1 text-dense text-fg-2">
                {row.description ? <Inline text={row.description} /> : null}
                {row.values.length > 0 ? (
                  <span className="mt-1.5 flex flex-wrap gap-1">
                    {row.values.map((value) => (
                      <code key={value} className="rounded-xs border border-hairline bg-sunken px-1 py-px font-mono text-caption text-fg">
                        {value}
                      </code>
                    ))}
                  </span>
                ) : null}
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
    </div>
  );
}

function Block({ block }: { block: GuideBlock }) {
  if (block.kind === "p") {
    return (
      <p className="text-body leading-relaxed text-fg-2">
        <Inline text={block.text} />
      </p>
    );
  }
  if (block.kind === "note") {
    return (
      <p className="rounded-md border border-warning-border bg-warning-bg px-3.5 py-2.5 text-dense leading-relaxed text-warning-fg">
        <Inline text={block.text} />
      </p>
    );
  }
  if (block.kind === "list") {
    return (
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-body leading-relaxed text-fg-2 marker:text-fg-3">
        {block.items.map((item) => (
          <li key={item}>
            <Inline text={item} />
          </li>
        ))}
      </ul>
    );
  }
  if (block.kind === "table") return <Table head={block.head} rows={block.rows} />;
  return null;
}

const METHOD_STYLE = {
  GET: "border-info-border bg-info-bg text-info-fg",
  POST: "border-success-border bg-success-bg text-success-fg",
} as const;

function MethodPath({ endpoint }: { endpoint: EndpointDoc }) {
  return (
    <p className="flex flex-wrap items-center gap-2">
      <span className={cn("inline-flex h-6 items-center rounded-xs border px-1.5 font-mono text-caption font-semibold", METHOD_STYLE[endpoint.method])}>
        {endpoint.method}
      </span>
      <code className="font-mono text-dense text-fg">
        {API_BASE_PATH}
        {endpoint.path}
      </code>
    </p>
  );
}

/** Prose on the left, the matching code on the right; stacked on narrow screens. */
function Section({ id, title, level, children, aside }: { id: string; title: string; level: 2 | 3; children: ReactNode; aside?: ReactNode }) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-20 border-t border-hairline py-10 first:border-t-0 first:pt-2">
      <div className="grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
        <div className="flex min-w-0 max-w-[44rem] flex-col gap-4">
          <Heading id={`${id}-heading`} className={cn("font-semibold text-fg", level === 2 ? "text-title" : "text-title-sm")}>
            {title}
          </Heading>
          {children}
        </div>
        {aside ? <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-20 xl:self-start">{aside}</div> : null}
      </div>
    </section>
  );
}

export default function ApiReferencePage() {
  const origin = env.BETTER_AUTH_URL;
  const guide = buildGuide(origin);

  const nav: NavGroup[] = [
    { title: "Guide", items: guide.map((section) => ({ id: section.id, label: section.title })) },
    ...ENDPOINT_GROUPS.map((group) => {
      const resource = RESOURCES[group];
      return {
        title: group,
        items: [
          ...(resource ? [{ id: resource.id, label: resource.title }] : []),
          ...ENDPOINTS.filter((endpoint) => endpoint.group === group).map((endpoint) => ({ id: endpoint.id, label: endpoint.title, method: endpoint.method })),
        ],
      };
    }),
  ];

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-20 border-b border-hairline bg-canvas">
        <div className="mx-auto flex h-14 max-w-[96rem] items-center justify-between gap-4 px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-xs bg-accent text-caption font-semibold text-accent-fg">
              S
            </span>
            <p className="truncate text-body font-semibold text-fg">
              Scatil CRM <span className="font-normal text-fg-3">API reference</span>
            </p>
            <span className="num hidden h-5 items-center rounded-xs border border-hairline bg-sunken px-1.5 font-mono text-caption text-fg-2 sm:inline-flex">v{API_VERSION}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <LinkButton href={`${API_BASE_PATH}/openapi.json`} variant="ghost" prefetch={false}>
              OpenAPI
            </LinkButton>
            <ThemeToggle />
            <LinkButton href="/settings" variant="secondary">
              Get an API key
            </LinkButton>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[96rem] gap-10 px-5">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-60 shrink-0 overflow-y-auto py-8 lg:block">
          <DocsNav groups={nav} />
        </aside>

        <main id="main" className="min-w-0 flex-1 pt-8 pb-24">
          <details className="mb-6 rounded-md border border-hairline bg-surface lg:hidden">
            <summary className="cursor-pointer px-3 py-2 text-dense font-medium text-fg">On this page</summary>
            <div className="border-t border-hairline p-3">
              <DocsNav groups={nav} />
            </div>
          </details>

          <div className="max-w-[44rem] pb-8">
            <h1 className="text-hero font-semibold text-fg">API reference</h1>
            <p className="mt-3 text-title-sm leading-relaxed text-fg-2">
              Send enquiries from your website into the CRM, and read leads, companies and deals from your own systems.
            </p>
          </div>

          {guide.map((section) => {
            const code = section.blocks.filter((block) => block.kind === "code");
            return (
              <Section
                key={section.id}
                id={section.id}
                title={section.title}
                level={2}
                aside={code.length > 0 ? code.map((block, index) => <CodeTabs key={index} tabs={block.samples} />) : undefined}
              >
                {section.blocks.map((block, index) => (
                  <Block key={index} block={block} />
                ))}
              </Section>
            );
          })}

          {ENDPOINT_GROUPS.map((group) => {
            const resource = RESOURCES[group];
            return (
              <Fragment key={group}>
                <div className="border-t border-strong pt-10">
                  <h2 className="text-display font-semibold text-fg">{group}</h2>
                </div>
                {resource ? (
                  <Section id={resource.id} title={resource.title} level={3} aside={<CodeTabs tabs={[{ label: resource.title, code: JSON.stringify(resource.example, null, 2) }]} />}>
                    <p className="text-body leading-relaxed text-fg-2">{resource.intro}</p>
                    <Fields title="Attributes" rows={resource.rows} showRequired={false} />
                  </Section>
                ) : null}
                {ENDPOINTS.filter((endpoint) => endpoint.group === group).map((endpoint) => (
                  <Section
                    key={endpoint.id}
                    id={endpoint.id}
                    title={endpoint.title}
                    level={3}
                    aside={
                      <>
                        <CodeTabs tabs={requestSamples(endpoint, origin)} />
                        <CodeTabs tabs={[responseSample(endpoint)]} />
                      </>
                    }
                  >
                    <MethodPath endpoint={endpoint} />
                    <p className="text-body leading-relaxed text-fg-2">
                      <Inline text={endpoint.description} />
                    </p>
                    <p className="text-dense text-fg-2">
                      {endpoint.scope ? (
                        <>
                          Requires the <Inline text={`\`${endpoint.scope}\``} /> scope.
                        </>
                      ) : (
                        "Works with any valid key."
                      )}{" "}
                      {endpoint.keyKinds.includes("publishable") ? "Accepts secret and publishable keys." : "Secret keys only."}
                    </p>
                    {endpoint.pathParams ? (
                      <Fields
                        title="Path parameters"
                        showRequired
                        rows={endpoint.pathParams.map((param) => ({ name: param.name, type: "string (UUID)", required: true, description: param.description, defaultValue: null, values: [] }))}
                      />
                    ) : null}
                    {endpoint.headers ? (
                      <Fields
                        title="Headers"
                        showRequired
                        rows={endpoint.headers.map((header) => ({ name: header.name, type: "string", required: false, description: header.description, defaultValue: null, values: [] }))}
                      />
                    ) : null}
                    {endpoint.query ? <Fields title="Query parameters" showRequired rows={fieldRows(endpoint.query, "input")} /> : null}
                    {endpoint.body ? <Fields title="Body" showRequired rows={fieldRows(endpoint.body.schema, "input")} /> : null}
                    <div>
                      <h4 className="text-dense font-semibold text-fg">Returns</h4>
                      <p className="mt-1 text-dense text-fg-2">
                        <Inline text={`\`${endpoint.success.status}\` ${endpoint.success.description}`} />
                      </p>
                      {endpoint.notes ? (
                        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-dense text-fg-2 marker:text-fg-3">
                          {endpoint.notes.map((note) => (
                            <li key={note}>
                              <Inline text={note} />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </Section>
                ))}
              </Fragment>
            );
          })}

          <footer className="border-t border-hairline pt-6 text-dense text-fg-3">
            Something unclear or missing? Quote the <Inline text="`request_id`" /> of the response you are asking about.{" "}
            <Link href="/sign-in" className="font-medium text-accent-text underline-offset-2 hover:underline">
              Sign in to the CRM
            </Link>
          </footer>
        </main>
      </div>
    </div>
  );
}
