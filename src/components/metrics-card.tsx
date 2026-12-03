import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Journal } from "@/core/queries/journal";
import { formatPct } from "@/lib/format";

function Stat({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{children}</div>
      <div className="text-xs text-muted-foreground">{hint}</div>
    </div>
  );
}

const NOT_YET = <span className="text-muted-foreground">Not enough data yet</span>;

/** Follow-through, missed-gain and the guardrail (PRD section 7). */
export function MetricsCard({ metrics }: { metrics: Journal["metrics"] }) {
  const { followThrough, missedGain, guardrail } = metrics;
  return (
    <Card>
      <CardHeader>
        <CardTitle>How is following the advice going?</CardTitle>
        <CardDescription>Based on the recommendations you track or hold, and what you did about them.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 sm:grid-cols-3">
        <Stat label="Follow-through" hint="Share of recommendations you acted on within 3 trading days. Target: 30%+ by week 4.">
          {followThrough === null ? NOT_YET : `${Math.round(followThrough * 100)}%`}
        </Stat>
        <Stat label="Missed gain" hint="What the ones you ignored returned over 20 trading days, versus staying in cash.">
          {missedGain === null ? NOT_YET : formatPct(missedGain)}
        </Stat>
        <Stat label="Beating the market?" hint="Your followed buys over 20 trading days, versus the market index.">
          {guardrail.pass === null ? (
            NOT_YET
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <Badge variant={guardrail.pass ? "secondary" : "destructive"}>{guardrail.pass ? "Pass" : "Behind the index"}</Badge>
              <span className="text-sm font-normal text-muted-foreground">
                {formatPct(guardrail.followedRet)} vs {formatPct(guardrail.indexRet)}
              </span>
            </span>
          )}
        </Stat>
      </CardContent>
    </Card>
  );
}
