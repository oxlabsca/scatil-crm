"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/form";
import { useAction } from "@/lib/use-action";
import { createWorkspaceAction } from "@/server/actions/workspace";

export function OnboardingForm({ suggestedName }: { suggestedName: string }) {
  const router = useRouter();
  const [name, setName] = useState(suggestedName);
  const create = useAction(createWorkspaceAction, {
    toastErrors: false,
    onSuccess: () => {
      router.push("/dashboard");
      router.refresh();
    },
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void create.run({ name });
      }}
    >
      <div>
        <h1 className="text-title font-semibold text-fg">Name your workspace</h1>
        <p className="mt-1 text-dense text-fg-2">
          A workspace holds one agency&apos;s pipeline. You will be its owner and can add colleagues from Settings.
        </p>
      </div>
      <Field label="Workspace name" htmlFor="workspace-name" error={create.fieldError("name")}>
        <Input id="workspace-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required autoFocus />
      </Field>
      <FormError message={create.error && !create.fieldError("name") ? create.error.message : null} />
      <Button type="submit" variant="primary" pending={create.pending}>
        Create workspace
      </Button>
    </form>
  );
}
