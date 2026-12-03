import type { Bar } from '../types';

export interface MarketData {
  /** Raw + adjusted merged by date. */
  getDailyBars(symbol: string, period: '5d' | '1mo' | '3mo' | '6mo' | '1y' | '2y' | '5y'): Promise<Bar[]>;
  close(): Promise<void>;
}
