"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NativeSelect } from "@/components/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MARKET_META, type Market, type RiskLevel } from "@/core/types";

const RISKS: { value: RiskLevel; label: string }[] = [
  { value: "conservative", label: "Conservative: steadier stocks, 20% cash" },
  { value: "balanced", label: "Balanced: 10% cash" },
  { value: "aggressive", label: "Aggressive: no volatility cap, no cash" },
];

/** Exactly three inputs: budget, risk level, market (PRD story 5). */
export function SuggestForm({ currentMarket }: { currentMarket: Market }) {
  const router = useRouter();
  const [budget, setBudget] = useState("");
  const [risk, setRisk] = useState<RiskLevel>("balanced");
  const [market, setMarket] = useState<Market>(currentMarket);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = Number(budget);
    if (!budget.trim() || !Number.isFinite(amount) || amount <= 0) {
      setError("Enter a budget above 0.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ budget: amount, risk, market }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? "Could not build a suggestion.");
      // The result is shown for the page's market, so move the page to the market that was just used.
      if (market !== currentMarket) {
        await fetch("/api/market", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ market }) });
      }
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="budget">Budget ({MARKET_META[market].currency})</Label>
          <Input
            id="budget"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            placeholder="1000"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            aria-describedby={error ? "suggest-error" : undefined}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="risk">Risk level</Label>
          <NativeSelect id="risk" value={risk} onChange={(e) => setRisk(e.target.value as RiskLevel)}>
            {RISKS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="market">Market</Label>
          <NativeSelect id="market" value={market} onChange={(e) => setMarket(e.target.value as Market)}>
            <option value="US">US (USD)</option>
            <option value="MY">Bursa Malaysia (MYR)</option>
          </NativeSelect>
        </div>
      </div>
      {error && (
        <Alert variant="destructive" id="suggest-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? "Building…" : "Suggest a portfolio"}
      </Button>
    </form>
  );
}
