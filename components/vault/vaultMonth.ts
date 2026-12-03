import { useCallback, useSyncExternalStore } from 'react';
import { latestMonth } from '../../services/ledger/reviewQueue';
import { localDay, parseDay } from '../../utils/dates';
import type { Transaction } from '../../types';

/**
 * The month Vault's views show (Entries, Cash flow, Budget, Net worth): one
 * month for all of them, so stepping to October in Cash flow and switching
 * to Budget shows October's. Until someone steps, it's the newest
 * statement's month (1.15.0), so a statement imported on the 3rd opens on
 * the month it covers. Kept for as long as the app is open.
 */
let picked: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (on: () => void) => {
  listeners.add(on);
  return () => { listeners.delete(on); };
};
const current = () => picked;

/** Sets the month every view shows (null: back to the newest). */
export function pickVaultMonth(month: string | null): void {
  if (month === picked) return;
  picked = month;
  for (const on of listeners) on();
}

/** This month, YYYY-MM. */
export const thisMonth = (): string => localDay().slice(0, 7);

/** The month `by` months from `month`. */
export function stepMonth(month: string, by: number): string {
  const d = parseDay(`${month}-01`);
  return localDay(new Date(d.getFullYear(), d.getMonth() + by, 1)).slice(0, 7);
}

/** The month shown, and a way to step it (never past this month). */
export function useVaultMonth(entries: readonly Pick<Transaction, 'date'>[]): [string, (by: number) => void] {
  const chosen = useSyncExternalStore(subscribe, current, current);
  const now = thisMonth();
  const month = chosen ?? latestMonth(entries, now);
  const step = useCallback((by: number) => {
    const next = stepMonth(month, by);
    pickVaultMonth(next > thisMonth() ? thisMonth() : next);
  }, [month]);
  return [month, step];
}

/** "November 2026". */
export const monthName = (month: string): string =>
  parseDay(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** "November". */
export const monthShort = (month: string): string =>
  parseDay(`${month}-01`).toLocaleDateString('en-GB', { month: 'long' });

/** "30 Nov 2026" for a YYYY-MM-DD day. */
export const dayName = (day: string, year = true): string =>
  parseDay(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
