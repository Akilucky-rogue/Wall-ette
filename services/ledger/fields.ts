// ═══════════════════════════════════════════════════════════════
// FIELDS — the booking framework's chart, as data (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// Every field an event can be booked to, every asset and liability type, the
// clearing accounts and the payment channels, from the owner's booking
// framework ("Wall-ette Booking Framework, corrected", 3 Dec 2026): sheets
// Inflow, Outflow, Transfer, Adjustments, Asset, Liability, Clearing Accounts
// and Channels, in the sheet's order. The rows are the sheet's; ADDED holds
// the fields the owner added on 3 Dec (Shopping, Furniture & Home, Travel
// Booking; cash and wallet spending, not itemised) and the accounts the
// templates need that have no row of their own (a business's fields, interest
// on a tax refund, stamp duty, write-offs).
//
// How each nature posts is services/ledger/templates.ts; the reports read the
// flags here (counts as income or spending, in budget, the cash flow line).
// No React or Firebase imports: scripts/check-ledger.mjs runs it in Node.

/** in: money in; out: money out; tr: between your own accounts; adj: no cash moves. */
export type FieldKind = 'in' | 'out' | 'tr' | 'adj';

export type FieldNature =
  | 'income' | 'expense' | 'asset-swap' | 'clearing' | 'borrowing' | 'repayment'
  | 'contra' | 'reversal' | 'transfer' | 'opening' | 'valuation' | 'reclassification'
  | 'accrual' | 'equity';

/** Counts as income: yes; other (Other money in); part (one line of a split); no. */
export type IncomeFlag = 'yes' | 'other' | 'part' | 'no';
/** Counts as spending: yes; reduces (a refund); part (one line of a split); no. */
export type SpendingFlag = 'yes' | 'reduces' | 'part' | 'no';
/** In budget: yes; own-line (Family Support Given); track (taxes); reduces; part; no. */
export type BudgetFlag = 'yes' | 'own-line' | 'track' | 'reduces' | 'part' | 'no';

export interface Field {
  /** 'IN-001', 'OUT-001', 'TR-001', 'ADJ-001'; X- added by the owner; B- a business's. */
  code: string;
  kind: FieldKind;
  group: string;
  name: string;
  nature: FieldNature;
  /** The Cash Flow line it's reported on, as the sheet words it ("Spending · Healthcare"). */
  cashFlow: string;
  income: IncomeFlag;
  spending: SpendingFlag;
  budget: BudgetFlag;
  /** Only in a business's or an HUF's wallet. */
  business?: boolean;
}

type Row = readonly [string, FieldKind, string, string, FieldNature, string, IncomeFlag, SpendingFlag, BudgetFlag];

// prettier-ignore
const SHEET: readonly Row[] = [
  ['IN-001', 'in', 'Earned Income', 'Salary & Wages', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['IN-002', 'in', 'Earned Income', 'Bonus & Incentives', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['IN-003', 'in', 'Earned Income', 'Director Remuneration', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['IN-004', 'in', 'Earned Income', 'Pension', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['IN-005', 'in', 'Earned Income', 'Professional Fees', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['IN-006', 'in', 'Earned Income', 'Business Income', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['IN-007', 'in', 'Interest & Distributions', 'Savings Bank Interest', 'income', 'Money in · Interest & distributions', 'yes', 'no', 'no'],
  ['IN-008', 'in', 'Interest & Distributions', 'FD Interest', 'income', 'Money in · Interest & distributions', 'yes', 'no', 'no'],
  ['IN-009', 'in', 'Interest & Distributions', 'Bond Interest', 'income', 'Money in · Interest & distributions', 'yes', 'no', 'no'],
  ['IN-010', 'in', 'Interest & Distributions', 'Loan Interest Received', 'income', 'Money in · Interest & distributions', 'yes', 'no', 'no'],
  ['IN-011', 'in', 'Interest & Distributions', 'Dividends', 'income', 'Money in · Interest & distributions', 'yes', 'no', 'no'],
  ['IN-012', 'in', 'Interest & Distributions', 'Fund Distributions (IDCW)', 'income', 'Money in · Interest & distributions', 'yes', 'no', 'no'],
  ['IN-013', 'in', 'Rental Income', 'Residential Rent Received', 'income', 'Money in · Rental income', 'yes', 'no', 'no'],
  ['IN-014', 'in', 'Rental Income', 'Commercial Rent Received', 'income', 'Money in · Rental income', 'yes', 'no', 'no'],
  ['IN-015', 'in', 'Rental Income', 'Other Rent Received', 'income', 'Money in · Rental income', 'yes', 'no', 'no'],
  ['IN-016', 'in', 'Gifts & Support Received', 'Gift Received', 'income', 'Money in · Other money in', 'other', 'no', 'no'],
  ['IN-017', 'in', 'Gifts & Support Received', 'Family Support Received', 'income', 'Money in · Other money in', 'other', 'no', 'no'],
  ['IN-018', 'in', 'Gifts & Support Received', 'Other Support Received', 'income', 'Money in · Other money in', 'other', 'no', 'no'],
  ['IN-019', 'in', 'Investment Proceeds', 'Bank FD Principal Returned', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-020', 'in', 'Investment Proceeds', 'Corporate FD Principal Returned', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-021', 'in', 'Investment Proceeds', 'Mutual Fund Redemption', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-022', 'in', 'Investment Proceeds', 'Shares & ETF Sale', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-023', 'in', 'Investment Proceeds', 'Bond Principal Returned', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-024', 'in', 'Investment Proceeds', 'Bond Sale Proceeds', 'asset-swap', 'Investing · Proceeds', 'part', 'part', 'no'],
  ['IN-025', 'in', 'Investment Proceeds', 'PMS Withdrawal', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-026', 'in', 'Investment Proceeds', 'AIF Distribution or Capital Returned', 'asset-swap', 'Investing · Proceeds', 'part', 'no', 'no'],
  ['IN-027', 'in', 'Investment Proceeds', 'Gold & Silver Sale', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-028', 'in', 'Clearing (awaiting evidence)', 'Bank FD Maturity – Split Pending', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['IN-029', 'in', 'Clearing (awaiting evidence)', 'Corporate FD Maturity – Split Pending', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['IN-030', 'in', 'Clearing (awaiting evidence)', 'Bond Maturity – Split Pending', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['IN-031', 'in', 'Clearing (awaiting evidence)', 'Bond Sale – Split Pending', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['IN-032', 'in', 'Clearing (awaiting evidence)', 'Insurance Payout – Split Pending', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['IN-033', 'in', 'Property & Other Asset Sale', 'Property Sale Proceeds', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-034', 'in', 'Property & Other Asset Sale', 'Vehicle Sale Proceeds', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-035', 'in', 'Property & Other Asset Sale', 'Other Asset Sale Proceeds', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-036', 'in', 'Borrowing', 'Bank Loan Received', 'borrowing', 'Financing · Borrowed', 'no', 'no', 'no'],
  ['IN-037', 'in', 'Borrowing', 'Family Loan Received', 'borrowing', 'Financing · Borrowed', 'no', 'no', 'no'],
  ['IN-038', 'in', 'Borrowing', 'Loan from Own Company', 'borrowing', 'Financing · Borrowed', 'no', 'no', 'no'],
  ['IN-039', 'in', 'Borrowing', 'Other Personal Loan Received', 'borrowing', 'Financing · Borrowed', 'no', 'no', 'no'],
  ['IN-040', 'in', 'Borrowing', 'Overdraft Drawdown', 'borrowing', 'Financing · Borrowed', 'no', 'no', 'no'],
  ['IN-041', 'in', 'Lending Recoveries', 'Loan Principal Recovered', 'asset-swap', 'Lending · Recovered', 'no', 'no', 'no'],
  ['IN-042', 'in', 'Lending Recoveries', 'Shared Expense Recovered', 'asset-swap', 'Lending · Recovered', 'no', 'no', 'no'],
  ['IN-043', 'in', 'Lending Recoveries', 'Reimbursement Received', 'asset-swap', 'Lending · Recovered', 'no', 'no', 'no'],
  ['IN-044', 'in', 'Lending Recoveries', 'Refundable Deposit Returned', 'asset-swap', 'Lending · Recovered', 'no', 'no', 'no'],
  ['IN-045', 'in', 'Refunds & Reversals', 'Purchase Refund', 'contra', 'Spending · (original group), as a reduction', 'no', 'reduces', 'reduces'],
  ['IN-046', 'in', 'Refunds & Reversals', 'Failed Payment Reversal', 'reversal', 'Neutral (pair nets to zero)', 'no', 'no', 'no'],
  ['IN-047', 'in', 'Refunds & Reversals', 'Fee Reversal', 'contra', 'Spending · Fees & Charges, as a reduction', 'no', 'reduces', 'reduces'],
  ['IN-048', 'in', 'Refunds & Reversals', 'Tax Refund', 'asset-swap', 'Taxes, as a reduction', 'part', 'no', 'no'],
  ['IN-049', 'in', 'Insurance Receipts', 'Health Claim Reimbursement', 'contra', 'Spending · Healthcare, as a reduction', 'no', 'reduces', 'reduces'],
  ['IN-050', 'in', 'Insurance Receipts', 'General Insurance Claim', 'contra', 'Spending, as a reduction', 'no', 'reduces', 'reduces'],
  ['IN-051', 'in', 'Insurance Receipts', 'Life Insurance Claim', 'income', 'Money in · Other money in', 'other', 'no', 'no'],
  ['IN-052', 'in', 'Insurance Receipts', 'Policy Maturity or Surrender Proceeds', 'asset-swap', 'Investing · Proceeds', 'no', 'no', 'no'],
  ['IN-053', 'in', 'Needs Review', 'Unsorted Inflow', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['OUT-001', 'out', 'Food & Everyday Living', 'Groceries', 'expense', 'Spending · Food & Everyday Living', 'no', 'yes', 'yes'],
  ['OUT-002', 'out', 'Food & Everyday Living', 'Dining Out', 'expense', 'Spending · Food & Everyday Living', 'no', 'yes', 'yes'],
  ['OUT-003', 'out', 'Food & Everyday Living', 'Food Delivery', 'expense', 'Spending · Food & Everyday Living', 'no', 'yes', 'yes'],
  ['OUT-004', 'out', 'Food & Everyday Living', 'Household Supplies', 'expense', 'Spending · Food & Everyday Living', 'no', 'yes', 'yes'],
  ['OUT-005', 'out', 'Housing & Utilities', 'Rent Paid', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-006', 'out', 'Housing & Utilities', 'Society Maintenance', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-007', 'out', 'Housing & Utilities', 'Home Repairs', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-008', 'out', 'Housing & Utilities', 'Electricity', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-009', 'out', 'Housing & Utilities', 'Gas', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-010', 'out', 'Housing & Utilities', 'Water', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-011', 'out', 'Housing & Utilities', 'Internet', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-012', 'out', 'Housing & Utilities', 'Mobile & DTH', 'expense', 'Spending · Housing & Utilities', 'no', 'yes', 'yes'],
  ['OUT-013', 'out', 'Household Staff', 'Domestic Help', 'expense', 'Spending · Household Staff', 'no', 'yes', 'yes'],
  ['OUT-014', 'out', 'Household Staff', 'Driver', 'expense', 'Spending · Household Staff', 'no', 'yes', 'yes'],
  ['OUT-015', 'out', 'Transport & Travel', 'Fuel', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  ['OUT-016', 'out', 'Transport & Travel', 'Taxi & Cab', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  ['OUT-017', 'out', 'Transport & Travel', 'Public Transport', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  ['OUT-018', 'out', 'Transport & Travel', 'Vehicle Maintenance', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  ['OUT-019', 'out', 'Transport & Travel', 'Parking & Tolls', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  ['OUT-020', 'out', 'Transport & Travel', 'Flights & Rail', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  ['OUT-021', 'out', 'Transport & Travel', 'Accommodation', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  ['OUT-022', 'out', 'Healthcare', 'Doctor & Hospital', 'expense', 'Spending · Healthcare', 'no', 'yes', 'yes'],
  ['OUT-023', 'out', 'Healthcare', 'Medicines', 'expense', 'Spending · Healthcare', 'no', 'yes', 'yes'],
  ['OUT-024', 'out', 'Healthcare', 'Diagnostics', 'expense', 'Spending · Healthcare', 'no', 'yes', 'yes'],
  ['OUT-025', 'out', 'Insurance', 'Health Insurance Premium', 'expense', 'Spending · Insurance', 'no', 'yes', 'yes'],
  ['OUT-026', 'out', 'Insurance', 'Term Life Premium', 'expense', 'Spending · Insurance', 'no', 'yes', 'yes'],
  ['OUT-027', 'out', 'Insurance', 'Savings-linked Policy Premium (Endowment, ULIP, Money-back)', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-028', 'out', 'Insurance', 'Motor Insurance Premium', 'expense', 'Spending · Insurance', 'no', 'yes', 'yes'],
  ['OUT-029', 'out', 'Insurance', 'Other Insurance Premium', 'expense', 'Spending · Insurance', 'no', 'yes', 'yes'],
  ['OUT-030', 'out', 'Education', 'School & Tuition Fees', 'expense', 'Spending · Education', 'no', 'yes', 'yes'],
  ['OUT-031', 'out', 'Education', 'Courses', 'expense', 'Spending · Education', 'no', 'yes', 'yes'],
  ['OUT-032', 'out', 'Education', 'Books & Supplies', 'expense', 'Spending · Education', 'no', 'yes', 'yes'],
  ['OUT-033', 'out', 'Family Care', 'Childcare', 'expense', 'Spending · Family Care', 'no', 'yes', 'yes'],
  ['OUT-034', 'out', 'Family Care', 'Elder Care', 'expense', 'Spending · Family Care', 'no', 'yes', 'yes'],
  ['OUT-035', 'out', 'Family Care', 'Pets', 'expense', 'Spending · Family Care', 'no', 'yes', 'yes'],
  ['OUT-036', 'out', 'Shopping & Lifestyle', 'Clothing', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['OUT-037', 'out', 'Shopping & Lifestyle', 'Personal Care', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['OUT-038', 'out', 'Shopping & Lifestyle', 'Electronics', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['OUT-039', 'out', 'Shopping & Lifestyle', 'Entertainment', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['OUT-040', 'out', 'Shopping & Lifestyle', 'Subscriptions', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['OUT-041', 'out', 'Shopping & Lifestyle', 'Sports & Fitness', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['OUT-042', 'out', 'Gifts Support & Donations', 'Gift Given', 'expense', 'Spending · Gifts Support & Donations', 'no', 'yes', 'yes'],
  ['OUT-043', 'out', 'Gifts Support & Donations', 'Family Support Given', 'expense', 'Spending · Gifts Support & Donations', 'no', 'yes', 'own-line'],
  ['OUT-044', 'out', 'Gifts Support & Donations', 'Other Support Given', 'expense', 'Spending · Gifts Support & Donations', 'no', 'yes', 'yes'],
  ['OUT-045', 'out', 'Gifts Support & Donations', 'Charitable Donation', 'expense', 'Spending · Gifts Support & Donations', 'no', 'yes', 'yes'],
  ['OUT-046', 'out', 'Taxes', 'Income Tax Paid', 'expense', 'Spending · Taxes', 'no', 'yes', 'track'],
  ['OUT-047', 'out', 'Taxes', 'Property Tax Paid', 'expense', 'Spending · Taxes', 'no', 'yes', 'yes'],
  ['OUT-048', 'out', 'Fees & Charges', 'Bank Charges', 'expense', 'Spending · Fees & Charges', 'no', 'yes', 'yes'],
  ['OUT-049', 'out', 'Fees & Charges', 'Card Fees', 'expense', 'Spending · Fees & Charges', 'no', 'yes', 'yes'],
  ['OUT-050', 'out', 'Fees & Charges', 'Brokerage & Charges', 'expense', 'Spending · Fees & Charges', 'no', 'yes', 'yes'],
  ['OUT-051', 'out', 'Fees & Charges', 'Other Fees & Penalties', 'expense', 'Spending · Fees & Charges', 'no', 'yes', 'yes'],
  ['OUT-052', 'out', 'Investment Purchases', 'Bank FD Placement', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-053', 'out', 'Investment Purchases', 'Corporate FD Placement', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-054', 'out', 'Investment Purchases', 'Mutual Fund Purchase or SIP', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-055', 'out', 'Investment Purchases', 'Shares & ETF Purchase', 'asset-swap', 'Investing · Purchases', 'no', 'part', 'no'],
  ['OUT-056', 'out', 'Investment Purchases', 'Bond Purchase', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-057', 'out', 'Investment Purchases', 'PMS Contribution', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-058', 'out', 'Investment Purchases', 'AIF Drawdown', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-059', 'out', 'Investment Purchases', 'Gold & Silver Purchase', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-060', 'out', 'Investment Purchases', 'PPF, NPS or Voluntary PF Contribution', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-061', 'out', 'Property & Other Asset Purchases', 'Property Purchase', 'asset-swap', 'Investing · Purchases', 'no', 'part', 'no'],
  ['OUT-062', 'out', 'Property & Other Asset Purchases', 'Under-construction Property Instalment', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-063', 'out', 'Property & Other Asset Purchases', 'Property Capital Improvement', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-064', 'out', 'Property & Other Asset Purchases', 'Vehicle Purchase', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-065', 'out', 'Property & Other Asset Purchases', 'Other Tracked Asset Purchase', 'asset-swap', 'Investing · Purchases', 'no', 'no', 'no'],
  ['OUT-066', 'out', 'Lending & Recoverable Payments', 'Loan Given to Family', 'asset-swap', 'Lending · Given', 'no', 'no', 'no'],
  ['OUT-067', 'out', 'Lending & Recoverable Payments', 'Loan Given to Others', 'asset-swap', 'Lending · Given', 'no', 'no', 'no'],
  ['OUT-068', 'out', 'Lending & Recoverable Payments', 'Recoverable Shared Expense', 'asset-swap', 'Lending · Given (others\' share); Spending (own share)', 'no', 'part', 'part'],
  ['OUT-069', 'out', 'Lending & Recoverable Payments', 'Reimbursable Work Expense', 'asset-swap', 'Lending · Given', 'no', 'no', 'no'],
  ['OUT-070', 'out', 'Lending & Recoverable Payments', 'Refundable Deposit Paid', 'asset-swap', 'Lending · Given', 'no', 'no', 'no'],
  ['OUT-071', 'out', 'Clearing (awaiting evidence)', 'EMI – Split Pending', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['OUT-072', 'out', 'Clearing (awaiting evidence)', 'Extra Loan Payment – Allocation Pending', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['OUT-073', 'out', 'Debt Principal Repayments', 'Home Loan Principal', 'repayment', 'Financing · Principal repaid', 'no', 'no', 'no'],
  ['OUT-074', 'out', 'Debt Principal Repayments', 'Vehicle Loan Principal', 'repayment', 'Financing · Principal repaid', 'no', 'no', 'no'],
  ['OUT-075', 'out', 'Debt Principal Repayments', 'Personal Loan Principal', 'repayment', 'Financing · Principal repaid', 'no', 'no', 'no'],
  ['OUT-076', 'out', 'Debt Principal Repayments', 'Family Loan Principal', 'repayment', 'Financing · Principal repaid', 'no', 'no', 'no'],
  ['OUT-077', 'out', 'Debt Principal Repayments', 'Card EMI Principal', 'repayment', 'Financing · Principal repaid', 'no', 'no', 'no'],
  ['OUT-078', 'out', 'Debt Principal Repayments', 'Other Loan Principal', 'repayment', 'Financing · Principal repaid', 'no', 'no', 'no'],
  ['OUT-079', 'out', 'Debt Principal Repayments', 'Overdraft Principal', 'repayment', 'Financing · Principal repaid', 'no', 'no', 'no'],
  ['OUT-080', 'out', 'Interest & Financing Costs', 'Home Loan Interest', 'expense', 'Spending · Interest & Financing Costs', 'no', 'yes', 'yes'],
  ['OUT-081', 'out', 'Interest & Financing Costs', 'Vehicle Loan Interest', 'expense', 'Spending · Interest & Financing Costs', 'no', 'yes', 'yes'],
  ['OUT-082', 'out', 'Interest & Financing Costs', 'Personal Loan Interest', 'expense', 'Spending · Interest & Financing Costs', 'no', 'yes', 'yes'],
  ['OUT-083', 'out', 'Interest & Financing Costs', 'Family or Other Loan Interest', 'expense', 'Spending · Interest & Financing Costs', 'no', 'yes', 'yes'],
  ['OUT-084', 'out', 'Interest & Financing Costs', 'Card Interest', 'expense', 'Spending · Interest & Financing Costs', 'no', 'yes', 'yes'],
  ['OUT-085', 'out', 'Interest & Financing Costs', 'Overdraft Interest', 'expense', 'Spending · Interest & Financing Costs', 'no', 'yes', 'yes'],
  ['OUT-086', 'out', 'Work & Business Expenses', 'Software & Tools', 'expense', 'Spending · Work & Business Expenses', 'no', 'yes', 'yes'],
  ['OUT-087', 'out', 'Work & Business Expenses', 'Professional Services', 'expense', 'Spending · Work & Business Expenses', 'no', 'yes', 'yes'],
  ['OUT-088', 'out', 'Work & Business Expenses', 'Work Travel', 'expense', 'Spending · Work & Business Expenses', 'no', 'yes', 'yes'],
  ['OUT-089', 'out', 'Work & Business Expenses', 'Other Business Expenses', 'expense', 'Spending · Work & Business Expenses', 'no', 'yes', 'yes'],
  ['OUT-090', 'out', 'Needs Review', 'Unsorted Outflow', 'clearing', 'Awaiting evidence', 'no', 'no', 'no'],
  ['TR-001', 'tr', 'Own Liquid Accounts', 'Bank to Bank', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-002', 'tr', 'Own Liquid Accounts', 'Bank to Cash', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-003', 'tr', 'Own Liquid Accounts', 'Cash to Bank', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-004', 'tr', 'Own Liquid Accounts', 'Bank to Wallet', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-005', 'tr', 'Own Liquid Accounts', 'Wallet to Bank', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-006', 'tr', 'Own Liquid Accounts', 'Bank to Broker Ledger', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-007', 'tr', 'Own Liquid Accounts', 'Broker Ledger to Bank', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-008', 'tr', 'Own Liquid Accounts', 'Sweep FD Out / In', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-009', 'tr', 'Own Liquid Accounts', 'Own Account in Tracked Entity (Joint, HUF)', 'transfer', 'Neutral', 'no', 'no', 'no'],
  ['TR-010', 'tr', 'Card Settlement', 'Bank to Credit Card (bill paid)', 'transfer', 'Financing · Card balance change', 'no', 'no', 'no'],
  ['ADJ-001', 'adj', 'Opening', 'Opening Balance', 'opening', 'None', 'no', 'no', 'no'],
  ['ADJ-002', 'adj', 'Valuation', 'Valuation Change', 'valuation', 'None', 'no', 'no', 'no'],
  ['ADJ-003', 'adj', 'Valuation', 'Accrued Interest on FD or Bond', 'valuation', 'None', 'no', 'no', 'no'],
  ['ADJ-004', 'adj', 'Valuation', 'Vehicle Depreciation', 'valuation', 'None', 'no', 'no', 'no'],
  ['ADJ-005', 'adj', 'Clearing', 'Clear with Evidence', 'reclassification', 'Moves amount from Awaiting evidence to its real lines', 'part', 'part', 'no'],
  ['ADJ-006', 'adj', 'Clearing', 'Clear with Estimate', 'reclassification', 'Same, labelled Estimated', 'part', 'part', 'no'],
  ['ADJ-007', 'adj', 'Tax', 'TDS Credit from 26AS or AIS', 'reclassification', 'None', 'part', 'no', 'no'],
  ['ADJ-008', 'adj', 'Tax', 'Tax Credit Used at Filing', 'reclassification', 'None', 'no', 'part', 'no'],
  ['ADJ-009', 'adj', 'Loans', 'Lender Balance Correction', 'reclassification', 'None', 'no', 'part', 'no'],
  ['ADJ-010', 'adj', 'Loans', 'Interest Capitalised on Loan', 'accrual', 'None', 'no', 'yes', 'no'],
  ['ADJ-011', 'adj', 'Lending', 'Write-off of Receivable', 'accrual', 'None', 'no', 'yes', 'no'],
  ['ADJ-012', 'adj', 'Card', 'Card Purchase (swipe)', 'expense', 'Spending, plus Financing · Card balance change', 'no', 'yes', 'no'],
];

// prettier-ignore
const ADDED: readonly Row[] = [
  // The owner's, 3 Dec 2026: today's names with no field in the sheet.
  ['X-SHOP', 'out', 'Shopping & Lifestyle', 'Shopping', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['X-FURN', 'out', 'Shopping & Lifestyle', 'Furniture & Home', 'expense', 'Spending · Shopping & Lifestyle', 'no', 'yes', 'yes'],
  ['X-TRVB', 'out', 'Transport & Travel', 'Travel Booking', 'expense', 'Spending · Transport & Travel', 'no', 'yes', 'yes'],
  // Cash for everyone (3 Dec): what a count finds gone, and the same for a wallet.
  ['X-CASH', 'out', 'Cash & Wallets', 'Cash Spending (not itemised)', 'expense', 'Spending · Cash & Wallets', 'no', 'yes', 'yes'],
  ['X-WALT', 'out', 'Cash & Wallets', 'Wallet Spending (not itemised)', 'expense', 'Spending · Cash & Wallets', 'no', 'yes', 'yes'],
  // The owner's, 21 Dec 2026: on a plan without card statements (Free), a card bill paid from the bank.
  ['X-CARD', 'out', 'Cash & Wallets', 'Card Spending (not itemised)', 'expense', 'Spending · Cash & Wallets', 'no', 'yes', 'yes'],
  // Accounts the templates name that have no row: IN-048's interest, OUT-061's duty, ADJ-011's write-off.
  ['X-RFIN', 'in', 'Interest & Distributions', 'Interest on Refund', 'income', 'Money in · Interest & distributions', 'yes', 'no', 'no'],
  ['X-STMP', 'out', 'Fees & Charges', 'Stamp Duty & Registration', 'expense', 'Spending · Fees & Charges', 'no', 'yes', 'no'],
  ['X-BADD', 'out', 'Fees & Charges', 'Bad Debts & Write-offs', 'expense', 'Spending · Fees & Charges', 'no', 'yes', 'no'],
  // A business's or an HUF's own (3 Dec: business wallets on the ledger).
  ['B-SAL', 'in', 'Business Receipts', 'Sales', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['B-FEE', 'in', 'Business Receipts', 'Fees Received', 'income', 'Money in · Earned income', 'yes', 'no', 'no'],
  ['B-CAP', 'in', "Owner's Money", 'Capital Introduced', 'equity', 'Financing · Capital', 'no', 'no', 'no'],
  ['B-PUR', 'out', 'Business Costs', 'Purchases', 'expense', 'Spending · Business Costs', 'no', 'yes', 'yes'],
  ['B-WAG', 'out', 'Business Costs', 'Salaries & Wages', 'expense', 'Spending · Business Costs', 'no', 'yes', 'yes'],
  ['B-OFF', 'out', 'Business Costs', 'Office & Admin', 'expense', 'Spending · Business Costs', 'no', 'yes', 'yes'],
  ['B-MKT', 'out', 'Business Costs', 'Marketing', 'expense', 'Spending · Business Costs', 'no', 'yes', 'yes'],
  ['B-GST', 'out', 'Taxes', 'GST Paid', 'expense', 'Spending · Taxes', 'no', 'yes', 'track'],
  ['B-TDS', 'out', 'Taxes', 'TDS Deposited', 'expense', 'Spending · Taxes', 'no', 'yes', 'track'],
  ['B-DRW', 'out', "Owner's Money", 'Drawings', 'equity', 'Financing · Drawings', 'no', 'no', 'no'],
];

const BUSINESS_ONLY = new Set(['B-SAL', 'B-FEE', 'B-CAP', 'B-PUR', 'B-WAG', 'B-OFF', 'B-MKT', 'B-GST', 'B-TDS', 'B-DRW']);

export const FIELDS: readonly Field[] = [...SHEET, ...ADDED].map(([code, kind, group, name, nature, cashFlow, income, spending, budget]) => ({
  code, kind, group, name, nature, cashFlow, income, spending, budget,
  ...(BUSINESS_ONLY.has(code) ? { business: true } : {}),
}));

export const FIELD_BY_CODE: ReadonlyMap<string, Field> = new Map(FIELDS.map(f => [f.code, f]));

/** "Insurance Payout – Split Pending" → "Insurance Payout": the name an entry shows; its status says the rest. */
export const fieldLabel = (f: Pick<Field, 'name'>): string => f.name.replace(/\s+[–-]\s+(Split|Allocation) Pending$/, '');

/** A field by its code; throws on a code that isn't in the chart (a bug, not data). */
export function field(code: string): Field {
  const f = FIELD_BY_CODE.get(code);
  if (!f) throw new Error(`No field ${code}`);
  return f;
}

// ── Assets, liabilities, clearing accounts, channels ───────────────────────

export interface AssetType {
  code: string;
  group: string;
  name: string;
  /** In the cash total (cash flow's "net change in cash"). */
  liquid: boolean;
  valuation: string;
  source: string;
  /** A value older than this many days shows as Stale. */
  staleDays: number;
}

// prettier-ignore
const ASSET_ROWS: readonly (readonly [string, string, string, boolean, string, string, number])[] = [
  ['A-001', 'Liquid Assets', 'Savings Bank Account', true, 'Ledger balance', 'Statement closing balance (must tie, I-2)', 35],
  ['A-002', 'Liquid Assets', 'Current Bank Account', true, 'Ledger balance', 'Statement closing balance', 35],
  ['A-003', 'Liquid Assets', 'Cash on Hand', true, 'Ledger balance', 'User count', 90],
  ['A-004', 'Liquid Assets', 'Digital Wallet', true, 'Ledger balance', 'Wallet statement', 35],
  ['A-005', 'Liquid Assets', 'Broker Ledger Balance', true, 'Ledger balance', 'Broker ledger statement', 35],
  ['A-006', 'Liquid Assets', 'Sweep FD', true, 'Principal + accrued interest', 'Bank statement', 35],
  ['A-007', 'Fixed Investment', 'Bank FD', false, 'Principal + accrued interest', 'FD advice; interest schedule', 90],
  ['A-008', 'Fixed Investment', 'Corporate FD', false, 'Principal + accrued interest', 'FD receipt', 90],
  ['A-009', 'Market Investments', 'Mutual Fund Holding', false, 'Value in the holding statement', 'CAS (CAMS and KFintech, or a depository), monthly', 35],
  ['A-010', 'Market Investments', 'Listed Shares', false, 'Value in the holding statement', 'Demat holding statement (CAS), monthly', 35],
  ['A-011', 'Market Investments', 'ETF Holding', false, 'Value in the holding statement', 'Demat holding statement (CAS), monthly', 35],
  ['A-012', 'Market Investments', 'Bond or Debenture', false, 'Value in the holding statement', 'Demat holding statement (CAS), monthly', 35],
  ['A-013', 'Market Investments', 'Sovereign Gold Bond', false, 'Value in the holding statement', 'Demat holding statement (CAS), monthly', 35],
  ['A-014', 'Market Investments', 'Other Listed Investment', false, 'Value in the holding statement', 'Demat holding statement (CAS), monthly', 35],
  ['A-015', 'Managed & Alternative Investments', 'PMS Account', false, 'Manager\'s reported value', 'Monthly PMS statement', 45],
  ['A-016', 'Managed & Alternative Investments', 'AIF Holding', false, 'Capital called, then reported NAV', 'Quarterly AIF statement', 120],
  ['A-017', 'Managed & Alternative Investments', 'Other Private Investment', false, 'Cost or last funding round', 'User estimate, dated', 365],
  ['A-018', 'Retirement & Long-Term Savings', 'Employee Provident Fund', false, 'Passbook balance', 'EPFO passbook', 365],
  ['A-019', 'Retirement & Long-Term Savings', 'Public Provident Fund', false, 'Passbook balance', 'Bank passbook', 365],
  ['A-020', 'Retirement & Long-Term Savings', 'National Pension Scheme', false, 'Units × NAV', 'CRA statement', 30],
  ['A-021', 'Retirement & Long-Term Savings', 'Other Retirement Savings', false, 'Statement value', 'Provider', 365],
  ['A-022', 'Retirement & Long-Term Savings', 'Savings-linked Insurance Policy', false, 'Surrender value', 'Insurer annual statement', 365],
  ['A-023', 'Precious Metals', 'Physical Gold', false, 'Weight × purity × rate', 'Benchmark rate, user weight', 30],
  ['A-024', 'Precious Metals', 'Physical Silver', false, 'Weight × rate', 'Benchmark rate', 30],
  ['A-025', 'Precious Metals', 'Digital Gold', false, 'Grams × provider rate', 'Provider', 7],
  ['A-026', 'Precious Metals', 'Digital Silver', false, 'Grams × provider rate', 'Provider', 7],
  ['A-027', 'Immovable Property', 'Residential Unit', false, 'User estimate or cost', 'User, dated', 365],
  ['A-028', 'Immovable Property', 'Building', false, 'User estimate or cost', 'User, dated', 365],
  ['A-029', 'Immovable Property', 'Land', false, 'User estimate or cost', 'User, dated', 365],
  ['A-030', 'Immovable Property', 'Property Under Construction', false, 'Amount paid to date', 'Builder receipts', 180],
  ['A-031', 'Immovable Property', 'Other Property', false, 'User estimate', 'User, dated', 365],
  ['A-032', 'Movable Property', 'Vehicle', false, 'Cost less depreciation', 'Annual estimate', 365],
  ['A-033', 'Movable Property', 'Jewellery', false, 'Weight × rate, or user estimate', 'User, dated', 365],
  ['A-034', 'Movable Property', 'Other Tracked Valuable', false, 'User estimate', 'User, dated', 365],
  ['A-035', 'Loans Receivable', 'Loan Given to Family', false, 'Ledger balance', 'Ledger; confirmation from borrower', 365],
  ['A-036', 'Loans Receivable', 'Loan Given to Others', false, 'Ledger balance', 'Ledger; agreement', 365],
  ['A-037', 'Other Receivables', 'Shared Expense Recoverable', false, 'Ledger balance', 'Split records', 90],
  ['A-038', 'Other Receivables', 'Reimbursement Receivable', false, 'Ledger balance', 'Claim records', 90],
  ['A-039', 'Other Receivables', 'Refundable Deposit', false, 'Ledger balance', 'Agreement', 365],
  ['A-040', 'Other Receivables', 'Tax Credit Receivable (TDS, advance tax)', false, 'Ledger balance', 'Form 26AS / AIS', 365],
  ['A-041', 'Other Tracked Assets', 'Business Ownership Interest', false, 'User estimate or book value', 'Company accounts, dated', 365],
  ['A-042', 'Other Tracked Assets', 'Other Asset', false, 'User estimate', 'User, dated', 365],
];

export const ASSET_TYPES: readonly AssetType[] = ASSET_ROWS.map(([code, group, name, liquid, valuation, source, staleDays]) => ({ code, group, name, liquid, valuation, source, staleDays }));

export interface LiabilityType {
  code: string;
  group: string;
  name: string;
  source: string;
  staleDays: number;
}

// prettier-ignore
const LIABILITY_ROWS: readonly (readonly [string, string, string, string, number])[] = [
  ['L-001', 'Secured Loans', 'Home Loan', 'Lender statement; schedule estimate between statements', 180],
  ['L-002', 'Secured Loans', 'Loan Against Property', 'Lender statement', 180],
  ['L-003', 'Secured Loans', 'Vehicle Loan', 'Lender statement', 180],
  ['L-004', 'Secured Loans', 'Gold Loan', 'Lender statement', 90],
  ['L-005', 'Secured Loans', 'Loan Against Investments', 'Lender statement', 35],
  ['L-006', 'Unsecured Loans', 'Personal Loan', 'Lender statement', 180],
  ['L-007', 'Unsecured Loans', 'Consumer Loan', 'Lender statement', 180],
  ['L-008', 'Unsecured Loans', 'Education Loan', 'Lender statement', 180],
  ['L-009', 'Unsecured Loans', 'Other Unsecured Loan', 'Lender statement', 180],
  ['L-010', 'Family & Personal Borrowings', 'Loan from Family', 'Ledger; written note', 365],
  ['L-011', 'Family & Personal Borrowings', 'Loan from Friend', 'Ledger; written note', 365],
  ['L-012', 'Family & Personal Borrowings', 'Loan from Own Company', 'Company books; loan agreement', 365],
  ['L-013', 'Family & Personal Borrowings', 'Other Private Borrowing', 'Ledger', 365],
  ['L-014', 'Cards & Credit Lines', 'Credit Card Payable', 'Card statement closing balance (must tie)', 35],
  ['L-015', 'Cards & Credit Lines', 'Card EMI Conversion', 'Card statement', 35],
  ['L-016', 'Cards & Credit Lines', 'Bank Overdraft', 'Bank statement', 35],
  ['L-017', 'Cards & Credit Lines', 'Line of Credit', 'Lender statement', 35],
  ['L-018', 'Cards & Credit Lines', 'Buy Now Pay Later Balance', 'Provider statement', 35],
  ['L-019', 'Other Payables', 'Shared Expense Payable', 'Split records', 90],
  ['L-020', 'Other Payables', 'Reimbursement Payable', 'Ledger', 90],
  ['L-021', 'Other Payables', 'Tax Payable', 'Computation; challans', 365],
  ['L-022', 'Other Payables', 'Other Confirmed Payable', 'Ledger', 365],
];

export const LIABILITY_TYPES: readonly LiabilityType[] = LIABILITY_ROWS.map(([code, group, name, source, staleDays]) => ({ code, group, name, source, staleDays }));

export interface ClearingAccount {
  code: string;
  /** Without "Clearing: ". */
  name: string;
  openedBy: string;
  clearedBy: string;
  evidence: string;
  expiry: string;
}

// prettier-ignore
const CLEARING_ROWS: readonly (readonly [string, string, string, string, string, string])[] = [
  ['CL-UIN', 'Unsorted Inflow', 'Any inflow with no purpose (IN-Needs Review)', 'Sorting the payee or entry', 'User answer', 'Stays open; banner shows its total'],
  ['CL-UOUT', 'Unsorted Outflow', 'Any outflow with no purpose', 'Sorting the payee or entry', 'User answer', 'Stays open; banner shows its total'],
  ['CL-FDM', 'FD Maturity', 'FD maturity credit before the split is known', 'Clear with Evidence', 'Provider advice; interest certificate', 'After 45 days: split from FD terms, labelled Estimated'],
  ['CL-BND', 'Bond Receipts', 'Bond maturity or sale credit', 'Clear with Evidence', 'Contract note; issuer advice', 'After 45 days: flag only; no estimate'],
  ['CL-LOAN', 'Loan Payments', 'EMI or extra payment before the lender\'s split', 'Clear with Evidence', 'Lender statement; interest certificate', 'After 45 days: split from schedule, labelled Estimated; reconcile yearly'],
  ['CL-INS', 'Insurance Payouts', 'Insurer credit with unknown nature', 'Clear with Evidence', 'Insurer letter', 'After 45 days: flag only'],
  ['CL-REV', 'Payment Reversals', 'A debit later reversed, or a reversal credit', 'The matching leg, by UTR/RRN', 'Bank reference', 'Unmatched after 7 days: show for review'],
  // The owner's, 3 Dec 2026: a card bill paid before the card's statement is in.
  ['CL-CARD', 'Card Bills', 'A card bill paid before the card statement is imported', 'Importing the card statement', 'Card statement', 'Stays open; banner shows its total'],
];

export const CLEARING_ACCOUNTS: readonly ClearingAccount[] = CLEARING_ROWS.map(([code, name, openedBy, clearedBy, evidence, expiry]) => ({ code, name, openedBy, clearedBy, evidence, expiry }));

export interface Channel {
  code: string;
  group: string;
  name: string;
  labels: string;
  reference: string;
}

// prettier-ignore
const CHANNEL_ROWS: readonly (readonly [string, string, string, string, string])[] = [
  ['BNK_UPI', 'Bank', 'UPI', 'UPI, UPI/DR, UPI/CR, UPI/MOB', 'UPI reference / RRN'],
  ['BNK_NEFT', 'Bank', 'NEFT', 'NEFT', 'UTR'],
  ['BNK_RTGS', 'Bank', 'RTGS', 'RTGS', 'UTR'],
  ['BNK_IMPS', 'Bank', 'IMPS', 'IMPS', 'Bank reference / RRN'],
  ['BNK_IFT', 'Bank', 'Internal bank transfer', 'IFT, INFT', 'Bank reference'],
  ['BNK_OT', 'Bank', 'Online transfer – rail unknown', 'Online transfer, fund transfer', 'Bank reference'],
  ['BNK_CHQ', 'Bank', 'Cheque', 'CHQ, CHEQUE, CLG', 'Cheque number and bank reference'],
  ['BNK_CARD', 'Bank', 'Debit card', 'DEBIT CARD, POS when confirmed', 'RRN / bank reference'],
  ['CRD', 'Card', 'Credit card', 'Card issuer purchase entry', 'Card transaction reference'],
  ['BNK_AUTO', 'Bank', 'Auto-debit – rail unknown', 'AUTO-DEBIT, SI, MANDATE', 'Mandate and bank reference'],
  ['BNK_NACH', 'Bank', 'NACH or ECS', 'NACH, ECS, ACH when supported', 'Mandate and bank reference'],
  ['BNK_ATM', 'Bank', 'ATM cash withdrawal', 'ATM, NFS cash withdrawal', 'ATM / bank reference'],
  ['BNK_BRANCH', 'Bank', 'Branch cash withdrawal', 'CASH WDL, cash withdrawal', 'Voucher / bank reference'],
  ['BNK_DEP', 'Bank', 'Cash deposit', 'CASH DEP, CDM', 'Deposit / bank reference'],
  ['BNK_INT', 'Bank', 'Bank interest credit', 'INT CR, MONTHLY INTEREST CREDIT', 'Bank reference if supplied'],
  ['WAL', 'Wallet', 'Wallet payment or top-up', 'Wallet statement entries', 'Wallet transaction ID'],
  ['BRK', 'Broker', 'Broker ledger or contract note', 'Contract note, ledger statement', 'Contract note number, trade ID'],
  ['CAS', 'Statement', 'Consolidated account statement (CAMS/KFintech)', 'CAS PDF lines', 'Folio and transaction number'],
  ['APP', 'App capture', 'Payment captured from phone notifications', 'UPI app or bank app alert', 'RRN from the alert'],
  ['CASH', 'Cash', 'Physical cash', 'Manual cash entry or receipt', 'Receipt or app-generated ID'],
  ['SYS', 'System', 'Non-cash adjustment', 'Valuation, opening balance, reclassification', 'Generated ID linked to evidence'],
  ['UNKNOWN', 'Needs Review', 'Unknown channel', 'Unclear or missing narration', 'Original reference if supplied'],
];

export const CHANNELS: readonly Channel[] = CHANNEL_ROWS.map(([code, group, name, labels, reference]) => ({ code, group, name, labels, reference }));
