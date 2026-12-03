/**
 * What a member shares with their family (from 1.9.0, docs/PLAN_1.9.0.md):
 * their own month as their Pulse has it, nothing more.
 *
 * - spent and in: the wallet's counted entries (WalletContext `counted`:
 *   payee rules, own transfers, Cash and Hub already applied), so the
 *   family page and the member's own Pulse agree to the paisa;
 * - sent to family: Family payees (money moved), split into money to the
 *   household's other members (a payee matching one of their names) and
 *   money to family outside it, so the household's "kept" isn't understated;
 * - at "every entry": each entry's day, payee (as Vault shows it), category,
 *   amount and kind. Never notes, accounts or narrations.
 *
 * Written by the member's own device (components/app/FamilyShareHost.tsx), only
 * from the month they chose and at the level they chose; firestore.rules
 * refuses anything else.
 */
import { TransactionType, type Transaction } from '../types';
import { isDay, localDay, parseDay } from '../utils/dates';
import { prettyMerchant } from './analyticsService';
import { matchText, type FlowInfo } from './spend';
import { LIMITS, type FamilyEntry, type FamilyMonth, type Share } from './familyStore';

const dayOf = (t: Transaction): string => (isDay(t.date) ? t.date : localDay(parseDay(t.date)));
const paise = (rupees: number): number => Math.round(rupees * 100);

/** "YYYY-MM" of a month index (year × 12 + month, January 0), and back. */
const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const indexOf = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

/** The months to share, oldest first: from `shareFrom`, at most the 12 up to this one. */
export function shareMonths(shareFrom: string, today: string): string[] {
  const now = indexOf(today.slice(0, 7));
  const from = Math.max(indexOf(shareFrom), now - (LIMITS.monthsBack - 1));
  const out: string[] = [];
  for (let i = from; i <= now; i++) out.push(monthOf(i));
  return out;
}

/** What to write and what to delete, given what's shared now (`shared`, YYYY-MM). */
export function sharePlan(o: { share: Share; shareFrom: string; today: string; shared: readonly string[] }): { write: string[]; remove: string[] } {
  if (o.share === 'none') return { write: [], remove: [...o.shared] };
  const write = shareMonths(o.shareFrom, o.today);
  const keep = new Set(write);
  return { write, remove: o.shared.filter(m => !keep.has(m)) };
}

/**
 * Whether a payee is one of the household's other members: every word of a
 * member's name in the family (of two letters or more) is in it. Only asked
 * of payments already sent to a Family payee.
 */
export function isHousehold(payee: string, names: readonly string[]): boolean {
  const have = new Set(matchText(payee).split(' ').filter(Boolean));
  return names.some(n => {
    const words = matchText(n).split(' ').filter(w => w.length >= 2);
    return words.length > 0 && words.every(w => have.has(w));
  });
}

/** A category as a map key Firestore takes: never empty, never __reserved__. */
const categoryKey = (c: string | undefined): string => {
  const s = (c ?? '').trim().slice(0, 60);
  return !s ? 'Uncategorised' : /^__.*__$/.test(s) ? s.replace(/^_+|_+$/g, '') || 'Uncategorised' : s;
};

/** The biggest categories, the rest as "Other", within the rules' 60. */
function capCategories(by: Map<string, number>): Record<string, number> {
  const rows = [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (rows.length <= LIMITS.categories) return Object.fromEntries(rows);
  const kept = rows.slice(0, LIMITS.categories - 1);
  const rest = rows.slice(LIMITS.categories - 1).reduce((s, [, v]) => s + v, 0);
  const other = kept.find(([k]) => k === 'Other');
  if (other) other[1] += rest; else kept.push(['Other', rest]);
  return Object.fromEntries(kept);
}

export interface ShareInput {
  member: string;
  month: string;
  level: 'totals' | 'entries';
  /** WalletContext `counted`: what Pulse counts. */
  counted: readonly Transaction[];
  /** WalletContext `ledger`: every entry, moved money too. */
  ledger: readonly Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  /** The household's other members, by their names in the family. */
  household: readonly string[];
  updatedAt: string;
}

/** One month as the family sees it. */
export function monthShare(o: ShareInput): FamilyMonth {
  let spent = 0, cameIn = 0, family = 0, household = 0;
  const byCategory = new Map<string, number>();
  const entries: FamilyEntry[] = [];
  const add = (t: Transaction, day: string, a: number, k: FamilyEntry['k']) => {
    if (o.level === 'entries') entries.push({ d: day, p: prettyMerchant(t.merchant || t.category), c: categoryKey(t.category), a, k });
  };

  for (const t of o.counted) {
    const day = dayOf(t);
    if (day.slice(0, 7) !== o.month) continue;
    const a = paise(t.amount);
    if (!(a > 0)) continue;
    if (t.type === TransactionType.INCOME) {
      cameIn += a;
      add(t, day, a, 'i');
    } else {
      spent += a;
      const c = categoryKey(t.category);
      byCategory.set(c, (byCategory.get(c) ?? 0) + a);
      add(t, day, a, 's');
    }
  }
  for (const t of o.ledger) {
    if (t.type === TransactionType.INCOME) continue;
    const info = o.flowOf(t);
    if (info.moved !== 'family') continue;
    const day = dayOf(t);
    if (day.slice(0, 7) !== o.month) continue;
    const a = paise(t.amount);
    if (!(a > 0)) continue;
    const home = isHousehold(info.rule?.match ?? '', o.household) || isHousehold(t.merchant ?? '', o.household);
    if (home) household += a; else family += a;
    add(t, day, a, home ? 'h' : 'f');
  }

  const month: FamilyMonth = {
    member: o.member,
    month: o.month,
    level: o.level,
    spent,
    in: cameIn,
    family,
    household,
    byCategory: capCategories(byCategory),
    updatedAt: o.updatedAt,
  };
  if (o.level === 'entries') {
    month.entries = entries
      .sort((x, y) => y.d.localeCompare(x.d) || y.a - x.a)
      .slice(0, LIMITS.entries);
  }
  return month;
}

/** JSON with every object's keys sorted, however deep, so the same content reads the same. */
const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map(k => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};

/** A month's content without its time, to tell whether it changed since it was written. */
export const shareSignature = (m: FamilyMonth): string => {
  const { updatedAt: _ignored, ...rest } = m;
  return canonical(rest);
};
