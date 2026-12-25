export enum TransactionType {
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE'
}

export interface Transaction {
  id: string;
  amount: number;
  type: TransactionType;
  category: string;
  /** Local calendar day, 'YYYY-MM-DD'. Build and read it with utils/dates.ts. */
  date: string;
  note?: string;
  merchant?: string;
  /** When the entry was added in New Entry (ISO timestamp). Imported rows have none. */
  createdAt?: string;
  /**
   * The bank account an imported row came from (services/accounts.ts
   * accountKey: bank and last four digits). From 1.5.9; rows imported
   * earlier, and entries typed in, have none.
   */
  account?: string;
  /**
   * For an entry typed in another currency: the amount as typed and its code.
   * `amount` is the same in rupees, to the paisa; these let the entry read
   * back exactly as typed (¥1,500, not ¥1,500.01) while it's shown in that
   * currency.
   */
  typedAmount?: number;
  typedCurrency?: string;
  /**
   * Set on an entry Wall-ette added by itself (from 1.6.0): the payment app
   * whose notification it was read from (services/paymentAlerts.ts
   * PAYMENT_APPS id, e.g. 'gpay'), or 'share' for text shared to
   * Wall-ette. It stands in for the payment until a statement brings the
   * same one, whose row then takes its place (services/captured.ts).
   */
  via?: string;
  /**
   * Linked to Hub (from 1.7.0): a payment you split with friends there
   * ('expense', with your share), or money paid back between you
   * ('settle'). services/hubLedger.ts counts it: of a split payment only
   * your share is spending, the rest is lent (money moved); a settlement is
   * money moved, neither spending nor income.
   */
  hub?: HubLink;
  /**
   * Never saved: set on the entries services/hubLedger.ts derives for
   * counting. 'lent': the part of a split payment friends owe you (money
   * moved). 'owed': your share of an expense a friend paid in Hub (spending,
   * not in your balance).
   */
  hubPart?: 'lent' | 'owed';
  /**
   * Never saved: set on the Cash side of a withdrawal or a cash deposit
   * (services/accounts.ts cashMoves), worked out from the bank's row, whose
   * id this is. Money moved, in the Cash account.
   */
  cashOf?: string;
  /**
   * Never saved (from 1.15.0): set on what a count of Cash found
   * (services/accounts.ts countSides), the ledger event's id. Cash spending,
   * not itemised, or more in hand than logged; changed by counting again.
   */
  countOf?: string;
  /**
   * The field it's booked to, when one was chosen (from 1.15.0): a code
   * from the booking framework's chart ('OUT-002', services/ledger/fields.ts)
   * or one of the person's own ('U-…'). Without one, 1.15 reads the field
   * from `category` (services/ledger/legacy.ts). `category` keeps the
   * nearest name from before 1.15 for the versions before it.
   */
  field?: string;
  /** Parts of the payment booked to different lines (from 1.15.0), in rupees. */
  parts?: EntryParts;
  /**
   * The account on the other side when the field leaves it open (from
   * 1.15.0): which loan, holding, card or own account (a ledger account key,
   * services/ledger/accounts.ts).
   */
  counter?: string;
}

/** Parts of one payment that book to different lines (1.15.0), in rupees. */
export interface EntryParts {
  /** Your own share of a payment made for others too (Recoverable Shared Expense). */
  own?: number;
  /** TDS taken from income: the income is booked gross, the TDS to Tax Credit Receivable. */
  tds?: number;
  /** A sale's realised gain (negative: a loss), or what the units sold had cost. */
  gain?: number;
  carrying?: number;
  /** Charges added to a purchase or taken from a sale. */
  fees?: number;
  /** A sale's income part: accrued interest, a distribution, a tax refund's interest. */
  income?: number;
  /** Interest accrued on a bond bought. */
  accrued?: number;
  /** Stamp duty and registration on a property. */
  duty?: number;
}

export interface HubLink {
  /** The Hub group and item (expense or settlement). */
  group: string;
  item: string;
  kind: 'expense' | 'settle';
  /** 'expense': your share of the payment, in rupees, as last seen. */
  share?: number;
}

export interface IncomeSource {
  id: string;
  name: string;
  type: string; // e.g., 'Fixed Monthly', 'Digital Rewards'
  amount: number;
  isActive: boolean;
  colorClass: string;
  icon: string;
}

/**
 * How payments to or from a payee count (Money Moved screen, audit H3).
 * mine, family, investment, loan and ignore are money moved: in the balance,
 * but neither spending nor income. counts keeps a payee counted; salary also
 * marks its credits as your pay. loan (from 1.13.0) is a lender or a card
 * issuer: money from it is borrowing, money to it a repayment.
 */
export type PayeeKind = 'mine' | 'family' | 'investment' | 'loan' | 'ignore' | 'counts' | 'salary';

export interface PayeeRule {
  id: string;
  /** Words to look for in the payee, e.g. "ravi kumar". Matched as whole words. */
  match: string;
  kind: PayeeKind;
  /**
   * For a payee that counts: the category its payments show under instead of
   * the importer's "Transfer Out" (a landlord's as Rent, say). Set by the
   * review after an import; payments with a category of their own keep it.
   */
  category?: string;
  /** Only in a saved rule: what a rule saved as "ignore" really is (toStoredRule). */
  as?: 'loan';
  /**
   * From 1.15.0: the fields its payments book to, money out and money in
   * (services/ledger/fields.ts codes, or the person's own). They decide
   * over `kind` and `category`, which stay for earlier versions.
   */
  out?: string;
  in?: string;
  /** The account on the other side (a loan, a card, a holding, an own account): a ledger account key. */
  account?: string;
  /** That account's name, as the person gave it ("HDFC home loan"). */
  accountLabel?: string;
}

/**
 * A rule as saved, on this device, in the cloud and in backups. Versions
 * before 1.13.0 drop a rule of a kind they don't know and then save the list
 * without it, so a phone not yet updated would delete a Loan rule made on
 * the web. Saved as "ignore" (money moved there too) marked as a loan, it is
 * kept by them and read back as a Loan rule here.
 */
export const toStoredRule = (rule: PayeeRule): PayeeRule => {
  const { as: _as, ...rest } = rule;
  return rule.kind === 'loan' ? { ...rest, kind: 'ignore', as: 'loan' } : rest;
};

/** A saved rule as the app uses it: a loan saved as "ignore" is a loan again. */
export const fromStoredRule = (rule: PayeeRule): PayeeRule => {
  const { as, ...rest } = rule;
  return rule.kind === 'ignore' && as === 'loan' ? { ...rest, kind: 'loan' } : rest;
};

export interface UserProfile {
  email: string;
  lastLogin?: any; // Firestore Timestamp
  platform?: string;
}

export enum AppScreen {
  LOCK = 'LOCK',
  DASHBOARD = 'DASHBOARD',
  LEFT_TO_SPEND = 'LEFT_TO_SPEND', // Home's "what's left until pay day"
  HISTORY = 'HISTORY', // Vault
  HUB = 'HUB', // Hub: splitting costs with friends (1.7.0)
  FAMILY = 'FAMILY', // Family: the household's money together (1.9.0)
  SHARED = 'SHARED', // Home's Shared mode: what people share with you, and what you share
  SHARED_VIEW = 'SHARED_VIEW', // One share opened for you, read-only
  NEW_ENTRY = 'NEW_ENTRY',
  ANALYSIS = 'ANALYSIS', // Pulse
  PULSE_TRENDS = 'PULSE_TRENDS',
  PULSE_CATEGORIES = 'PULSE_CATEGORIES',
  PULSE_RECURRING = 'PULSE_RECURRING',
  PULSE_HEALTH = 'PULSE_HEALTH',
  // Vault's views from 1.15.0: Entries (HISTORY), Cash flow, Budget (GOALS),
  // Net worth and Review (MONEY_MOVED). Story is one of Pulse's pages.
  // Until 1.15.0: Entries, Review, Story and Goals.
  INCOME_INSIGHTS = 'INCOME_INSIGHTS', // Pulse › Story: the month told, income and spending
  CASH_FLOW = 'CASH_FLOW', // Vault › Cash flow: money in, spending, and where the surplus went
  GOALS = 'GOALS', // Vault › Budget: limits by group, the savings goal, Left to spend (Goals until 1.15.0)
  NET_WORTH = 'NET_WORTH', // Vault › Net worth: what you own and owe, and how it changed
  MONEY_MOVED = 'MONEY_MOVED', // Review: what payments were; payee rules
  ASK = 'ASK', // Ask Wall·ette: coming soon
  BANK_ACCOUNTS = 'BANK_ACCOUNTS', // Account › Your data › Accounts (banks, cards, cash, wallets, holdings, loans)
  PAYMENT_APPS = 'PAYMENT_APPS', // Import › Payments from your apps (Android; Your data's own page until 1.15.0)
  IMPORT = 'IMPORT',
  EXPORT = 'EXPORT',
  REWIND = 'REWIND', // Time Machine + Wrapped
  SELF = 'SELF', // Profile
  SELF_ACCOUNT = 'SELF_ACCOUNT', // Account and security
  SELF_ALERTS = 'SELF_ALERTS', // Alerts: phone notifications and app updates (limits are Vault › Budget's from 1.15.0)
  SELF_APPEARANCE = 'SELF_APPEARANCE',
  SELF_ABOUT = 'SELF_ABOUT',
  SELF_OPEN_SOURCE = 'SELF_OPEN_SOURCE', // About → Open-source software: the notices and licences (1.15.2)
  SELF_PLAN = 'SELF_PLAN', // Self → Your plan (once paid plans are on)
  CALCULATORS = 'CALCULATORS', // Home → Calculate: money calculators (after 1.9.0)
  SELF_RESOURCES = 'SELF_RESOURCES', // Account → Resources: the website's guides (1.13.0)
  SELF_RESOURCE = 'SELF_RESOURCE', // One of them: a bank's statement steps, codes, terms or the budget sheet
  BOOKS = 'BOOKS', // A business's or an HUF's books by financial year (1.13.0)
}

// The category names before 1.15 (audit M10). From 1.15.0 an entry books to
// a field of the booking framework (services/ledger/fields.ts); these names
// are still what statement parsers file rows under (services/categorize.ts)
// and what `category` keeps for earlier versions. services/ledger/legacy.ts
// reads each as its field.
export const CATEGORIES = [
  'Groceries', 'Dining', 'Food Delivery', 'Coffee',
  'Transport', 'Fuel', 'Parking', 'Taxi & Cab', 'Metro', 'Train', 'Flights',
  'Shopping', 'Online Shopping', 'Electronics', 'Clothing', 'Furniture',
  'Entertainment', 'Movies', 'Streaming', 'Music', 'Games',
  'Utilities', 'Electricity', 'Water', 'Gas', 'Phone & Internet',
  'Healthcare', 'Pharmacy', 'Doctor & Hospital', 'Insurance',
  'Education', 'Books', 'Courses',
  'Bills', 'Rent', 'Loan & EMI', 'Credit Card',
  'Subscriptions', 'Software', 'Gym', 'Charity',
  'Travel', 'Hotel', 'Vacation',
  'Personal Care', 'Beauty',
  'Pets', 'Gifts',
  'Salary', 'Freelance', 'Bonus', 'Interest Income', 'Dividend',
  'Investment Returns', 'Redemption proceeds', 'Rental Income', 'Refunds',
  'Investment', 'Transfer Out', 'Transfer In', 'Cash Withdrawal', 'Cash Deposit', 'Adjustment',
  // A business's own (from 1.13.0, BUSINESS_CATEGORIES): first in a business's wallet.
  'Sales', 'Fees received', 'Purchases', 'Salaries & wages', 'Professional fees', 'Office & admin',
  'Marketing', 'Bank charges', 'GST paid', 'TDS paid', 'Income tax', 'Capital introduced', 'Drawings',
  'Other', 'Uncategorized',
] as const;

/**
 * A business's categories (from 1.13.0; docs: "Plan Shared, profiles and money
 * terms" §4), on the one list too. Capital introduced and Drawings are the
 * owner's money in and out: money moved, never income or spending
 * (services/spend.ts). Households don't budget them (services/familyBudgets.ts).
 */
export const BUSINESS_CATEGORIES = [
  'Sales', 'Fees received', 'Purchases', 'Salaries & wages', 'Professional fees', 'Office & admin',
  'Marketing', 'Bank charges', 'GST paid', 'TDS paid', 'Income tax', 'Capital introduced', 'Drawings',
] as const satisfies readonly (typeof CATEGORIES[number])[];

/** The owner's money into and out of a business: neither income nor spending. */
export const OWNER_CATEGORIES: ReadonlySet<string> = new Set(['Capital introduced', 'Drawings']);

/**
 * Before 1.15, which group a category was chosen from: income, an expense,
 * or money that only moved. Names off the list are expenses.
 */
export type CategoryHead = 'income' | 'expense' | 'transfer';

const INCOME_HEAD: ReadonlySet<string> = new Set([
  'Salary', 'Freelance', 'Bonus', 'Interest Income', 'Dividend', 'Investment Returns', 'Rental Income', 'Refunds',
  'Sales', 'Fees received',
]);
const TRANSFER_HEAD: ReadonlySet<string> = new Set([
  'Investment', 'Redemption proceeds', 'Transfer Out', 'Transfer In', 'Cash Withdrawal', 'Cash Deposit', 'Adjustment',
  'Capital introduced', 'Drawings',
]);

export function categoryHead(category: string): CategoryHead {
  if (INCOME_HEAD.has(category)) return 'income';
  if (TRANSFER_HEAD.has(category)) return 'transfer';
  return 'expense';
}

export type Category = typeof CATEGORIES[number];

// Names earlier versions offered in New Entry and Edit, mapped once to the
// list's name for the same thing.
const LEGACY_CATEGORIES: Record<string, Category> = {
  Taxi: 'Taxi & Cab',
  Phone: 'Phone & Internet',
  Internet: 'Phone & Internet',
  Doctor: 'Doctor & Hospital',
  EMI: 'Loan & EMI',
  Loan: 'Loan & EMI',
  Cash: 'Cash Withdrawal',
  ATM: 'Cash Withdrawal',
  Interest: 'Interest Income',
};

/** The list's name for a stored category; names it doesn't know pass through. */
export function canonicalCategory(category: string, type: TransactionType): string {
  if (category === 'Transfer') return type === TransactionType.INCOME ? 'Transfer In' : 'Transfer Out';
  if (category === 'Investment' && type === TransactionType.INCOME) return 'Investment Returns';
  return LEGACY_CATEGORIES[category] ?? category;
}

/** An ISO 4217 code ('INR', 'USD', 'AED', …). Stored amounts are always INR. */
export type CurrencyCode = string;