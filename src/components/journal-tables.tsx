import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { JournalRecommendation, JournalTrade } from "@/core/queries/journal";
import type { Market, RecStatus } from "@/core/types";
import { formatDate, formatMoney, formatPct, formatPrice, formatQty } from "@/lib/format";
import { cn } from "@/lib/utils";

const STATUS: Record<RecStatus, { text: string; className: string }> = {
  pending: { text: "Pending", className: "bg-secondary text-secondary-foreground" },
  followed: { text: "Followed", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  against: { text: "Went against", className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  ignored: { text: "Ignored", className: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300" },
};

const tone = (x: number | null) => (x === null || x === 0 ? "" : x > 0 ? "text-emerald-600" : "text-red-600");

function WhatIf({ rec }: { rec: JournalRecommendation }) {
  const { ifFollowed, whatYouDid } = rec.whatIf;
  if (ifFollowed === null) {
    return <span className="text-muted-foreground">After 20 trading days</span>;
  }
  return (
    <div className="space-y-0.5 text-sm">
      <div>
        If followed: <span className={cn("tabular-nums", tone(ifFollowed))}>{formatPct(ifFollowed)}</span>
      </div>
      <div className="text-muted-foreground">
        What you did: <span className="tabular-nums">{whatYouDid === null ? "–" : formatPct(whatYouDid)}</span>
        {rec.status === "ignored" && whatYouDid === 0 && " (kept cash)"}
      </div>
    </div>
  );
}

/** Each recommendation, whether you followed it, and its 20-day "what if" (stories 3 and 7). */
export function RecommendationsTable({ rows, market }: { rows: JournalRecommendation[]; market: Market }) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No recommendations yet. Track a line from a suggested portfolio, or hold a stock whose label changes, and it will appear here.
      </p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Stock</TableHead>
          <TableHead>Advice</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Price then</TableHead>
          <TableHead>20-day what if</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="whitespace-nowrap">{formatDate(r.recDate)}</TableCell>
            <TableCell>
              <div className="font-medium">{r.name}</div>
              <div className="text-xs text-muted-foreground">
                {r.ticker} · {r.source === "suggestion" ? "from a suggestion" : "label change"}
              </div>
            </TableCell>
            <TableCell className="capitalize">{r.action}</TableCell>
            <TableCell>
              <Badge variant="secondary" className={STATUS[r.status].className}>
                {STATUS[r.status].text}
              </Badge>
              {r.status === "pending" && r.deadlineDate && (
                <div className="mt-1 text-xs text-muted-foreground">Act by {formatDate(r.deadlineDate)}</div>
              )}
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatPrice(r.priceAtRec, market)}</TableCell>
            <TableCell className="whitespace-normal">
              <WhatIf rec={r} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function TradesTable({ rows, market }: { rows: JournalTrade[]; market: Market }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No trades recorded yet.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Stock</TableHead>
          <TableHead>Side</TableHead>
          <TableHead className="text-right">Quantity</TableHead>
          <TableHead className="text-right">Price</TableHead>
          <TableHead className="text-right">Fee</TableHead>
          <TableHead className="text-right">After 20 days</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((t) => (
          <TableRow key={t.id}>
            <TableCell className="whitespace-nowrap">{formatDate(t.date)}</TableCell>
            <TableCell>
              <div className="font-medium">{t.name}</div>
              <div className="text-xs text-muted-foreground">
                {t.ticker}
                {t.source === "mcp" && " · logged via MCP"}
                {t.recommendationId !== null && " · linked"}
              </div>
            </TableCell>
            <TableCell className="capitalize">{t.side}</TableCell>
            <TableCell className="text-right tabular-nums">{formatQty(t.qtyMicro)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatPrice(t.price, market)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatMoney(t.feeMinor, market)}</TableCell>
            <TableCell className={cn("text-right tabular-nums", tone(t.outcome))}>{t.outcome === null ? "–" : formatPct(t.outcome)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
