import { TrackButton } from "@/components/track-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { SuggestionView } from "@/core/queries/suggestion";
import { formatBp, formatDate, formatMoney, formatPct, formatPrice, formatQty } from "@/lib/format";

const RISK_NAME = { conservative: "Conservative", balanced: "Balanced", aggressive: "Aggressive" } as const;

/** The saved suggestion: lines, cash, sector warnings, and a Track button per line (stories 1, 3, 5, 9). */
export function SuggestionResult({ s }: { s: SuggestionView }) {
  const market = s.market;
  const invested = s.lines.reduce((t, l) => t + l.costMinor, 0);
  const fees = s.lines.reduce((t, l) => t + l.feeMinor, 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{s.summary}</CardTitle>
          <CardDescription>
            Budget {formatMoney(s.budgetMinor, market)} · {RISK_NAME[s.risk]} · based on labels from {formatDate(s.tradeDate)}
          </CardDescription>
        </CardHeader>
      </Card>

      {s.sectorWarnings.map((w) => (
        <Alert key={w.sector} variant="destructive">
          <AlertTitle>Concentrated in one sector</AlertTitle>
          <AlertDescription>
            {formatBp(w.shareBp)} of this portfolio is in {w.sector}. Consider whether you are comfortable with that.
          </AlertDescription>
        </Alert>
      ))}

      {s.lines.length > 0 && (
        <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Stock</TableHead>
              <TableHead className="text-right">Of budget</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead className="text-right">Fee</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Track</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <div className="font-medium">{l.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {l.ticker} · {l.sector}
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatPct(l.costMinor / s.budgetMinor, 1).replace("+", "")}</TableCell>
                <TableCell className="text-right tabular-nums">{formatQty(l.qtyMicro)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatPrice(l.price, market)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.costMinor, market)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.feeMinor, market)}</TableCell>
                <TableCell className="text-right">
                  <TrackButton lineId={l.id} status={l.recommendationStatus ?? (l.tracked ? "pending" : null)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={4}>Invested</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(invested, market)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(fees, market)}</TableCell>
              <TableCell />
            </TableRow>
            <TableRow>
              <TableCell colSpan={4}>Kept as cash</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(s.cashMinor, market)}</TableCell>
              <TableCell colSpan={2} />
            </TableRow>
            <TableRow>
              <TableCell colSpan={4} className="font-medium">
                Total (never more than your budget)
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">{formatMoney(invested + fees + s.cashMinor, market)}</TableCell>
              <TableCell colSpan={2} />
            </TableRow>
          </TableFooter>
        </Table>
        </div>
      )}

      {/* Phones: the 7-column table does not fit, so each line stacks and Track stays reachable. */}
      {s.lines.length > 0 && (
        <div className="md:hidden">
          <ul className="divide-y rounded-lg border">
            {s.lines.map((l) => (
              <li key={l.id} className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{l.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {l.ticker} · {l.sector}
                    </div>
                  </div>
                  <TrackButton lineId={l.id} status={l.recommendationStatus ?? (l.tracked ? "pending" : null)} />
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Of budget</dt>
                  <dd className="text-right tabular-nums">{formatPct(l.costMinor / s.budgetMinor, 1).replace("+", "")}</dd>
                  <dt className="text-muted-foreground">Quantity</dt>
                  <dd className="text-right tabular-nums">{formatQty(l.qtyMicro)}</dd>
                  <dt className="text-muted-foreground">Price</dt>
                  <dd className="text-right tabular-nums">{formatPrice(l.price, market)}</dd>
                  <dt className="text-muted-foreground">Cost</dt>
                  <dd className="text-right tabular-nums">{formatMoney(l.costMinor, market)}</dd>
                  <dt className="text-muted-foreground">Fee</dt>
                  <dd className="text-right tabular-nums">{formatMoney(l.feeMinor, market)}</dd>
                </dl>
              </li>
            ))}
          </ul>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt>Invested</dt>
            <dd className="text-right tabular-nums">{formatMoney(invested, market)}</dd>
            <dt>Fees</dt>
            <dd className="text-right tabular-nums">{formatMoney(fees, market)}</dd>
            <dt>Kept as cash</dt>
            <dd className="text-right tabular-nums">{formatMoney(s.cashMinor, market)}</dd>
            <dt className="font-medium">Total (never more than your budget)</dt>
            <dd className="text-right font-medium tabular-nums">{formatMoney(invested + fees + s.cashMinor, market)}</dd>
          </dl>
        </div>
      )}

      {s.lines.length === 0 && (
        <p className="text-sm text-muted-foreground">Your whole budget stays as {formatMoney(s.cashMinor, market)} in cash.</p>
      )}

      <p className="text-xs text-muted-foreground">
        Quantities are rounded down so you stay inside your budget.
        {market === "MY" && " Most Bursa brokers sell whole lots of 100 shares, so round to what your broker allows."}
      </p>
    </div>
  );
}
