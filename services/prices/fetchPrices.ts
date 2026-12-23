// Fetching prices on this device (1.15.0), at most once a day: each fund's
// NAVs (the latest and 13 months of month-ends) and, on phones, the exchange's
// closes for shares, ETFs, bonds and SGBs (today's, and each month-end since
// the CAS). Kept in this device's storage under the person's uid (removed
// at sign-out with their other keys). Anything that fails keeps what was
// there: a CAS's values, or cost.
//
// What leaves the device: on a phone, AMFI's and BSE's whole-market files
// are downloaded (they say nothing of what you hold), and the per-fund NAV
// source (mf.captnemo.in) is told a fund's ISIN about once a month, for its
// month-ends (priceBook.ts historyWanted). The web can't read AMFI's or
// BSE's files (they're closed to browsers), so there the per-fund source
// is asked for each fund once a day and shares stay at the CAS's value.
// Never anything else: no folio, units, amounts, name or account.

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { HoldingSnapshot } from '../ledger/holdings';
import { personal } from '../thisComputer';
import { log } from '../../utils/log';
import { AMFI_NAV_URL, bseBhavcopyUrl, captnemoUrl, readAmfiNavAll, readBhavcopy, readCaptnemo } from './sources';
import { historyWanted, monthEndsBetween, wantedIsins, withPrices, type PriceBook } from './priceBook';

export interface StoredPrices {
  book: PriceBook;
  /**
   * The day each kind of price was last fetched, the month-ends fetched for
   * listed holdings, and the day each fund was last asked of the per-fund source.
   */
  fetched: { funds?: string; listed?: string; months?: string[]; asked?: Record<string, string> };
}

/** How prices are fetched: the device's own (getText), or made-up answers in the checks. */
export interface PriceDeps {
  get: (url: string) => Promise<string | null>;
  /** The Android or iPhone app: no browser limits, so AMFI's and BSE's files can be read. */
  native: boolean;
  /** Data saver on: no whole-market files. */
  saving: boolean;
}

const KEY = 'prices_v1';
const EMPTY: StoredPrices = { book: {}, fetched: {} };

export function loadPrices(uid: string | null): StoredPrices {
  if (!uid) return EMPTY;
  try {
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

const back = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
/** Data saver on: skip the exchange's day files (about 800 KB each). */
const saving = () => !!(globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData;

const device = (): PriceDeps => ({ get: getText, native: native(), saving: saving() });

/** The exchange's closes for a day, or the trading day before it (up to a week back): its day and the ISINs' closes. */
async function closesNear(get: PriceDeps['get'], day: string, wanted: ReadonlySet<string>): Promise<{ day: string; closes: Record<string, number> } | null> {
  for (let n = 0; n < 7; n++) {
    const d = back(day, n);
    const csv = await get(bseBhavcopyUrl(d));
    if (!csv) continue;
    const read = readBhavcopy(csv, wanted);
    if (Object.keys(read.closes).length) return { day: read.day ?? d, closes: read.closes };
  }
  return null;
}

/**
 * Today's prices (and past ones not fetched yet) for the holdings a CAS
 * listed; null when there's nothing to fetch or nothing new came.
 */
export async function refreshPrices(lists: readonly HoldingSnapshot[], stored: StoredPrices, today: string, deps: PriceDeps = device()): Promise<StoredPrices | null> {
  const { funds, listed } = wantedIsins(lists);
  if (!funds.length && !listed.length) return null;
  const add: Record<string, Record<string, number>> = {};
  const fetched = { ...stored.fetched, months: [...(stored.fetched.months ?? [])], asked: { ...(stored.fetched.asked ?? {}) } };
  let changed = false;
  const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}-01`;

  if (funds.length && stored.fetched.funds !== today) {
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
      : [...new Set([...(amfi ? funds.filter(i => !add[i]) : []), ...historyWanted(funds, book, fetched.asked, today)])];
    for (const isin of ask) {
      const text = await deps.get(captnemoUrl(isin));
      if (!text) continue;
      try {
        const days = readCaptnemo(JSON.parse(text), from);
        fetched.asked[isin] = today;
        if (Object.keys(days).length) add[isin] = { ...days, ...(add[isin] ?? {}) };
      } catch { /* not JSON: asked again next time */ }
    }
    if (Object.keys(add).length) { fetched.funds = today; changed = true; }
  }

  if (listed.length && deps.native && !deps.saving && stored.fetched.listed !== today) {
    const wanted = new Set(listed);
    const latest = await closesNear(deps.get, today, wanted);
    if (latest) {
      for (const [isin, close] of Object.entries(latest.closes)) add[isin] = { ...(add[isin] ?? {}), [latest.day]: close };
      fetched.listed = today;
      changed = true;
    }
    // Each month's end since the earliest CAS of these, once.
    const since = lists.filter(s => s.kind !== 'mutualFund').map(s => s.asOf).sort()[0];
    for (const end of since ? monthEndsBetween(since, today) : []) {
      if (fetched.months.includes(end) || end === latest?.day) continue;
      const near = await closesNear(deps.get, end, wanted);
      if (!near) continue;
      for (const [isin, close] of Object.entries(near.closes)) add[isin] = { ...(add[isin] ?? {}), [near.day]: close };
      fetched.months.push(end);
      changed = true;
    }
  }

  if (!changed) return null;
  log.debug(`Prices: ${Object.keys(add).length} holdings updated`);
  return { book: withPrices(stored.book, add, today), fetched };
}
