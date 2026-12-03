import { Badge } from "@/components/ui/badge";
import type { Label } from "@/core/types";
import { cn } from "@/lib/utils";

const STYLE: Record<Label, string> = {
  buy: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  hold: "bg-secondary text-secondary-foreground",
  sell: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

/** Buy green, hold grey, sell red. A null label means not enough history yet. */
export function LabelBadge({ label, className }: { label: Label | null; className?: string }) {
  if (!label) return <Badge variant="outline" className={className}>No label</Badge>;
  return (
    <Badge variant="secondary" className={cn(STYLE[label], "capitalize", className)}>
      {label}
    </Badge>
  );
}
