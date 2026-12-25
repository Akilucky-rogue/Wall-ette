// ═══════════════════════════════════════════════════════════════
// PRICES — what holdings are worth as prices move (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner (3 Dec 2026): prices are "fetched on each phone" (no server
// job; the web keeps a CAS's values where a source blocks browsers), and
// past prices are fetched once (month-end NAVs and closes for 12 months).
//
// A CAS keeps each holding with its units (services/ledger/holdings.ts).
// This device keeps prices by ISIN and day: each month's last, and the
// latest (services/prices/fetchPrices.ts fetches them). From them:
//
//   - price moves: after a CAS's day, what its units gained or lost as
//     prices moved, at each month's end and today: a Valuation Change
//     (ADJ-002) of the kind, Estimated, never cash flow. Units bought or
//     sold since aren't known (the bank says rupees, not units), so the
//     next CAS sets the value again;
//   - past values: before a CAS's day, each month's end valued at that
//     month's prices, where the CAS says how many units were held then
//     (CAMS and KFintech list every transaction's balance), so net worth's
//     12 months are at market, not cost.
//
// Neither is saved: each phone works them out from its own prices.
// Pure, no React or Firebase: the check scripts run it in Node.

import type { HoldingSnapshot, HoldingSnapshotKind, UnitsFrom } from '../ledger/holdings';
import type { Valuation } from '../ledger/ledgerSettings';

/** Prices by ISIN, then by day (YYYY-MM-DD): rupees per unit. */
export type PriceBook = Record<string, Record<string, number>>;

export interface PriceMove {
  id: string;
  kind: HoldingSnapshotKind;
  date: string;
  /** Rupees, + up or − down. */
  delta: number;
}

const P = (r: number) => Math.round(r * 100);

/** A month's last day: '2026-11' → '2026-11-30'. */
export const monthEnd = (month: string): string => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** The months whose ends fall after `after` and on or before `upTo`, oldest first. */
export function monthEndsBetween(after: string, upTo: string): string[] {
  const out: string[] = [];
  let [y, m] = after.slice(0, 7).split('-').map(Number);
  for (let i = 0; i < 240; i++) {
    const end = monthEnd(`${y}-${String(m).padStart(2, '0')}`);
    if (end > upTo) break;
    if (end > after) out.push(end);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** An ISIN's price on a day: its latest on or before it, after `since` when given. */
export function priceOn(book: PriceBook, isin: string, day: string, since?: string): number | null {
  const days = book[isin];
  if (!days) return null;
  let best: string | null = null;
  for (const d of Object.keys(days)) if (d <= day && (!since || d > since) && (!best || d > best)) best = d;
  return best ? days[best] : null;
}

/** The latest day any price was kept for, of the given ISINs. */
const latestDay = (book: PriceBook, isins: readonly string[], upTo: string): string | null => {
  let best: string | null = null;
  for (const isin of isins) for (const d of Object.keys(book[isin] ?? {})) if (d <= upTo && (!best || d > best)) best = d;
  return best;
};

/**
 * What each kind's CAS units gained or lost since its day: a move at each
 * month's end and on the latest price's day, each from the last.
 */
export function priceMoves(lists: readonly HoldingSnapshot[], book: PriceBook, today: string): PriceMove[] {
  const by = new Map<string, number>();
  for (const s of lists) {
    const items = s.items.filter(i => i.isin && i.units > 0);
    if (!items.length) continue;
    const latest = latestDay(book, items.map(i => i.isin!), today);
    const points = monthEndsBetween(s.asOf, today);
    if (latest && latest > s.asOf && !points.includes(latest)) points.push(latest);
    points.sort();
    const last = new Map(items.map(i => [i.isin!, i.price]));
    for (const day of points) {
      let delta = 0;
      for (const i of items) {
        const p = priceOn(book, i.isin!, day, s.asOf);
        if (p === null) continue;
        delta += P(i.units * p) - P(i.units * last.get(i.isin!)!);
        last.set(i.isin!, p);
      }
      if (delta !== 0) by.set(`${s.kind}|${day}`, (by.get(`${s.kind}|${day}`) ?? 0) + delta);
    }
  }
  return [...by.entries()]
    .filter(([, d]) => d !== 0)
    .map(([key, d]) => {
      const [kind, date] = key.split('|') as [HoldingSnapshotKind, string];
      return { id: `price:${kind}:${date}`, kind, date, delta: d / 100 };
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Units held at the end of a day, from a holding's history; null before its history starts. */
function unitsOn(history: readonly UnitsFrom[], day: string): number | null {
  let units: number | null = null;
  for (const h of history) if (h.on <= day) units = h.units;
  return units;
}

/**
 * Each of the last 12 months' ends before a kind's CAS day, valued at that
 * month's prices with the units the CAS says were held then: only for a
 * kind whose every list has its units' history, and a month every holding
 * then had a price for.
 */
export function pastValues(lists: readonly HoldingSnapshot[], book: PriceBook, today: string, keep: readonly Valuation[] = []): Valuation[] {
  const out: Valuation[] = [];
  const kinds = [...new Set(lists.map(s => s.kind))];
  for (const kind of kinds) {
    const mine = lists.filter(s => s.kind === kind);
    const items = mine.flatMap(s => s.items);
    if (!items.length || items.some(i => !i.isin || !i.history?.length)) continue;
    const asOf = mine.map(s => s.asOf).sort()[0];
    const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}-01`;
    for (const end of monthEndsBetween(yearAgo, today)) {
      if (end >= asOf) break;
      let paise = 0, known = true;
      for (const i of items) {
        const units = unitsOn(i.history!, end);
        if (units === null) { known = false; break; }
        if (units === 0) continue;
        const p = priceOn(book, i.isin!, end);
        // A month-end price, not one from months before.
        const from = book[i.isin!] && Object.keys(book[i.isin!]).filter(d => d <= end).sort().pop();
        if (p === null || !from || from.slice(0, 7) !== end.slice(0, 7)) { known = false; break; }
        paise += P(units * p);
      }
      if (!known) continue;
      const account = `asset:holding:${kind}`;
      if (keep.some(v => v.account === account && v.date === end)) continue;
      out.push({ id: `past-${kind}-${end.slice(0, 7)}`, account, value: paise / 100, date: end, basis: 'estimate', group: true });
    }
  }
  return out;
}

/** ISINs whose prices are worth fetching, by where they come from. */
export function wantedIsins(lists: readonly HoldingSnapshot[]): { funds: string[]; listed: string[] } {
  const funds = new Set<string>(), listed = new Set<string>();
  for (const s of lists) {
    for (const i of s.items) {
      if (!i.isin || i.units <= 0) continue;
      // A fund's NAV (its folio, or units in demat that aren't an ETF); anything else trades on an exchange.
      if (s.kind === 'mutualFund') funds.add(i.isin);
      else listed.add(i.isin);
    }
  }
  return { funds: [...funds], listed: [...listed] };
}

/** The last month's end on or before a day: '2026-12-04' → '2026-11-30'; '2026-11-30' → itself. */
export function lastMonthEnd(day: string): string {
  const end = monthEnd(day.slice(0, 7));
  if (end <= day) return end;
  const [y, m] = day.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
}

/**
 * The funds whose NAVs to ask the per-fund source for, on a phone that has
 * AMFI's file of every fund's latest NAV (which says nothing of what you
 * hold): any never asked, and any without a NAV in the last week of the
 * last month that ended, if it was last asked on or before that month's
 * end. So the per-fund source, which is told the fund's ISIN, is asked
 * about once a month at most; a fund it has no NAV for waits for the next
 * month's end.
 */
export function historyWanted(funds: readonly string[], book: PriceBook, asked: Readonly<Record<string, string>>, today: string): string[] {
  const end = lastMonthEnd(today);
  const weekBefore = new Date(Date.parse(`${end}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  return funds.filter(isin => {
    const when = asked[isin];
    if (!when) return true;
    if (when > end) return false;
    return !Object.keys(book[isin] ?? {}).some(d => d > weekBefore && d <= end);
  });
}

/** A price book with new prices in, keeping each ISIN's month-ends for 13 months and its latest. */
export function withPrices(book: PriceBook, add: Readonly<Record<string, Record<string, number>>>, today: string): PriceBook {
  const out: PriceBook = {};
  const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}-01`;
  for (const isin of new Set([...Object.keys(book), ...Object.keys(add)])) {
    const all = { ...(book[isin] ?? {}), ...(add[isin] ?? {}) };
    const days = Object.keys(all).filter(d => d >= from && d <= today && Number.isFinite(all[d]) && all[d] > 0).sort();
    if (!days.length) continue;
    // Each month's last day kept, and the latest day.
    const keep: Record<string, number> = {};
    const lastOfMonth = new Map<string, string>();
    for (const d of days) lastOfMonth.set(d.slice(0, 7), d);
    for (const d of lastOfMonth.values()) keep[d] = all[d];
    keep[days[days.length - 1]] = all[days[days.length - 1]];
    out[isin] = keep;
  }
  return out;
}
