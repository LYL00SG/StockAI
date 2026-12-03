import { SuggestForm } from "@/components/suggest-form";
import { SuggestionResult } from "@/components/suggestion-result";
import { getLatestSuggestion } from "@/core/queries/suggestion";
import { db, getMarket } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function SuggestPage() {
  const market = await getMarket();
  const latest = getLatestSuggestion(db(), market);

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Suggest a portfolio</h1>
          <p className="text-sm text-muted-foreground">
            Give a budget, a risk level and a market. Only stocks labelled Buy get money, and the total never goes over your budget.
          </p>
        </div>
        {/* key resets the form's own state when the market is switched in the nav */}
        <SuggestForm key={market} currentMarket={market} />
      </section>
      {latest ? (
        <section aria-labelledby="latest-heading" className="space-y-3">
          <h2 id="latest-heading" className="text-base font-semibold">
            Latest suggestion
          </h2>
          <SuggestionResult s={latest} />
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">No suggestion yet for this market.</p>
      )}
    </div>
  );
}
