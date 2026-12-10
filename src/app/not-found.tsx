import { LinkButton } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="num text-micro font-medium text-fg-3 uppercase">404</p>
      <h1 className="text-title font-semibold text-fg">Page not found</h1>
      <p className="max-w-sm text-dense text-fg-2">The link may be out of date, or the record belongs to another workspace.</p>
      <LinkButton href="/dashboard" variant="primary">
        Go to dashboard
      </LinkButton>
    </div>
  );
}
