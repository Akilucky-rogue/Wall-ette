// ═══════════════════════════════════════════════════════════════
// YOUR OWN FIELDS — categories people add under a group (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner's choice (3 Dec 2026): the framework's list exactly, and people
// can add their own under a group ("Tea stall" under Food & Everyday
// Living). An own field books like the group's fields: spending in a
// spending group, income in an income group, its own line in reports and
// budgets. Saved in the wallet's settings; an entry saves its code ('U-…').
//
// No React or Firebase imports: the check scripts run it in Node.

import { FIELDS, FIELD_BY_CODE, type Field } from './fields';

export interface OwnField {
  /** 'U-' and six letters or digits. */
  code: string;
  name: string;
  /** The sheet's group it sits under. */
  group: string;
}

export const OWN_PREFIX = 'U-';
export const OWN_NAME_MAX = 40;
export const OWN_MAX = 100;

const CODE = /^U-[A-Za-z0-9]{6}$/;

/**
 * The groups an own field can go under: those whose fields are all spending,
 * or all income (not investments, loans, transfers or clearing). A
 * business's groups only in a business's wallet.
 */
export function ownGroups(business = false): { group: string; kind: 'in' | 'out' }[] {
  const byGroup = new Map<string, Field[]>();
  for (const f of FIELDS) {
    if (f.kind === 'tr' || f.kind === 'adj') continue;
    const list = byGroup.get(f.group);
    if (list) list.push(f); else byGroup.set(f.group, [f]);
  }
  const out: { group: string; kind: 'in' | 'out' }[] = [];
  for (const [group, list] of byGroup) {
    if (!business && list.every(f => f.business)) continue;
    if (list.every(f => f.nature === 'expense' && f.kind === 'out')) out.push({ group, kind: 'out' });
    else if (list.every(f => f.nature === 'income' && f.kind === 'in')) out.push({ group, kind: 'in' });
  }
  return out;
}

/** An own field as the chart's other fields are: its group's kind, nature, cash flow line and flags. */
export function ownFieldDef(o: OwnField): Field | null {
  const like = FIELDS.find(f => f.group === o.group && (f.nature === 'expense' || f.nature === 'income') && f.kind !== 'adj');
  if (!like) return null;
  return {
    code: o.code, kind: like.kind, group: o.group, name: o.name, nature: like.nature, cashFlow: like.cashFlow,
    income: like.income === 'other' ? 'other' : like.income, spending: like.spending,
    budget: like.budget === 'own-line' || like.budget === 'track' ? 'yes' : like.budget,
    ...(like.business ? { business: true } : {}),
  };
}

const cleanName = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim().slice(0, OWN_NAME_MAX).trim();
  return t || null;
};

/** Own fields read back from settings or a backup; anything malformed, or a name the chart already has, is left out. */
export function asOwnFields(raw: unknown): OwnField[] {
  if (!Array.isArray(raw)) return [];
  const groups = new Set(ownGroups(true).map(g => g.group));
  const taken = new Set(FIELDS.map(f => f.name.toLowerCase()));
  const out: OwnField[] = [];
  const codes = new Set<string>();
  for (const v of raw.slice(0, OWN_MAX)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    const name = cleanName(r.name);
    if (typeof r.code !== 'string' || !CODE.test(r.code) || codes.has(r.code)) continue;
    if (!name || taken.has(name.toLowerCase())) continue;
    if (typeof r.group !== 'string' || !groups.has(r.group)) continue;
    codes.add(r.code);
    taken.add(name.toLowerCase());
    out.push({ code: r.code, name, group: r.group });
  }
  return out;
}

/** A new own field's code, not one of `taken`. */
export function newOwnCode(taken: Iterable<string>, random: () => number = Math.random): string {
  const used = new Set(taken);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  for (;;) {
    let code = OWN_PREFIX;
    for (let i = 0; i < 6; i++) code += letters[Math.floor(random() * letters.length)];
    if (!used.has(code)) return code;
  }
}

/** Every field a wallet books to: the chart's and the person's own. */
export function chartWith(own: readonly OwnField[]): ReadonlyMap<string, Field> {
  if (!own.length) return FIELD_BY_CODE;
  const map = new Map(FIELD_BY_CODE);
  for (const o of own) {
    const def = ownFieldDef(o);
    if (def) map.set(o.code, def);
  }
  return map;
}
