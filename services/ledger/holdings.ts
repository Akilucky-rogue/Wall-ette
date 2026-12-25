// ═══════════════════════════════════════════════════════════════
// HOLDINGS — what each investment was, as a statement listed it (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// A Consolidated Account Statement (services/documents/casStatement.ts)
// lists each holding: a mutual fund scheme's units and NAV, a share's or a
// bond's quantity and price. The ledger books investments by kind (Mutual
// funds, Shares and ETFs, Bonds, Sovereign gold bonds: what purchases and
// sales move), so a CAS values each kind as a whole (a valuation of the
// kind's holdings together, Valuation.group), and keeps the holdings here
// with their units: what the kind is made of. They keep the CAS's value and
// day until the next one: no price is fetched for them (from 1.15.2, the
// owner: 25 Dec 2026).
//
// One list per kind and per way of holding (in a demat account, or in a
// fund's own folio): a newer statement's list replaces an older one's, so a
// mutual funds' CAS and a depository's CAS can both be read.
//
// Pure, no React or Firebase: the check scripts run it in Node.

export type HoldingSnapshotKind = 'mutualFund' | 'shares' | 'bond' | 'sgb';

export interface HeldItem {
  isin?: string;
  name: string;
  units: number;
  /** The NAV or price it was valued at, and its value (rupees). */
  price: number;
  value: number;
  cost?: number;
}

export interface HoldingSnapshot {
  kind: HoldingSnapshotKind;
  held: 'demat' | 'soa';
  /** The statement's day, and whose it was ("NSDL"). */
  asOf: string;
  source: string;
  items: HeldItem[];
}

const KINDS = new Set<string>(['mutualFund', 'shares', 'bond', 'sgb']);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISIN = /^IN[A-Z0-9]{9}\d$/;
const pos = (v: unknown, max = 1e12): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/**
 * Holdings read back; anything malformed is left out, one list per kind and
 * way of holding (the newest). Until 1.15.2 a fund also had its units after
 * each transaction, as pairs in a list, which Firestore refuses (no list
 * right inside a list): a funds' CAS never reached the account.
 */
export function asHoldings(raw: unknown): HoldingSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const by = new Map<string, HoldingSnapshot>();
  for (const v of raw.slice(0, 20)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.kind !== 'string' || !KINDS.has(r.kind) || (r.held !== 'demat' && r.held !== 'soa')) continue;
    if (typeof r.asOf !== 'string' || !DAY.test(r.asOf) || !Array.isArray(r.items)) continue;
    const items: HeldItem[] = [];
    for (const x of r.items.slice(0, 500)) {
      if (!x || typeof x !== 'object') continue;
      const i = x as Record<string, unknown>;
      const name = text(i.name, 80);
      if (!name || !pos(i.units) || !pos(i.price) || !pos(i.value)) continue;
      items.push({
        name, units: i.units, price: i.price, value: Math.round(i.value * 100) / 100,
        ...(typeof i.isin === 'string' && ISIN.test(i.isin) ? { isin: i.isin } : {}),
        ...(pos(i.cost) ? { cost: Math.round(i.cost * 100) / 100 } : {}),
      });
    }
    const s: HoldingSnapshot = { kind: r.kind as HoldingSnapshotKind, held: r.held, asOf: r.asOf, source: text(r.source, 40) || 'CAS', items };
    const key = `${s.kind}|${s.held}`;
    const had = by.get(key);
    if (!had || had.asOf <= s.asOf) by.set(key, s);
  }
  return [...by.values()];
}

/** Lists with newer ones in: each replaces the list of its kind and way of holding, unless that one is newer. */
export function withHoldings(had: readonly HoldingSnapshot[], next: readonly HoldingSnapshot[]): HoldingSnapshot[] {
  const by = new Map(had.map(s => [`${s.kind}|${s.held}`, s]));
  for (const s of next) {
    const old = by.get(`${s.kind}|${s.held}`);
    if (!old || old.asOf <= s.asOf) by.set(`${s.kind}|${s.held}`, s);
  }
  return [...by.values()];
}

/** A kind's worth from its lists (both ways of holding), in rupees, and its latest day. */
export function kindWorth(lists: readonly HoldingSnapshot[], kind: HoldingSnapshotKind): { value: number; asOf: string | null; count: number } {
  let paise = 0, count = 0;
  let asOf: string | null = null;
  for (const s of lists) {
    if (s.kind !== kind) continue;
    for (const i of s.items) { paise += Math.round(i.value * 100); count++; }
    if (!asOf || s.asOf > asOf) asOf = s.asOf;
  }
  return { value: paise / 100, asOf, count };
}
