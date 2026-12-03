import type { ReasonInput } from './reason-writer';

const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;

/** Plain-language phrase for each signal, or null when that signal is neutral. */
function phrases(i: ReasonInput): { weight: number; text: string }[] {
  const { signals: s } = i;
  const v = s.values;
  const out: { weight: number; text: string | null }[] = [
    {
      weight: Math.abs(s.trend),
      text:
        s.trend === 2
          ? 'the price is above its 50- and 200-day averages'
          : s.trend === -2
            ? 'the price is below its 50- and 200-day averages'
            : s.trend === 1
              ? 'the longer-term trend is mixed but leaning up'
              : s.trend === -1
                ? 'the longer-term trend is mixed but leaning down'
                : null,
    },
    {
      weight: Math.abs(s.momentum),
      text:
        s.momentum > 0
          ? `it is up ${pct(v.ret63)} over 3 months`
          : s.momentum < 0
            ? `it is down ${pct(v.ret63)} over 3 months`
            : null,
    },
    {
      weight: Math.abs(s.rsi),
      text: s.rsi > 0 ? 'it looks oversold after a recent drop' : s.rsi < 0 ? 'it looks overbought after a recent run-up' : null,
    },
    { weight: Math.abs(s.volatility), text: s.volatility < 0 ? 'its price swings a lot' : null },
  ];
  return out.filter((p): p is { weight: number; text: string } => p.text !== null).sort((a, b) => b.weight - a.weight);
}

/** Deterministic, never empty. Built from the two strongest signals. */
export function templateReason(i: ReasonInput): string {
  const top = phrases(i)
    .slice(0, 2)
    .map((p) => p.text);
  const verdict = i.label === 'buy' ? 'Buy' : i.label === 'sell' ? 'Sell' : 'Hold';
  if (top.length === 0) return `${verdict}: no strong signal either way right now.`;
  const body = top.join(' and ');
  return `${verdict}: ${body}.`;
}
