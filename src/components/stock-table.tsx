"use client";

import { useState } from "react";
import { LabelBadge } from "@/components/label-badge";
import { Sparkline } from "@/components/sparkline";
import { StockChartDialog } from "@/components/stock-chart-dialog";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { StockRow } from "@/core/queries/dashboard";
import type { Market } from "@/core/types";
import { formatPct, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The short list: ticker, price, % change, 3-month trend, one label, one reason. Click a row for the chart. */
export function StockTable({ rows, market }: { rows: StockRow[]; market: Market }) {
  const [open, setOpen] = useState<StockRow | null>(null);

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No stocks on your list for this market. Turn some on in Settings.</p>;
  }

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Stock</TableHead>
            <TableHead className="text-right">Price</TableHead>
            <TableHead className="text-right">Today</TableHead>
            <TableHead className="hidden sm:table-cell">3 months</TableHead>
            <TableHead>Label</TableHead>
            <TableHead className="hidden md:table-cell">Why</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow
              key={r.stockId}
              tabIndex={0}
              role="button"
              aria-label={`${r.name}: open chart`}
              className="cursor-pointer"
              onClick={() => setOpen(r)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setOpen(r);
                }
              }}
            >
              <TableCell>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{r.name}</span>
                  {r.held && <Badge variant="outline">Held</Badge>}
                </div>
                <div className="text-xs text-muted-foreground">{r.ticker}</div>
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatPrice(r.price, market)}</TableCell>
              <TableCell
                className={cn(
                  "text-right tabular-nums",
                  r.changePct !== null && r.changePct > 0 && "text-emerald-600",
                  r.changePct !== null && r.changePct < 0 && "text-red-600",
                )}
              >
                {formatPct(r.changePct, 2)}
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <Sparkline values={r.sparkline} />
              </TableCell>
              <TableCell>
                <LabelBadge label={r.label} />
              </TableCell>
              <TableCell className="hidden max-w-xs whitespace-normal text-muted-foreground md:table-cell">{r.reason.text}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <StockChartDialog stock={open} market={market} onClose={() => setOpen(null)} />
    </>
  );
}
