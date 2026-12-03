import type { ReasonInput, ReasonOutput } from './reason-writer';
import { templateReason } from './template';

/** Pure merge: AI text where valid, template otherwise. Always one output per input, in order. */
export function mergeReasons(items: ReasonInput[], ai: Map<string, string> | null): ReasonOutput[] {
  return items.map((i) => {
    const text = ai?.get(i.ticker);
    return text
      ? { ticker: i.ticker, text, source: 'ai' as const }
      : { ticker: i.ticker, text: templateReason(i), source: 'template' as const };
  });
}
