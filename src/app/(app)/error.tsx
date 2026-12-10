"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 p-6">
      <h1 className="text-title font-semibold text-fg">This screen could not be loaded</h1>
      <p className="max-w-prose text-dense text-fg-2">
        Nothing was changed. Try again; if it keeps happening, quote the reference below to whoever runs this workspace.
      </p>
      {error.digest ? <p className="num font-mono text-caption text-fg-3">Reference {error.digest}</p> : null}
      <Button variant="primary" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
