import { LabelBadge } from "@/components/label-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { LabelChange } from "@/core/queries/dashboard";

/** Label changes since the last visit, held stocks first (story 8). Renders nothing when there are none. */
export function SinceLastVisitBanner({ changes }: { changes: LabelChange[] }) {
  if (changes.length === 0) return null;
  return (
    <Alert>
      <AlertTitle>Since your last visit</AlertTitle>
      <AlertDescription>
        <ul className="mt-1 space-y-1">
          {changes.map((c) => (
            <li key={c.stockId} className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{c.name}</span>
              <LabelBadge label={c.from} />
              <span aria-hidden>→</span>
              <span className="sr-only">changed to</span>
              <LabelBadge label={c.to} />
              {c.held && <span className="text-foreground">You hold this</span>}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
