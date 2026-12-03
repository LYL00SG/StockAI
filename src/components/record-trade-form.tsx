"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NativeSelect } from "@/components/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { MarketStock } from "@/core/queries/settings";
import { MARKET_META, type Market } from "@/core/types";
import { formatDate } from "@/lib/format";

export interface PendingRec {
  id: number;
  ticker: string;
  action: "buy" | "sell";
  recDate: string;
}

/** Record a trade you made at your broker, optionally against a recommendation (story 3). */
export function RecordTradeForm({
  market,
  stocks,
  pending,
  today,
}: {
  market: Market;
  stocks: MarketStock[];
  pending: PendingRec[];
  today: string;
}) {
  const router = useRouter();
  const [ticker, setTicker] = useState(stocks[0]?.ticker ?? "");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(today);
  const [fee, setFee] = useState("");
  const [recId, setRecId] = useState(""); // "" = link automatically
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  const recsForStock = pending.filter((r) => r.ticker === ticker);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    const q = Number(quantity);
    const p = Number(price);
    if (!quantity.trim() || !Number.isFinite(q) || q <= 0) return setError("Enter a quantity above 0.");
    if (!price.trim() || !Number.isFinite(p) || p <= 0) return setError("Enter a price above 0.");
    if (fee.trim() && (!Number.isFinite(Number(fee)) || Number(fee) < 0)) return setError("Fee cannot be negative.");

    setBusy(true);
    try {
      const res = await fetch("/api/trades", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ticker,
          side,
          quantity: q,
          price: p,
          date,
          fee: fee.trim() ? Number(fee) : undefined,
          recommendationId: recId ? Number(recId) : null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? "Could not record the trade.");
      setDone(
        body.status === "followed"
          ? "Trade recorded. It matched a recommendation: followed."
          : body.status === "against"
            ? "Trade recorded. It matched a recommendation, but you went the other way."
            : "Trade recorded.",
      );
      setQuantity("");
      setPrice("");
      setFee("");
      setRecId("");
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const currency = MARKET_META[market].currency;
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="trade-stock">Stock</Label>
          <NativeSelect
            id="trade-stock"
            value={ticker}
            onChange={(e) => {
              setTicker(e.target.value);
              setRecId("");
            }}
          >
            {stocks.map((s) => (
              <option key={s.ticker} value={s.ticker}>
                {s.name} ({s.ticker})
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trade-side">What you did</Label>
          <NativeSelect id="trade-side" value={side} onChange={(e) => setSide(e.target.value as "buy" | "sell")}>
            <option value="buy">Bought</option>
            <option value="sell">Sold</option>
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trade-date">Date</Label>
          <Input id="trade-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trade-qty">Quantity (shares, fractions OK)</Label>
          <Input id="trade-qty" type="number" inputMode="decimal" min="0" step="any" placeholder="2.5" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trade-price">Price per share ({currency})</Label>
          <Input id="trade-price" type="number" inputMode="decimal" min="0" step="any" placeholder="190.00" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trade-fee">Fee, if any ({currency})</Label>
          <Input id="trade-fee" type="number" inputMode="decimal" min="0" step="any" placeholder="0" value={fee} onChange={(e) => setFee(e.target.value)} />
        </div>
      </div>

      {recsForStock.length > 0 && (
        <div className="space-y-1.5 sm:max-w-md">
          <Label htmlFor="trade-rec">Which recommendation was this for?</Label>
          <NativeSelect id="trade-rec" value={recId} onChange={(e) => setRecId(e.target.value)}>
            <option value="">Match automatically (oldest open one)</option>
            {recsForStock.map((r) => (
              <option key={r.id} value={r.id}>
                {r.action === "buy" ? "Buy" : "Sell"} recommended on {formatDate(r.recDate)}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {done && (
        <Alert>
          <AlertDescription>{done}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={busy || stocks.length === 0}>
        {busy ? "Saving…" : "Record trade"}
      </Button>
    </form>
  );
}
