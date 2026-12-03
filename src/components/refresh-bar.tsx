"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Market, RefreshStatus } from "@/core/types";
import { formatDate } from "@/lib/format";

/**
 * Refresh on open (PRD): POST /api/refresh, poll every 2 s, re-render the page when done.
 * Only AFTER that re-render has finished do we POST /api/visit, so this visit's label changes are shown first
 * and only then count as seen (story 8). Marking the visit on first render would hide today's flips.
 */
export function RefreshBar({ market, dataAsOf }: { market: Market; dataAsOf: string | null }) {
  const router = useRouter();
  const [status, setStatus] = useState<RefreshStatus | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [rerendered, setRerendered] = useState(false);
  const [isPending, startTransition] = useTransition();
  const visitSent = useRef(false);

  // Start the refresh on mount and poll until it finishes.
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const res = await fetch("/api/refresh", { cache: "no-store" });
        const s = (await res.json()) as RefreshStatus;
        if (stop) return;
        setStatus(s);
        if (s.state === "running") {
          timer = setTimeout(poll, 2000);
        } else {
          if (s.state === "error") setFailed(s.error ?? "The refresh failed.");
          setRerendered(true);
          startTransition(() => router.refresh()); // same batch as setRerendered, so isPending is already true
        }
      } catch {
        if (stop) return;
        setFailed("Could not reach the refresh service.");
        setRerendered(true);
        startTransition(() => router.refresh());
      }
    }

    fetch("/api/refresh", { method: "POST" })
      .then(() => poll())
      .catch(() => poll());

    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [router]);

  // Mark the visit once the re-render after the refresh has settled.
  useEffect(() => {
    if (!rerendered || isPending || visitSent.current) return;
    visitSent.current = true;
    fetch("/api/visit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ market }),
    }).catch(() => {
      /* a missed visit mark only means the banner shows once more */
    });
  }, [rerendered, isPending, market]);

  const running = !rerendered;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground" role="status" aria-live="polite">
      <span>Data as of {formatDate(dataAsOf)}</span>
      {running && (
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 animate-pulse rounded-full bg-foreground/50" aria-hidden />
          {status?.step && status.step !== "stub" ? `Updating: ${status.step}` : "Updating…"}
        </span>
      )}
      {failed && <span className="text-destructive">Couldn’t update just now. Showing saved data.</span>}
    </div>
  );
}
