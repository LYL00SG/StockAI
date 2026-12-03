import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import type { HoldingsSummary } from "@/core/journal/holdings";
import type { Market } from "@/core/types";
import { formatBp, formatMoney, formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-lg font-semibold tabular-nums", tone === "up" && "text-emerald-600", tone === "down" && "text-red-600")}>
        {value}
      </div>
    </div>
  );
}

const tone = (x: number | null) => (x === null || x === 0 ? undefined : x > 0 ? "up" : "down");

/** Holdings value, their return, and the market index's return over the same period (story 4). */
export function HoldingsHeader({ summary, market }: { summary: HoldingsSummary; market: Market }) {
  if (summary.holdings.length === 0) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">
          You haven’t recorded any holdings in this market yet. Record a trade in the Journal and it will show up here.
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Holdings value" value={formatMoney(summary.totalValueMinor, market)} />
          <Stat label="Your return" value={formatPct(summary.returnPct)} tone={tone(summary.returnPct)} />
          <Stat label={market === "US" ? "S&P 500, same period" : "FBM KLCI, same period"} value={formatPct(summary.indexReturnPct)} tone={tone(summary.indexReturnPct)} />
          <Stat label="Holdings" value={String(summary.holdings.length)} />
        </CardContent>
      </Card>
      {summary.sectorWarnings.map((w) => (
        <Alert key={w.sector} variant="destructive">
          <AlertTitle>Concentrated in one sector</AlertTitle>
          <AlertDescription>
            {formatBp(w.shareBp)} of your holdings is in {w.sector}. Spreading across sectors lowers the risk of one bad news day.
          </AlertDescription>
        </Alert>
      ))}
    </div>
  );
}
