import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import type { HoldingsSummary } from "@/core/journal/holdings";
import type { Market } from "@/core/types";
import { formatBp, formatMoney, formatPct } from "@/lib/format";

// Neutral on purpose: colour is reserved for Buy/Hold/Sell advice. The sign in the number carries direction.
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

/** Holdings value, their return, and the market index's return over the same period (story 4). */
export function HoldingsHeader({ summary, market }: { summary: HoldingsSummary; market: Market }) {
  if (summary.holdings.length === 0) {
    return <p className="text-sm text-muted-foreground">No holdings recorded in this market yet. Record a trade in the Journal and it will show up here.</p>;
  }
  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Holdings value" value={formatMoney(summary.totalValueMinor, market)} />
          <Stat label="Your return" value={formatPct(summary.returnPct)} />
          <Stat label={market === "US" ? "S&P 500, same period" : "FBM KLCI, same period"} value={formatPct(summary.indexReturnPct)} />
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
