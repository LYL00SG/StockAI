import type { Market } from '../types';
import type { ReasonInput, ReasonOutput, ReasonWriter } from './reason-writer';
import { mergeReasons } from './merge';

export { templateReason } from './template';

/** Template-only writer: used when the AI is disabled or no key is configured. */
export const templateWriter: ReasonWriter = {
  async write(_market: Market, _tradeDate: string, items: ReasonInput[]): Promise<ReasonOutput[]> {
    return mergeReasons(items, null);
  },
};

/**
 * Chooses the writer. Template-only when STOCKAI_AI_ENABLED !== 'true' or the key is missing.
 * Loaded lazily so the MCP server (which never uses AI) doesn't pull in `server-only`.
 */
export async function getReasonWriter(): Promise<ReasonWriter> {
  const apiKey = process.env.OPENCODE_GO_API_KEY;
  if (process.env.STOCKAI_AI_ENABLED !== 'true' || !apiKey) return templateWriter;
  const { createGoWriter } = await import('./go-writer');
  return createGoWriter({ apiKey });
}
