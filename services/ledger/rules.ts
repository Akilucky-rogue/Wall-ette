// ═══════════════════════════════════════════════════════════════
// PAYEE RULES — what each says, and what changing one would move (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// Review's "Your rules" (the owner's design): each payee rule with its
// category or type, and, before a rule is changed, added or deleted, how
// many past entries it would move. A rule moves the entries it books now
// (EntryBooking.rule); a new one takes the entries a rule, a category, a
// shop's name or nothing decides now, where its words are the longest match
// (wallet.ts's payeeMatcher). Pairs, reversals, Splitz and a field chosen
// for an entry win over any rule, so those never move.
//
// No React or Firebase imports: the check scripts run it in Node.

import { TransactionType, type PayeeRule, type Transaction } from '../../types';
import { fieldLabel, type Field } from './fields';
import { payeeMatcher, type EntryBooking } from './wallet';

/** What a rule says its payee is, in words: its type, or its field's name. */
export function ruleLabel(rule: PayeeRule, chart: ReadonlyMap<string, Field>, business = false): string {
  switch (rule.kind) {
    case 'loan':
      return rule.out === 'TR-010' || rule.in === 'TR-010' ? 'Credit card' : rule.out || rule.in ? 'Loan' : 'Loan or card';
    case 'mine':
      return business ? 'The owner' : 'My account';
    case 'salary':
      return 'My pay';
    case 'ignore':
      return 'Not counted';
    default: {
      const code = rule.out ?? rule.in;
      const f = code ? chart.get(code) : undefined;
      if (f) return fieldLabel(f);
      if (rule.kind === 'family') return 'Family Support';
      if (rule.kind === 'investment') return 'Investment';
      return rule.category || 'No category';
    }
  }
}

export interface RuleReach {
  count: number;
  /** Rupees. */
  total: number;
  /** Any of them is money out. */
  out: boolean;
}

const none = (): RuleReach => ({ count: 0, total: 0, out: false });
const add = (r: RuleReach, t: Transaction): void => {
  r.count++;
  r.total = Math.round((r.total + t.amount) * 100) / 100;
  if (t.type === TransactionType.EXPENSE) r.out = true;
};

/** The entries each rule books now, by rule id: what changing or deleting it would move. */
export function ruleReach(entries: readonly Transaction[], bookingOf: (t: Transaction) => EntryBooking | undefined): Map<string, RuleReach> {
  const out = new Map<string, RuleReach>();
  for (const t of entries) {
    const b = bookingOf(t);
    if (!b?.rule || b.why !== 'payee') continue;
    let r = out.get(b.rule.id);
    if (!r) out.set(b.rule.id, (r = none()));
    add(r, t);
  }
  return out;
}

/** How entries are decided now that a payee rule would decide instead. */
const RULE_TAKES: ReadonlySet<EntryBooking['why']> = new Set(['payee', 'category', 'shop', 'unsorted']);

/** The entries a new rule matching `words` would book, beside the wallet's rules. */
export function newRuleReach(
  words: string,
  rules: readonly PayeeRule[],
  entries: readonly Transaction[],
  bookingOf: (t: Transaction) => EntryBooking | undefined,
): RuleReach {
  const probe: PayeeRule = { id: '\u0000new', match: words, kind: 'counts' };
  const match = payeeMatcher([...rules, probe]);
  const r = none();
  for (const t of entries) {
    const b = bookingOf(t);
    if (!b || !RULE_TAKES.has(b.why)) continue;
    if (match(t.merchant)?.id === probe.id) add(r, t);
  }
  return r;
}
