"use client";

import { Check, Copy, Plus } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox, Field, FormError, Input, Textarea } from "@/components/ui/form";
import { Select } from "@/components/ui/select";
import type { ApiKeyKind, ApiScope } from "@/db/schema";
import { formatDateLong, formatRelative } from "@/lib/dates";
import { useAction } from "@/lib/use-action";
import { createApiKeyAction, revokeApiKeyAction } from "@/server/actions/workspace";
import type { ApiKeyRow } from "@/server/repositories/api-keys";

const KIND_LABELS: Record<ApiKeyKind, string> = {
  secret: "Secret: for your servers",
  publishable: "Publishable: for a website form",
};

const isKind = (value: string): value is ApiKeyKind => value === "secret" || value === "publishable";

export function ApiKeysPanel({
  keys,
  scopes,
  canManage,
}: {
  keys: readonly ApiKeyRow[];
  /** Passed from the server so the scope list has one definition. */
  scopes: readonly { value: ApiScope; label: string }[];
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ApiKeyKind>("secret");
  const [selected, setSelected] = useState<ApiScope[]>(["leads:write"]);
  const [origins, setOrigins] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyRow | null>(null);

  const create = useAction(createApiKeyAction, { toastErrors: false, onSuccess: (result) => setCreated(result.key) });
  const revoke = useAction(revokeApiKeyAction, { successMessage: "Key revoked. Requests using it now fail.", onSuccess: () => setRevoking(null) });

  const close = () => {
    setOpen(false);
    setCreated(null);
    setCopied(false);
    setName("");
    setOrigins("");
    setKind("secret");
    setSelected(["leads:write"]);
  };

  const submit = () =>
    create.run({
      name,
      kind,
      scopes: kind === "secret" ? selected : ["leads:write"],
      allowedOrigins:
        kind === "publishable"
          ? origins
              .split(/[\n,]+/)
              .map((value) => value.trim())
              .filter((value) => value !== "")
          : [],
    });

  // A bad entry in a list is reported as "allowedOrigins.2"; show it on the one field.
  const originsError = Object.entries(create.error?.fieldErrors ?? {}).find(([field]) => field.startsWith("allowedOrigins"))?.[1][0];

  const active = keys.filter((key) => key.revokedAt === null);
  const revoked = keys.filter((key) => key.revokedAt !== null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[60ch] text-dense text-fg-2">
          Keys let your website and other systems create leads and read records.{" "}
          <a href="/docs/api" target="_blank" rel="noreferrer" className="font-medium text-accent-text underline-offset-2 hover:underline">
            Read the API reference
          </a>
          .
        </p>
        {canManage ? (
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus aria-hidden className="size-3.5" />
            Create key
          </Button>
        ) : null}
      </div>

      {keys.length === 0 ? (
        <EmptyState
          title="No API keys yet"
          description={canManage ? "Create a key to connect your website's contact form or another system." : "An owner can create keys here."}
        />
      ) : (
        <ul className="divide-y divide-hairline rounded-md border border-hairline">
          {[...active, ...revoked].map((key) => (
            <li key={key.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-3 py-2.5">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-dense font-medium text-fg">
                  <span className={key.revokedAt ? "text-fg-3 line-through" : undefined}>{key.name}</span>
                  {key.revokedAt ? (
                    <Badge tone="neutral" dot={false}>
                      Revoked
                    </Badge>
                  ) : (
                    <Badge tone={key.kind === "secret" ? "info" : "success"} dot={false}>
                      {key.kind === "secret" ? "Secret" : "Publishable"}
                    </Badge>
                  )}
                  <code className="font-mono text-caption font-normal text-fg-2">{key.display}</code>
                </p>
                <p className="num mt-0.5 truncate text-caption text-fg-3">
                  {key.scopes.join(", ")}
                  {key.allowedOrigins.length > 0 ? ` · ${key.allowedOrigins.join(", ")}` : ""}
                </p>
                <p className="num truncate text-caption text-fg-3">
                  Created {formatDateLong(key.createdAt)}
                  {key.createdByName ? ` by ${key.createdByName}` : ""} · {key.lastUsedAt ? `last used ${formatRelative(key.lastUsedAt)}` : "never used"}
                </p>
              </div>
              {canManage && key.revokedAt === null ? (
                <Button variant="ghost" className="w-20" onClick={() => setRevoking(key)}>
                  Revoke
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={open}
        onClose={close}
        title={created ? "Key created" : "Create an API key"}
        description={
          created
            ? "Copy it now and store it somewhere safe. It cannot be shown again."
            : "A key acts for this workspace. It is not tied to a person and keeps working when team members change."
        }
        footer={
          created ? (
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" pending={create.pending} onClick={() => void submit()}>
                Create key
              </Button>
            </>
          )
        }
      >
        {created ? (
          <Field label="API key" htmlFor="api-key-value" hint="Send it as: Authorization: Bearer <key>">
            <div className="flex gap-2">
              <Input id="api-key-value" value={created} readOnly onFocus={(event) => event.currentTarget.select()} className="font-mono text-caption" />
              <Button
                onClick={async () => {
                  await navigator.clipboard.writeText(created);
                  setCopied(true);
                }}
              >
                {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </Field>
        ) : (
          <div className="flex flex-col gap-4">
            <Field label="Name" htmlFor="api-key-name" error={create.fieldError("name")} hint="Where the key will be used, for example “Marketing site”.">
              <Input id="api-key-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoFocus />
            </Field>
            <Field
              label="Type"
              htmlFor="api-key-kind"
              hint={
                kind === "secret"
                  ? "Keep it on a server. Anyone who has it can use every permission below."
                  : "Safe to put in a web page. It can only create leads, only from the websites you list, and is rate limited per visitor."
              }
            >
              <Select
                id="api-key-kind"
                value={kind}
                searchPlaceholder="Search types"
                onValueChange={(value) => {
                  if (isKind(value)) setKind(value);
                }}
              >
                <option value="secret">{KIND_LABELS.secret}</option>
                <option value="publishable">{KIND_LABELS.publishable}</option>
              </Select>
            </Field>
            {kind === "secret" ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-caption font-medium text-fg-2">Permissions</legend>
                {scopes.map((scope) => (
                  <Checkbox
                    key={scope.value}
                    checked={selected.includes(scope.value)}
                    onChange={(event) =>
                      setSelected((current) => (event.target.checked ? [...current, scope.value] : current.filter((value) => value !== scope.value)))
                    }
                    label={
                      <span>
                        {scope.label} <code className="ml-1 font-mono text-caption text-fg-3">{scope.value}</code>
                      </span>
                    }
                  />
                ))}
                {create.fieldError("scopes") ? (
                  <p role="alert" className="text-caption text-danger-fg">
                    {create.fieldError("scopes")}
                  </p>
                ) : null}
              </fieldset>
            ) : (
              <Field
                label="Allowed websites"
                htmlFor="api-key-origins"
                error={originsError}
                hint="One per line, for example https://www.example.com. Requests from a browser on any other site are refused."
              >
                <Textarea id="api-key-origins" value={origins} onChange={(event) => setOrigins(event.target.value)} placeholder="https://www.example.com" className="font-mono text-caption" />
              </Field>
            )}
            <FormError message={create.error && Object.keys(create.error.fieldErrors).length === 0 ? create.error.message : null} />
          </div>
        )}
      </Dialog>

      <Dialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title={`Revoke “${revoking?.name ?? ""}”?`}
        description="Anything still using this key stops working immediately. This cannot be undone; create a new key to replace it."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              Keep key
            </Button>
            <Button variant="danger" pending={revoke.pending} onClick={() => (revoking ? void revoke.run({ id: revoking.id }) : undefined)}>
              Revoke key
            </Button>
          </>
        }
      >
        <p className="text-dense text-fg-2">
          <code className="font-mono text-caption">{revoking?.display}</code>
        </p>
      </Dialog>
    </div>
  );
}
