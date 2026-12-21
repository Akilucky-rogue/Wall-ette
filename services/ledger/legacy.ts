// ═══════════════════════════════════════════════════════════════
// LEGACY — today's category names and payee types, as fields (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// Entries keep the `category` they were saved with: versions before 1.15
// read it, and nothing rewrites thousands of entries to move them. 1.15 reads
// each entry's field from it, here, every time: an old name maps to one field
// for money out and one for money in, and where it covered several fields
// (Utilities, Investment, Insurance) the narration picks one. A field chosen
// in 1.15 is saved on the entry (`field`), with the old name that counts the
// same way written to `category` for the older versions (categoryOfField).
//
// The owner's choices (3 Dec 2026): the framework's list exactly; Shopping,
// Furniture & Home and Travel Booking added; insurers get one Review
// question, until then Other Insurance Premium; Investment Returns become
// Dividends or IDCW by payee (a life insurer's credit is an insurance
// payout); Other goes to Review. Unsorted money is neither income nor
// spending: it waits in Clearing (Unsorted Inflow and Outflow).
//
// No React or Firebase imports: scripts/check-ledger-wallet.mjs runs it.

import type { PayeeKind } from '../../types';
import { FIELD_BY_CODE } from './fields';

/** A field read from an old category: `sure` is false for a default the narration didn't confirm (shown as Estimated). */
export interface LegacyField {
  field: string;
  sure: boolean;
}

// Words in a narration that pick between fields an old name covered.
const W = {
  parking: /parking|fastag|\btolls?\b|highway|nhai/,
  water: /\bwater\b|bwssb|\bjal\b|municipal/,
  gas: /\bgas\b|\blpg\b|\bmgl\b|\bigl\b|indane|piped|adani.?gas|gujarat.?gas/,
  internet: /fib(re|er)|broadband|hathway|internet|wi-?fi|\bact\b|excitel|tikona/,
  dth: /\bdth\b|tata.?play|tata.?sky|dish.?tv|d2h|sun.?direct|airtel.?digital/,
  diagnostics: /diagnost|\blabs?\b|thyrocare|path|scan|x-?ray|imaging|metropolis|redcliffe/,
  courses: /coursera|udemy|upgrad|unacademy|byju|vedantu|course|coaching|classes|academy|skillshare|masterclass/,
  society: /society|\bchs\b|\bhsg\b|maintenance|owners?.?association|\brwa\b|apartment|residency|towers?/,
  health: /health|mediclaim|star.?health|care.?health|niva|bupa|hospitali[sz]ation/,
  motor: /motor|\bcar\b|\bbike\b|two.?wheeler|vehicle/,
  term: /\bterm\b/,
  savingsPolicy: /endowment|\bulip\b|money.?back|jeevan|pension.?plan|guaranteed/,
  lifeInsurer: /\blic\b|life.?insur|hdfc.?life|icici.?pru|sbi.?life|max.?life|tata.?aia|bajaj.?allianz.?life|kotak.?life|aditya.?birla.?sun.?life|pnb.?metlife|\blife\b/,
  fd: /\bfd\b|fixed.?dep|term.?dep|\btd\b|recurring.?dep|\brd\b|deposit/,
  broker: /zerodha|upstox|rksv|angel|5paisa|motilal|hdfc.?sec|icici.?direct|sharekhan|kotak.?sec|axis.?direct|mstock|samco|choice.?equity|trftochoice|\bdhan\b|broking|brokers?|securities|stock.?exchange|\bnse\b|\bbse\b(?!.?star)|demat/,
  retirement: /\bnps\b|\bppf\b|\bepf\b|\bvpf\b|pension.?fund|protean|nsdl.?e-?gov|\bcra\b/,
  gold: /\bgold\b|\bsgb\b|silver|bullion|augmont|safegold|mmtc/,
  fund: /mutual|\bmf\b|\bamc\b|\bsip\b|idcw|fund|cams|kfin|karvy|mf.?central|groww|kuvera|et.?money|\bcoin\b|iccl|indian.?clearing|nsccl|bse.?star|paytm.?money|scripbox|fisdom|cybrill|nach.?mut|asset.?management/,
  sbInterest: /\bsb\b|savings|\bint\.?\s?(pd|paid|cr|credit)\b|interest.?(paid|credit)/,
  reversal: /\brev\b|reversal|reversed|credit.?adjustment|failed|declined/,
};

/**
 * Old category → [field for money out, field for money in]. A slot left
 * null takes the other's field the other way round (money back from a
 * restaurant reduces Dining Out); `null` in both is worked out from words.
 */
const OLD: Readonly<Record<string, readonly [string | null, string | null]>> = {
  Groceries: ['OUT-001', null],
  Dining: ['OUT-002', null],
  Coffee: ['OUT-002', null],
  'Food Delivery': ['OUT-003', null],
  Fuel: ['OUT-015', null],
  Parking: ['OUT-019', null],
  'Taxi & Cab': ['OUT-016', null],
  Metro: ['OUT-017', null],
  Train: ['OUT-020', null],
  Flights: ['OUT-020', null],
  Shopping: ['X-SHOP', null],
  'Online Shopping': ['X-SHOP', null],
  Electronics: ['OUT-038', null],
  Clothing: ['OUT-036', null],
  Furniture: ['X-FURN', null],
  Entertainment: ['OUT-039', null],
  Movies: ['OUT-039', null],
  Games: ['OUT-039', null],
  Streaming: ['OUT-040', null],
  Music: ['OUT-040', null],
  Subscriptions: ['OUT-040', null],
  Electricity: ['OUT-008', null],
  Water: ['OUT-010', null],
  Gas: ['OUT-009', null],
  Pharmacy: ['OUT-023', null],
  'Doctor & Hospital': ['OUT-022', null],
  Books: ['OUT-032', null],
  Courses: ['OUT-031', null],
  Software: ['OUT-086', null],
  Gym: ['OUT-041', null],
  Charity: ['OUT-045', null],
  Travel: ['X-TRVB', null],
  Vacation: ['X-TRVB', null],
  Hotel: ['OUT-021', null],
  'Personal Care': ['OUT-037', null],
  Beauty: ['OUT-037', null],
  Pets: ['OUT-035', null],
  Gifts: ['OUT-042', 'IN-016'],
  Salary: [null, 'IN-001'],
  Bonus: [null, 'IN-002'],
  Freelance: [null, 'IN-005'],
  Dividend: [null, 'IN-011'],
  'Rental Income': [null, 'IN-013'],
  'Loan & EMI': ['OUT-071', 'IN-036'],
  'Credit Card': ['TR-010', 'IN-053'],
  'Cash Withdrawal': ['TR-002', 'IN-053'],
  'Cash Deposit': ['OUT-090', 'TR-003'],
  'Transfer Out': ['OUT-090', 'IN-053'],
  'Transfer In': ['OUT-090', 'IN-053'],
  'To review': ['OUT-090', 'IN-053'],
  Other: ['OUT-090', 'IN-053'],
  Uncategorized: ['OUT-090', 'IN-053'],
  // A business's own (1.13.0 names).
  Sales: [null, 'B-SAL'],
  'Fees received': [null, 'B-FEE'],
  Purchases: ['B-PUR', null],
  'Salaries & wages': ['B-WAG', null],
  'Professional fees': ['OUT-087', 'IN-005'],
  'Office & admin': ['B-OFF', null],
  Marketing: ['B-MKT', null],
  'Bank charges': ['OUT-048', 'IN-047'],
  'GST paid': ['B-GST', null],
  'TDS paid': ['B-TDS', null],
  'Income tax': ['OUT-046', 'IN-048'],
  'Capital introduced': [null, 'B-CAP'],
  Drawings: ['B-DRW', null],
};

/** Old names whose field the narration decides, for money out. */
function byWordsOut(category: string, text: string): LegacyField | null {
  const sure = (field: string): LegacyField => ({ field, sure: true });
  const guess = (field: string): LegacyField => ({ field, sure: false });
  switch (category) {
    case 'Transport': return W.parking.test(text) ? sure('OUT-019') : sure('OUT-017');
    case 'Utilities': return W.water.test(text) ? sure('OUT-010') : W.gas.test(text) ? sure('OUT-009') : sure('OUT-008');
    case 'Bills': return W.dth.test(text) ? sure('OUT-012') : W.internet.test(text) ? sure('OUT-011') : W.water.test(text) ? sure('OUT-010') : W.gas.test(text) ? sure('OUT-009') : guess('OUT-008');
    case 'Phone & Internet': return W.internet.test(text) ? sure('OUT-011') : sure('OUT-012');
    case 'Healthcare': return W.diagnostics.test(text) ? sure('OUT-024') : sure('OUT-022');
    case 'Education': return W.courses.test(text) ? sure('OUT-031') : sure('OUT-030');
    case 'Rent': return W.society.test(text) ? sure('OUT-006') : sure('OUT-005');
    case 'Insurance':
      // One Review question per insurer settles it; until then a premium is Other Insurance Premium.
      if (W.health.test(text)) return sure('OUT-025');
      if (W.motor.test(text)) return sure('OUT-028');
      if (W.savingsPolicy.test(text)) return sure('OUT-027');
      if (W.term.test(text)) return sure('OUT-026');
      return guess('OUT-029');
    case 'Investment':
    case 'Investment Returns':
    case 'Redemption proceeds':
      if (W.fd.test(text) && !W.fund.test(text)) return sure('OUT-052');
      if (W.retirement.test(text)) return sure('OUT-060');
      if (W.gold.test(text)) return sure('OUT-059');
      if (W.fund.test(text)) return sure('OUT-054');
      if (W.broker.test(text)) return sure('OUT-055');
      return guess('OUT-054');
    case 'Refunds': return { field: 'OUT-090', sure: false };
    case 'Interest Income': return { field: 'OUT-090', sure: false };
    case 'Adjustment': return sure('ADJ-001');
    default: return null;
  }
}

/** Old names whose field the narration decides, for money in. */
function byWordsIn(category: string, text: string): LegacyField | null {
  const sure = (field: string): LegacyField => ({ field, sure: true });
  const guess = (field: string): LegacyField => ({ field, sure: false });
  switch (category) {
    case 'Interest Income':
      if (W.fd.test(text)) return sure('IN-008');
      return W.sbInterest.test(text) ? sure('IN-007') : guess('IN-007');
    case 'Investment Returns':
    case 'Investment':
      // The owner's: by payee, Dividends or IDCW; a life insurer's credit is an insurance payout.
      if (W.lifeInsurer.test(text)) return sure('IN-032');
      if (W.fund.test(text)) return sure('IN-012');
      if (W.broker.test(text)) return sure('IN-022');
      return sure('IN-011');
    case 'Redemption proceeds':
      if (W.fd.test(text) && !W.fund.test(text)) return sure('IN-019');
      if (W.broker.test(text) && !W.fund.test(text)) return sure('IN-022');
      return sure('IN-021');
    case 'Insurance': return sure('IN-032');
    case 'Rent': return sure('IN-013');
    case 'Refunds':
      // A failed payment's money back waits for its debit (Clearing: Payment Reversals); a refund reduces what was bought.
      return W.reversal.test(text) ? sure('IN-046') : guess('IN-045');
    case 'Adjustment': return sure('ADJ-001');
    default: return null;
  }
}

/**
 * The field an entry saved under an old category books to, for money out
 * (`out`) or in; `text` is its narration, lower-cased. Null for a name
 * that isn't an old one (a field's own name, or one of the person's).
 */
export function legacyField(category: string, out: boolean, text: string): LegacyField | null {
  const t = text.toLowerCase();
  const worded = out ? byWordsOut(category, t) : byWordsIn(category, t);
  if (worded) return worded;
  const slots = OLD[category];
  if (!slots) return null;
  const own = out ? slots[0] : slots[1];
  const other = out ? slots[1] : slots[0];
  const code = own ?? other;
  return code ? { field: code, sure: true } : null;
}

// Old names byWordsOut and byWordsIn decide from the narration.
const WORDED = new Set(['Transport', 'Utilities', 'Bills', 'Phone & Internet', 'Healthcare', 'Education', 'Rent', 'Insurance',
  'Investment', 'Investment Returns', 'Redemption proceeds', 'Refunds', 'Interest Income', 'Adjustment']);

/** Is this one of the names categories had before 1.15? */
export const isLegacyCategory = (category: string): boolean => category in OLD || WORDED.has(category);

// ── The other way: what older versions read ────────────────────────────────

// Fields whose old name isn't simply the first old name that maps to them.
const OLD_NAME: Readonly<Record<string, string>> = {
  'OUT-004': 'Groceries', 'OUT-005': 'Rent', 'OUT-006': 'Rent', 'OUT-007': 'Bills', 'OUT-008': 'Electricity',
  'OUT-011': 'Phone & Internet', 'OUT-012': 'Phone & Internet', 'OUT-013': 'Bills', 'OUT-014': 'Transport',
  'OUT-017': 'Transport', 'OUT-018': 'Transport', 'OUT-019': 'Parking', 'OUT-020': 'Train', 'OUT-022': 'Doctor & Hospital',
  'OUT-024': 'Healthcare', 'OUT-025': 'Insurance', 'OUT-026': 'Insurance', 'OUT-028': 'Insurance', 'OUT-029': 'Insurance',
  'OUT-030': 'Education', 'OUT-033': 'Bills', 'OUT-034': 'Bills', 'OUT-039': 'Entertainment', 'OUT-040': 'Subscriptions',
  'OUT-043': 'Gifts', 'OUT-044': 'Gifts', 'OUT-046': 'Income tax', 'OUT-047': 'Bills', 'OUT-048': 'Bank charges',
  'OUT-049': 'Bank charges', 'OUT-050': 'Bank charges', 'OUT-051': 'Bank charges', 'OUT-080': 'Loan & EMI',
  'OUT-081': 'Loan & EMI', 'OUT-082': 'Loan & EMI', 'OUT-083': 'Loan & EMI', 'OUT-084': 'Credit Card',
  'OUT-085': 'Loan & EMI', 'OUT-087': 'Professional fees', 'OUT-088': 'Travel', 'OUT-089': 'Other',
  'X-CASH': 'Other', 'X-WALT': 'Other', 'X-CARD': 'Other', 'X-STMP': 'Other', 'X-BADD': 'Other',
  'IN-001': 'Salary', 'IN-002': 'Bonus', 'IN-003': 'Salary', 'IN-004': 'Salary', 'IN-005': 'Freelance', 'IN-006': 'Freelance',
  'IN-007': 'Interest Income', 'IN-008': 'Interest Income', 'IN-009': 'Interest Income', 'IN-010': 'Interest Income',
  'IN-011': 'Dividend', 'IN-012': 'Investment Returns', 'IN-013': 'Rental Income', 'IN-014': 'Rental Income',
  'IN-015': 'Rental Income', 'IN-016': 'Gifts', 'IN-017': 'Gifts', 'IN-018': 'Gifts', 'IN-051': 'Investment Returns',
  'X-RFIN': 'Interest Income', 'IN-045': 'Refunds', 'IN-046': 'Refunds', 'IN-047': 'Refunds', 'IN-049': 'Refunds', 'IN-050': 'Refunds',
  'TR-002': 'Cash Withdrawal', 'TR-003': 'Cash Deposit', 'TR-010': 'Credit Card',
  'B-CAP': 'Capital introduced', 'B-DRW': 'Drawings',
};

/**
 * The old name to save in `category` beside a field, so a version before
 * 1.15 counts the entry the way 1.15 does: spending under the nearest old
 * name, income likewise, and money that only moved under a name those
 * versions treat as moved (Investment, Redemption proceeds, Loan & EMI on
 * money in, Cash Withdrawal). A field of the person's own saves its group's
 * nearest old name, or Other.
 */
export function categoryOfField(code: string, out: boolean): string {
  const named = OLD_NAME[code];
  if (named) return named;
  for (const [name, [o, i]] of Object.entries(OLD)) {
    if ((out ? o : i) === code) return name;
  }
  const f = FIELD_BY_CODE.get(code);
  if (!f) return out ? 'Other' : 'Transfer In';
  switch (f.nature) {
    case 'asset-swap': return f.kind === 'in' ? 'Redemption proceeds' : 'Investment';
    case 'borrowing': return 'Loan & EMI';
    case 'repayment': return 'Loan & EMI';
    case 'clearing': return f.kind === 'in' ? 'Transfer In' : 'Transfer Out';
    case 'transfer': return out ? 'Transfer Out' : 'Transfer In';
    case 'reversal': case 'contra': return 'Refunds';
    case 'equity': return f.kind === 'in' ? 'Capital introduced' : 'Drawings';
    case 'income': return 'Freelance';
    default: return 'Other';
  }
}

/**
 * The payee type to save beside a rule's fields, so a version before 1.15
 * reads the rule the nearest way: spending and income count, your own
 * accounts, investments, loans and cards, and money lent are money moved.
 */
export function kindOfField(code: string): PayeeKind {
  const f = FIELD_BY_CODE.get(code);
  if (!f) return 'counts';
  if (code === 'IN-001') return 'salary';
  if (code === 'TR-010' || f.nature === 'borrowing' || f.nature === 'repayment' || code === 'OUT-071' || code === 'OUT-072') return 'loan';
  if (f.nature === 'transfer' || f.nature === 'equity') return 'mine';
  if (code === 'OUT-066' || code === 'IN-041' || code === 'IN-037' || code === 'OUT-076') return 'family';
  if (f.group === 'Lending & Recoverable Payments' || f.group === 'Lending Recoveries') return 'ignore';
  if (f.nature === 'asset-swap') return 'investment';
  return 'counts';
}

/** A rule's answer for a field picked for a payee's money out (`out`) or in: the type and old name for earlier versions, and the field. */
export function ruleForField(code: string, out: boolean): { kind: PayeeKind; category?: string; out?: string; in?: string } {
  const kind = kindOfField(code);
  return { kind, ...(kind === 'counts' ? { category: categoryOfField(code, out) } : {}), ...(out ? { out: code } : { in: code }) };
}
