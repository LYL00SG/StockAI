"use client";

import { ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { useState } from "react";
import { LabelBadge } from "@/components/label-badge";
import { Sparkline } from "@/components/sparkline";
import { StockChartDialog } from "@/components/stock-chart-dialog";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { StockRow } from "@/core/queries/dashboard";
import type { Label, Market } from "@/core/types";
import { formatPct, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

type Filter = "all" | Label;
const COLS = 7;

/** Today's change, neutral colour: red and green are reserved for Buy/Sell advice. Direction is an arrow plus the sign. */
function Change({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-muted-foreground">–</span>;
  const flat = Math.abs(pct * 100) < 0.005;
  if (flat) return <span className="text-muted-foreground">0.00%</span>;
  const Icon = pct > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center justify-end gap-0.5">
      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      {formatPct(pct, 2)}
    </span>
  );
}

function StockLine({ r, market, onOpen }: { r: StockRow; market: Market; onOpen: (r: StockRow) => void }) {
  return (
    <>
    {/* The row is clickable for mouse users; the button in the first cell is the real control for keyboard and screen readers. */}
    <TableRow className="cursor-pointer max-md:border-b-0" onClick={() => onOpen(r)}>
      <TableCell>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(r);
            }}
            aria-label={`${r.name}: open price chart`}
            className="rounded-sm text-left font-medium underline-offset-2 hover:underline"
          >
            {r.name}
          </button>
          {r.held && <Badge variant="outline">Held</Badge>}
        </div>
        <div className="text-xs text-muted-foreground">{r.ticker}</div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {formatPrice(r.price, market)}
        {/* Below sm the Today column is hidden, so the change sits under the price. */}
        <div className="text-xs text-muted-foreground sm:hidden">
          <Change pct={r.changePct} />
        </div>
      </TableCell>
      <TableCell className="hidden text-right tabular-nums sm:table-cell">
        <Change pct={r.changePct} />
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <Sparkline values={r.sparkline} />
      </TableCell>
      <TableCell>
        <LabelBadge label={r.label} />
      </TableCell>
      <TableCell className="hidden max-w-xs whitespace-normal text-muted-foreground md:table-cell">{r.reason.text}</TableCell>
      <TableCell className="w-8 pl-0 text-right">
        <ChevronRight className="inline size-4 text-muted-foreground" aria-hidden />
      </TableCell>
    </TableRow>
    {/* Below md the Why column is hidden, so the one reason gets its own full-width row under the stock. */}
    <TableRow className="cursor-pointer hover:bg-transparent md:hidden" onClick={() => onOpen(r)}>
      <TableCell colSpan={COLS} className="whitespace-normal pb-3 pt-0 text-sm text-muted-foreground">
        {r.reason.text}
      </TableCell>
    </TableRow>
    </>
  );
}

function SectionHeader({ title, count, first, action }: { title: string; count: number; first?: boolean; action?: React.ReactNode }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={COLS} className={cn("pb-2", first ? "pt-2" : "pt-6")}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">
            {title} <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
          </h2>
          {action}
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * The short list. Buy and Sell come first because they are the decisions; Hold is collapsed behind one click.
 * Click a stock for its chart.
 */
export function StockTable({ rows, market }: { rows: StockRow[]; market: Market }) {
  const [open, setOpen] = useState<StockRow | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [holdOpen, setHoldOpen] = useState(false);

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No stocks on your list for this market. Turn some on in Settings.</p>;
  }

  const buy = rows.filter((r) => r.label === "buy");
  const sell = rows.filter((r) => r.label === "sell");
  const hold = rows.filter((r) => r.label === "hold");
  const none = rows.filter((r) => r.label === null);
  const heldInHold = hold.filter((r) => r.held).length;

  const showBuy = filter === "all" || filter === "buy";
  const showSell = filter === "all" || filter === "sell";
  const showHold = filter === "hold" || (filter === "all" && holdOpen);
  const showNone = filter === "all" && holdOpen;
  const nothingShown = (!showBuy || buy.length === 0) && (!showSell || sell.length === 0) && !showHold && !showNone;

  const chips: { value: Filter; label: string; count: number }[] = [
    { value: "all", label: "All", count: rows.length },
    { value: "buy", label: "Buy", count: buy.length },
    { value: "sell", label: "Sell", count: sell.length },
    { value: "hold", label: "Hold", count: hold.length },
  ];

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Show stocks" className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-pressed={filter === c.value}
            onClick={() => setFilter(c.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
              filter === c.value
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {c.label}
            <span className="tabular-nums opacity-80">{c.count}</span>
          </button>
        ))}
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Stock</TableHead>
            <TableHead className="text-right">Price</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Today</TableHead>
            <TableHead className="hidden sm:table-cell">3 months</TableHead>
            <TableHead>Label</TableHead>
            <TableHead className="hidden md:table-cell">Why</TableHead>
            <TableHead className="w-8">
              <span className="sr-only">Open chart</span>
            </TableHead>
          </TableRow>
        </TableHeader>

        {showBuy && buy.length > 0 && (
          <TableBody>
            <SectionHeader title="Buy" count={buy.length} first />
            {buy.map((r) => (
              <StockLine key={r.stockId} r={r} market={market} onOpen={setOpen} />
            ))}
          </TableBody>
        )}

        {showSell && sell.length > 0 && (
          <TableBody>
            <SectionHeader title="Sell" count={sell.length} first={!showBuy || buy.length === 0} />
            {sell.map((r) => (
              <StockLine key={r.stockId} r={r} market={market} onOpen={setOpen} />
            ))}
          </TableBody>
        )}

        {filter === "all" && (hold.length > 0 || none.length > 0) && (
          <TableBody>
            <SectionHeader
              title="Hold"
              count={hold.length}
              first={buy.length === 0 && sell.length === 0}
              action={
                <button
                  type="button"
                  aria-expanded={holdOpen}
                  onClick={() => setHoldOpen((v) => !v)}
                  className="rounded-sm text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  {holdOpen
                    ? "Hide Hold stocks"
                    : `Show ${hold.length} Hold stocks${heldInHold > 0 ? ` (${heldInHold} you hold)` : ""}`}
                </button>
              }
            />
            {holdOpen && hold.map((r) => <StockLine key={r.stockId} r={r} market={market} onOpen={setOpen} />)}
            {showNone && none.length > 0 && <SectionHeader title="Not enough history yet" count={none.length} />}
            {showNone && none.map((r) => <StockLine key={r.stockId} r={r} market={market} onOpen={setOpen} />)}
          </TableBody>
        )}

        {filter === "hold" && showHold && (
          <TableBody>
            <SectionHeader title="Hold" count={hold.length} first />
            {hold.map((r) => (
              <StockLine key={r.stockId} r={r} market={market} onOpen={setOpen} />
            ))}
          </TableBody>
        )}
      </Table>

      {nothingShown && <p className="text-sm text-muted-foreground">No {filter} stocks on this list right now.</p>}
      <StockChartDialog stock={open} market={market} onClose={() => setOpen(null)} />
    </div>
  );
}
