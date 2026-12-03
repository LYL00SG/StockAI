// TEMPORARY local copy of Track A's `templateReason` (src/core/reasons/template.ts, task 1A.4).
// Same signature, so Phase 2 (task 2.1) is: delete this file and point the import at ../reasons/template.
//
// Why this exists: the dashboard and MCP server must always show a non-empty reason, even when
// no cached reason exists for the day, and Track A has not merged yet.
// Aiyoh, duplicate code leh... but cannot wait for Track A lah, so copy first, delete later, can.
import type { ReasonInput } from '../reasons/reason-writer';

const pct = (x: number) => `${Math.abs(Math.round(x * 100))}%`;

/** Deterministic plain-language reason from the two strongest signals. Never empty. */
export function templateReason(input: ReasonInput): string {
  const { trend, momentum, rsi, volatility, values } = input.signals;
  const parts: { weight: number; text: string }[] = [];

  if (trend >= 2) parts.push({ weight: Math.abs(trend), text: 'price is above its 50- and 200-day averages' });
  else if (trend === 1) parts.push({ weight: 1, text: 'price is leaning above its longer-term averages' });
  else if (trend === -1) parts.push({ weight: 1, text: 'price is leaning below its longer-term averages' });
  else if (trend <= -2) parts.push({ weight: Math.abs(trend), text: 'price is below its 50- and 200-day averages' });

  if (momentum > 0) parts.push({ weight: Math.abs(momentum), text: `it is up ${pct(values.ret63)} over 3 months` });
  else if (momentum < 0) parts.push({ weight: Math.abs(momentum), text: `it is down ${pct(values.ret63)} over 3 months` });

  if (rsi > 0) parts.push({ weight: Math.abs(rsi), text: 'it has been sold off hard and may bounce' });
  else if (rsi < 0) parts.push({ weight: Math.abs(rsi), text: 'it has run up fast and may cool off' });

  if (volatility < 0) parts.push({ weight: Math.abs(volatility), text: 'its price swings are large' });

  // Stable sort keeps trend, momentum, rsi, volatility order on ties.
  const top = parts.sort((a, b) => b.weight - a.weight).slice(0, 2).map((p) => p.text);
  const body = top.length ? top.join(' and ') : 'no strong signal either way';
  const verdict = { buy: 'Looks like a buy', hold: 'Best to hold', sell: 'Better to avoid or exit' }[input.label];
  const sentence = `${body.charAt(0).toUpperCase()}${body.slice(1)}. ${verdict}.`;
  return sentence;
}
