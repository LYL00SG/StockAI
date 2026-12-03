"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { RecStatus } from "@/core/types";

const STATUS_TEXT: Record<RecStatus, string> = {
  pending: "Tracking",
  followed: "Followed",
  against: "Went against",
  ignored: "Ignored",
};

/** Turns a suggested line into a recommendation the journal follows. Shows its status once tracked. */
export function TrackButton({ lineId, status }: { lineId: number; status: RecStatus | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  if (status) return <Badge variant="outline">{STATUS_TEXT[status]}</Badge>;

  async function track() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/suggestions/lines/${lineId}/track`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json())?.error?.message ?? "Could not track this line.");
      startTransition(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not track this line.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="outline" onClick={track} disabled={busy}>
        {busy ? "Tracking…" : "Track"}
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
