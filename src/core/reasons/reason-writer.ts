import type { Label, Market, SignalBreakdown } from '../types';

export interface ReasonInput {
  ticker: string;
  name: string;
  label: Label;
  score: number;
  signals: SignalBreakdown;
}

export interface ReasonOutput {
  ticker: string;
  text: string;
  source: 'ai' | 'template';
}

export interface ReasonWriter {
  /** MUST return one output per input, and never throw. */
  write(market: Market, tradeDate: string, items: ReasonInput[]): Promise<ReasonOutput[]>;
}
