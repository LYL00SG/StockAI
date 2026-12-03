"use client";

import { useEffect, useState } from "react";
import { LabelBadge } from "@/components/label-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ChartData, ChartRange } from "@/core/queries/chart";
import type { StockRow } from "@/core/queries/dashboard";
import type { Market } from "@/core/types";
import { formatPrice } from "@/lib/format";
import { useDarkMode } from "@/lib/use-dark-mode";

const RANGES: ChartRange[] = ["1M", "3M", "1Y"];

// lightweight-charts cannot parse oklch(), so the chart gets hex/rgba values that mirror the theme tokens.
// Neutral line: red and green are reserved for Buy/Sell advice.
const CHART_COLORS = {
  light: { text: "#52525b", grid: "rgba(0,0,0,0.08)", line: "#18181b" },
  dark: { text: "#a1a1aa", grid: "rgba(255,255,255,0.1)", line: "#fafafa" },
} as const;

/** 1M / 3M / 1Y price chart (story 4). lightweight-charts touches `window`, so it is imported inside an effect. */
export function StockChartDialog({ stock, market, onClose }: { stock: StockRow | null; market: Market; onClose: () => void }) {
  const [range, setRange] = useState<ChartRange>("3M");
  // The last finished request, tagged with the key it was for. Anything for another stock/range counts as "loading".
  const [result, setResult] = useState<{ key: string; data?: ChartData; error?: string } | null>(null);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const dark = useDarkMode();
  const key = stock ? `${stock.ticker}:${range}` : null;
  const data = result?.key === key ? (result.data ?? null) : null;
  const error = result?.key === key ? (result.error ?? null) : null;

  // Load the series whenever the stock or range changes.
  useEffect(() => {
    if (!stock || !key) return;
    let cancelled = false;
    fetch(`/api/chart?ticker=${encodeURIComponent(stock.ticker)}&range=${range}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error?.message ?? "Could not load the chart.");
        if (!cancelled) setResult({ key, data: body as ChartData });
      })
      .catch((e: Error) => !cancelled && setResult({ key, error: e.message }));
    return () => {
      cancelled = true;
    };
  }, [stock, range, key]);

  // Draw it.
  useEffect(() => {
    if (!el || !data || data.points.length === 0) return;
    let disposed = false;
    let remove: (() => void) | undefined;
    import("lightweight-charts").then(({ createChart, LineSeries, ColorType }) => {
      if (disposed) return;
      const colors = dark ? CHART_COLORS.dark : CHART_COLORS.light;
      const chart = createChart(el, {
        height: 260,
        autoSize: true,
        // The attribution link is in the dialog footer.
        layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: colors.text, attributionLogo: false },
        grid: { vertLines: { visible: false }, horzLines: { color: colors.grid } },
        rightPriceScale: { borderVisible: false },
        timeScale: { borderVisible: false },
      });
      const series = chart.addSeries(LineSeries, { color: colors.line, lineWidth: 2 });
      series.setData(data.points.map((p) => ({ time: p.date, value: p.close })));
      chart.timeScale().fitContent();
      remove = () => chart.remove();
    });
    return () => {
      disposed = true;
      remove?.();
    };
  }, [el, data, dark]);

  return (
    <Dialog open={stock !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        {stock && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {stock.name} <span className="text-sm font-normal text-muted-foreground">{stock.ticker}</span>
                <LabelBadge label={stock.label} />
              </DialogTitle>
              <DialogDescription>
                {formatPrice(stock.price, market)} · {stock.reason.text}
              </DialogDescription>
            </DialogHeader>
            <Tabs value={range} onValueChange={(v) => setRange(v as ChartRange)}>
              <TabsList>
                {RANGES.map((r) => (
                  <TabsTrigger key={r} value={r}>
                    {r}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : data && data.points.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No price history yet.</p>
            ) : (
              <div ref={setEl} className="h-[260px] w-full" aria-label={`${stock.name} price chart, ${range}`} />
            )}
            <p className="text-xs text-muted-foreground">
              Charts by{" "}
              <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                TradingView Lightweight Charts
              </a>
              . Prices are raw closes.
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
