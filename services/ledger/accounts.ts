// ═══════════════════════════════════════════════════════════════
// ACCOUNTS — what a posting can be booked to (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The booking framework's account classes, and the accounts its templates
// name ("Holding: Corporate FD", "Clearing: Loan Payments", "Income: FD
// Interest"). An account's `name` is the type's name as the sheet writes it,
// so reports group by it and the Booking Examples compare to it; `label`
// tells two instances of a type apart (two FDs, two home loans).
//
//   liquid     Savings and current accounts, Cash on Hand, wallets, a broker's
//              ledger, a sweep FD: the cash total (cash flow line 8).
//   asset      Holdings, property, receivables, Tax Credit Receivable.
//   clearing   Awaiting evidence or unsorted: part of net worth, Provisional.
//   liability  Loans, card payable, payables.
//   income, expense, gain (realised and unrealised), equity (opening balances;
//   a business's capital and drawings).
//
// No React or Firebase imports: scripts/check-ledger.mjs runs it in Node.

import { CLEARING_ACCOUNTS, field, type Field } from './fields';

export type AccountClass = 'liquid' | 'asset' | 'clearing' | 'liability' | 'income' | 'expense' | 'gain' | 'equity';

/** The sheet's words for each class (Booking Examples' "Account class"). */
export const CLASS_LABEL: Readonly<Record<AccountClass, string>> = {
  liquid: 'Asset (liquid)',
  asset: 'Asset',
  clearing: 'Clearing',
  liability: 'Liability',
  income: 'Income',
  expense: 'Expense',
  gain: 'Gain/Loss',
  equity: 'Equity',
};

export interface LedgerAccount {
  /** Unique: 'liquid:hdfc-1234', 'asset:holding:fd-corporate:abc', 'clearing:CL-LOAN'. */
  key: string;
  cls: AccountClass;
  /** The type's name as the sheet writes it: "XYZ Bank", "Holding: Corporate FD". */
  name: string;
  /** The Asset or Liability sheet's code for its type ('A-008', 'L-001'), or the field's code. */
  type?: string;
  /** This one's own name, when there can be several of a type ("ABC Company FD"). */
  label?: string;
}

/** Part of a key from a name or id: lower case, words joined by dashes. */
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
const withId = (base: string, id?: string): string => (id ? `${base}:${slug(id)}` : base);

// ── Liquid ──────────────────────────────────────────────────────────────────

/** A bank account (A-001 savings by default), named as people see it ("HDFC Savings"). */
export const liquid = (id: string, name: string, type = 'A-001'): LedgerAccount =>
  ({ key: `liquid:${slug(id)}`, cls: 'liquid', name, type });

export const CASH_ON_HAND: LedgerAccount = { key: 'liquid:cash', cls: 'liquid', name: 'Cash on Hand', type: 'A-003' };

export const wallet = (id: string, label?: string): LedgerAccount =>
  ({ key: withId('liquid:wallet', id), cls: 'liquid', name: 'Digital Wallet', type: 'A-004', ...(label ? { label } : {}) });

export const brokerLedger = (id?: string, label?: string): LedgerAccount =>
  ({ key: withId('liquid:broker', id), cls: 'liquid', name: 'Broker Ledger', type: 'A-005', ...(label ? { label } : {}) });

// ── Income, expense, gains, equity ─────────────────────────────────────────

/** Where an income field's account name differs from the field's (IN-051's "Income: Insurance Claim"). */
const INCOME_NAME: Readonly<Record<string, string>> = { 'IN-051': 'Insurance Claim' };

/** An income field's account; a field of the person's own is passed whole (the chart doesn't have it). */
export const income = (of: string | Field): LedgerAccount => {
  const f = typeof of === 'string' ? field(of) : of;
  return { key: `income:${f.code}`, cls: 'income', name: `Income: ${INCOME_NAME[f.code] ?? f.name}`, type: f.code };
};

/** An expense field's account; a field of the person's own is passed whole. */
export const expense = (of: string | Field): LedgerAccount => {
  const f = typeof of === 'string' ? field(of) : of;
  return { key: `expense:${f.code}`, cls: 'expense', name: `Expense: ${f.name}`, type: f.code };
};

export const GAIN_REALISED: LedgerAccount = { key: 'gain:realised', cls: 'gain', name: 'Gain/Loss: Realised' };
export const GAIN_UNREALISED: LedgerAccount = { key: 'gain:unrealised', cls: 'gain', name: 'Gain/Loss: Unrealised' };
export const EQUITY_OPENING: LedgerAccount = { key: 'equity:opening', cls: 'equity', name: 'Equity: Opening Balances' };
export const EQUITY_CAPITAL: LedgerAccount = { key: 'equity:capital', cls: 'equity', name: 'Equity: Capital Introduced' };
export const EQUITY_DRAWINGS: LedgerAccount = { key: 'equity:drawings', cls: 'equity', name: 'Equity: Drawings' };

// ── Assets ──────────────────────────────────────────────────────────────────

/**
 * Holdings the templates name ("Holding: …"), with the Asset sheet's type.
 * Shares and ETFs share a template (IN-022, OUT-055); PPF, NPS and EPF too
 * (OUT-060), told apart by the type an instance is given.
 */
export const HOLDINGS = {
  bankFd: { name: 'Bank FD', type: 'A-007' },
  corporateFd: { name: 'Corporate FD', type: 'A-008' },
  mutualFund: { name: 'Mutual Fund', type: 'A-009' },
  shares: { name: 'Shares/ETF', type: 'A-010' },
  bond: { name: 'Bond', type: 'A-012' },
  sgb: { name: 'Sovereign Gold Bond', type: 'A-013' },
  pms: { name: 'PMS', type: 'A-015' },
  aif: { name: 'AIF', type: 'A-016' },
  privateInvestment: { name: 'Private Investment', type: 'A-017' },
  gold: { name: 'Gold/Silver', type: 'A-023' },
  silver: { name: 'Silver', type: 'A-024' },
  retirement: { name: 'PPF / NPS / EPF', type: 'A-019' },
  epf: { name: 'EPF', type: 'A-018' },
  nps: { name: 'NPS', type: 'A-020' },
} as const;
export type HoldingKind = keyof typeof HOLDINGS;

export const holding = (kind: HoldingKind, id?: string, label?: string, type?: string): LedgerAccount =>
  ({ key: withId(`asset:holding:${kind}`, id), cls: 'asset', name: `Holding: ${HOLDINGS[kind].name}`, type: type ?? HOLDINGS[kind].type, ...(label ? { label } : {}) });

/** Property and other things owned ("Asset: …"). */
export const OWNED = {
  property: { name: 'Property', type: 'A-027' },
  building: { name: 'Building', type: 'A-028' },
  land: { name: 'Land', type: 'A-029' },
  underConstruction: { name: 'Property Under Construction', type: 'A-030' },
  vehicle: { name: 'Vehicle', type: 'A-032' },
  jewellery: { name: 'Jewellery', type: 'A-033' },
  valuable: { name: 'Valuable', type: 'A-034' },
  business: { name: 'Business Ownership', type: 'A-041' },
  other: { name: 'Other', type: 'A-042' },
  policy: { name: 'Savings-linked Insurance Policy', type: 'A-022' },
} as const;
export type OwnedKind = keyof typeof OWNED;

export const owned = (kind: OwnedKind, id?: string, label?: string, type?: string): LedgerAccount =>
  ({ key: withId(`asset:owned:${kind}`, id), cls: 'asset', name: `Asset: ${OWNED[kind].name}`, type: type ?? OWNED[kind].type, ...(label ? { label } : {}) });

/** Money owed to you ("Receivable: …"). */
export const RECEIVABLES = {
  familyLoan: { name: 'Loan Given to Family', type: 'A-035' },
  otherLoan: { name: 'Loan Given to Others', type: 'A-036' },
  sharedExpense: { name: 'Shared Expense', type: 'A-037' },
  reimbursement: { name: 'Reimbursement', type: 'A-038' },
  deposit: { name: 'Refundable Deposit', type: 'A-039' },
  accruedInterest: { name: 'Accrued Interest Purchased', type: 'A-012' },
  insuranceClaim: { name: 'Insurance Claim', type: 'A-042' },
} as const;
export type ReceivableKind = keyof typeof RECEIVABLES;

export const receivable = (kind: ReceivableKind, id?: string, label?: string): LedgerAccount =>
  ({ key: withId(`asset:receivable:${kind}`, id), cls: 'asset', name: `Receivable: ${RECEIVABLES[kind].name}`, type: RECEIVABLES[kind].type, ...(label ? { label } : {}) });

export const TAX_CREDIT: LedgerAccount = { key: 'asset:tax-credit', cls: 'asset', name: 'Tax Credit Receivable', type: 'A-040' };

// ── Liabilities ─────────────────────────────────────────────────────────────

/** What you owe ("Liability: …"), by the Liability sheet's type. */
export const LIABILITIES = {
  homeLoan: { name: 'Home Loan', type: 'L-001' },
  propertyLoan: { name: 'Loan Against Property', type: 'L-002' },
  vehicleLoan: { name: 'Vehicle Loan', type: 'L-003' },
  goldLoan: { name: 'Gold Loan', type: 'L-004' },
  investmentLoan: { name: 'Loan Against Investments', type: 'L-005' },
  personalLoan: { name: 'Personal Loan', type: 'L-006' },
  consumerLoan: { name: 'Consumer Loan', type: 'L-007' },
  educationLoan: { name: 'Education Loan', type: 'L-008' },
  otherLoan: { name: 'Other Unsecured Loan', type: 'L-009' },
  familyLoan: { name: 'Loan from Family', type: 'L-010' },
  friendLoan: { name: 'Loan from Friend', type: 'L-011' },
  companyLoan: { name: 'Loan from Own Company', type: 'L-012' },
  privateLoan: { name: 'Other Private Borrowing', type: 'L-013' },
  card: { name: 'Credit Card Payable', type: 'L-014' },
  cardEmi: { name: 'Card EMI Conversion', type: 'L-015' },
  overdraft: { name: 'Bank Overdraft', type: 'L-016' },
  creditLine: { name: 'Line of Credit', type: 'L-017' },
  bnpl: { name: 'Buy Now Pay Later Balance', type: 'L-018' },
  sharedExpense: { name: 'Shared Expense Payable', type: 'L-019' },
  reimbursement: { name: 'Reimbursement Payable', type: 'L-020' },
  tax: { name: 'Tax Payable', type: 'L-021' },
  other: { name: 'Other Confirmed Payable', type: 'L-022' },
} as const;
export type LiabilityKind = keyof typeof LIABILITIES;

export const liability = (kind: LiabilityKind, id?: string, label?: string): LedgerAccount =>
  ({ key: withId(`liability:${kind}`, id), cls: 'liability', name: `Liability: ${LIABILITIES[kind].name}`, type: LIABILITIES[kind].type, ...(label ? { label } : {}) });

/** A credit card: its payable. */
export const card = (id: string, label?: string): LedgerAccount => liability('card', id, label);

// ── Clearing ────────────────────────────────────────────────────────────────

export type ClearingCode = 'CL-UIN' | 'CL-UOUT' | 'CL-FDM' | 'CL-BND' | 'CL-LOAN' | 'CL-INS' | 'CL-REV' | 'CL-CARD';

export const clearing = (code: ClearingCode): LedgerAccount => {
  const c = CLEARING_ACCOUNTS.find(a => a.code === code);
  if (!c) throw new Error(`No clearing account ${code}`);
  return { key: `clearing:${code}`, cls: 'clearing', name: `Clearing: ${c.name}`, type: code };
};

/** Net worth counts these classes (Checks: "Asset, Asset (liquid), Clearing and Liability lines"). */
export const IN_NET_WORTH: ReadonlySet<AccountClass> = new Set<AccountClass>(['liquid', 'asset', 'clearing', 'liability']);

/**
 * The account a key names, for keys saved on entries and payee rules (`counter`,
 * `account`): holdings, property, receivables, loans, cards, clearing, income
 * and expense. A liquid account's key doesn't say its name, so it's given
 * (`liquidName`); null for a key that names nothing.
 */
export function accountOfKey(key: string, label?: string, liquidName?: string): LedgerAccount | null {
  const [cls, a, b, c] = key.split(':');
  const has = <T extends object>(o: T, k: string | undefined): k is Extract<keyof T, string> => !!k && Object.prototype.hasOwnProperty.call(o, k);
  switch (cls) {
    case 'liquid':
      if (a === 'cash') return CASH_ON_HAND;
      if (a === 'wallet') return wallet(b ?? '', label);
      if (a === 'broker') return brokerLedger(b, label);
      return a ? { key, cls: 'liquid', name: liquidName ?? label ?? a, ...(label ? { label } : {}) } : null;
    case 'asset':
      if (a === 'tax-credit') return TAX_CREDIT;
      if (a === 'holding' && has(HOLDINGS, b)) return holding(b, c, label);
      if (a === 'owned' && has(OWNED, b)) return owned(b, c, label);
      if (a === 'receivable' && has(RECEIVABLES, b)) return receivable(b, c, label);
      return null;
    case 'liability':
      return has(LIABILITIES, a) ? liability(a, b, label) : null;
    case 'clearing':
      return CLEARING_ACCOUNTS.some(x => x.code === a) ? clearing(a as ClearingCode) : null;
    case 'income':
    case 'expense':
      try { return cls === 'income' ? income(a) : expense(a); } catch { return null; }
    case 'gain':
      return a === 'realised' ? GAIN_REALISED : a === 'unrealised' ? GAIN_UNREALISED : null;
    case 'equity':
      return a === 'opening' ? EQUITY_OPENING : a === 'capital' ? EQUITY_CAPITAL : a === 'drawings' ? EQUITY_DRAWINGS : null;
    default:
      return null;
  }
}
