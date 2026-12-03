import { Badge } from "@/components/ui/badge";
import type { Label } from "@/core/types";
import { cn } from "@/lib/utils";

const STYLE: Record<Label, string> = {
  buy: "bg-buy text-buy-foreground",
  hold: "bg-secondary text-secondary-foreground",
  sell: "bg-sell text-sell-foreground",
};

/** Buy green, hold grey, sell red: the only place colour carries advice. A null label means not enough history yet. */
export function LabelBadge({ label, className }: { label: Label | null; className?: string }) {
  if (!label) return <Badge variant="outline" className={className}>No label</Badge>;
  return (
    <Badge variant="secondary" className={cn(STYLE[label], "capitalize", className)}>
      {label}
    </Badge>
  );
}
