"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NativeSelect } from "@/components/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MARKET_META, type FeeRule, type Market } from "@/core/types";

/** One market's fee rule: a percentage of each trade, or a flat amount per trade. Defaults to 0. */
export function FeeForm({ market, fee }: { market: Market; fee: FeeRule }) {
  const router = useRouter();
  const [kind, setKind] = useState<FeeRule["kind"]>(fee.kind);
  const [value, setValue] = useState(String(fee.kind === "pct" ? fee.bp / 100 : fee.minor / 100));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();
  const currency = MARKET_META[market].currency;
  const id = `fee-${market}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const n = Number(value === "" ? "0" : value);
    if (!Number.isFinite(n) || n < 0) return setError("Fee must be 0 or more.");
    if (kind === "pct" && n > 100) return setError("A percentage fee cannot be above 100%.");
    setBusy(true);
    try {
      const res = await fetch("/api/settings/fee", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ market, kind, value: n }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? "Could not save the fee.");
      setSaved(true);
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-kind`}>Fee type</Label>
          <NativeSelect id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as FeeRule["kind"])}>
            <option value="pct">Percentage of each trade</option>
            <option value="flat">Flat amount per trade</option>
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-value`}>{kind === "pct" ? "Percent (%)" : `Amount (${currency})`}</Label>
          <Input
            id={`${id}-value`}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setSaved(false);
            }}
          />
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {saved && <p className="text-sm text-muted-foreground" role="status">Saved. New suggestions will use this fee.</p>}
    </form>
  );
}
