// Fetching prices on this device (1.15.0), at most once a day: each fund's
// NAVs (the latest and 13 months of month-ends). Kept in this device's
// storage under the person's uid (removed at sign-out with their other
// keys). Anything that fails keeps what was there: a CAS's values, or cost.
// Shares, ETFs, bonds and gold bonds always keep the CAS's value (sources.ts).
//
// What leaves the device: on a phone, AMFI's file of every fund is
// downloaded (it says nothing of what you hold), and the per-fund NAV source
// (mf.captnemo.in) is told a fund's ISIN about once a month, for its
// month-ends (priceBook.ts historyWanted). The web can't read AMFI's file
// (it's closed to browsers), so there the per-fund source is asked for each
// fund once a day. Never anything else: no folio, units, amounts, name or
// account.

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { HoldingSnapshot } from '../ledger/holdings';
import { personal } from '../thisComputer';
import { log } from '../../utils/log';
import { AMFI_NAV_URL, captnemoUrl, readAmfiNavAll, readCaptnemo } from './sources';
import { fundIsins, historyWanted, withPrices, type PriceBook } from './priceBook';

export interface StoredPrices {
  book: PriceBook;
  /** The day the funds' prices were last fetched, and the day each fund was last asked of the per-fund source. */
  fetched: { funds?: string; asked?: Record<string, string> };
}

/** How prices are fetched: the device's own (getText), or made-up answers in the checks. */
export interface PriceDeps {
  get: (url: string) => Promise<string | null>;
  /** The Android or iPhone app: no browser limits, so AMFI's file can be read. */
  native: boolean;
  /** Data saver on: not AMFI's whole file. */
  saving: boolean;
}

const KEY = 'prices_v2';
/** Until 1.15.2, with an exchange's closing prices in it: removed, and the funds' prices fetched again. */
const OLD_KEY = 'prices_v1';
const EMPTY: StoredPrices = { book: {}, fetched: {} };

export function loadPrices(uid: string | null): StoredPrices {
  if (!uid) return EMPTY;
  try {
    personal().removeItem(`${OLD_KEY}_${uid}`);
    const raw = JSON.parse(personal().getItem(`${KEY}_${uid}`) ?? 'null');
    if (raw && typeof raw === 'object' && raw.book && typeof raw.book === 'object') return { book: raw.book, fetched: raw.fetched ?? {} };
  } catch { /* unreadable: start again */ }
  return EMPTY;
}

export function savePrices(uid: string, p: StoredPrices): void {
  try { personal().setItem(`${KEY}_${uid}`, JSON.stringify(p)); } catch { /* storage full: prices are fetched again tomorrow */ }
}

const native = () => Capacitor.isNativePlatform();

/** A text from the web: through the phone's own networking (no browser limits there), or fetch on the web. */
async function getText(url: string): Promise<string | null> {
  try {
    if (native()) {
      const r = await CapacitorHttp.get({ url, responseType: 'text', connectTimeout: 15000, readTimeout: 30000, headers: { Accept: '*/*' } });
      if (r.status < 200 || r.status >= 300) return null;
      return typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      return res.ok ? await res.text() : null;
    } finally { clearTimeout(timer); }
  } catch {
    return null;
  }
}

/** Data saver on: skip AMFI's file of every fund. */
const saving = () => !!(globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData;

const device = (): PriceDeps => ({ get: getText, native: native(), saving: saving() });

/**
 * Today's prices (and past ones not fetched yet) for the funds a CAS
 * listed; null when there's nothing to fetch or nothing new came.
 */
export async function refreshPrices(lists: readonly HoldingSnapshot[], stored: StoredPrices, today: string, deps: PriceDeps = device()): Promise<StoredPrices | null> {
  const funds = fundIsins(lists);
  if (!funds.length || stored.fetched.funds === today) return null;
  const add: Record<string, Record<string, number>> = {};
  const asked = { ...(stored.fetched.asked ?? {}) };
  const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}-01`;

  // A phone reads AMFI's file of every fund's latest NAV (skipped with data saver on).
  let amfi = false;
  if (deps.native && !deps.saving) {
    const text = await deps.get(AMFI_NAV_URL);
    if (text) {
      amfi = true;
      for (const [isin, [day, nav]] of Object.entries(readAmfiNavAll(text, new Set(funds)))) add[isin] = { [day]: nav };
    }
  }
  // The per-fund source: on a phone for month-ends (and any fund AMFI's file
  // didn't have); on the web, or when AMFI's file didn't come, for every fund.
  const book = withPrices(stored.book, add, today);
  const ask = !deps.native || (!amfi && !deps.saving)
    ? funds
    : [...new Set([...(amfi ? funds.filter(i => !add[i]) : []), ...historyWanted(funds, book, asked, today)])];
  for (const isin of ask) {
    const text = await deps.get(captnemoUrl(isin));
    if (!text) continue;
    try {
      const days = readCaptnemo(JSON.parse(text), from);
      asked[isin] = today;
      if (Object.keys(days).length) add[isin] = { ...days, ...(add[isin] ?? {}) };
    } catch { /* not JSON: asked again next time */ }
  }

  if (!Object.keys(add).length) return null;
  log.debug(`Prices: ${Object.keys(add).length} holdings updated`);
  return { book: withPrices(stored.book, add, today), fetched: { funds: today, asked } };
}
