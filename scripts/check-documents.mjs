#!/usr/bin/env node
/**
 * Documents other than bank statements (1.15.0), read from made-up copies
 * of their public layouts (no real statement is used or kept):
 *   - credit card statements: HDFC Bank, ICICI Bank, SBI Card and Axis
 *     Bank: the card's last four digits, the statement's days, the previous
 *     balance, the total and minimum due, and every row with money in
 *     (payments, refunds) told from spending; the rows add up to the total
 *     due; a statement with a credit balance; bank statements aren't cards
 *   - lenders' documents: a schedule's EMIs with principal and interest in
 *     either order (HDFC Bank, LIC Housing Finance), an account's interest
 *     charged and payments (SBI), what's still owed and when, the rate and
 *     EMI, and an interest certificate's year and totals
 *   - what a lender's document does: each row the lender's split of the EMI
 *     it matches (ten days, a rupee), what's owed as the loan's value, a
 *     certificate's year; the loan the EMIs pay, the one named for the
 *     lender, or a new one; evidence someone typed is left alone
 *   - Consolidated Account Statements: CAMS and KFintech's scheme blocks
 *     (closing units, NAV, cost, market value), NSDL's and CDSL's holding
 *     rows (quantity, price and value found by their product, whatever the
 *     columns' order), each holding's kind; what a CAS does: each kind's
 *     value on its day, with the other way of holding's list kept before
 *   - the AIS: Part B1's TDS and TCS by information code, summed over its
 *     rows by quarter (Part B2's SFT rows left out), the financial year;
 *     what it does: each kind's TDS less what the entries hold
 *   - the account takes what each document adds: Firestore refuses a list
 *     right inside a list, and until this check a funds' CAS kept each
 *     scheme's units so ("1 change didn't save", and gone at the next start)
 *
 * Usage (after `npm ci`):
 *   node scripts/check-documents.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { deleteApp, initializeApp } from 'firebase/app';
import { doc, getFirestore, writeBatch } from 'firebase/firestore';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-documents-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'read.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'cardStatement.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'lenderStatement.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'applyLender.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'changes.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'casStatement.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'applyCas.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'ledgerSettings.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'holdings.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'aisStatement.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'documents', 'applyAis.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'documents.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const D = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let checks = 0, failures = 0;
const eq = (label, got, want) => {
  checks++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.log(`  FAIL ${label}:\n    got      ${g}\n    expected ${w}`); }
};
const ok = (label, value) => eq(label, !!value, true);
// Whether the account can keep the books' settings, by Firestore's own library: a batch checks what it's given and sends nothing until it's committed.
const firebase = initializeApp({ projectId: 'demo-documents', apiKey: 'none' });
const kept = settings => {
  const db = getFirestore(firebase);
  try { writeBatch(db).set(doc(db, 'users/sample/settings/ledger'), D.asLedgerSettings(settings)); return 'kept'; } catch (e) { return e.message; }
};

// ── Card statements, made up in each issuer's public layout ────────────────
const HDFC = `HDFC Bank Credit Card Statement
Name : SAMPLE PERSON Statement Date : 12/11/2026
Card No : 4375 XXXX XXXX 1234
Payment Due Date Total Dues Minimum Amount Due
02/12/2026 9,150.50 460.00
Account Summary
Opening Balance Payment/ Credits Purchase/ Debits Finance Charges Total Dues
10,000.00 10,300.00 9,450.50 0.00 9,150.50
Domestic Transactions
Date Transaction Description Amount (in Rs.)
14/10/2026 SWIGGY BANGALORE 450.00
18/10/2026 AMAZON PAY INDIA 2,300.50
20/10/2026 PAYMENT RECEIVED - THANK YOU 10,000.00 Cr
25/10/2026 RELIANCE FRESH MUMBAI 1,200.00
02/11/2026 IRCTC E-TICKETING 5,500.00
05/11/2026 FLIPKART REFUND 300.00 Cr`;

const ICICI = `ICICI Bank Credit Card Statement
Credit Card Number 5241XXXXXXXX3456
Statement Date November 12, 2026
Payment Due Date December 2, 2026
Total Amount due Minimum Amount due
\` 6,240.00 \` 312.00
Previous Balance Purchases / Charges Cash Advances Payments / Credits
\` 4,000.00 \` 6,240.00 \` 0.00 \` 4,000.00
Date SerNo. Transaction Details Reward Points Intl.# amount Amount (in\`)
15/10/2026 11223344556 BIGBASKET BANGALORE IN 24 1,240.00
22/10/2026 11223344557 BBPS PAYMENT RECEIVED 0 4,000.00 CR
01/11/2026 11223344558 MAKEMYTRIP NEW DELHI IN 100 5,000.00`;

const SBI = `SBI Card
Statement Date 12 Nov 2026
Credit Card Number XXXX XXXX XXXX 7788
Payment Due Date 02 Dec 2026
Total Amount Due ( ) Minimum Amount Due ( )
3,705.00 200.00
Previous Balance Payments, Reversals & other Credits Purchases & Other Debits Fee, Taxes & Interest Charges Total Outstanding
2,500.00 2,500.00 3,350.00 355.00 3,705.00
TRANSACTIONS FOR SAMPLE PERSON
Date Transaction Details Amount ( )
16 Oct 26 PAYMENT RECEIVED 000000123456 2,500.00 C
19 Oct 26 SWIGGY BANGALORE IN 850.00 D
28 Oct 26 UBER INDIA 2,500.00 D
12 Nov 26 LATE PAYMENT FEE 300.00 D
12 Nov 26 IGST DB @ 18.00% 55.00 D`;

const AXIS = `Axis Bank Credit Card Statement
Card No: 4012 34XX XXXX 9012
Statement Period 15/10/2026 - 14/11/2026
Payment Due Date 04/12/2026
Total Payment Due 7,000.00 Dr
Minimum Payment Due 350.00 Dr
Previous Balance 5,000.00 Dr
DATE TRANSACTION DETAILS MERCHANT CATEGORY AMOUNT (Rs.)
16/10/2026 ZOMATO GURGAON FOOD 600.00 Dr
21/10/2026 NEFT PAYMENT RECEIVED 5,000.00 Cr
30/10/2026 DECATHLON SPORTS SHOPPING 6,400.00 Dr`;

const summary = s => s && [s.issuer, s.last4, s.from, s.to, s.dueDate, s.previous, s.totalDue, s.minimumDue, s.adds];
const rows = s => s?.rows.map(r => [r.date, r.amount, r.credit]);
{
  const h = D.readCardStatement(HDFC);
  eq('card: HDFC Bank\'s numbers', summary(h), ['HDFC Bank', '1234', '2026-10-14', '2026-11-12', '2026-12-02', 10000, 9150.5, 460, true]);
  eq('card: HDFC Bank\'s rows, payments and refunds as money in', rows(h), [
    ['2026-10-14', 450, false], ['2026-10-18', 2300.5, false], ['2026-10-20', 10000, true],
    ['2026-10-25', 1200, false], ['2026-11-02', 5500, false], ['2026-11-05', 300, true]]);
  eq('card: a row says what it was', h?.rows[1].description, 'AMAZON PAY INDIA');

  const i = D.readCardStatement(ICICI);
  eq('card: ICICI Bank\'s numbers (a month\'s name, the rupee sign as a backtick)', summary(i), ['ICICI Bank', '3456', '2026-10-15', '2026-11-12', '2026-12-02', 4000, 6240, 312, true]);
  eq('card: ICICI Bank\'s rows (CR for money in)', rows(i), [['2026-10-15', 1240, false], ['2026-10-22', 4000, true], ['2026-11-01', 5000, false]]);

  const s = D.readCardStatement(SBI);
  eq('card: SBI Card\'s numbers (C and D marks, a summary row with more columns than labels)', summary(s), ['SBI Card', '7788', '2026-10-16', '2026-11-12', '2026-12-02', 2500, 3705, 200, true]);
  eq('card: SBI Card\'s rows, fees and their tax as spending', rows(s), [
    ['2026-10-16', 2500, true], ['2026-10-19', 850, false], ['2026-10-28', 2500, false], ['2026-11-12', 300, false], ['2026-11-12', 55, false]]);

  const a = D.readCardStatement(AXIS);
  eq('card: Axis Bank\'s numbers (the period printed, Dr after what\'s owed)', summary(a), ['Axis Bank', '9012', '2026-10-15', '2026-11-14', '2026-12-04', 5000, 7000, 350, true]);
  eq('card: Axis Bank\'s rows', rows(a), [['2026-10-16', 600, false], ['2026-10-21', 5000, true], ['2026-10-30', 6400, false]]);
}
{
  // Money of yours on the card: a total due with Cr after it is below zero, and the rows still add up.
  const credit = D.readCardStatement(`HDFC Bank Credit Card
Card No : 4375 XXXX XXXX 1234 Statement Date : 12/11/2026
Payment Due Date : 02/12/2026
Total Dues : 250.00 Cr Minimum Amount Due : 0.00
Opening Balance : 0.00
14/10/2026 SWIGGY BANGALORE 1,000.00
20/10/2026 PAYMENT RECEIVED - THANK YOU 1,250.00 Cr`);
  eq('card: a credit balance', [credit?.previous, credit?.totalDue, credit?.adds], [0, -250, true]);
  // Rows that don't add up are flagged, not hidden.
  const off = D.readCardStatement(AXIS.replace('600.00 Dr', '650.00 Dr'));
  eq('card: rows that don\'t add up to the total due', off?.adds, false);
  // Without a previous balance, it's what the total due and the rows leave.
  const noPrev = D.readCardStatement(AXIS.replace('Previous Balance 5,000.00 Dr\n', ''));
  eq('card: no previous balance printed', [noPrev?.previous, noPrev?.previousKnown, noPrev?.adds], [5000, false, true]);
  // Another bank's card statement is read the same way, under that bank's name.
  const kotak = D.readCardStatement(AXIS.replace('Axis Bank Credit Card Statement', 'Kotak Mahindra Bank Credit Card Statement'));
  eq('card: another bank\'s card', [kotak?.issuer, kotak?.totalDue, kotak?.adds], ['Kotak Mahindra Bank', 7000, true]);
  // A bank statement isn't a card statement.
  eq('card: a bank statement is not one', D.readCardStatement(`HDFC Bank Statement of account\nAccount No : 50100012341234\nOpening Balance 1,000.00\n01/11/2026 UPI/SWIGGY 450.00 550.00`), null);
  // What each row books to, when its words say.
  eq('card: rows\' fields', [
    ['PAYMENT RECEIVED - THANK YOU', true], ['BBPS PAYMENT RECEIVED', true], ['FLIPKART REFUND', true], ['CASHBACK CREDIT', true],
    ['REVERSAL OF LATE PAYMENT FEE', true], ['LATE PAYMENT FEE', false], ['IGST DB @ 18.00%', false], ['FINANCE CHARGES', false],
    ['SWIGGY BANGALORE', false], ['SOMETHING ELSE', true],
  ].map(([description, credit]) => D.cardRowField({ description, credit }) ?? null),
    ['TR-010', 'TR-010', 'IN-045', 'IN-045', 'IN-047', 'OUT-049', 'OUT-049', 'OUT-084', null, null]);
  eq('card: masked numbers', ['4375 XXXX XXXX 1234', '5241********3456', 'XXXXXXXXXXXX7788', '4012-34XX-XXXX-9012', 'no number here'].map(D.maskedLast4), ['1234', '3456', '7788', '9012', null]);
}

// ── Lenders' documents, made up in public layouts ─────────────────────────
{
  const HDFC_LOAN = `HDFC Bank Ltd
Loan Account Statement
Loan Account No : 6123XXXX4455
Loan Amount : 30,00,000.00
Rate of Interest : 8.50% EMI Amount : 26,035.00
Date Particulars Instalment Principal Interest Principal Outstanding
05/04/2026 EMI 26,035.00 5,035.42 20,999.58 29,58,535.60
05/05/2026 EMI 26,035.00 5,071.09 20,963.91 29,53,464.51
05/06/2026 EMI 26,035.00 5,107.01 20,927.99 29,48,357.50
Principal Outstanding as on 05/06/2026 : 29,48,357.50`;
  const h = D.readLenderDocument(HDFC_LOAN);
  eq('loan: HDFC Bank\'s schedule', h && [h.kind, h.lender, h.last4, h.rate, h.emi, h.outstanding, h.outstandingOn], ['statement', 'HDFC Bank', '4455', 8.5, 26035, 2948357.5, '2026-06-05']);
  eq('loan: each EMI\'s principal and interest', h?.rows.map(r => [r.date, r.emi, r.principal, r.interest, r.balance]), [
    ['2026-04-05', 26035, 5035.42, 20999.58, 2958535.6], ['2026-05-05', 26035, 5071.09, 20963.91, 2953464.51], ['2026-06-05', 26035, 5107.01, 20927.99, 2948357.5]]);

  const SBI_LOAN = `State Bank of India
Home Loan Account Statement
Loan Account Number : 00000039876543210
Rate of Interest 8.40 % p.a.
Date Description Debit Credit Balance
01/04/2026 Opening Balance 25,00,000.00 Dr
30/04/2026 INTEREST DEBIT 17,500.00 25,17,500.00 Dr
05/05/2026 BY TRANSFER EMI 25,000.00 24,92,500.00 Dr
31/05/2026 INTEREST DEBIT 17,447.50 25,09,947.50 Dr
05/06/2026 BY TRANSFER EMI 25,000.00 24,84,947.50 Dr`;
  const s = D.readLenderDocument(SBI_LOAN);
  eq('loan: SBI\'s account (interest charged, then the EMI pays it first)', s && [s.lender, s.last4, s.rate, s.outstanding, s.outstandingOn, s.rows.map(r => [r.date, r.emi, r.principal, r.interest])],
    ['State Bank of India', '3210', 8.4, 2484947.5, '2026-06-05', [['2026-05-05', 25000, 7500, 17500], ['2026-06-05', 25000, 7552.5, 17447.5]]]);

  const LIC = `LIC HOUSING FINANCE LIMITED
STATEMENT OF ACCOUNT
Loan No : 410600012345
Due Date Instalment Interest Principal Balance
10/04/2026 18,000.00 12,500.00 5,500.00 19,94,500.00
10/05/2026 18,000.00 12,465.63 5,534.37 19,88,965.63`;
  const l = D.readLenderDocument(LIC);
  eq('loan: LIC Housing Finance\'s schedule, interest before principal', l && [l.lender, l.last4, l.outstanding, l.rows.map(r => [r.principal, r.interest])],
    ['LIC Housing Finance', '2345', 1988965.63, [[5500, 12500], [5534.37, 12465.63]]]);

  const CERT = `HDFC Bank Ltd
PROVISIONAL INTEREST CERTIFICATE
Loan Account No: 6123XXXX4455
Financial Year 2025-26
This is to certify that the borrower has paid the following amounts during the period 01/04/2025 to 31/03/2026
Principal Amount Repaid : Rs. 61,234.00
Interest Amount Paid : Rs. 2,51,186.00
Total Amount Paid : Rs. 3,12,420.00
Principal Outstanding as on 31/03/2026 : Rs. 29,38,766.00`;
  const c = D.readLenderDocument(CERT);
  eq('loan: an interest certificate\'s year and totals', c && [c.kind, c.year, c.principal, c.interest, c.outstanding, c.outstandingOn, c.rows.length],
    ['certificate', '2025-26', 61234, 251186, 2938766, '2026-03-31', 0]);
  eq('loan: a card statement isn\'t a lender\'s', D.readLenderDocument(AXIS), null);
  eq('loan: its kind from the lender\'s words', [h.loanType, s.loanType, l.loanType], [null, 'homeLoan', 'homeLoan']);
  const SAVINGS_WITH_EMI = `Sample Bank
Savings Account Statement
Account No : XXXXXXXX1234
Loan A/c No 998877 EMI debited; Interest credited quarterly
Date Narration Withdrawal Deposit Balance
05/05/2026 NACH LOAN A/C NO 998877 EMI 26,035.00 1,20,000.00
30/06/2026 SB INTEREST 1,050.00 1,21,050.00`;
  eq('loan: a lender\'s own paper, not a savings statement with an EMI in it', [HDFC_LOAN, SBI_LOAN, LIC, CERT, SAVINGS_WITH_EMI].map(D.isLenderPaper), [true, true, true, true, false]);

  // What a lender's document does to a wallet.
  const rule = { id: 'r-hdfc', match: 'hdfc', kind: 'loan', out: 'OUT-071', account: 'liability:homeLoan:hdfc', accountLabel: 'HDFC home loan' };
  const emi = (id, date, amount = 26035) => ({ id, amount, type: 'EXPENSE', category: 'Loan & EMI', date, merchant: 'NACH/DR/HDFC BANK LTD/EMI', account: 'acct' });
  const entries = [emi('a', '2026-04-05'), emi('b', '2026-05-07'), emi('c', '2026-06-21'), emi('d', '2026-05-05', 26036.5)];
  const booked = new Map([
    ['a', { field: 'OUT-071', status: 'pending', posts: true, rule }],
    ['b', { field: 'OUT-071', status: 'estimated', posts: true, rule, cleared: 'sched-b' }],
    ['c', { field: 'OUT-071', status: 'pending', posts: true, rule }],
    ['d', { field: 'OUT-071', status: 'reconciled', posts: true, rule, cleared: 'c-typed' }],
  ]);
  const plan = D.planLenderDocument(h, { entries, booked, loans: [{ key: 'liability:homeLoan:hdfc', label: 'HDFC home loan' }] });
  eq('lender: the loan the EMIs pay', plan?.loan, { key: 'liability:homeLoan:hdfc', label: 'HDFC home loan', known: true });
  eq('lender: each matched EMI split by the lender (an estimate replaced, typed evidence left alone)', plan?.clearings.map(c => [c.entries[0], c.by, c.date, c.parts.map(p => [p.key, p.amount])]), [
    ['a', 'evidence', '2026-04-05', [['liability:homeLoan:hdfc', 5035.42], ['expense:OUT-080', 20999.58]]],
    ['b', 'evidence', '2026-05-07', [['liability:homeLoan:hdfc', 5071.09], ['expense:OUT-080', 20963.91]]],
  ]);
  eq('lender: a row with no EMI near it, and what\'s owed as the loan\'s value', [plan?.rows, plan?.unmatched.map(r => r.date), plan?.owed && [plan.owed.account, plan.owed.value, plan.owed.date, plan.owed.basis], plan?.year],
    [3, ['2026-06-05'], ['liability:homeLoan:hdfc', 2948357.5, '2026-06-05', 'statement'], null]);
  const again = D.planLenderDocument(h, { entries, booked, loans: [] });
  eq('lender: what was owed after its first row too, so the loan counts from then', plan?.earlier && [plan.earlier.value, plan.earlier.date, plan.earlier.basis], [2958535.6, '2026-04-05', 'statement']);
  eq('lender: the same document gives the same ids (read again, it replaces)', [again.clearings.map(c => c.id), again.owed.id], [plan.clearings.map(c => c.id), plan.owed.id]);
  eq('lender: ids are letters and digits', plan.clearings.every(c => /^lnd-[a-z0-9]+$/.test(c.id)), true);

  const sbi = D.planLenderDocument(s, { entries: [], booked: new Map(), loans: [] });
  eq('lender: no EMIs and no loan of its name: a new loan, named for the lender', [sbi.loan, sbi.clearings.length, sbi.owed.value],
    [{ key: 'liability:homeLoan:state-bank-of-india-3210', label: 'State Bank of India ·3210', known: false }, 0, 2484947.5]);
  const cert = D.planLenderDocument(c, { entries: [], booked: new Map(), loans: [{ key: 'liability:homeLoan:hdfc', label: 'HDFC home loan' }, { key: 'liability:card:x' }] });
  eq('lender: a certificate: the loan named for the lender, its year and what\'s owed', [cert.loan.key, cert.year && [cert.year.account, cert.year.year, cert.year.interest, cert.year.principal], cert.owed.date],
    ['liability:homeLoan:hdfc', ['liability:homeLoan:hdfc', '2025-26', 251186, 61234], '2026-03-31']);
  // EMIs known only by their payee: the lender's paper says it's a home loan.
  const sbiRule = { id: 'r-sbi', match: 'sbi home', kind: 'loan' };
  const sbiEmi = { id: 's1', amount: 25000, type: 'EXPENSE', category: 'Loan & EMI', date: '2026-05-05', merchant: 'SBI HOME LOAN EMI', account: 'acct' };
  const moved = D.planLenderDocument(s, { entries: [sbiEmi], booked: new Map([['s1', { field: 'OUT-071', status: 'pending', posts: true, rule: sbiRule }]]), loans: [] });
  eq('lender: a loan known by its payee becomes the kind the lender says', [moved.loan, moved.move, moved.clearings[0].parts.map(p => [p.key, p.amount])], [
    { key: 'liability:homeLoan:state-bank-of-india-3210', label: 'State Bank of India ·3210', known: false },
    { from: 'liability:otherLoan:sbi-home', to: 'liability:homeLoan:state-bank-of-india-3210', label: 'State Bank of India ·3210', rule: { id: 'r-sbi', match: 'sbi home' } },
    [['liability:homeLoan:state-bank-of-india-3210', 7500], ['expense:OUT-080', 17500]],
  ]);
  const settings = {
    clearings: [{ id: 'typed', entries: ['old'], by: 'evidence', date: '2026-04-05', parts: [{ key: 'liability:otherLoan:sbi-home', amount: 7000 }, { key: 'expense:OUT-082', amount: 18000 }] },
      { id: 'other', entries: ['x'], by: 'evidence', date: '2026-04-05', parts: [{ key: 'liability:otherLoan:bajaj', amount: 100 }, { key: 'expense:OUT-082', amount: 50 }] }],
    counts: [], valuations: [{ id: 'v', account: 'liability:otherLoan:sbi-home', value: 2500000, date: '2026-04-01', basis: 'estimate' }],
    budget: { lines: {}, fields: {} }, months: [], loans: [], deposits: [], loanYears: [],
  };
  const after = D.withDocument(settings, D.lenderChanges(moved));
  eq('lender: the account keeps what it adds', kept(after), 'kept');
  eq('lender: what was kept for it moves with it, interest as a home loan\'s; another loan\'s stays', [
    after.clearings.find(c => c.id === 'typed').parts.map(p => [p.key, p.amount]), after.clearings.find(c => c.id === 'other').parts.map(p => p.key),
    after.valuations.map(v => [v.account, v.value]), after.clearings.length,
  ], [
    [['liability:homeLoan:state-bank-of-india-3210', 7000], ['expense:OUT-080', 18000]], ['liability:otherLoan:bajaj', 'expense:OUT-082'],
    [['liability:homeLoan:state-bank-of-india-3210', 2500000], ['liability:homeLoan:state-bank-of-india-3210', 2492500], ['liability:homeLoan:state-bank-of-india-3210', 2484947.5]], 3,
  ]);
  const twice = D.withDocument(after, D.lenderChanges(moved));
  eq('lender: applied twice, nothing doubles', [twice.clearings.length, twice.valuations.length], [3, 3]);
  // A certificate: the year's EMIs to the lender say which loan it is (here known only by its payee).
  const certRule = { id: 'r-hdfc2', match: 'hdfc bank ltd', kind: 'loan' };
  const yearEmis = [['y1', '2025-06-05'], ['y2', '2025-07-05'], ['y3', '2026-05-05']].map(([id, date]) => ({ id, amount: 26035, type: 'EXPENSE', category: 'Loan & EMI', date, merchant: 'NACH/DR/HDFC BANK LTD/HOME LOAN EMI', account: 'acct' }));
  const certHome = D.readLenderDocument(CERT.replace('PROVISIONAL INTEREST CERTIFICATE', 'HOME LOAN INTEREST CERTIFICATE'));
  const byYear = D.planLenderDocument(certHome, { entries: yearEmis, booked: new Map(yearEmis.map(t => [t.id, { field: 'OUT-071', status: 'pending', posts: true, rule: certRule }])), loans: [] });
  eq('lender: a certificate finds its loan by the year\'s EMIs to the lender, and gives it its kind', [byYear.loan.key, byYear.move && [byYear.move.from, byYear.move.rule.id], byYear.clearings.length, byYear.year.account],
    ['liability:homeLoan:hdfc-bank-4455', ['liability:otherLoan:hdfc-bank-ltd', 'r-hdfc2'], 0, 'liability:homeLoan:hdfc-bank-4455']);
  eq('lender: two loans with the lender\'s name: a new one rather than a guess', D.planLenderDocument(c, { entries: [], booked: new Map(), loans: [{ key: 'liability:homeLoan:hdfc' }, { key: 'liability:vehicleLoan:hdfc' }] }).loan.known, false);
}

// ── Consolidated Account Statements, made up in public layouts ────────────
{
  const CAMS = `Consolidated Account Statement
01-Apr-2026 To 30-Nov-2026
PORTFOLIO SUMMARY
Mutual Fund Cost Value Market Value
Sample Mutual Fund 1,80,000.00 2,22,653.10
Other Sample Mutual Fund 50,000.00 56,412.34
Total 2,30,000.00 2,79,065.44
Sample Mutual Fund
Folio No: 1234567 / 89 PAN: XXXXX0000X KYC: OK PAN: OK
SAMPLE INVESTOR
SMP1-Sample Flexi Cap Fund - Regular Plan - Growth (Non-Demat) - ISIN: INF000K01AA1(Advisor: ARN-000000) Registrar : CAMS
Opening Unit Balance: 0.000
Date Transaction Amount Units NAV Unit
05-Apr-2026 SIP Purchase - Instalment 5,000.00 3.456 1,446.7600 3.456
05-Apr-2026 *** Stamp Duty *** 0.25
Closing Unit Balance: 120.345 NAV on 28-Nov-2026: INR 1,850.1234 Total Cost Value: 1,80,000.00 Market Value on 28-Nov-2026: INR 2,22,653.10
Other Sample Mutual Fund
Folio No: 7654321 PAN: XXXXX0000X KYC: OK PAN: OK
OSM2-Other Sample Liquid Fund - Direct Growth (Non-Demat) - ISIN:
INF000K02BB2 Registrar : KFINTECH
Opening Unit Balance: 10.000
Closing Unit Balance: 20.000
NAV on 28-Nov-2026: INR 2,820.6170
Total Cost Value: 50,000.00
Market Value on 28-Nov-2026: INR 56,412.34
Third Sample Fund
Folio No: 1111111
TSF3-Third Sample Fund - Growth (Non-Demat) - ISIN: INF000K03CC3 Registrar : CAMS
Closing Unit Balance: 0.000 NAV on 28-Nov-2026: INR 10.0000 Total Cost Value: 0.00 Market Value on 28-Nov-2026: INR 0.00`;
  const cams = D.readCas(CAMS);
  eq('cas: CAMS and KFintech\'s schemes, a scheme with nothing left out', cams && [cams.source, cams.asOf, cams.items.map(i => [i.isin, i.name, i.kind, i.held, i.units, i.price, i.value, i.cost])], ['CAMS and KFintech', '2026-11-28', [
    ['INF000K01AA1', 'Sample Flexi Cap Fund - Regular Plan - Growth', 'mutualFund', 'soa', 120.345, 1850.1234, 222653.1, 180000],
    ['INF000K02BB2', 'Other Sample Liquid Fund - Direct Growth', 'mutualFund', 'soa', 20, 2820.617, 56412.34, 50000],
  ]]);

  eq('cas: each scheme\'s units after its transactions, from the period\'s opening', cams.items.map(i => i.history),
    [[{ on: '2026-04-01', units: 0 }, { on: '2026-04-05', units: 3.456 }], [{ on: '2026-04-01', units: 10 }]]);

  const NSDL = `NSDL Consolidated Account Statement
Statement for the period from 01-Nov-2026 to 30-Nov-2026
Summary of value of holdings as on 30-Nov-2026
NSDL Demat Account
SAMPLE BROKING LIMITED DP ID: IN300000 Client ID: 10000000
Equities (E)
ISIN Stock Symbol Company Name Face Value No. of Shares Market Price in Rs Value in Rs
INE000A01011 SAMPLECO SAMPLE INDUSTRIES LIMITED 10.00 50 2,950.10 1,47,505.00
INE000B01022 OTHERCO OTHER SAMPLE LTD 1.00 120 412.35 49,482.00
Mutual Funds (M)
INF000K01ZZ9 SAMPLE NIFTY 50 ETF 15.000 245.6000 3,684.00
Corporate Bonds (C)
INE000C07033 SAMPLE FINANCE 9.25% NCD 2028 2 1,02,450.00 2,04,900.00
Government Securities (G)
IN0020200000 SGB 2020-21 SERIES I 2.50% 10 6,200.00 62,000.00
Transactions
INE000A01011 SAMPLE INDUSTRIES LIMITED Opening 50 Closing 50
Mutual Fund Folios (F)
ISIN UCC ISIN Description Folio No. No. of Units Average Cost Per Units Total Cost Current NAV per unit Current Value Unrealised Profit/(Loss) Annualised Return (%)
INF000K01AA1 MFSMP1 SAMPLE FLEXI CAP FUND - REGULAR PLAN - GROWTH 1234567/89 120.345 1,495.68 1,80,000.00 1,850.1234 2,22,653.10 42,653.10 12.34`;
  const nsdl = D.readCas(NSDL);
  eq('cas: NSDL\'s demat holdings and folios, each by its product', nsdl && [nsdl.source, nsdl.asOf, nsdl.items.map(i => [i.isin, i.name, i.kind, i.held, i.units, i.price, i.value])], ['NSDL', '2026-11-30', [
    ['INE000A01011', 'SAMPLECO SAMPLE INDUSTRIES LIMITED', 'shares', 'demat', 50, 2950.1, 147505],
    ['INE000B01022', 'OTHERCO OTHER SAMPLE LTD', 'shares', 'demat', 120, 412.35, 49482],
    ['INF000K01ZZ9', 'SAMPLE NIFTY 50 ETF', 'shares', 'demat', 15, 245.6, 3684],
    ['INE000C07033', 'SAMPLE FINANCE 9.25% NCD', 'bond', 'demat', 2, 102450, 204900],
    ['IN0020200000', 'SGB 2020-21 SERIES I 2.50%', 'sgb', 'demat', 10, 6200, 62000],
    ['INF000K01AA1', 'SAMPLE FLEXI CAP FUND - REGULAR PLAN - GROWTH', 'mutualFund', 'soa', 120.345, 1850.1234, 222653.1],
  ]]);

  const CDSL = `CDSL
Consolidated Account Statement
CAS for the period 01-11-2026 to 30-11-2026
CDSL Demat Account SAMPLE SECURITIES LIMITED DP Id: 12000000 Client Id: 00000000
HOLDING STATEMENT AS ON 30-11-2026
ISIN Security Current Bal Free Bal Lock-in Bal Market Price / Face Value Value
INE000A01011 SAMPLE INDUSTRIES LTD#EQUITY SHARES 50.000 50.000 0.000 2,950.10 1,47,505.00`;
  const cdsl = D.readCas(CDSL);
  eq('cas: CDSL\'s holding statement', cdsl && [cdsl.source, cdsl.asOf, cdsl.items.map(i => [i.name, i.kind, i.units, i.value])], ['CDSL', '2026-11-30', [['SAMPLE INDUSTRIES LTD', 'shares', 50, 147505]]]);
  const SAVINGS = `Sample Bank
Savings Account Statement
Date Narration Withdrawal Deposit Balance
05/05/2026 NACH SAMPLE AMC SIP 5,000.00 1,20,000.00`;
  eq('cas: not a CAS: a bank\'s or a card\'s', [D.readCas(SAVINGS), D.readCas(AXIS)], [null, null]);
  eq('cas: a value is two earlier numbers\' product (quantity first)', [D.unitsPriceValue([10, 50, 2950.1, 147505]), D.unitsPriceValue([1, 2, 3])], [{ units: 50, price: 2950.1, value: 147505 }, null]);

  // What a CAS does: each kind's value on its day, with the other way of holding's list kept before.
  const p1 = D.planCas(nsdl, []);
  eq('cas: a value for each kind, of its holdings together', p1.valuations.map(v => [v.account, v.value, v.date, v.basis, v.group]), [
    ['asset:holding:mutualFund', 222653.1, '2026-11-30', 'statement', true], ['asset:holding:shares', 200671, '2026-11-30', 'statement', true],
    ['asset:holding:bond', 204900, '2026-11-30', 'statement', true], ['asset:holding:sgb', 62000, '2026-11-30', 'statement', true],
  ]);
  eq('cas: the lists kept, by kind and way of holding', p1.holdings.map(h => [h.kind, h.held, h.items.length]), [['mutualFund', 'soa', 1], ['shares', 'demat', 3], ['bond', 'demat', 1], ['sgb', 'demat', 1]]);
  const demat = { kind: 'mutualFund', held: 'demat', asOf: '2026-10-31', source: 'NSDL', items: [{ name: 'A demat fund', units: 10, price: 100, value: 1000 }] };
  const p2 = D.planCas(cams, [...p1.holdings, demat]);
  eq('cas: a funds\' CAS adds the demat funds kept before (not a newer folio list)', [p2.valuations.map(v => [v.account, v.value]), p2.kinds], [
    [['asset:holding:mutualFund', 280065.44]], [{ kind: 'mutualFund', count: 2, value: 279065.44, cost: 230000 }]]);
  const settings = { clearings: [], counts: [], valuations: [], budget: { lines: {}, fields: {} }, months: [], loans: [], deposits: [], loanYears: [], holdings: [] };
  const s1 = D.withDocument(D.withDocument(settings, D.casChanges(p1)), D.casChanges(p2));
  eq('cas: the account keeps what each one adds', [p1, p2, D.planCas(cdsl, [])].map(p => kept(D.withDocument(settings, D.casChanges(p)))), ['kept', 'kept', 'kept']);
  eq('cas: …each scheme\'s units with it, read back as they were', D.asLedgerSettings(D.withDocument(settings, D.casChanges(p2))).holdings[0].items.map(i => i.history), cams.items.map(i => i.history));
  // 1.15.0 and 1.15.1 kept the units as [day, units] pairs, and the device's own copy can still have them.
  const pairs = { ...settings, holdings: p2.holdings.map(h => ({ ...h, items: h.items.map(i => ({ ...i, history: [['2026-04-01', 0], ['x', 1], ['2026-04-05', 3.456]] })) })) };
  const units = [{ on: '2026-04-01', units: 0 }, { on: '2026-04-05', units: 3.456 }];
  eq('cas: …and the pairs the device had kept, once read back', [kept(pairs), D.asLedgerSettings(pairs).holdings[0].items.map(i => i.history)], ['kept', [units, units]]);
  const odd = { ...p2.holdings[0], items: [{ ...p2.holdings[0].items[0], history: [null, 3, {}, { on: '2026-04-05' }, { on: '5 April', units: 1 }, { on: '2026-04-05', units: -1 }] }] };
  eq('cas: units that make no sense are left out, and the scheme stays', D.asHoldings([odd])[0].items.map(i => [i.isin, i.history]), [['INF000K01AA1', undefined]]);
  eq('cas: the newer folio list stays; values by day', [s1.holdings.find(h => h.kind === 'mutualFund' && h.held === 'soa').asOf, s1.valuations.length], ['2026-11-30', 5]);
  eq('cas: read back', D.asHoldings([...s1.holdings, { kind: 'cash', held: 'soa', asOf: '2026-11-30', items: [] }, { ...demat, items: [{ name: '', units: 1, price: 1, value: 1 }] }]).map(h => [h.kind, h.held, h.items.length]),
    [['mutualFund', 'soa', 1], ['shares', 'demat', 3], ['bond', 'demat', 1], ['sgb', 'demat', 1], ['mutualFund', 'demat', 0]]);
}

// ── The AIS, made up in its public layout ─────────────────────────────────
{
  const AIS = `Annual Information Statement (AIS)
Financial Year 2025-26 Assessment Year 2026-27
PAN XXXXX0000X
Annual Information Statement (Part B)
Part B1-Information relating to tax deducted or collected at source
SR. NO. INFORMATION CODE INFORMATION DESCRIPTION INFORMATION SOURCE COUNT AMOUNT
1 TDS-192 Salary received (Section 192) SAMPLE EMPLOYER PRIVATE LIMITED (MUMS00000A) 4 14,40,000
SR. NO. QUARTER DATE OF PAYMENT/CREDIT AMOUNT PAID/CREDITED TDS DEDUCTED TDS DEPOSITED STATUS
1 Q1(Apr-Jun) 30/06/2025 3,60,000 60,000 60,000 Active
2 Q2(Jul-Sep) 30/09/2025 3,60,000 60,000 60,000 Active
3 Q3(Oct-Dec) 31/12/2025 3,60,000 60,000 60,000 Active
4 Q4(Jan-Mar) 31/03/2026 3,60,000 60,000 60,000 Active
2 TDS-194A Interest other than "Interest on Securities" received SAMPLE BANK LIMITED (MUMS00000B) 2 15,000
(Section 194A)
1 Q2(Jul-Sep) 30/09/2025 7,500 750 750 Active
2 Q4(Jan-Mar) 31/03/2026 7,500 750 750 Active
3 TCS-206C(1G) Remittance under LRS SAMPLE BANK LIMITED (MUMS00000B) 1 7,00,000
1 Q3(Oct-Dec) 15/11/2025 7,00,000 1,000 1,000 Active
Part B2-Information relating to specified financial transaction (SFT)
1 SFT-016 Interest income SAMPLE BANK LIMITED 1 12,345
1 Q4(Jan-Mar) 31/03/2026 12,345 0 0 Active`;
  const ais = D.readAis(AIS);
  eq('ais: Part B1\'s TDS and TCS by code, over its rows; Part B2 left out', ais && [ais.year, ais.items.map(i => [i.code, i.kind, i.paid, i.tds])], ['2025-26', [
    ['TDS-192', 'salary', 1440000, 240000], ['TDS-194A', 'interest', 15000, 1500], ['TCS-206C(1G)', 'other', 700000, 1000],
  ]]);
  eq('ais: the year from the assessment year when that\'s all it prints', D.readAis(AIS.replace('Financial Year 2025-26 ', ''))?.year, '2025-26');
  eq('ais: not an AIS', [D.readAis('Consolidated Account Statement INF000K01AA1 Folio No: 1'), D.readAis(AXIS)], [null, null]);
  const held = [
    { event: 'e1', date: '2025-05-01', account: { key: 'income:IN-001' }, dr: 0, cr: 12000000 },
    { event: 'e1', date: '2025-05-01', account: { key: 'liquid:bank' }, dr: 10000000, cr: 0 },
    { event: 'e1', date: '2025-05-01', account: { key: 'asset:tax-credit' }, dr: 2000000, cr: 0 },
    { event: 'tds:2025-26:salary', date: '2026-03-31', account: { key: 'asset:tax-credit' }, dr: 5000000, cr: 0 },
    { event: 'tds:2025-26:salary', date: '2026-03-31', account: { key: 'income:IN-001' }, dr: 0, cr: 5000000 },
  ];
  const plan = D.planAis(ais, held);
  eq('ais: each kind\'s TDS less what the entries hold (not an earlier AIS)', [plan.lines.map(l => [l.kind, l.tds, l.paid, l.held, l.added]), plan.other, plan.tds.map(t => [t.kind, t.tds, t.source])], [
    [['salary', 240000, 1440000, 20000, 220000], ['interest', 1500, 15000, 0, 1500]], 1000,
    [['salary', 240000, 'ais'], ['interest', 1500, 'ais'], ['other', 1000, 'ais']],
  ]);
  const settings = { clearings: [], counts: [], valuations: [], budget: { lines: {}, fields: {} }, months: [], loans: [], deposits: [], loanYears: [], holdings: [],
    tds: [{ id: 'old', year: '2025-26', kind: 'dividend', tds: 10, source: 'ais' }, { id: 'mine', year: '2025-26', kind: 'salary', tds: 200000, source: 'typed' }, { id: 'last', year: '2024-25', kind: 'salary', tds: 1, source: 'ais' }] };
  const after = D.withDocument(settings, D.aisChanges(plan));
  eq('ais: the account keeps what it adds', kept(after), 'kept');
  eq('ais: read again, it replaces the year\'s; what you typed and other years stay', after.tds.map(t => [t.year, t.kind, t.source]).sort(), [
    ['2024-25', 'salary', 'ais'], ['2025-26', 'interest', 'ais'], ['2025-26', 'other', 'ais'], ['2025-26', 'salary', 'ais'], ['2025-26', 'salary', 'typed']]);
}

await deleteApp(firebase);
console.log(`${checks - failures} of ${checks} document checks passed`);
if (failures) { console.log(`${failures} failed`); process.exit(1); }
