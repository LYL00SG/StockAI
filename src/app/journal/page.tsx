import { MetricsCard } from "@/components/metrics-card";
import { RecommendationsTable, TradesTable } from "@/components/journal-tables";
import { RecordTradeForm } from "@/components/record-trade-form";
import { marketLocalDate } from "@/core/journal/local-date";
import { getJournal } from "@/core/queries/journal";
import { listMarketStocks } from "@/core/queries/settings";
import { db, getMarket } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function JournalPage() {
  const market = await getMarket();
  const journal = getJournal(db(), market);
  const stocks = listMarketStocks(db(), market);
  const pending = journal.recommendations
    .filter((r) => r.status === "pending")
    .map((r) => ({ id: r.id, ticker: r.ticker, action: r.action, recDate: r.recDate }));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Journal</h1>
        <p className="text-sm text-muted-foreground">
          Record what you actually did at your broker. StockAI compares it with the advice and shows what the other choice would have returned.
        </p>
      </div>

      <MetricsCard metrics={journal.metrics} />

      <section aria-labelledby="record-heading" className="space-y-3">
        <h2 id="record-heading" className="text-base font-semibold">
          Record a trade
        </h2>
        {/* key resets the form (selected stock, prices) when the market is switched in the nav */}
        <RecordTradeForm key={market} market={market} stocks={stocks} pending={pending} today={marketLocalDate(market, new Date())} />
      </section>

      <section aria-labelledby="recs-heading" className="space-y-3">
        <h2 id="recs-heading" className="text-base font-semibold">
          Recommendations
        </h2>
        <RecommendationsTable rows={journal.recommendations} market={market} />
      </section>

      <section aria-labelledby="trades-heading" className="space-y-3">
        <h2 id="trades-heading" className="text-base font-semibold">
          Your trades
        </h2>
        <TradesTable rows={journal.trades} market={market} />
      </section>
    </div>
  );
}
