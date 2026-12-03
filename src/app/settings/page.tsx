import { FeeForm } from "@/components/fee-form";
import { StockToggles } from "@/components/stock-toggles";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getFeeRule, listMarketStocks } from "@/core/queries/settings";
import { db, getMarket } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const market = await getMarket();
  const stocks = listMarketStocks(db(), market);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Your broker fees and the stocks on your short list.</p>
      </div>

      <section aria-labelledby="fees-heading" className="space-y-3">
        <div>
          <h2 id="fees-heading" className="text-base font-semibold">
            Broker fees
          </h2>
          <p className="text-sm text-muted-foreground">
            One setting per market. It is subtracted before money is allocated, so a suggestion never goes over your budget. The default is 0.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {(["US", "MY"] as const).map((m) => (
            <Card key={m}>
              <CardHeader>
                <CardTitle>{m === "US" ? "US market" : "Bursa Malaysia"}</CardTitle>
                <CardDescription>{m === "US" ? "Charged in USD" : "Charged in MYR"}</CardDescription>
              </CardHeader>
              <CardContent>
                <FeeForm market={m} fee={getFeeRule(db(), m)} />
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="list-heading" className="space-y-3">
        <div>
          <h2 id="list-heading" className="text-base font-semibold">
            Your {market === "US" ? "US" : "Bursa"} list
          </h2>
          <p className="text-sm text-muted-foreground">
            Untick a stock to take it off the dashboard and out of suggestions. Switch market at the top to edit the other list.
          </p>
        </div>
        {/* key resets the checkbox state when the market changes */}
        <StockToggles key={market} stocks={stocks} />
      </section>
    </div>
  );
}
