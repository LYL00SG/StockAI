// Pure indicator functions over a chronological array of (adjusted) closes.
// Each returns null when there is too little history.

/** Simple moving average of the last n values. */
export function sma(values: number[], n: number): number | null {
  if (n <= 0 || values.length < n) return null;
  let sum = 0;
  for (let i = values.length - n; i < values.length; i++) sum += values[i];
  return sum / n;
}

/** Wilder RSI over the whole series, period n. Needs n+1 values. */
export function rsi(values: number[], n = 14): number | null {
  if (values.length < n + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / n;
  let avgLoss = loss / n;
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    avgGain = (avgGain * (n - 1) + Math.max(d, 0)) / n;
    avgLoss = (avgLoss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

/** Simple return over the last n steps: last / value n steps ago - 1. */
export function returnOver(values: number[], n: number): number | null {
  if (n <= 0 || values.length < n + 1) return null;
  const past = values[values.length - 1 - n];
  if (past === 0) return null;
  return values[values.length - 1] / past - 1;
}

/** Annualised volatility: stdev of the last n daily log returns x sqrt(252). Needs n+1 values. */
export function annualisedVol(values: number[], n = 60): number | null {
  if (values.length < n + 1) return null;
  const rets: number[] = [];
  for (let i = values.length - n; i < values.length; i++) {
    if (values[i - 1] <= 0 || values[i] <= 0) return null;
    rets.push(Math.log(values[i] / values[i - 1]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / n;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  return Math.sqrt(variance) * Math.sqrt(252);
}
