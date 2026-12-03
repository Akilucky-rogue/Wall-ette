// ═══════════════════════════════════════════════════════════════
// TEMPLATES — an event as balanced postings (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// Every field in services/ledger/fields.ts is a posting template with a debit
// and a credit (the booking framework's "Debit (Dr)" and "Credit (Cr)"
// columns). post() turns one event into its lines, in paise, and they always
// sum to zero (invariant I-1): a split, a reclassification or an evidence
// update adds lines that sum to zero too, never a second bank movement.
//
//   in   Dr the account the money came into; Cr income, a holding sold, a
//        receivable recovered, a loan taken, a clearing account, or the
//        expense a refund reduces.
//   out  Dr an expense, a holding bought, a receivable given, a loan repaid
//        or a clearing account; Cr the account the money left (a card's
//        payable for a swipe, card fees and card interest).
//   tr   Dr the destination, Cr the source: between your own liquid accounts,
//        or a card bill (Dr the card's payable).
//   adj  No cash moves: opening balances, valuations, clearing with evidence
//        or an estimate, TDS, interest capitalised, write-offs, card swipes.
//
// No React or Firebase imports: scripts/check-ledger.mjs runs it in Node.

import {
  EQUITY_CAPITAL, EQUITY_DRAWINGS, EQUITY_OPENING, GAIN_REALISED, GAIN_UNREALISED, TAX_CREDIT,
  clearing, expense, holding, income, liability, owned, receivable,
  type ClearingCode, type LedgerAccount,
} from './accounts';
import { field, type Field } from './fields';

/** One line of an event's postings, in paise; one of dr and cr is zero. */
export interface Line {
  account: LedgerAccount;
  dr: number;
  cr: number;
}

/** The framework's statuses (sheet Status & Invariants). */
export type Status = 'imported' | 'suggested' | 'confirmed' | 'matched' | 'pending' | 'estimated' | 'reconciled' | 'locked';

/** The parts of one payment that go to different lines (all in paise). */
export interface Split {
  /** OUT-068: your own share of a shared payment; the rest is owed to you. */
  own?: number;
  /** Income booked gross: TDS deducted, to Tax Credit Receivable. */
  tds?: number;
  /** A sale's realised gain (negative: a loss). Left out when `carrying` is given. */
  gain?: number;
  /** What the units sold had cost (from the CAS or the holding): the gain is worked out from it. */
  carrying?: number;
  /** Charges taken out of a sale or added to a purchase (Brokerage & Charges). */
  fees?: number;
  /** A sale's income part: accrued interest (IN-024), a distribution (IN-026), a tax refund's interest (IN-048). */
  income?: number;
  /** OUT-056: interest accrued at purchase, owed back with the next coupon. */
  accrued?: number;
  /** OUT-061: stamp duty and registration, when expensed. */
  duty?: number;
}

export interface LedgerEvent {
  /** The entry's id, or the adjustment's. */
  id: string;
  /** Value date, YYYY-MM-DD. */
  date: string;
  /** The field (template) it's booked to: 'OUT-001', 'TR-010', 'ADJ-005', or one of the person's own ('U-…'). */
  field: string;
  /** A field of the person's own, whole: the chart doesn't have it. */
  def?: Field;
  /** What moved, in paise, > 0: the bank leg for in, out and tr; the adjustment's size for adj. */
  amount: number;
  /** The account the money moved through: a bank, Cash, a wallet, a broker's ledger, or a card. */
  source?: LedgerAccount;
  /** The other side when the template doesn't fix it: a holding, a loan, the destination account, the account an opening balance is for. */
  counter?: LedgerAccount;
  /**
   * The expense field a refund or fee reversal reduces (IN-045, IN-047,
   * IN-049, IN-050), a swipe or own share is booked to (ADJ-012, OUT-068), or
   * the interest capitalised (ADJ-010); the income field TDS is grossed up to
   * (ADJ-007). Its code, or a field of the person's own, whole.
   */
  category?: string | Field;
  split?: Split;
  /** ADJ-002 and ADJ-003: a value's change, + up or − down (paise). */
  delta?: number;
  /** Explicit lines (ADJ-005, ADJ-006, ADJ-009, corrections): used as given; they must balance. */
  lines?: readonly Line[];
  /**
   * The way the money moved, when it's against the field's kind: 'out' on an
   * inflow field (a failed payment's debit, booked to Failed Payment
   * Reversal like the credit that undoes it), 'in' on an outflow field (a
   * purchase reversed). The field's lines are posted mirrored.
   */
  direction?: 'in' | 'out';
  status: Status;
}

const dr = (account: LedgerAccount, paise: number): Line => ({ account, dr: paise, cr: 0 });
const cr = (account: LedgerAccount, paise: number): Line => ({ account, dr: 0, cr: paise });
/** Dr when positive, Cr when negative (a loss, a fall in value). */
const signed = (account: LedgerAccount, paise: number, debitWhenPositive: boolean): Line =>
  (paise >= 0) === debitWhenPositive ? dr(account, Math.abs(paise)) : cr(account, Math.abs(paise));

// ── The accounts each template fixes ───────────────────────────────────────

/** Inflow and outflow asset swaps: the holding, property or receivable they move. */
const SWAP_TARGET: Readonly<Record<string, () => LedgerAccount>> = {
  // Proceeds
  'IN-019': () => holding('bankFd'),
  'IN-020': () => holding('corporateFd'),
  'IN-021': () => holding('mutualFund'),
  'IN-022': () => holding('shares'),
  'IN-023': () => holding('bond'),
  'IN-024': () => holding('bond'),
  'IN-025': () => holding('pms'),
  'IN-026': () => holding('aif'),
  'IN-027': () => holding('gold'),
  'IN-033': () => owned('property'),
  'IN-034': () => owned('vehicle'),
  'IN-035': () => owned('other'),
  'IN-041': () => receivable('otherLoan'),
  'IN-042': () => receivable('sharedExpense'),
  'IN-043': () => receivable('reimbursement'),
  'IN-044': () => receivable('deposit'),
  'IN-048': () => TAX_CREDIT,
  'IN-052': () => owned('policy'),
  // Purchases
  'OUT-027': () => owned('policy'),
  'OUT-052': () => holding('bankFd'),
  'OUT-053': () => holding('corporateFd'),
  'OUT-054': () => holding('mutualFund'),
  'OUT-055': () => holding('shares'),
  'OUT-056': () => holding('bond'),
  'OUT-057': () => holding('pms'),
  'OUT-058': () => holding('aif'),
  'OUT-059': () => holding('gold'),
  'OUT-060': () => holding('retirement'),
  'OUT-061': () => owned('property'),
  'OUT-062': () => owned('underConstruction'),
  'OUT-063': () => owned('property'),
  'OUT-064': () => owned('vehicle'),
  'OUT-065': () => owned('other'),
  'OUT-066': () => receivable('familyLoan'),
  'OUT-067': () => receivable('otherLoan'),
  'OUT-068': () => receivable('sharedExpense'),
  'OUT-069': () => receivable('reimbursement'),
  'OUT-070': () => receivable('deposit'),
};

/** The income line a sale's income part goes to. */
const SALE_INCOME: Readonly<Record<string, string>> = {
  'IN-024': 'IN-009', // accrued interest on a bond sold: Bond Interest
  'IN-026': 'IN-012', // an AIF's distribution: Fund Distributions (IDCW)
  'IN-048': 'X-RFIN', // a tax refund's interest
};

const CLEARING_OF: Readonly<Record<string, ClearingCode>> = {
  'IN-028': 'CL-FDM', 'IN-029': 'CL-FDM',
  'IN-030': 'CL-BND', 'IN-031': 'CL-BND',
  'IN-032': 'CL-INS',
  'IN-046': 'CL-REV',
  'IN-053': 'CL-UIN',
  'OUT-071': 'CL-LOAN', 'OUT-072': 'CL-LOAN',
  'OUT-090': 'CL-UOUT',
};

/**
 * The loan a borrowing credits when the event doesn't name it. A bank loan
 * is normally named (the app asks which loan); unnamed, it's an Other
 * Unsecured Loan until it is.
 */
const BORROWED_FROM: Readonly<Record<string, () => LedgerAccount>> = {
  'IN-036': () => liability('otherLoan'),
  'IN-037': () => liability('familyLoan'),
  'IN-038': () => liability('companyLoan'),
  'IN-039': () => liability('privateLoan'),
  'IN-040': () => liability('overdraft'),
};

const REPAID_TO: Readonly<Record<string, () => LedgerAccount>> = {
  'OUT-073': () => liability('homeLoan'),
  'OUT-074': () => liability('vehicleLoan'),
  'OUT-075': () => liability('personalLoan'),
  'OUT-076': () => liability('familyLoan'),
  'OUT-077': () => liability('cardEmi'),
  'OUT-078': () => liability('otherLoan'),
  'OUT-079': () => liability('overdraft'),
};

/** The expense a contra entry reduces when the event doesn't say. */
const REDUCES: Readonly<Record<string, string>> = {
  'IN-047': 'OUT-048', // a fee reversal: Bank Charges
  'IN-049': 'OUT-022', // a health claim: Doctor & Hospital
};

const need = <T>(value: T | undefined, what: string, e: LedgerEvent): T => {
  if (value === undefined) throw new Error(`${e.id} (${e.field}): needs ${what}`);
  return value;
};

// ── Posting ─────────────────────────────────────────────────────────────────

/** An event's lines. Throws on an event a template can't book (a bug, not data). */
export function post(e: LedgerEvent): Line[] {
  if (e.lines) return [...e.lines];
  const f = e.def ?? field(e.field);
  const against = e.direction && (f.kind === 'in' || f.kind === 'out') && e.direction !== f.kind;
  const debits: Line[] = [], credits: Line[] = [];
  for (const l of templateLines(e, f)) {
    // A part worked out as negative (a sale below cost) goes to the other side; a zero part is left out.
    const net = against ? l.cr - l.dr : l.dr - l.cr;
    if (net > 0) debits.push(dr(l.account, net));
    else if (net < 0) credits.push(cr(l.account, -net));
  }
  // Debits first, as a journal (and the Booking Examples) writes them.
  return [...debits, ...credits];
}

function templateLines(e: LedgerEvent, f: Field): Line[] {
  const a = e.amount;
  const s = e.split ?? {};
  const src = () => need(e.source, 'a source account', e);

  if (f.kind === 'tr') {
    // Dr the destination (a card's payable for TR-010), Cr the source.
    return [dr(need(e.counter, 'a destination', e), a), cr(src(), a)];
  }

  if (f.kind === 'in') {
    switch (f.nature) {
      case 'income': {
        const tds = s.tds ?? 0;
        const lines = [dr(src(), a)];
        if (tds) lines.push(dr(TAX_CREDIT, tds));
        lines.push(cr(income(f), a + tds));
        return lines;
      }
      case 'asset-swap': {
        // Proceeds = carrying value + income part + gain − fees.
        const target = e.counter ?? need(SWAP_TARGET[f.code], 'a target', e)();
        const fees = s.fees ?? 0, inc = s.income ?? 0;
        const gain = s.carrying !== undefined ? a - inc + fees - s.carrying : s.gain ?? 0;
        const carrying = a - inc - gain + fees;
        const lines = [dr(src(), a)];
        if (fees) lines.push(dr(expense('OUT-050'), fees));
        lines.push(cr(target, carrying));
        if (inc) lines.push(cr(income(SALE_INCOME[f.code] ?? 'IN-012'), inc));
        if (gain) lines.push(signed(GAIN_REALISED, gain, false));
        return lines;
      }
      case 'clearing':
      case 'reversal':
        return [dr(src(), a), cr(clearing(need(CLEARING_OF[f.code], 'a clearing account', e)), a)];
      case 'borrowing':
        return [dr(src(), a), cr(e.counter ?? need(BORROWED_FROM[f.code], 'a liability', e)(), a)];
      case 'contra':
        return [dr(src(), a), cr(e.counter ?? expense(need(e.category ?? REDUCES[f.code], 'the expense it reduces', e)), a)];
      case 'equity':
        return [dr(src(), a), cr(EQUITY_CAPITAL, a)];
      default:
        throw new Error(`${e.id}: an inflow can't be ${f.nature}`);
    }
  }

  if (f.kind === 'out') {
    switch (f.nature) {
      case 'expense':
        return [dr(expense(f), a), cr(src(), a)];
      case 'asset-swap': {
        const target = e.counter ?? need(SWAP_TARGET[f.code], 'a target', e)();
        const lines: Line[] = [];
        if (f.code === 'OUT-068') {
          // A shared payment: your share is spending, the rest is owed to you.
          const own = s.own ?? 0;
          if (own) lines.push(dr(expense(need(e.category, 'the field of your share', e)), own));
          lines.push(dr(target, a - own));
        } else {
          const fees = s.fees ?? 0, accrued = s.accrued ?? 0, duty = s.duty ?? 0;
          lines.push(dr(target, a - fees - accrued - duty));
          if (fees) lines.push(dr(expense('OUT-050'), fees));
          if (accrued) lines.push(dr(receivable('accruedInterest'), accrued));
          if (duty) lines.push(dr(expense('X-STMP'), duty));
        }
        lines.push(cr(src(), a));
        return lines;
      }
      case 'clearing':
        return [dr(clearing(need(CLEARING_OF[f.code], 'a clearing account', e)), a), cr(src(), a)];
      case 'repayment':
        return [dr(e.counter ?? need(REPAID_TO[f.code], 'a liability', e)(), a), cr(src(), a)];
      case 'equity':
        return [dr(EQUITY_DRAWINGS, a), cr(src(), a)];
      default:
        throw new Error(`${e.id}: an outflow can't be ${f.nature}`);
    }
  }

  // Adjustments: no cash moves.
  switch (f.code) {
    case 'ADJ-001': {
      // Opening balance: an asset's is a debit, a liability's a credit, against equity.
      const acct = need(e.counter, 'the account it opens', e);
      return acct.cls === 'liability'
        ? [dr(EQUITY_OPENING, a), cr(acct, a)]
        : [dr(acct, a), cr(EQUITY_OPENING, a)];
    }
    case 'ADJ-002':
    case 'ADJ-003': {
      const d = need(e.delta, 'the change in value', e);
      const acct = need(e.counter, 'the holding', e);
      return [signed(acct, d, true), signed(GAIN_UNREALISED, d, false)];
    }
    case 'ADJ-004':
      return [dr(GAIN_UNREALISED, a), cr(e.counter ?? owned('vehicle'), a)];
    case 'ADJ-007':
      return [dr(TAX_CREDIT, a), cr(income(need(e.category, 'the income it grosses up', e)), a)];
    case 'ADJ-008':
      return [dr(expense('OUT-046'), a), cr(TAX_CREDIT, a)];
    case 'ADJ-010':
      return [dr(expense(need(e.category, 'the interest field', e)), a), cr(need(e.counter, 'the loan', e), a)];
    case 'ADJ-011':
      return [dr(expense('X-BADD'), a), cr(need(e.counter, 'the receivable', e), a)];
    case 'ADJ-012':
      return [dr(expense(need(e.category, 'the purchase field', e)), a), cr(src(), a)];
    default:
      throw new Error(`${e.id} (${f.code}): needs explicit lines`);
  }
}

// ── Clearing with evidence or an estimate ──────────────────────────────────

/** One part of a cleared amount: where it goes, in paise (a fee or other debit as a negative). */
export interface ClearPart {
  account: LedgerAccount;
  paise: number;
}

/**
 * Which side a clearing account is opened from. Money in (FD and bond
 * maturities, insurance payouts, unsorted money in) leaves a credit balance;
 * money out (loan payments, unsorted money out, a card bill before its
 * statement) a debit balance. Payment Reversals opens from either: a
 * reversal can arrive in a statement whose payment is in one not imported.
 */
export const CLEARING_SIDE: Readonly<Record<ClearingCode, 'in' | 'out' | 'either'>> = {
  'CL-UIN': 'in', 'CL-FDM': 'in', 'CL-BND': 'in', 'CL-INS': 'in',
  'CL-UOUT': 'out', 'CL-LOAN': 'out', 'CL-CARD': 'out', 'CL-REV': 'either',
};

/**
 * ADJ-005 (Clear with Evidence) or ADJ-006 (Clear with Estimate): moves a
 * clearing account's amount to its real lines, which add up to it (I-6).
 * Clearing a money-in account debits it and credits the parts (principal,
 * interest, a gain); a money-out one is the other way (principal repaid,
 * interest). A part on the clearing's own side (a sale's fees, a loss) is
 * given as a negative.
 */
export function clearLines(code: ClearingCode, parts: readonly ClearPart[]): Line[] {
  const acct = clearing(code);
  const total = parts.reduce((sum, p) => sum + p.paise, 0);
  if (CLEARING_SIDE[code] === 'in') {
    return [dr(acct, total), ...parts.map(p => signed(p.account, p.paise, false))];
  }
  return [...parts.map(p => signed(p.account, p.paise, true)), cr(acct, total)];
}
