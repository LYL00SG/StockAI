import { HoldingsHeader } from "@/components/holdings-header";
import { RefreshBar } from "@/components/refresh-bar";
import { SinceLastVisitBanner } from "@/components/since-last-visit-banner";
import { StockTable } from "@/components/stock-table";
import { getDashboard } from "@/core/queries/dashboard";
import { db, getMarket } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const market = await getMarket();
  const d = getDashboard(db(), market);

  return (
    <div className="space-y-6">
      <RefreshBar market={market} dataAsOf={d.dataAsOf.prices} />
      <SinceLastVisitBanner changes={d.labelChangesSinceLastVisit} />
      <HoldingsHeader summary={d.holdings} market={market} />
      <StockTable rows={d.stocks} market={market} />
    </div>
  );
}
