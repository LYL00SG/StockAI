"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { MarketStock } from "@/core/queries/settings";

/** Put each seeded stock on or off your short list. Saves as you tick. (Adding brand-new tickers is not in v1.) */
export function StockToggles({ stocks }: { stocks: MarketStock[] }) {
  const router = useRouter();
  const [on, setOn] = useState(() => new Map(stocks.map((s) => [s.ticker, s.onList])));
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const count = [...on.values()].filter(Boolean).length;

  async function toggle(ticker: string, next: boolean) {
    setError(null);
    setOn((m) => new Map(m).set(ticker, next)); // show the change at once
    try {
      const res = await fetch("/api/settings/stock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticker, onList: next }),
      });
      if (!res.ok) throw new Error((await res.json())?.error?.message ?? "Could not save that change.");
      startTransition(() => router.refresh());
    } catch (err) {
      setOn((m) => new Map(m).set(ticker, !next)); // put it back
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground" role="status">
        {count} of {stocks.length} on your list
      </p>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {stocks.map((s) => (
          <li key={s.ticker}>
            <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={on.get(s.ticker) ?? false}
                onChange={(e) => toggle(s.ticker, e.target.checked)}
              />
              <span className="flex-1">
                <span className="font-medium">{s.name}</span>{" "}
                <span className="text-muted-foreground">
                  {s.ticker} · {s.sector}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
