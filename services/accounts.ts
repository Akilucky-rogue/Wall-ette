/**
 * Bank accounts in one wallet. A wallet can hold several (an HDFC salary
 * account and an Equitas savings account, say); each keeps its own opening
 * balance: what it held before its earliest statement in the wallet. The
 * wallet's balance is every account's opening plus every entry.
 *
 * An account is told apart by its bank and the last four digits of its
 * number, which is all Wall-ette keeps of the number. From 1.8.0 an account
 * can also be added by hand (with what it holds that day), given a name and
 * archived, and Cash is an account of its own (key `cash`): a withdrawal from
 * a bank moves money into it, worked out from the bank's row (cashMoves).
 *
 * Only a type import, so the check scripts can run it in Node.
 */
import type { Transaction } from '../types';

/** Cash in hand: an account of its own, from 1.8.0. */
export const CASH_KEY = 'cash';
export const isCashKey = (key: string | null | undefined): boolean => key === CASH_KEY;

/** Longest name an account can be given. */
export const ACCOUNT_NAME_MAX = 30;

export interface AccountAnchor {
  /** The bank, as the statement reader names it ("HDFC Bank"). */
  bank: string;
  /** The account number's last four digits. */
  last4: string;
  /** What the account held before its earliest statement in the wallet. */
  opening: number;
  /** That statement's first day (YYYY-MM-DD), or null if unknown. */
  asOf: string | null;
  /**
   * The account took over the wallet's opening balance from before 1.5.9,
   * when accounts weren't told apart, so the entries imported then (which
   * carry no account) are its own.
   */
  legacy?: boolean;
  /** A name given to it ("Salary"), shown instead of bank and digits. */
  name?: string;
  /** Kept, with its entries and balance, but left out of pickers and Home. */
  archived?: boolean;
  /** Added by hand, with what it held that day, rather than from a statement. */
  added?: boolean;
  /** Cash: the day its cash was last counted (YYYY-MM-DD), for the bell's reminder. */
  counted?: string;
}

export type AccountAnchors = Readonly<Record<string, AccountAnchor>>;

/** The account's key in a wallet: bank and last four digits. */
export const accountKey = (bank: string, last4: string): string =>
  `${bank.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}:${last4}`;

/** "HDFC Bank ••1234" (or "Cash"): what the bank and number say. */
export const accountPlainLabel = (a: Pick<AccountAnchor, 'bank' | 'last4'>): string =>
  a.last4 ? `${a.bank} ••${a.last4}` : a.bank;

/** Its name if it has one, else "HDFC Bank ••1234" (or "Cash"). */
export const accountLabel = (a: Pick<AccountAnchor, 'bank' | 'last4'> & { name?: string }): string =>
  a.name?.trim() || accountPlainLabel(a);

// Short names for chips and rows, where "Equitas Small Finance Bank ••5678"
// doesn't fit; banks not listed lose a trailing "Bank".
const SHORT_BANK: Record<string, string> = {
  'State Bank of India': 'SBI', 'Punjab National Bank': 'PNB', 'Union Bank of India': 'Union Bank',
  'Central Bank of India': 'Central Bank', 'Kotak Mahindra Bank': 'Kotak', 'Saraswat Co-operative Bank': 'Saraswat',
  'Equitas Small Finance Bank': 'Equitas', 'AU Small Finance Bank': 'AU', 'Airtel Payments Bank': 'Airtel',
  'India Post Payments Bank': 'IPPB', 'IDFC FIRST Bank': 'IDFC FIRST', 'Indian Bank': 'Indian Bank', 'Yes Bank': 'Yes Bank',
};

/** "Equitas Small Finance Bank" → "Equitas", "HDFC Bank" → "HDFC". */
export const shortBank = (bank: string): string =>
  SHORT_BANK[bank] ?? (bank.replace(/\s+bank(\s+(ltd\.?|limited))?$/i, '').trim() || bank);

/** Its name if it has one, else "Equitas ••5678" (or "Cash"): for chips and rows. */
export const accountShortLabel = (a: Pick<AccountAnchor, 'bank' | 'last4'> & { name?: string }): string =>
  a.name?.trim() || (a.last4 ? `${shortBank(a.bank)} ••${a.last4}` : a.bank);

/** Cash, as an account: what was in hand on `asOf`. */
export const cashAnchor = (opening: number, asOf: string): AccountAnchor =>
  ({ bank: 'Cash', last4: '', opening: Math.round(opening * 100) / 100, asOf, added: true });

/**
 * The last four digits of the account number printed on a statement:
 * "Account No : 501000…1234", "A/C No. XXXX…5678", "Account Number: …". Masked
 * digits (X, *) are fine as long as the last four are digits. Null when the
 * statement doesn't show one.
 */
export function accountLast4(text: string): string | null {
  const m = /\b(?:A\/C|Acc(?:oun)?t)\.?\s*(?:No\.?|Number|#)?\s*[:.\-]?\s*:?\s*([0-9Xx*]{6,24})(?![0-9Xx*])/i.exec(text);
  const tail = m?.[1].slice(-4) ?? '';
  return /^\d{4}$/.test(tail) ? tail : null;
}

/**
 * The account number from the top of a statement's text, where its header
 * is. Further down, narrations can name other accounts ("TRANSFER TO A/C
 * …"), and reading one of those would make one account look like two.
 */
const HEADER_CHARS = 4000;
export const headerLast4 = (text: string): string | null => accountLast4(text.slice(0, HEADER_CHARS));

/** The wallet's opening balance: the one from before accounts, plus each account's. */
export const totalOpening = (unassigned: number, accounts: AccountAnchors | undefined): number =>
  (Math.round(unassigned * 100) + Object.values(accounts ?? {}).reduce((s, a) => s + Math.round(a.opening * 100), 0)) / 100;

/** A name as saved: trimmed, at most ACCOUNT_NAME_MAX characters, or none. */
export const cleanAccountName = (name: unknown): string | undefined => {
  if (typeof name !== 'string') return undefined;
  const t = name.replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_NAME_MAX).trim();
  return t || undefined;
};

/** Accounts read back from saved settings or a backup; anything malformed is left out. */
export function asAccountAnchors(raw: unknown): Record<string, AccountAnchor> {
  const out: Record<string, AccountAnchor> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const a = v as Record<string, unknown>;
    if (typeof a.opening !== 'number' || !Number.isFinite(a.opening)) continue;
    const asOf = typeof a.asOf === 'string' && /^\d{4}-\d{2}-\d{2}/.test(a.asOf) ? a.asOf.slice(0, 10) : null;
    const name = cleanAccountName(a.name);
    const extras = {
      ...(name ? { name } : {}),
      ...(a.archived === true ? { archived: true } : {}),
      ...(a.added === true ? { added: true } : {}),
    };
    if (key === CASH_KEY) {
      const counted = typeof a.counted === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.counted) ? a.counted : null;
      out[key] = { bank: 'Cash', last4: '', opening: Math.round(a.opening * 100) / 100, asOf, ...extras, ...(counted ? { counted } : {}) };
      continue;
    }
    if (typeof a.bank !== 'string' || !a.bank.trim() || a.bank.length > 60) continue;
    if (typeof a.last4 !== 'string' || !/^\d{4}$/.test(a.last4)) continue;
    if (key !== accountKey(a.bank, a.last4)) continue;
    out[key] = {
      bank: a.bank.trim(), last4: a.last4, opening: Math.round(a.opening * 100) / 100, asOf,
      ...(a.legacy === true ? { legacy: true } : {}), ...extras,
    };
  }
  return out;
}

// ── Cash (from 1.8.0) ─────────────────────────────────────────────────────

/** Taken out of a bank as cash (category Cash Withdrawal), not from Cash itself. */
export const isWithdrawal = (t: Pick<Transaction, 'type' | 'category' | 'account' | 'cashOf'>): boolean =>
  String(t.type) === 'EXPENSE' && t.category === 'Cash Withdrawal' && t.account !== CASH_KEY && !t.cashOf;

/** Cash paid into a bank (category Cash Deposit). */
export const isCashDeposit = (t: Pick<Transaction, 'type' | 'category' | 'account' | 'cashOf'>): boolean =>
  String(t.type) === 'INCOME' && t.category === 'Cash Deposit' && t.account !== CASH_KEY && !t.cashOf;

/**
 * The day Cash's cash in hand was counted: from then on withdrawals and
 * deposits are money moving between a bank and Cash, not spending or income.
 * That day's are already in the count, so only later ones get a Cash side.
 * Null without a Cash account.
 */
export const cashSince = (anchors: AccountAnchors): string | null => {
  const cash = anchors[CASH_KEY];
  if (!cash) return null;
  return cash.asOf?.slice(0, 10) ?? '0000-00-00';
};

type CashRow = Pick<Transaction, 'type' | 'category' | 'account' | 'cashOf' | 'date'>;

/** Whether this bank row moves money to or from Cash (from the day Cash was counted). */
export const movesCash = (t: CashRow, since: string | null): boolean =>
  !!since && (isWithdrawal(t) || isCashDeposit(t)) && t.date.slice(0, 10) >= since;

/** Whether it has a Cash side: only after the counting day, whose cash the count already holds. */
export const hasCashSide = (t: CashRow, since: string | null): boolean =>
  movesCash(t, since) && t.date.slice(0, 10) > since!;

/**
 * The Cash side of each withdrawal and deposit after the day Cash was counted: an
 * entry in Cash for the same amount the other way, worked out from the
 * bank's row (never saved), so changing or deleting the row moves the cash
 * with it. Money moved, so the wallet's balance is every bank and Cash
 * together and a withdrawal isn't spending; what's spent from Cash is.
 */
export function cashMoves(entries: readonly Transaction[], anchors: AccountAnchors): Transaction[] {
  const since = cashSince(anchors);
  if (!since) return [];
  const out: Transaction[] = [];
  for (const t of entries) {
    if (!hasCashSide(t, since)) continue;
    const bank = t.account && anchors[t.account] ? accountLabel(anchors[t.account]) : 'your bank';
    const withdrawn = isWithdrawal(t);
    out.push({
      id: `cash-${t.id}`,
      amount: t.amount,
      type: (withdrawn ? 'INCOME' : 'EXPENSE') as Transaction['type'],
      category: t.category,
      date: t.date,
      account: CASH_KEY,
      merchant: withdrawn ? `From ${bank}` : `Into ${bank}`,
      cashOf: t.id,
    });
  }
  return out;
}

/** Entries no account claims: typed in, or from statements that don't show their number. */
export const OTHER_ENTRIES = 'other';

/** The account that took over the wallet's opening balance from before 1.5.9, if one did. */
export const legacyAccount = (anchors: AccountAnchors): { key: string; asOf: string | null } | null => {
  for (const [key, a] of Object.entries(anchors)) if (a.legacy) return { key, asOf: a.asOf };
  return null;
};

type Entry = Pick<Transaction, 'amount' | 'type' | 'account' | 'createdAt' | 'date'>;

/**
 * The account an entry counts in on Bank accounts and in Vault's filter: its
 * own (imported from 1.5.9); for a row imported before 1.5.9 (no account,
 * not typed in), the account that took over the opening balance from then,
 * from that balance's day on; otherwise OTHER_ENTRIES.
 */
export function entryAccount(t: Pick<Entry, 'account' | 'createdAt' | 'date'>, legacy: { key: string; asOf: string | null } | null): string {
  if (t.account) return t.account;
  if (!t.createdAt && legacy && (!legacy.asOf || t.date.slice(0, 10) >= legacy.asOf)) return legacy.key;
  return OTHER_ENTRIES;
}

/** "hdfc-bank:1234" as "Hdfc Bank ••1234", for an account the settings don't name. */
const labelOfKey = (key: string): string => {
  const [bank = '', last4 = ''] = key.split(':');
  const name = bank.split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Bank account';
  return /^\d{4}$/.test(last4) ? `${name} ••${last4}` : name;
};

export interface AccountSummary {
  /** accountKey, CASH_KEY or OTHER_ENTRIES. */
  key: string;
  label: string;
  /** The label in fewer letters ("Equitas ••5678"), for chips and rows. */
  short: string;
  /** "HDFC Bank ••1234" when the label is a name given to it. */
  plain?: string;
  archived?: boolean;
  /** Its opening balance plus every entry it holds, to the paisa. */
  balance: number;
  entries: number;
  /** Its newest entry's day. */
  latest: string | null;
}

/**
 * Each account's balance and entries, busiest first, and what no account
 * claims (with the opening balance from before 1.5.9 that no account took
 * over). Together they make the wallet's balance, to the paisa.
 */
export function accountSummaries(
  transactions: readonly Entry[],
  anchors: AccountAnchors,
  unassignedOpening: number,
): { accounts: AccountSummary[]; other: AccountSummary | null; total: number } {
  const legacy = legacyAccount(anchors);
  const sums = new Map<string, { paise: number; entries: number; latest: string | null }>();
  const at = (key: string) => {
    let s = sums.get(key);
    if (!s) { s = { paise: 0, entries: 0, latest: null }; sums.set(key, s); }
    return s;
  };
  for (const [key, a] of Object.entries(anchors)) at(key).paise += Math.round(a.opening * 100);
  at(OTHER_ENTRIES).paise += Math.round(unassignedOpening * 100);
  for (const t of transactions) {
    const s = at(entryAccount(t, legacy));
    s.paise += (String(t.type) === 'INCOME' ? 1 : -1) * Math.round(t.amount * 100);
    s.entries++;
    const day = typeof t.date === 'string' ? t.date.slice(0, 10) : '';
    if (day && (!s.latest || day > s.latest)) s.latest = day;
  }
  let total = 0;
  const accounts: AccountSummary[] = [];
  let other: AccountSummary | null = null;
  for (const [key, s] of sums) {
    total += s.paise;
    const anchor = anchors[key];
    const label = key === OTHER_ENTRIES ? 'Other entries' : anchor ? accountLabel(anchor) : key === CASH_KEY ? 'Cash' : labelOfKey(key);
    const summary: AccountSummary = {
      key,
      label,
      short: anchor ? accountShortLabel(anchor) : label,
      ...(anchor?.name && anchor.last4 ? { plain: accountPlainLabel(anchor) } : {}),
      ...(anchor?.archived ? { archived: true } : {}),
      balance: s.paise / 100,
      entries: s.entries,
      latest: s.latest,
    };
    if (key === OTHER_ENTRIES) { if (s.entries > 0 || s.paise !== 0) other = summary; }
    else accounts.push(summary);
  }
  // Busiest first; Cash after the banks; archived ones last.
  const rank = (s: AccountSummary) => (s.archived ? 2 : s.key === CASH_KEY ? 1 : 0);
  accounts.sort((a, b) => rank(a) - rank(b) || b.entries - a.entries || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  return { accounts, other, total: total / 100 };
}

// ── One account's period (Home's account cards, from 1.9.0) ───────────────

export interface AccountPeriod {
  /** At the end of the period (now, for this month or all time): its opening plus its entries up to then. */
  balance: number;
  /** What came in and went out in the period, as it counts: money moved is left out. */
  income: number;
  spending: number;
  credits: number;
  payments: number;
  /** The same, today. */
  todayIn: number;
  todayOut: number;
}

/**
 * One account's figures for its card on Home, to the paisa. `entries`: every
 * entry and Cash's side of withdrawals (the balance counts them all);
 * `counted`: the wallet's counted entries (income and spending); `month`:
 * YYYY-MM, or null for all time; `today`: YYYY-MM-DD. An entry is the
 * account's as Bank accounts and Vault count it (entryAccount).
 */
export function accountPeriod(
  key: string,
  entries: readonly Entry[],
  counted: readonly Entry[],
  anchors: AccountAnchors,
  month: string | null,
  today: string,
  /**
   * The first month of a longer period that ends with `month` (the web app's
   * 3, 6 or 12 months, after 1.9.0); income and spending then cover all of
   * it. Left out, the period is `month` alone.
   */
  from?: string | null,
): AccountPeriod {
  const legacy = legacyAccount(anchors);
  const first = from ?? month;
  const mine = (t: Entry) => entryAccount(t, legacy) === key;
  const dayOf = (t: Entry) => (typeof t.date === 'string' ? t.date.slice(0, 10) : '');
  const paise = (t: Entry) => Math.round(t.amount * 100);
  const isIn = (t: Entry) => String(t.type) === 'INCOME';
  let balance = Math.round((anchors[key]?.opening ?? 0) * 100);
  for (const t of entries) {
    if (!mine(t) || (month && dayOf(t).slice(0, 7) > month)) continue;
    balance += (isIn(t) ? 1 : -1) * paise(t);
  }
  let income = 0, spending = 0, credits = 0, payments = 0, todayIn = 0, todayOut = 0;
  for (const t of counted) {
    if (!mine(t)) continue;
    const day = dayOf(t);
    const m = day.slice(0, 7);
    if (!month || (first !== null && m >= first && m <= month)) {
      if (isIn(t)) { income += paise(t); credits++; } else { spending += paise(t); payments++; }
    }
    if (day === today) { if (isIn(t)) todayIn += paise(t); else todayOut += paise(t); }
  }
  return {
    balance: balance / 100, income: income / 100, spending: spending / 100, credits, payments,
    todayIn: todayIn / 100, todayOut: todayOut / 100,
  };
}

// ── Adding and picking accounts (from 1.8.0) ──────────────────────────────

/**
 * Banks to pick from when adding an account by hand. The first seven are
 * named exactly as their statement readers name them, so an account added
 * by hand and a statement from it are one account (same accountKey).
 */
export const BANKS: readonly string[] = [
  'HDFC Bank', 'State Bank of India', 'IDFC FIRST Bank', 'Kotak Mahindra Bank', 'Union Bank of India',
  'Saraswat Co-operative Bank', 'Equitas Small Finance Bank',
  'ICICI Bank', 'Axis Bank', 'Bank of Baroda', 'Punjab National Bank', 'Canara Bank', 'Bank of India',
  'IndusInd Bank', 'Yes Bank', 'Federal Bank', 'AU Small Finance Bank', 'IDBI Bank', 'Indian Bank',
  'Central Bank of India', 'Bank of Maharashtra', 'RBL Bank', 'Airtel Payments Bank', 'India Post Payments Bank',
];

export interface AccountChoice {
  key: string;
  label: string;
  /** For the chip: "Equitas ••5678". */
  short: string;
  cash: boolean;
}

/** The accounts an entry can be in: banks (A to Z), then Cash; archived ones left out unless `keep` is one. */
export function accountChoices(anchors: AccountAnchors, keep?: string | null): AccountChoice[] {
  const list = Object.entries(anchors)
    .filter(([key, a]) => !a.archived || key === keep)
    .map(([key, a]) => ({ key, label: accountLabel(a), short: accountShortLabel(a), cash: key === CASH_KEY }));
  return list.sort((a, b) => Number(a.cash) - Number(b.cash) || a.label.localeCompare(b.label));
}

/** The bank accounts (Cash left out). */
export const bankKeys = (anchors: AccountAnchors): string[] => Object.keys(anchors).filter(k => k !== CASH_KEY);

/**
 * The bank account whose number ends in these digits (a payment alert's
 * "A/c XX1234"): the one account that matches, or none when no account or
 * several do. Cash and archived accounts aren't matched.
 */
export function accountByDigits(anchors: AccountAnchors, digits: string): string | undefined {
  const d = digits.replace(/\D/g, '');
  if (d.length < 3) return undefined;
  const hits = Object.entries(anchors).filter(([key, a]) =>
    key !== CASH_KEY && !a.archived && a.last4 && (d.length >= 4 ? d.slice(-4) === a.last4 : a.last4.endsWith(d)));
  return hits.length === 1 ? hits[0][0] : undefined;
}
