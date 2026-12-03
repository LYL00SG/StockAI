// Idempotent seed: curated stock lists (researched 2026-12-03), two indexes, default settings.
// The KLCI list goes stale on 2026-12-21 (index expands to 50 stocks): re-seed then.
import { getDb, type Db } from '../src/core/db/client';
import { settings, stocks } from '../src/core/db/schema';
import type { FeeRule, Market } from '../src/core/types';

type Seed = { ticker: string; name: string; sector: string };

const US: Seed[] = [
  { ticker: 'AAPL', name: 'Apple', sector: 'Information Technology' },
  { ticker: 'NVDA', name: 'NVIDIA', sector: 'Information Technology' },
  { ticker: 'GOOGL', name: 'Alphabet', sector: 'Communication Services' },
  { ticker: 'MSFT', name: 'Microsoft', sector: 'Information Technology' },
  { ticker: 'AMZN', name: 'Amazon', sector: 'Consumer Discretionary' },
  { ticker: 'TSLA', name: 'Tesla', sector: 'Consumer Discretionary' },
  { ticker: 'META', name: 'Meta Platforms', sector: 'Communication Services' },
  { ticker: 'AVGO', name: 'Broadcom', sector: 'Information Technology' },
  { ticker: 'LLY', name: 'Eli Lilly', sector: 'Health Care' },
  { ticker: 'BRK-B', name: 'Berkshire Hathaway', sector: 'Financials' },
  { ticker: 'WMT', name: 'Walmart', sector: 'Consumer Staples' },
  { ticker: 'JPM', name: 'JPMorgan Chase', sector: 'Financials' },
  { ticker: 'MU', name: 'Micron Technology', sector: 'Information Technology' },
  { ticker: 'V', name: 'Visa', sector: 'Financials' },
  { ticker: 'AMD', name: 'Advanced Micro Devices', sector: 'Information Technology' },
  { ticker: 'XOM', name: 'ExxonMobil', sector: 'Energy' },
  { ticker: 'JNJ', name: 'Johnson & Johnson', sector: 'Health Care' },
  { ticker: 'MA', name: 'Mastercard', sector: 'Financials' },
  { ticker: 'ABBV', name: 'AbbVie', sector: 'Health Care' },
  { ticker: 'COST', name: 'Costco', sector: 'Consumer Staples' },
  { ticker: 'PLTR', name: 'Palantir', sector: 'Information Technology' },
  { ticker: 'CVX', name: 'Chevron', sector: 'Energy' },
  { ticker: 'KO', name: 'Coca-Cola', sector: 'Consumer Staples' },
  { ticker: 'PG', name: 'Procter & Gamble', sector: 'Consumer Staples' },
  { ticker: 'CSCO', name: 'Cisco', sector: 'Information Technology' },
];

const MY: Seed[] = [
  { ticker: '5326.KL', name: '99 Speed Mart', sector: 'Consumer Products & Services' },
  { ticker: '1015.KL', name: 'AMMB Holdings', sector: 'Financial Services' },
  { ticker: '6888.KL', name: 'Axiata Group', sector: 'Telecommunications & Media' },
  { ticker: '6947.KL', name: 'CelcomDigi', sector: 'Telecommunications & Media' },
  { ticker: '1023.KL', name: 'CIMB Group', sector: 'Financial Services' },
  { ticker: '5398.KL', name: 'Gamuda', sector: 'Construction' },
  { ticker: '5819.KL', name: 'Hong Leong Bank', sector: 'Financial Services' },
  { ticker: '5225.KL', name: 'IHH Healthcare', sector: 'Health Care' },
  { ticker: '1961.KL', name: 'IOI Corporation', sector: 'Plantation' },
  { ticker: '5249.KL', name: 'IOI Properties', sector: 'Property' },
  { ticker: '2445.KL', name: 'Kuala Lumpur Kepong', sector: 'Plantation' },
  { ticker: '1155.KL', name: 'Maybank', sector: 'Financial Services' },
  { ticker: '6012.KL', name: 'Maxis', sector: 'Telecommunications & Media' },
  { ticker: '3816.KL', name: 'MISC', sector: 'Transportation & Logistics' },
  { ticker: '5296.KL', name: 'MR D.I.Y.', sector: 'Consumer Products & Services' },
  { ticker: '4707.KL', name: 'Nestlé Malaysia', sector: 'Consumer Products & Services' },
  { ticker: '5183.KL', name: 'PETRONAS Chemicals', sector: 'Industrial Products & Services' },
  { ticker: '5681.KL', name: 'PETRONAS Dagangan', sector: 'Consumer Products & Services' },
  { ticker: '6033.KL', name: 'PETRONAS Gas', sector: 'Utilities' },
  { ticker: '4065.KL', name: 'PPB Group', sector: 'Consumer Products & Services' },
  { ticker: '8869.KL', name: 'Press Metal', sector: 'Industrial Products & Services' },
  { ticker: '1295.KL', name: 'Public Bank', sector: 'Financial Services' },
  { ticker: '1066.KL', name: 'RHB Bank', sector: 'Financial Services' },
  { ticker: '5285.KL', name: 'SD Guthrie', sector: 'Plantation' },
  { ticker: '5211.KL', name: 'Sunway', sector: 'Industrial Products & Services' },
  { ticker: '5555.KL', name: 'Sunway Healthcare', sector: 'Health Care' },
  { ticker: '4863.KL', name: 'Telekom Malaysia', sector: 'Telecommunications & Media' },
  { ticker: '5347.KL', name: 'Tenaga Nasional', sector: 'Utilities' },
  { ticker: '4677.KL', name: 'YTL Corporation', sector: 'Utilities' },
  { ticker: '6742.KL', name: 'YTL Power', sector: 'Utilities' },
];

const INDEXES: (Seed & { market: Market })[] = [
  { ticker: '^GSPC', name: 'S&P 500', sector: 'Index', market: 'US' },
  { ticker: '^KLSE', name: 'FBM KLCI', sector: 'Index', market: 'MY' },
];

export function seed(db: Db): void {
  const rows = [
    ...US.map((s) => ({ ...s, market: 'US' as Market, onList: true, isIndex: false })),
    ...MY.map((s) => ({ ...s, market: 'MY' as Market, onList: true, isIndex: false })),
    ...INDEXES.map((s) => ({ ...s, onList: false, isIndex: true })),
  ];
  // Upsert by ticker. `onList` is deliberately not overwritten so user toggles survive a re-seed.
  for (const r of rows) {
    db.insert(stocks)
      .values(r)
      .onConflictDoUpdate({
        target: stocks.ticker,
        set: { name: r.name, sector: r.sector, market: r.market, isIndex: r.isIndex },
      })
      .run();
  }
  const defaultFee: FeeRule = { kind: 'pct', bp: 0 };
  for (const market of ['US', 'MY'] as const) {
    db.insert(settings)
      .values({ key: `fee:${market}`, value: JSON.stringify(defaultFee) })
      .onConflictDoNothing()
      .run();
  }
}

// Run only when executed directly (`npm run db:seed`), not when imported by seed-fake or tests.
if (process.argv[1] && /seed\.ts$/.test(process.argv[1].replaceAll('\\', '/'))) {
  const db = getDb();
  seed(db);
  console.error(`[stockai:seed] seeded ${US.length + MY.length} stocks + ${INDEXES.length} indexes`);
}
