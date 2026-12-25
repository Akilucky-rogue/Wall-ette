#!/usr/bin/env node
/**
 * The wallet on the ledger (services/ledger/wallet.ts, legacy.ts,
 * ownFields.ts, counting.ts), 1.15.0.
 *
 * Checks, on made-up wallets, that:
 *   - names from before 1.15 read as the framework's fields, the narration
 *     deciding where one name covered several (water or gas under Utilities,
 *     a fund or shares under Investment, an insurer's kind), and that the
 *     name saved for older versions counts each field the same way
 *   - payee rules from 1.14 book as the owner decided: family is Family
 *     Support, a lender's money is a loan, own accounts are transfers, "Not
 *     counted" passes through; 1.15 rules and fields chosen for an entry win
 *   - unsorted money waits in Clearing (To review), neither income nor
 *     spending; a shop the importer couldn't name is Shopping, or what its
 *     name sells; a refund reduces spending and is never income
 *   - transfers between your accounts book once, from the debit; a reversal
 *     and its payment net to zero; a withdrawal is spent until Cash is counted
 *   - Splitz: your share is spending, the rest is owed to you; settling up
 *     moves it back; your shares of what friends paid are spending
 *   - TDS on income counts gross; your own fields book like their group's
 *   - opening balances go against Equity: Opening Balances
 *   - Review: what's still to sort and the month's share sorted, what waits
 *     for evidence and its question, the one-time questions for 1.14's
 *     "Loan or card" payees and insurers, each payee's accounts and
 *     channels; the evidence forms' parts always add up, an insurer's
 *     payout returns the policy's value first; each rule's label and what
 *     changing or adding one would move; an undone reversal stays apart
 *   - budgets: 1.14's budgets by category carried into groups; a month
 *     against the plan (over first, fixed items Paid or Due, the pace
 *     during a month, what isn't budgeted, all of it Cash Flow's spending);
 *     when each group neared and passed its limit; suggestions from the
 *     median of past months; a month closed when the statements reach its
 *     end, reopened, revised (what's left is check-left-to-spend's)
 *   - values set for what's owned and owed: the first is an opening balance,
 *     later ones a change in value or a lender's correction; net worth shows
 *     them with their basis, the bridge counts them, cash flow leaves them out
 *   - on 300 random wallets: nothing fails to book, every account's ledger
 *     balance is its opening plus its entries, the bridge holds, and
 *     `counted` adds up to the ledger's income and spending
 *
 * Usage (after `npm ci`):
 *   node scripts/check-ledger-wallet.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-ledger-wallet-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'index.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'wallet.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'legacy.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'ownFields.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'counting.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'pick.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'clearings.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'channels.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'reviewQueue.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'evidence.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'rules.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'entryView.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'ledgerSettings.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'budget.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'reports.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'statements.ts'))};`,
  `export { leftInMonth } from ${JSON.stringify(join(root, 'services', 'ledger', 'left.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'terms.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'places.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'tds.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'taxYear.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'snapshots.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'yearBooks.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'holdings.ts'))};`,
  `export { reversalPartners } from ${JSON.stringify(join(root, 'services', 'reversals.ts'))};`,
  `export { ruleOfChoice, looksLikeCard, REVIEW_CHOICES } from ${JSON.stringify(join(root, 'services', 'review.ts'))};`,
  `export { accountSummaries, accountKey, cardKey, cashMoves, countSides, totalOpening, COUNT_GONE, COUNT_FOUND } from ${JSON.stringify(join(root, 'services', 'accounts.ts'))};`,
  `export { cardPaymentPairs, ownTransferPairs } from ${JSON.stringify(join(root, 'services', 'ownTransfers.ts'))};`,
  `export { mergeImport } from ${JSON.stringify(join(root, 'services', 'statementImport.ts'))};`,
  `export { flowClassifier } from ${JSON.stringify(join(root, 'services', 'spend.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'wallet.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const L = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; if (failures <= 40) console.log(`  FAIL ${label}:\n    got      ${a}\n    expected ${e}`); }
};
const ok = (label, cond) => { checks++; if (!cond) { failures++; if (failures <= 40) console.log(`  FAIL ${label}`); } };

const HDFC = L.accountKey('HDFC Bank', '1234');
const SBI = L.accountKey('State Bank of India', '5678');
const anchors = {
  [HDFC]: { bank: 'HDFC Bank', last4: '1234', opening: 10000, asOf: '2026-10-01' },
  [SBI]: { bank: 'State Bank of India', last4: '5678', opening: 2500, asOf: '2026-10-01' },
};
let n = 0;
const out = (amount, category, merchant, extra = {}) => ({ id: `e${++n}`, amount, type: 'EXPENSE', category, date: '2026-11-10', merchant, account: HDFC, ...extra });
const inn = (amount, category, merchant, extra = {}) => ({ id: `e${++n}`, amount, type: 'INCOME', category, date: '2026-11-10', merchant, account: HDFC, ...extra });
const rule = (match, kind, extra = {}) => ({ id: `r-${match}`, match, kind, ...extra });

const one = (t, input = {}) => {
  const wb = L.bookWallet({ entries: [t], anchors, ...input });
  const b = wb.entries.get(t.id);
  const c = L.countWallet(wb, [t]);
  const lines = wb.postings.filter(p => p.event === t.id).map(p => [p.account.name, p.dr / 100, p.cr / 100]);
  return { field: b?.field, status: b?.status, why: b?.why, flow: c.flowOf(t), shown: c.shown[0].category, counted: c.counted.map(x => [x.type, x.amount, x.category]), lines, problems: wb.problems };
};

// ── Names from before 1.15 ─────────────────────────────────────────────────
{
  const cases = [
    ['Groceries', true, 'UPI/DMART', 'OUT-001'], ['Dining', true, '', 'OUT-002'], ['Coffee', true, '', 'OUT-002'],
    ['Online Shopping', true, 'AMAZON', 'X-SHOP'], ['Furniture', true, 'IKEA', 'X-FURN'], ['Travel', true, 'MAKEMYTRIP', 'X-TRVB'],
    ['Utilities', true, 'BWSSB WATER BILL', 'OUT-010'], ['Utilities', true, 'MGL PIPED GAS', 'OUT-009'], ['Utilities', true, 'TATA POWER', 'OUT-008'],
    ['Phone & Internet', true, 'ACT FIBERNET', 'OUT-011'], ['Phone & Internet', true, 'AIRTEL PREPAID', 'OUT-012'],
    ['Transport', true, 'FASTAG RECHARGE', 'OUT-019'], ['Transport', true, 'MSRTC BUS', 'OUT-017'],
    ['Healthcare', true, 'THYROCARE LABS', 'OUT-024'], ['Education', true, 'UDEMY', 'OUT-031'], ['Education', true, 'DPS SCHOOL FEE', 'OUT-030'],
    ['Rent', true, 'SUNRISE CHS MAINTENANCE', 'OUT-006'], ['Rent', true, 'RENT NOV', 'OUT-005'],
    ['Insurance', true, 'STAR HEALTH', 'OUT-025'], ['Insurance', true, 'ACKO CAR INSURANCE', 'OUT-028'], ['Insurance', true, 'LIC PREMIUM', 'OUT-029'],
    ['Investment', true, 'NACH MUT ICCL', 'OUT-054'], ['Investment', true, 'ZERODHA BROKING', 'OUT-055'], ['Investment', true, 'FD BOOKING', 'OUT-052'], ['Investment', true, 'NPS TRUST PROTEAN', 'OUT-060'],
    ['Investment Returns', false, 'LIC SURVIVAL BENEFIT', 'IN-032'], ['Investment Returns', false, 'ACH C- HDFC MF IDCW', 'IN-012'], ['Investment Returns', false, 'ACH C- ITC FINDIV', 'IN-011'],
    ['Redemption proceeds', false, 'REDEMPTION ICICI PRU MF', 'IN-021'], ['Interest Income', false, 'FD INT', 'IN-008'], ['Interest Income', false, 'SB INT PD', 'IN-007'],
    ['Refunds', false, 'UPI-REV 123', 'IN-046'], ['Refunds', false, 'AMAZON REFUND', 'IN-045'],
    ['Loan & EMI', true, 'HOME LOAN EMI', 'OUT-071'], ['Loan & EMI', false, 'LOAN DISBURSAL', 'IN-036'], ['Credit Card', true, 'CC PAYMENT', 'TR-010'],
    ['Cash Withdrawal', true, 'ATW', 'TR-002'], ['Cash Deposit', false, 'CASH DEP', 'TR-003'],
    ['Transfer Out', true, 'UPI/X', 'OUT-090'], ['Transfer In', false, 'UPI/X', 'IN-053'], ['Other', true, '', 'OUT-090'],
    ['Salary', false, '', 'IN-001'], ['Freelance', false, '', 'IN-005'], ['Gifts', false, '', 'IN-016'], ['Gifts', true, '', 'OUT-042'],
    ['Capital introduced', false, '', 'B-CAP'], ['Drawings', true, '', 'B-DRW'], ['GST paid', true, '', 'B-GST'],
  ];
  for (const [category, isOut, text, expected] of cases) eq(`legacy ${category} (${isOut ? 'out' : 'in'}) ${text}`, L.legacyField(category, isOut, text)?.field, expected);
  eq('legacy: an insurer named nowhere is a guess, asked in Review', L.legacyField('Insurance', true, 'XYZ INSURANCE').sure, false);
  eq('legacy: not an old name', L.legacyField('Dining Out', true, ''), null);
  // The name saved for older versions counts the field the same way: spending stays spending, moved stays moved.
  const OLD_MOVED_OUT = new Set(['Investment', 'Cash Withdrawal', 'Adjustment', 'Drawings', 'Capital introduced']);
  const OLD_MOVED_IN = new Set(['Redemption proceeds', 'Loan & EMI', 'Cash Deposit', 'Adjustment', 'Capital introduced', 'Drawings']);
  for (const f of L.FIELDS) {
    if (f.kind === 'adj') continue;
    const isOut = f.kind === 'out' || (f.kind === 'tr' && f.code !== 'TR-003');
    const name = L.categoryOfField(f.code, isOut);
    ok(`older versions: ${f.code} saves a name`, typeof name === 'string' && name.length > 0);
    if (f.nature === 'asset-swap' && f.code !== 'OUT-068' && f.code !== 'IN-048') ok(`older versions: ${f.code} ${f.name} stays moved (${name})`, (isOut ? OLD_MOVED_OUT : OLD_MOVED_IN).has(name));
    if (f.spending === 'yes' && f.kind === 'out') ok(`older versions: ${f.code} ${f.name} stays spending (${name})`, !OLD_MOVED_OUT.has(name));
  }
}

// ── Entries ────────────────────────────────────────────────────────────────
{
  let r = one(out(500, 'Groceries', 'UPI/DMART AVENUE/x'));
  eq('groceries: spending, confirmed', [r.field, r.status, r.flow.flow, r.shown, r.counted], ['OUT-001', 'confirmed', 'spend', 'Groceries', [['EXPENSE', 500, 'Groceries']]]);
  r = one(out(800, 'Transfer Out', 'UPI/DR/6152/RAVI KUMAR SHAH/SBIN/ravi@okaxis'));
  eq('a transfer to someone unsorted: To review, in Clearing, not spending', [r.field, r.status, r.flow.flow, r.flow.moved, r.shown, r.counted, r.lines],
    ['OUT-090', 'pending', 'moved', 'unsorted', 'To review', [], [['Clearing: Unsorted Outflow', 800, 0], ['HDFC ••1234', 0, 800]]]);
  r = one(out(120, 'Transfer Out', 'UPI/DR/6152/SHREE CAFE/YESB/paytmqr12345@paytm'));
  eq('a shop the importer couldn\'t name: what its name sells, a guess', [r.field, r.status, r.why, r.flow.flow], ['OUT-002', 'suggested', 'shop', 'spend']);
  r = one(out(90, 'Transfer Out', 'UPI/DR/6152/NORTHWIND TRADERS/YESB/q123456789@ybl'));
  eq('a shop by its QR code: Shopping', [r.field, r.status, r.flow.flow], ['X-SHOP', 'suggested', 'spend']);
  r = one(inn(499, 'Refunds', 'UPI/CR/AMAZON SELLER SERVICES/refund'));
  eq('a refund reduces spending, never income', [r.field, r.flow.flow, r.counted, r.lines], ['IN-045', 'spend', [['EXPENSE', -499, 'Shopping']], [['HDFC ••1234', 499, 0], ['Expense: Shopping', 0, 499]]]);
  r = one(inn(300, 'Dining', 'UPI/CR/SHREE CAFE'));
  eq('money back on a spending field is a refund of it', [r.field, r.counted], ['OUT-002', [['EXPENSE', -300, 'Dining Out']]]);
  r = one(out(40000, 'Loan & EMI', 'NACH/HOME LOAN EMI/HDFC LTD'));
  eq('an EMI waits for the lender\'s split', [r.field, r.status, r.flow.moved, r.counted.length], ['OUT-071', 'pending', 'loan', 0]);
  r = one(out(5000, 'Credit Card', 'CC PAYMENT 4321'));
  eq('a card bill before its statement: Awaiting evidence', [r.field, r.flow.moved, r.lines], ['TR-010', 'loan', [['Clearing: Card Bills', 5000, 0], ['HDFC ••1234', 0, 5000]]]);
  r = one(out(2000, 'Cash Withdrawal', 'ATW/NFS'));
  eq('before Cash is ever counted, a withdrawal is cash spent that day', [r.field, r.flow.flow, r.lines], ['X-CASH', 'spend', [['Expense: Cash Spending (not itemised)', 2000, 0], ['HDFC ••1234', 0, 2000]]]);
  r = one(inn(85000, 'Salary', 'NEFT/ACME PVT LTD', { parts: { tds: 5000 } }));
  eq('salary with TDS counts gross', [r.field, r.counted, r.lines], ['IN-001', [['INCOME', 90000, 'Salary & Wages']], [['HDFC ••1234', 85000, 0], ['Tax Credit Receivable', 5000, 0], ['Income: Salary & Wages', 0, 90000]]]);
  r = one(inn(30000, 'Transfer In', 'NEFT/ZERODHA BROKING LTD'));
  eq('money in from a broker is a sale, not income', [r.field, r.flow.flow, r.flow.moved], ['IN-022', 'moved', 'investment']);
  r = one(out(1500, 'Groceries', 'x', { field: 'OUT-066' }));
  eq('a field chosen for the entry wins', [r.field, r.why, r.flow.moved], ['OUT-066', 'chosen', 'family']);
  r = one(out(70, 'Other', 'TEA', { field: 'U-Tea123' }), { own: [{ code: 'U-Tea123', name: 'Tea stall', group: 'Food & Everyday Living' }] });
  eq('your own field books like its group', [r.field, r.counted, r.lines[0]], ['U-Tea123', [['EXPENSE', 70, 'Tea stall']], ['Expense: Tea stall', 70, 0]]);
  r = one(out(70, 'Other', 'TEA', { field: 'U-Gone00' }));
  eq('an own field that\'s gone falls back to the category', [r.field, r.why], ['OUT-090', 'unsorted']);
  r = one(out(15000, 'Groceries', 'x', { field: 'OUT-061', parts: { duty: 1000 } }));
  eq('parts: a property\'s stamp duty is spending', [r.counted, r.lines.length], [[['EXPENSE', 1000, 'Stamp Duty & Registration']], 3]);
  r = one(out(500, 'Groceries', 'x', { via: 'gpay' }));
  eq('a payment read from an app is Estimated until its statement row', r.status, 'suggested');
}

// ── Payee rules ────────────────────────────────────────────────────────────
{
  const rules = [
    rule('ravi kumar', 'family'), rule('hdfc ltd', 'loan'), rule('akshay self', 'mine'), rule('office pool', 'ignore'),
    rule('kapoor homes', 'counts', { category: 'Rent' }), rule('acme', 'salary'), rule('groww', 'investment'),
    rule('meena', 'family', { out: 'OUT-066', in: 'IN-041' }), rule('sunil', 'counts', { out: 'OUT-013' }),
  ];
  const I = { rules };
  let r = one(out(10000, 'Transfer Out', 'UPI/DR/1/RAVI KUMAR/x'), I);
  eq('family (1.14): Family Support Given, spending', [r.field, r.why, r.flow.flow, r.flow.rule?.match], ['OUT-043', 'payee', 'spend', 'ravi kumar']);
  r = one(inn(10000, 'Transfer In', 'UPI/CR/1/RAVI KUMAR/x'), I);
  eq('family (1.14), money in: Family Support Received, other money in', [r.field, r.flow.flow], ['IN-017', 'income']);
  r = one(inn(500000, 'Transfer In', 'NEFT/HDFC LTD/DISB'), I);
  eq('a lender\'s money in: a loan of its own', [r.field, r.flow.moved, r.lines[1]], ['IN-036', 'loan', ['Liability: Other Unsecured Loan', 0, 500000]]);
  r = one(out(9000, 'Transfer Out', 'NACH/HDFC LTD/EMI'), I);
  eq('a lender\'s money out: an EMI to split', [r.field, r.status], ['OUT-071', 'pending']);
  r = one(out(3000, 'Transfer Out', 'IMPS/AKSHAY SELF/x'), I);
  eq('own account with no statement: a transfer to it', [r.field, r.flow.moved, r.lines[0]], ['TR-001', 'mine', ['Akshay Self (no statement yet)', 3000, 0]]);
  r = one(out(700, 'Transfer Out', 'UPI/OFFICE POOL/x'), I);
  eq('"Not counted": money passing through, neither spending nor income', [r.field, r.flow.moved], ['OUT-069', 'ignore']);
  r = one(out(18000, 'Transfer Out', 'IMPS/KAPOOR HOMES/RENT'), I);
  eq('a payee that counts, with its category', [r.field, r.shown], ['OUT-005', 'Rent Paid']);
  r = one(inn(85000, 'Transfer In', 'NEFT/ACME/NOV'), I);
  eq('pay', [r.field, r.shown], ['IN-001', 'Salary & Wages']);
  r = one(out(5000, 'Transfer Out', 'UPI/GROWW/x'), I);
  eq('investment (1.14), money out: a fund bought', [r.field, r.flow.moved], ['OUT-054', 'investment']);
  r = one(inn(5100, 'Transfer In', 'UPI/GROWW/x'), I);
  eq('investment (1.14), money in: a redemption', r.field, 'IN-021');
  r = one(out(20000, 'Transfer Out', 'UPI/MEENA/x'), I);
  eq('a 1.15 rule names its fields: a loan to family', [r.field, r.flow.moved, r.lines[0]], ['OUT-066', 'family', ['Receivable: Loan Given to Family', 20000, 0]]);
  r = one(out(1200, 'Transfer Out', 'UPI/SUNIL/x'), I);
  eq('a 1.15 rule for a field of the sheet', [r.field, r.shown], ['OUT-013', 'Domestic Help']);
}

// ── Pairs, Splitz, openings ────────────────────────────────────────────────
{
  const a = out(5000, 'Transfer Out', 'IMPS/TO SBI XX5678', { id: 'ta', date: '2026-11-03' });
  const b = inn(5000, 'Transfer In', 'IMPS/FROM HDFC XX1234', { id: 'tb', date: '2026-11-03', account: SBI });
  const p = out(250, 'Transfer Out', 'UPI/DR/999888777666/SHOP/x', { id: 'pay', date: '2026-11-04' });
  const rv = inn(250, 'Refunds', 'UPI/REV/999888777666', { id: 'rev', date: '2026-11-05' });
  const wb = L.bookWallet({
    entries: [a, b, p, rv], anchors,
    ownPairs: new Map([['ta', 'tb'], ['tb', 'ta']]), reversedPairs: new Map([['pay', 'rev'], ['rev', 'pay']]),
  });
  eq('pair: booked once, from the debit', [wb.entries.get('ta').posts, wb.entries.get('tb').posts, wb.entries.get('tb').field, wb.postings.filter(x => x.event === 'tb').length], [true, false, 'TR-001', 0]);
  eq('pair: HDFC to SBI', wb.postings.filter(x => x.event === 'ta').map(x => [x.account.name, x.dr / 100, x.cr / 100]), [['SBI ••5678', 5000, 0], ['HDFC ••1234', 0, 5000]]);
  const bal = L.balances(wb.postings);
  eq('reversal: the pair nets to zero', [bal.get('clearing:CL-REV'), wb.entries.get('rev').field, wb.entries.get('pay').status], [0, 'IN-046', 'matched']);
  eq('openings against equity', [bal.get('liquid:hdfc-bank-1234') / 100, bal.get('liquid:state-bank-of-india-5678') / 100, bal.get('equity:opening') / 100], [10000 - 5000, 2500 + 5000, -12500]);
  const c = L.countWallet(wb, [a, b, p, rv]);
  eq('pair and reversal count as nothing', c.counted.length, 0);
  eq('pair: both halves are money moved between your accounts', [c.flowOf(a).moved, c.flowOf(b).moved, c.flowOf(rv).moved], ['mine', 'mine', 'reversal']);

  const split = out(3000, 'Dining', 'ZOMATO', { id: 'split', hub: { group: 'g', item: 'i', kind: 'expense', share: 1000 } });
  const settleIn = inn(2000, 'Transfer In', 'UPI/FRIEND', { id: 'settle', hub: { group: 'g', item: 's', kind: 'settle' } });
  const owed = [{ id: 'hub:g:x', amount: 400, type: 'EXPENSE', category: 'Groceries', date: '2026-11-12', merchant: 'Veggies', hubPart: 'owed', hub: { group: 'g', item: 'x', kind: 'expense' } }];
  const sw = L.bookWallet({ entries: [split, settleIn], anchors, splitz: { shares: new Map([['split', 1000]]), owed } });
  const sc = L.countWallet(sw, [split, settleIn], owed);
  eq('splitz: your share is spending under its category', sc.counted.map(x => [x.id, x.type, x.amount, x.category]),
    [['hub:g:x', 'EXPENSE', 400, 'Groceries'], ['split', 'EXPENSE', 1000, 'Dining Out']]);
  const sb = L.balances(sw.postings);
  eq('splitz: friends owe the rest, less what they paid back, less your share of theirs', sb.get('asset:receivable:sharedExpense') / 100, 2000 - 2000 - 400);
  eq('splitz: settling up is money moved', [sc.flowOf(settleIn).flow, sc.flowOf(settleIn).moved], ['moved', 'hub']);
  eq('splitz: the part lent is money moved', sc.flowOf({ ...split, id: 'split~lent', hubPart: 'lent' }).moved, 'hub');
  // Your shares turned off (Splitz's own setting): what you pay a friend back is your spending, booked as any payment is.
  const payBack = out(800, 'Transfer Out', 'UPI/RAVI', { id: 'back', hub: { group: 'g', item: 'b', kind: 'settle' } });
  const paidFor = out(800, 'Transfer Out', 'UPI/RAVI', { id: 'back', field: 'OUT-002', hub: { group: 'g', item: 'b', kind: 'settle' } });
  const off = t => { const w = L.bookWallet({ entries: [t], anchors, splitz: { shares: new Map(), owed: [], off: true } }); return [w.entries.get('back').field, L.countWallet(w, [t]).flowOf(t).flow]; };
  eq('splitz: with your shares off, paying a friend back is a payment to sort', off(payBack), ['OUT-090', 'moved']);
  eq('splitz: …and spending once it\'s sorted', off(paidFor), ['OUT-002', 'spend']);
  const offIn = L.bookWallet({ entries: [settleIn], anchors, splitz: { shares: new Map(), owed: [], off: true } });
  eq('splitz: …while money paid back to you still isn\'t income', offIn.entries.get('settle').field, 'IN-042');
  const neg = L.bookWallet({ entries: [], anchors: { [HDFC]: { bank: 'HDFC Bank', last4: '1234', opening: -700, asOf: '2026-10-01' } } });
  eq('an overdrawn opening', L.balances(neg.postings).get('liquid:hdfc-bank-1234') / 100, -700);
  const unk = L.countWallet(wb, [a], [], t => ({ flow: 'moved', moved: 'mine', rule: null }));
  eq('an entry the wallet doesn\'t hold is booked on its own', unk.flowOf(out(10, 'Groceries', 'x', { id: 'new' })).moved, 'mine');
}

// ── Cash for everyone, counted ─────────────────────────────────────────────
{
  const w1 = out(3000, 'Cash Withdrawal', 'ATW/NFS', { id: 'w1', date: '2026-10-15' });
  const w2 = out(2000, 'Cash Withdrawal', 'ATW/NFS', { id: 'w2', date: '2026-11-05' });
  const tea = out(100, 'Dining', 'Tea', { id: 'tea', date: '2026-11-06', account: 'cash' });
  const cashAnchors = { ...anchors, cash: { bank: 'Cash', last4: '', opening: 1000, asOf: '2026-11-01', added: true } };
  const wb = L.bookWallet({ entries: [w1, w2, tea], anchors: cashAnchors, counts: [{ account: 'cash', date: '2026-11-20', amount: 500 }] });
  const counts = wb.events.filter(e => e.id.startsWith('count:')).map(e => [e.id, e.field, e.amount / 100]);
  // Cash counts from the day it was added (its first count): before that a withdrawal was spent the day it was taken.
  eq('cash: what was in hand when Cash was added was yours; each count after finds what\'s gone', counts,
    [['count:cash:2026-11-01', 'ADJ-001', 1000], ['count:cash:2026-11-20', 'X-CASH', 1000 + 2000 - 100 - 500]]);
  eq('cash: in hand after the last count', L.balances(wb.postings).get('liquid:cash') / 100, 500);
  const c = L.countWallet(wb, [w1, w2, tea]);
  eq('cash: a withdrawal before Cash was added is spent; after, it\'s money moved; what\'s gone is spending',
    [wb.entries.get('w1').field, c.flowOf(w1).flow, wb.entries.get('w2').field, c.flowOf(w2).moved, L.measure(wb.postings).spending / 100],
    ['X-CASH', 'spend', 'TR-002', 'cash', 3000 + 100 + 2400]);
  const found = L.bookWallet({ entries: [w1], anchors, counts: [{ account: 'cash', date: '2026-10-20', amount: 4000 }] });
  eq('cash: what\'s in hand at the first count was already yours', found.events.filter(e => e.id.startsWith('count:')).map(e => [e.field, e.amount / 100]), [['ADJ-001', 4000]]);
  eq('cash: nothing gone, nothing booked', L.bookWallet({ entries: [w1], anchors, counts: [{ account: 'cash', date: '2026-10-10', amount: 0 }, { account: 'cash', date: '2026-10-20', amount: 3000 }] }).events.filter(e => e.id.startsWith('count:')).length, 0);
  const deposit = inn(1500, 'Cash Deposit', 'CASH DEP/BRANCH', { id: 'dep', date: '2026-10-16' });
  const before = L.bookWallet({ entries: [w1, deposit], anchors });
  eq('cash: before Cash is counted, cash paid into the bank comes off cash spending', [before.entries.get('dep').field, L.measure(before.postings).spending / 100], ['X-CASH', 3000 - 1500]);
  // Counted again the day Cash was added: the later count is what was in hand.
  const again = L.bookWallet({ entries: [w2], anchors: cashAnchors, counts: [{ account: 'cash', date: '2026-11-01', amount: 1200 }] });
  eq('cash: a second count on the same day replaces the first', [again.events.filter(e => e.id.startsWith('count:')).map(e => [e.id, e.field, e.amount / 100]), L.balances(again.postings).get('liquid:cash') / 100],
    [[['count:cash:2026-11-01', 'ADJ-001', 1200]], 1200 + 2000]);
  // 1.8.0 to 1.14 added what a count found gone as an entry in Cash: it's cash spending, not itemised (not To review).
  const old = out(300, 'Other', L.OLD_COUNT_PAYEE, { id: 'old', date: '2026-11-10', account: 'cash', note: 'From counting your cash', createdAt: '2026-11-10T10:00:00Z' });
  const more = inn(200, 'Adjustment', 'Cash count', { id: 'more', date: '2026-11-12', account: 'cash', note: 'More cash than logged', createdAt: '2026-11-12T10:00:00Z' });
  const earlier = L.bookWallet({ entries: [old, more], anchors: cashAnchors });
  eq('cash: an earlier count\'s entries book as cash spending and an opening', [earlier.entries.get('old').field, earlier.entries.get('old').status, earlier.entries.get('more').field], ['X-CASH', 'confirmed', 'ADJ-001']);
  eq('cash: a payee typed in Cash with the same words elsewhere is still asked about', L.bookWallet({ entries: [out(300, 'Other', L.OLD_COUNT_PAYEE, { id: 'bank' })], anchors }).entries.get('bank').field, 'OUT-090');
}

// ── Account › Accounts: everything the ledger holds besides banks and Cash ──
{
  const entries = [
    out(5000, 'Transfer Out', 'IMPS/AKSHAY SELF/ICICI', { id: 'self', date: '2026-11-03' }),
    out(2000, 'Transfer Out', 'UPI/PAYTM WALLET/TOPUP', { id: 'topup', date: '2026-11-04', field: 'TR-004' }),
    out(100000, 'Investment', 'FD BOOKED/HDFC', { id: 'fd', date: '2026-11-05', field: 'OUT-052' }),
    out(3000, 'Transfer Out', 'UPI/DR/1/RAVI KUMAR/x', { id: 'lent', date: '2026-11-06', field: 'OUT-066' }),
    inn(500000, 'Transfer In', 'NEFT/HDFC LTD/DISB', { id: 'disb', date: '2026-11-01' }),
  ];
  const rules = [rule('akshay self', 'mine'), { id: 'r-hdfc', match: 'hdfc ltd', kind: 'loan', out: 'OUT-071', in: 'IN-036', account: 'liability:homeLoan:hdfc', accountLabel: 'HDFC home loan' }];
  const valuations = [{ id: 'v1', account: 'asset:owned:property:flat', label: 'Flat in Andheri', value: 9000000, date: '2026-11-10', basis: 'estimate' }];
  const wb = L.bookWallet({ entries, anchors, rules, valuations });
  const held = L.balances(wb.postings);
  const places = L.ledgerPlaces(held, wb.accounts);
  eq('places: one of each, grouped in the Account page\'s order', places.map(p => [p.group, p.label, p.amount]), [
    ['own', 'Akshay Self', 5000],
    ['wallet', 'Paytm Wallet', 2000],
    ['holding', 'Bank FD', 100000],
    ['owned', 'Flat in Andheri', 9000000],
    ['lent', 'Ravi Kumar', 3000],
    ['loan', 'HDFC home loan', 500000],
  ]);
  eq('places: banks, Cash and Other entries aren\'t among them', places.some(p => p.key === 'liquid:cash' || p.key === 'liquid:other' || p.key === 'liquid:hdfc-bank-1234'), false);
  const counted = L.bookWallet({ entries, anchors, rules, counts: [{ account: places[1].key, date: '2026-11-20', amount: 0 }] });
  eq('places: a wallet counted empty is still listed when kept', L.ledgerPlaces(L.balances(counted.postings), counted.accounts, new Set([places[1].key])).filter(p => p.group === 'wallet').map(p => p.amount), [0]);
  eq('places: net worth from balances is the report\'s', L.worthOf(held, wb.accounts), L.netWorth({ postings: wb.postings, accounts: wb.accounts, entries: wb.entries, chart: wb.chart }, '2026-12-31').total);
}

// ── Credit cards (1.15.0): spending at the swipe, the bill paid from a bank ──
{
  const CARD = L.cardKey('HDFC Bank', '4321');
  const withCard = { ...anchors, [CARD]: { bank: 'HDFC Bank', last4: '4321', opening: -3000, asOf: '2026-10-15', kind: 'card' } };
  const swipe = { ...out(1200, 'Dining', 'SWIGGY BANGALORE', { id: 'swipe', date: '2026-10-20' }), account: CARD };
  const fee = { ...out(500, 'Fees', 'ANNUAL FEE', { id: 'fee', date: '2026-10-25', field: 'OUT-049' }), account: CARD };
  const refund = { ...inn(200, 'Refunds', 'FLIPKART REFUND', { id: 'refund', date: '2026-10-28', field: 'IN-045' }), account: CARD };
  const paidIn = { ...inn(3000, 'Credit Card', 'PAYMENT RECEIVED - THANK YOU', { id: 'paid-in', date: '2026-11-07', field: 'TR-010' }), account: CARD };
  const bill = out(3000, 'Credit Card', 'BILLPAY HDFC CARD XX4321', { id: 'bill', date: '2026-11-05' });
  const entries = [swipe, fee, refund, paidIn, bill];
  const pairs = L.cardPaymentPairs(entries, withCard);
  eq('card: the bank\'s bill and the card\'s payment pair (the card\'s number in the narration)', [...pairs.entries()], [['bill', 'paid-in'], ['paid-in', 'bill']]);
  eq('card: banks don\'t pair with cards as transfers between accounts', L.ownTransferPairs(entries, withCard).size, 0);
  const wb = L.bookWallet({ entries, anchors: withCard, ownPairs: pairs });
  eq('card: nothing fails to book', wb.problems, []);
  const bal = L.balances(wb.postings);
  const owed = bal.get('liability:card:hdfc-bank-4321') / 100;
  eq('card: owed after the opening, the swipe, the fee, the refund and the bill', owed, -(3000 + 1200 + 500 - 200 - 3000));
  eq('card: the bill paid books once, from the bank, and doesn\'t wait', [wb.entries.get('bill').field, wb.entries.get('bill').status, wb.entries.get('paid-in').posts, bal.get('clearing:CL-CARD') ?? 0], ['TR-010', 'matched', false, 0]);
  const m = L.measure(wb.postings);
  eq('card: spending at the swipe, less the refund; the bill isn\'t spending', m.spending / 100, 1200 + 500 - 200);
  const alone = L.bookWallet({ entries: [bill], anchors: withCard });
  eq('card: a bill paid before the card\'s statement waits in Card Bills', [alone.entries.get('bill').status, L.balances(alone.postings).get('clearing:CL-CARD') / 100], ['pending', 3000]);
  // Free takes no card statements ("Plan Free, Essential and Plus"): with none in the wallet, the bill is card spending.
  const free = L.bookWallet({ entries: [bill], anchors, cardBills: 'spending' });
  const freeBal = L.balances(free.postings);
  eq('card on Free: the bill is card spending, not itemised, and doesn\'t wait', [free.entries.get('bill').field, free.entries.get('bill').status, freeBal.get('clearing:CL-CARD') ?? 0, L.measure(free.postings).spending / 100], ['X-CARD', 'confirmed', 0, 3000]);
  eq('card on Free: as it waits without the rule', L.bookWallet({ entries: [bill], anchors }).entries.get('bill').status, 'pending');
  eq('card on Free: the card\'s own payment is never spending', L.bookWallet({ entries: [paidIn], anchors: withCard, cardBills: 'spending' }).entries.get('paid-in').field, 'TR-010');
  const cardOnly = L.bookWallet({ entries: [paidIn], anchors: withCard });
  eq('card: a payment from an account with no statement here', L.balances(cardOnly.postings).get('liquid:own:unknown') / 100, -3000);
  eq('card: not in the balances of your accounts, nor their openings', [L.accountSummaries(entries, withCard, 0).accounts.map(a => a.key), L.totalOpening(0, withCard)], [[HDFC, SBI], 12500]);
  eq('card: Accounts lists it with what\'s owed', L.ledgerPlaces(bal, wb.accounts).filter(p => p.group === 'card').map(p => [p.label, p.amount]), [['HDFC card ••4321', 1500]]);
  const r = L.mergeImport({ transactions: [], openingBalance: 500, openingBalanceAsOf: '2026-01-01', accounts: anchors }, [{ ...swipe, account: undefined }], { opening: -3000, statementStart: '2026-10-15', account: { bank: 'HDFC Bank', last4: '4321', kind: 'card' } });
  eq('card: its statement adds the card, never the opening balance from before accounts', [r.account?.key, r.account?.anchor, r.opening, r.added[0].account], [CARD, { bank: 'HDFC Bank', last4: '4321', opening: -3000, asOf: '2026-10-15', kind: 'card' }, null, CARD]);
}

// ── Wallets: the same as Cash ───────────────────────────────────────────────
{
  const topUp = out(2000, 'Transfer Out', 'UPI/PAYTM WALLET/TOPUP', { id: 'top', date: '2026-11-02', field: 'TR-004' });
  const back = inn(500, 'Transfer In', 'UPI/PAYTM WALLET/REFUND', { id: 'back', date: '2026-11-25', field: 'TR-005' });
  const wb = L.bookWallet({ entries: [topUp, back], anchors });
  const walletKey = wb.events.find(e => e.id === 'top').counter?.key;
  eq('wallet: a top-up goes to a wallet named by the payee', [wb.entries.get('top').field, walletKey?.startsWith('liquid:wallet:'), wb.events.find(e => e.id === 'back').source?.key === walletKey], ['TR-004', true, true]);
  eq('wallet: money moved, not spending', [L.balances(wb.postings).get(walletKey) / 100, L.measure(wb.postings).spending], [2000 - 500, 0]);
  const counted = L.bookWallet({ entries: [topUp, back], anchors, counts: [{ account: walletKey, date: '2026-11-20', amount: 600 }] });
  eq('wallet: a count books what\'s gone as wallet spending, not itemised', counted.events.filter(e => e.id.startsWith('count:')).map(e => [e.field, e.amount / 100]), [['X-WALT', 1400]]);
  eq('wallet: in it after the money back', L.balances(counted.postings).get(walletKey) / 100, 600 - 500);
  eq('wallet: nothing fails to book', counted.problems, []);
}

// ── Clearings: what money awaiting evidence turned out to be ───────────────
{
  const lender = [{ id: 'r-hdfc', match: 'hdfc ltd', kind: 'loan', out: 'OUT-071', in: 'IN-036', account: 'liability:homeLoan:hdfc', accountLabel: 'HDFC home loan' }];
  const disb = inn(2000000, 'Transfer In', 'NEFT/HDFC LTD/DISB', { id: 'disb', date: '2026-09-01' });
  const emi1 = out(15000, 'Transfer Out', 'NACH/HDFC LTD/EMI', { id: 'emi1', date: '2026-10-05' });
  const emi2 = out(15000, 'Transfer Out', 'NACH/HDFC LTD/EMI', { id: 'emi2', date: '2026-11-05' });
  const clearings = [
    { id: 'c1', entries: ['emi1'], by: 'evidence', date: '2026-10-05', parts: [{ key: 'liability:homeLoan:hdfc', amount: 12000 }, { key: 'expense:OUT-080', amount: 3000 }], note: 'Lender statement' },
    { id: 'c2', entries: ['emi2'], by: 'estimate', date: '2026-11-05', parts: [{ key: 'liability:homeLoan:hdfc', amount: 12100 }, { key: 'expense:OUT-080', amount: 2900 }] },
  ];
  const wb = L.bookWallet({ entries: [disb, emi1, emi2], anchors, rules: lender, clearings });
  eq('clearing: nothing wrong', wb.problems, []);
  eq('clearing: statuses', ['emi1', 'emi2'].map(id => [wb.entries.get(id).status, wb.entries.get(id).cleared]), [['reconciled', 'c1'], ['estimated', 'c2']]);
  const bal = L.balances(wb.postings);
  eq('clearing: Loan Payments back at zero, the loan down by the principal', [bal.get('clearing:CL-LOAN') ?? 0, bal.get('liability:homeLoan:hdfc') / 100], [0, -(2000000 - 12000 - 12100)]);
  const c = L.countWallet(wb, [disb, emi1, emi2]);
  eq('clearing: the interest counts, in each EMI\'s month', c.counted.map(t => [t.id, t.amount, t.category, t.date]),
    [['emi2~OUT-080', 2900, 'Home Loan Interest', '2026-11-05'], ['emi1~OUT-080', 3000, 'Home Loan Interest', '2026-10-05']]);
  eq('clearing: the EMI itself stays money moved (loan)', c.flowOf(emi1).moved, 'loan');
  const wrong = L.bookWallet({ entries: [emi1], anchors, rules: lender, clearings: [{ ...clearings[0], parts: [{ key: 'expense:OUT-080', amount: 100 }] }] });
  eq('clearing: parts that don\'t add up are left out and reported', [wrong.problems.map(p => p.rule), wrong.entries.get('emi1').status], [['I-6'], 'pending']);
  const odd = L.bookWallet({ entries: [out(10, 'Groceries', 'x', { id: 'g' })], anchors, clearings: [{ ...clearings[0], entries: ['g'], parts: [{ key: 'expense:OUT-080', amount: 10 }] }] });
  eq('clearing: only entries waiting in Clearing', odd.problems.map(p => p.rule), ['I-6']);
  // An insurer's credit: a policy's survival benefit, with what's over its premiums a gain.
  const lic = inn(3036, 'Investment Returns', 'NEFT/LIC OF INDIA/SB', { id: 'lic', date: '2026-11-16' });
  const prem = out(2500, 'Insurance', 'LIC PREMIUM', { id: 'prem', date: '2026-06-01', field: 'OUT-027', counter: 'asset:owned:policy:lic' });
  const lw = L.bookWallet({ entries: [prem, lic], anchors, clearings: [{ id: 'c3', entries: ['lic'], by: 'evidence', date: '2026-11-16', parts: [{ key: 'asset:owned:policy:lic', amount: 2500 }, { key: 'gain:realised', amount: 536 }] }] });
  eq('clearing: an insurer\'s credit cleared', [lw.problems, L.balances(lw.postings).get('asset:owned:policy:lic'), L.balances(lw.postings).get('clearing:CL-INS') ?? 0, L.measure(lw.postings).gains / 100], [[], 0, 0, 536]);
  eq('clearings: read back, bad ones left out', L.asClearings([
    clearings[0], { ...clearings[1], id: 'c1' }, { id: 'x', entries: [], by: 'evidence', date: '2026-11-01', parts: [{ key: 'expense:OUT-080', amount: 1 }] },
    { id: 'y', entries: ['a'], by: 'guess', date: '2026-11-01', parts: [{ key: 'expense:OUT-080', amount: 1 }] },
    { id: 'z', entries: ['a'], by: 'estimate', date: '2026-11-01', parts: [{ key: 'bad key', amount: 1 }] },
  ]).map(c => c.id), ['c1']);
}

// ── Channels ───────────────────────────────────────────────────────────────
{
  const ch = (merchant, extra = {}) => L.CHANNEL_SHORT[L.channelOf({ merchant, ...extra }, extra.card)];
  eq('channels', [
    ch('UPI/DR/6152/ZOMATO/UTIB'), ch('UPI-REV/6152'), ch('NEFT/CMS123/ACME'), ch('IMPS/P2A/123'), ch('RTGS/UTR123'),
    ch('NACH/HDFC LTD/EMI'), ch('ACH C- ITC FINDIV'), ch('ATW/NFS/123'), ch('CHQ 000123 CLG'), ch('POS 1234 DMART'),
    ch('INT.PD 30-11'), ch('IFT/1000/RAVI'), ch('CASH DEP CDM'), ch('Tea', { account: 'cash' }), ch('x', { via: 'gpay' }), ch('Swiggy', { card: true }), ch('Lunch'),
  ], ['UPI', 'UPI', 'NEFT', 'IMPS', 'RTGS', 'NACH', 'NACH', 'ATM', 'Cheque', 'Debit card', 'Interest', 'Transfer', 'Cash deposit', 'Cash', 'From your app', 'Card', '']);
}

// ── Own fields ─────────────────────────────────────────────────────────────
{
  const groups = L.ownGroups();
  ok('own fields: under spending groups', groups.some(g => g.group === 'Food & Everyday Living' && g.kind === 'out'));
  ok('own fields: under income groups', groups.some(g => g.group === 'Earned Income' && g.kind === 'in'));
  ok('own fields: not under investments, loans or transfers', !groups.some(g => /Investment|Borrowing|Own Liquid|Clearing|Lending/.test(g.group)));
  ok('own fields: a business\'s groups only in a business\'s wallet', !groups.some(g => g.group === 'Business Costs') && L.ownGroups(true).some(g => g.group === 'Business Costs'));
  eq('own fields: read back, bad ones left out', L.asOwnFields([
    { code: 'U-abc123', name: '  Tea   stall ', group: 'Food & Everyday Living' },
    { code: 'U-abc123', name: 'Again', group: 'Food & Everyday Living' },
    { code: 'U-xyz789', name: 'Groceries', group: 'Food & Everyday Living' },
    { code: 'U-zzz999', name: 'Shares', group: 'Investment Purchases' },
    { code: 'bad', name: 'X', group: 'Food & Everyday Living' },
  ]), [{ code: 'U-abc123', name: 'Tea stall', group: 'Food & Everyday Living' }]);
  const code = L.newOwnCode(['U-aaaaaa'], () => 0);
  ok('own fields: a new code', /^U-[A-Za-z0-9]{6}$/.test(code) && code !== 'U-aaaaaa' || code === 'U-AAAAAA');
  eq('own fields: in income groups they\'re income', L.ownFieldDef({ code: 'U-tips12', name: 'Tips', group: 'Earned Income' }).kind, 'in');
}

// ── Picking a field, and Review's answers ──────────────────────────────────
{
  const outS = L.pickSections(true);
  eq('picker, money out: Spending and Moved', outS.map(x => x.head), ['spend', 'moved']);
  const all = s => s.flatMap(x => x.groups.flatMap(g => g.fields.map(f => f.code)));
  ok('picker, money out: no income, no adjustments, no business fields', all(outS).every(c => !c.startsWith('IN-') && !c.startsWith('ADJ-') && !c.startsWith('B-')));
  ok('picker, money out: transfers and investments under Moved', ['TR-001', 'OUT-054', 'OUT-066', 'OUT-071'].every(c => all(outS.filter(x => x.head === 'moved')).includes(c)));
  ok('picker, money out: Spending is every spending field', all(outS.filter(x => x.head === 'spend')).length === L.FIELDS.filter(f => f.kind === 'out' && f.nature === 'expense' && !f.business).length);
  const inS = L.pickSections(false);
  eq('picker, money in: Money in, Refunds and Moved', inS.map(x => x.head), ['in', 'refund', 'moved']);
  ok('picker, money in: a refund of any spending field', all(inS.filter(x => x.head === 'refund')).includes('OUT-002') && all(inS.filter(x => x.head === 'refund')).includes('IN-045'));
  ok('picker, money in: no spending as money in', all(inS.filter(x => x.head === 'in')).every(c => c.startsWith('IN-') || c.startsWith('X-')));
  ok('picker: a business\'s fields in a business\'s wallet', all(L.pickSections(true, true)).includes('B-PUR'));
  const own = [{ code: 'U-Tea123', name: 'Tea stall', group: 'Food & Everyday Living' }];
  const food = L.pickSections(true, false, own)[0].groups.find(g => g.group === 'Food & Everyday Living');
  eq('picker: your own at the end of its group, and more can be added', [food.fields.at(-1).code, food.canAdd], ['U-Tea123', true]);
  ok('picker: nothing of your own under Moved', L.pickSections(true, false, own)[1].groups.every(g => !g.canAdd));
  eq('picker: opens where the field is', [L.startHead(L.FIELD_BY_CODE.get('OUT-054'), true), L.startHead(undefined, false), L.startHead(L.FIELD_BY_CODE.get('OUT-002'), false)], ['moved', 'in', 'refund']);

  const choice = id => L.REVIEW_CHOICES.find(c => c.id === id);
  eq('review: loan or card, a card by its name', L.ruleOfChoice(choice('loan'), 'HDFC BANK CREDIT CARDS'), { match: 'HDFC BANK CREDIT CARDS', kind: 'loan', out: 'TR-010', in: 'TR-010' });
  eq('review: loan or card, a lender\'s loan of its own', L.ruleOfChoice(choice('loan'), 'Bajaj Finance Ltd'),
    { match: 'Bajaj Finance Ltd', kind: 'loan', out: 'OUT-071', in: 'IN-036', account: 'liability:otherLoan:bajaj-finance-ltd', accountLabel: 'Bajaj Finance Ltd' });
  eq('review: told it\'s a card', L.ruleOfChoice(choice('loan'), 'Bajaj Finance Ltd', true).out, 'TR-010');
  eq('review: groceries', L.ruleOfChoice(choice('groceries'), 'Northwind Traders'), { match: 'Northwind Traders', kind: 'counts', category: 'Groceries', out: 'OUT-001' });
  eq('review: a field picked, saved with what older versions read', [L.ruleForField('OUT-005', true), L.ruleForField('IN-001', false), L.ruleForField('OUT-054', true), L.ruleForField('OUT-066', true)],
    [{ kind: 'counts', category: 'Rent', out: 'OUT-005' }, { kind: 'salary', in: 'IN-001' }, { kind: 'investment', out: 'OUT-054' }, { kind: 'family', out: 'OUT-066' }]);
  // The loan's account from Review and the one a 1.14 loan rule books money in to are the same.
  const lender = L.ruleOfChoice(choice('loan'), 'Bajaj Finance Ltd');
  const viaRule = one(inn(100000, 'Transfer In', 'NEFT/BAJAJ FINANCE LTD/DISB'), { rules: [{ id: 'r', match: 'Bajaj Finance Ltd', kind: 'loan' }] });
  eq('review: one loan account per lender, however the rule was saved', viaRule.lines[1][0], L.accountOfKey(lender.account, lender.accountLabel).name);
  ok('review: card words', L.looksLikeCard('SBI CARD') && L.looksLikeCard('CRED CLUB') && !L.looksLikeCard('TATA CAPITAL'));
}

// ── Review: still to sort, awaiting evidence, one question each ────────────
{
  const list = [
    out(3667, 'Transfer Out', 'UPI/DR/612345678901/NORTHWIND TRADERS/YESB/northwind7@oksbi', { id: 'ks', date: '2026-11-25' }),
    out(173, 'Transfer Out', 'UPI/DR/612345678902/ASHA RAO/SBIN/asharao@okaxis', { id: 'rm', date: '2026-11-22' }),
    inn(3036, 'Investment Returns', 'NEFT/LIC OF INDIA/SB', { id: 'lic', date: '2026-11-16' }),
    out(2500, 'Insurance', 'NACH/ACME INSURANCE CO/PREMIUM', { id: 'ins', date: '2026-11-08' }),
    out(500, 'Transfer Out', 'IMPS/P2A/612345678904', { id: 'nn', date: '2026-11-09' }),
    out(900, 'Transfer Out', 'UPI/DR/612345678905/SUNITA DEVI/SBIN/sunita@okaxis', { id: 'old', date: '2026-10-02' }),
    out(4000, 'Transfer Out', 'BILLDESK/HDFC CC/BILL', { id: 'cc', date: '2026-11-15', field: 'TR-010' }),
    inn(105000, 'Redemption proceeds', 'FD MATURITY PROCEEDS', { id: 'fd', date: '2026-11-20', field: 'IN-028' }),
    out(12000, 'Transfer Out', 'NACH/BAJAJ FINANCE LTD/EMI', { id: 'bj', date: '2026-11-04' }),
    out(20000, 'Groceries', 'DMART', { id: 'groc', date: '2026-11-03' }),
  ];
  const rules = [{ id: 'r-bajaj', match: 'bajaj finance', kind: 'loan' }, { id: 'r-card', match: 'sbi card', kind: 'loan' }];
  const wb = L.bookWallet({ entries: list, anchors, rules });
  const bookingOf = t => wb.entries.get(t.id);
  const month = L.latestMonth(list, '2026-12');
  eq('review: the month is the newest entry\'s', [month, L.latestMonth([], '2026-12')], ['2026-11', '2026-12']);
  const q = L.reviewQueue(list, bookingOf, rules, month);
  // Waiting: Northwind Traders, Asha Rao, the nameless IMPS, October's payee, the card bill, the EMI out; LIC and the FD in.
  eq('review: still to sort, every month', [q.stillToSort, q.outCount, q.outAmount, q.inCount, q.inAmount], [129276, 6, 21240, 2, 108036]);
  eq('review: a payee card each, the nameless one apart', [q.payees, q.nameless], [3, { count: 1, amount: 500 }]);
  // November: ₹1,50,876 moved; ₹1,28,376 of it waits (October's ₹900 isn't November's), so ₹22,500 is sorted.
  eq('review: November\'s share sorted', [Math.round(q.sortedShare * 1e6), L.sortedPercent(q.sortedShare)], [Math.round(22500 / 150876 * 1e6), 14]);
  eq('review: never 100% while anything is left', [L.sortedPercent(0.999), L.sortedPercent(1), L.sortedPercent(0)], [99, 100, 0]);
  eq('review: awaiting evidence, oldest first, by kind', q.waiting.map(w => [w.entry.id, w.kind]), [['bj', 'emi'], ['cc', 'card'], ['lic', 'insurance'], ['fd', 'fd']]);
  eq('review: 1.14\'s Loan or card payees asked once, with payments only, named as the statement names them', q.loanOrCard.map(p => [p.name, p.match, p.guess, p.count, p.amount]), [['BAJAJ FINANCE LTD', 'bajaj finance', 'loan', 1, 12000]]);
  eq('review: a card by its name', L.reviewQueue([out(100, 'Transfer Out', 'NACH/SBI CARD/BILL', { id: 'sc' })], t => L.bookWallet({ entries: [t], anchors, rules }).entries.get(t.id), rules, '2026-11').loanOrCard.map(p => p.guess), ['card']);
  eq('review: an insurer\'s premiums guessed as Other Insurance asked once', q.insurers.map(p => [p.name, p.count, p.amount]), [['ACME INSURANCE CO', 1, 2500]]);
  eq('review: questions for the tab\'s badge', L.reviewQuestions(q), 5);
  // Answered: the insurer as health insurance, Bajaj as a loan with its own account; nothing asked again.
  const answered = [{ ...rules[0], ...L.ruleOfChoice(L.REVIEW_CHOICES.find(c => c.id === 'loan'), 'bajaj finance') }, { id: 'r-acme', match: 'ACME INSURANCE CO', ...L.ruleForField('OUT-025', true) }];
  const wb2 = L.bookWallet({ entries: list, anchors, rules: answered });
  const q2 = L.reviewQueue(list, t => wb2.entries.get(t.id), answered, month);
  eq('review: answered questions leave', [q2.loanOrCard.length, q2.insurers.length, wb2.entries.get('ins').field], [0, 0, 'OUT-025']);
  // Cleared, an entry leaves the evidence list and counts as sorted.
  const c = { id: 'c-fd', entries: ['fd'], by: 'evidence', date: '2026-11-20', parts: [{ key: 'asset:holding:bankFd', amount: 100000 }, { key: 'income:IN-008', amount: 5500 }, { key: 'asset:tax-credit', amount: -500 }] };
  const wb3 = L.bookWallet({ entries: list, anchors, rules, clearings: [c] });
  const q3 = L.reviewQueue(list, t => wb3.entries.get(t.id), rules, month);
  eq('review: cleared, it leaves the list', [wb3.problems, q3.waiting.map(w => w.entry.id), q3.stillToSort], [[], ['bj', 'cc', 'lic'], 129276 - 105000]);

  // What keeps a report of some days Provisional (Cash flow's, Budget's and Net worth's banner).
  const nov = L.periodWaits(list, bookingOf, '2026-11-01', '2026-11-30');
  eq('reports: November\'s unsorted money, out and in', nov.unsorted, { count: 3, amount: 3667 + 173 + 500, outCount: 3, inCount: 0 });
  eq('reports: November\'s money waiting for a document, by what it waits for',
    Object.entries(nov.waiting).map(([k, v]) => [k, v.count, v.amount, v.inCount]).sort(),
    [['card', 1, 4000, 0], ['emi', 1, 12000, 0], ['fd', 1, 105000, 1], ['insurance', 1, 3036, 1]]);
  eq('reports: all of it', [nov.count, nov.amount], [7, 3667 + 173 + 500 + 12000 + 4000 + 3036 + 105000]);
  eq('reports: October has only its own', [L.periodWaits(list, bookingOf, '2026-10-01', '2026-10-31').count, L.periodWaits(list, bookingOf, '2026-10-01', '2026-10-31').unsorted.amount], [1, 900]);
  eq('reports: cleared, it no longer waits', Object.keys(L.periodWaits(list, t => wb3.entries.get(t.id), '2026-11-01', '2026-11-30').waiting).sort(), ['card', 'emi', 'insurance']);

  // Where each payee's unsorted payments went through.
  const SBI2 = SBI;
  const trails = L.payeeTrails([
    out(100, 'Transfer Out', 'UPI/DR/1/ASHA RAO/SBIN/asharao@okaxis', { id: 't1' }),
    out(100, 'Transfer Out', 'UPI/DR/2/ASHA RAO/SBIN/asharao@okaxis', { id: 't2', account: SBI2 }),
    out(100, 'Transfer Out', 'IMPS/P2A/3/ASHA RAO', { id: 't3', account: SBI2 }),
    out(100, 'Groceries', 'UPI/DR/4/ASHA RAO/SBIN/asharao@okaxis', { id: 't4' }),
  ], t => L.bookWallet({ entries: [t], anchors }).entries.get(t.id));
  const asha = trails.get('asha rao');
  eq('review: a payee\'s accounts and channels, most used first, sorted entries left out', [asha.accounts, asha.channels.map(c => L.CHANNEL_SHORT[c])], [[SBI, HDFC], ['UPI', 'IMPS']]);
}

// ── Evidence: the parts a document splits waiting money into ───────────────
{
  const emiRule = { id: 'r-hdfc', match: 'hdfc ltd', kind: 'loan', out: 'OUT-071', in: 'IN-036', account: 'liability:homeLoan:hdfc', accountLabel: 'HDFC home loan' };
  const emi = out(15000, 'Transfer Out', 'NACH/HDFC LTD/EMI', { id: 'emi', date: '2026-11-05' });
  const form = L.evidenceForm('emi', emi, { rule: emiRule, field: 'OUT-071' });
  eq('evidence: an EMI is principal on its loan, interest by the loan\'s kind, charges', form.lines.map(l => [l.id, l.key]),
    [['principal', 'liability:homeLoan:hdfc'], ['interest', 'expense:OUT-080'], ['charges', 'expense:OUT-048']]);
  eq('evidence: the principal is the rest', L.evidenceParts(form, 15000, { interest: 3000, charges: 100 }),
    { parts: [{ key: 'liability:homeLoan:hdfc', amount: 11900, label: 'HDFC home loan' }, { key: 'expense:OUT-080', amount: 3000 }, { key: 'expense:OUT-048', amount: 100 }] });
  eq('evidence: more than moved, or a negative charge, is refused', [L.evidenceParts(form, 15000, { interest: 16000 }).error, L.evidenceParts(form, 15000, { charges: -5 }).error], ['over', 'negative']);
  eq('evidence: a 1.14 lender\'s loan, the account Review saves', [L.loanOf(out(1, 'x', 'NACH/BAJAJ FINANCE LTD/EMI'), { rule: { id: 'r', match: 'Bajaj Finance Ltd', kind: 'loan' } }), L.interestFieldOf('liability:otherLoan:x'), L.interestFieldOf('liability:familyLoan:x')],
    [{ key: 'liability:otherLoan:bajaj-finance-ltd', label: 'Bajaj Finance Ltd' }, 'OUT-082', 'OUT-083']);
  const fd = L.evidenceForm('fd', inn(105000, 'x', 'FD MATURITY'), { field: 'IN-029' });
  eq('evidence: an FD: principal back, interest gross, TDS held back', L.evidenceParts(fd, 105000, { interest: 5500, tds: 500 }),
    { parts: [{ key: 'asset:holding:corporateFd', amount: 100000 }, { key: 'income:IN-008', amount: 5500 }, { key: 'asset:tax-credit', amount: -500 }] });
  const bond = L.evidenceForm('bond', inn(1, 'x', 'x'), { field: 'IN-031' });
  eq('evidence: a bond sold at a loss, with fees', L.evidenceParts(bond, 94000, { interest: 1200, gain: -6900, fees: 300 }).parts.map(p => [p.key, p.amount]),
    [['asset:holding:bond', 100000], ['income:IN-009', 1200], ['gain:realised', -6900], ['expense:OUT-050', -300]]);
  eq('evidence: a card bill has no form; its statement splits it', L.evidenceForm('card', out(1, 'x', 'x')), null);

  // An insurer's payout, answered with a word: the policy's value first, at what its premiums put in.
  const held = L.policyHeld(new Map([['asset:owned:policy:lic', 250000], ['asset:owned:policy:other', 10000], ['asset:holding:bond', 999999]]));
  eq('evidence: the policy a payout comes from', held, { key: 'asset:owned:policy:lic', carrying: 2500 });
  eq('evidence: no policy in the books', L.policyHeld(new Map()), { key: 'asset:owned:policy', carrying: 0 });
  eq('evidence: survival benefit and maturity', [L.insuranceParts('survival', 3036, held), L.insuranceParts('maturity', 1000, held), L.insuranceParts('maturity', 1000, { key: 'asset:owned:policy', carrying: 0 })],
    [[{ key: 'asset:owned:policy:lic', amount: 2500 }, { key: 'gain:realised', amount: 536 }], [{ key: 'asset:owned:policy:lic', amount: 1000 }], [{ key: 'gain:realised', amount: 1000 }]]);
  eq('evidence: a bonus is a gain, an annuity pension', [L.insuranceParts('bonus', 3036, held), L.insuranceParts('annuity', 3036, held)],
    [[{ key: 'gain:realised', amount: 3036 }], [{ key: 'income:IN-004', amount: 3036 }]]);
  ok('evidence: a new clearing\'s id is one asClearings keeps', /^[A-Za-z0-9_-]{1,64}$/.test(L.newClearingId()) && L.newClearingId(1, () => 0) !== L.newClearingId(2, () => 0));

  // Booked: every form's parts clear the entry, and nothing is wrong.
  const lic = inn(3036, 'Investment Returns', 'NEFT/LIC OF INDIA/SB', { id: 'lic', date: '2026-11-16' });
  const prem = out(2500, 'Insurance', 'LIC PREMIUM', { id: 'prem', date: '2026-06-01', field: 'OUT-027', counter: 'asset:owned:policy:lic' });
  const fdIn = inn(105000, 'x', 'FD MATURITY', { id: 'fdm', date: '2026-11-20', field: 'IN-029' });
  const pre = L.bookWallet({ entries: [prem, lic, fdIn, emi], anchors, rules: [emiRule] });
  const h = L.policyHeld(L.balances(pre.postings, '2026-11-16'));
  const clearings = [
    { id: 'c1', entries: ['lic'], by: 'estimate', date: '2026-11-16', parts: L.insuranceParts('survival', 3036, h) },
    { id: 'c2', entries: ['fdm'], by: 'evidence', date: '2026-11-20', parts: L.evidenceParts(fd, 105000, { interest: 5500, tds: 500 }).parts },
    { id: 'c3', entries: ['emi'], by: 'evidence', date: '2026-11-05', parts: L.evidenceParts(form, 15000, { interest: 3000 }).parts },
  ];
  const post = L.bookWallet({ entries: [prem, lic, fdIn, emi], anchors, rules: [emiRule], clearings });
  const bal = L.balances(post.postings);
  eq('evidence: booked, every Clearing account back at zero', [post.problems, ['CL-INS', 'CL-FDM', 'CL-LOAN'].map(k => bal.get(`clearing:${k}`) ?? 0)], [[], [0, 0, 0]]);
  eq('evidence: the policy back at zero, the gain over it, TDS to claim', [bal.get('asset:owned:policy:lic') ?? 0, L.measure(post.postings).gains / 100, bal.get('asset:tax-credit') / 100], [0, 536, 500]);
  eq('evidence: statuses', ['lic', 'fdm', 'emi'].map(id => post.entries.get(id).status), ['estimated', 'reconciled', 'reconciled']);
}

// ── Payee rules: what each says, what a change would move ──────────────────
{
  const chart = L.bookWallet({ entries: [], anchors }).chart;
  eq('rules: labels', [
    { kind: 'loan' }, { kind: 'loan', out: 'TR-010', in: 'TR-010' }, { kind: 'loan', out: 'OUT-071', in: 'IN-036' }, { kind: 'mine' },
    { kind: 'family' }, { kind: 'family', out: 'OUT-066', in: 'IN-041' }, { kind: 'counts', category: 'Groceries', out: 'OUT-001' },
    { kind: 'counts', category: 'Rent' }, { kind: 'counts' }, { kind: 'ignore' }, { kind: 'salary' }, { kind: 'investment' },
  ].map(r => L.ruleLabel({ id: 'x', match: 'x', ...r }, chart)), [
    'Loan or card', 'Credit card', 'Loan', 'My account', 'Family Support', L.fieldLabel(chart.get('OUT-066')), L.fieldLabel(chart.get('OUT-001')),
    'Rent', 'No category', 'Not counted', 'My pay', 'Investment',
  ]);
  eq('rules: a business\'s own account is its owner', L.ruleLabel({ id: 'x', match: 'x', kind: 'mine' }, chart, true), 'The owner');

  const rules = [rule('ravi', 'family'), rule('ravi kumar', 'counts', { category: 'Rent', out: 'OUT-005' })];
  const list = [
    out(1000, 'Transfer Out', 'UPI/DR/1/RAVI KUMAR/SBIN/rk@okaxis', { id: 'a' }),
    out(2000, 'Transfer Out', 'UPI/DR/2/RAVI SHARMA/SBIN/rs@okaxis', { id: 'b' }),
    inn(500, 'Transfer In', 'UPI/CR/3/RAVI SHARMA/SBIN/rs@okaxis', { id: 'c' }),
    out(700, 'Transfer Out', 'UPI/DR/4/RAVI VERMA/SBIN/rv@okaxis', { id: 'd', field: 'OUT-001' }),
    out(300, 'Transfer Out', 'UPI/DR/5/MEENA/SBIN/m@okaxis', { id: 'e' }),
  ];
  const wb = L.bookWallet({ entries: list, anchors, rules });
  const bookingOf = t => wb.entries.get(t.id);
  const reach = L.ruleReach(list, bookingOf);
  // The longer match books Ravi Kumar; "ravi" books Ravi Sharma both ways; a field chosen for Ravi Verma wins over both.
  eq('rules: what each rule books now', [reach.get('r-ravi'), reach.get('r-ravi kumar')], [{ count: 2, total: 2500, out: true }, { count: 1, total: 1000, out: true }]);
  eq('rules: a new rule takes what its words match longest, not a chosen field', [
    L.newRuleReach('ravi sharma', rules, list, bookingOf), L.newRuleReach('meena', rules, list, bookingOf), L.newRuleReach('ravi', [], list, bookingOf), L.newRuleReach('nobody', rules, list, bookingOf),
  ], [{ count: 2, total: 2500, out: true }, { count: 1, total: 300, out: true }, { count: 3, total: 3500, out: true }, { count: 0, total: 0, out: false }]);
}

// ── Vault › Entries: each entry's mark, a clearing's parts, the month's sums ─
{
  const money = n => `₹${n.toLocaleString('en-IN')}`;
  eq('entries: a clearing\'s parts, largest first, the other way taken away', [
    L.clearingDetail({ parts: [{ key: 'expense:OUT-080', amount: 3000 }, { key: 'liability:homeLoan:hdfc', amount: 12000 }] }, money),
    L.clearingDetail({ parts: [{ key: 'asset:holding:bankFd', amount: 100000 }, { key: 'income:IN-008', amount: 5500 }, { key: 'asset:tax-credit', amount: -500 }] }, money),
    L.clearingDetail({ parts: [{ key: 'asset:owned:policy:lic', amount: 2500 }, { key: 'gain:realised', amount: 536 }] }, money),
    L.clearingDetail({ parts: [{ key: 'income:IN-004', amount: 3036 }] }, money),
    L.clearingDetail({ parts: [{ key: 'asset:holding:bond', amount: 100000 }, { key: 'gain:realised', amount: -6900 }, { key: 'expense:OUT-050', amount: -300 }, { key: 'income:IN-009', amount: 1200 }] }, money),
  ], [
    '₹12,000 principal + ₹3,000 interest', '₹1,00,000 principal + ₹5,500 interest − ₹500 TDS', '₹2,500 policy value + ₹536 gain',
    '₹3,036 annuity', '₹1,00,000 principal − ₹6,900 loss + ₹1,200 interest − ₹300 charges',
  ]);

  const lender = { id: 'r-hdfc', match: 'hdfc ltd', kind: 'loan', out: 'OUT-071', in: 'IN-036', account: 'liability:homeLoan:hdfc', accountLabel: 'HDFC home loan' };
  const list = [
    out(500, 'Transfer Out', 'UPI/DR/1/ASHA RAO/SBIN/asharao@okaxis', { id: 'u' }),
    inn(3036, 'Investment Returns', 'NEFT/LIC OF INDIA/SB', { id: 'lic' }),
    out(4000, 'Transfer Out', 'BILLDESK/SAMPLE CARD/BILL', { id: 'cc', field: 'TR-010' }),
    out(15000, 'Transfer Out', 'NACH/HDFC LTD/EMI', { id: 'emi' }),
    out(10000, 'Transfer Out', 'NEFT DR/XX5678/SELF', { id: 'own' }),
    out(1200, 'Shopping', 'UPI/DR/612599999991/ACME GADGETS/YESB/acmeg@okaxis', { id: 'paid' }),
    inn(1200, 'Refunds', 'UPI/REV/612599999991/ACME GADGETS/YESB/acmeg@okaxis', { id: 'back' }),
    out(300, 'Transfer Out', 'UPI/DR/2/CORNER TEA STALL/YESB/q12345678@ybl', { id: 'shop' }),
    out(2000, 'Groceries', 'DMART', { id: 'groc' }),
    inn(85000, 'Salary', 'NEFT/NORTHWIND LABS PVT LTD', { id: 'pay' }),
  ];
  const reversedPairs = L.reversalPartners(list);
  const clearings = [{ id: 'c1', entries: ['emi'], by: 'evidence', date: '2026-11-10', parts: [{ key: 'liability:homeLoan:hdfc', amount: 12000 }, { key: 'expense:OUT-080', amount: 3000 }] }];
  const wb = L.bookWallet({ entries: list, anchors, rules: [lender, rule('self', 'mine')], reversedPairs, clearings });
  const c = L.countWallet(wb, list);
  const bookingOf = t => wb.entries.get(t.id);
  eq('entries: each entry\'s mark', list.map(t => L.entryStatus(bookingOf(t), c.flowOf(t))?.label ?? null),
    ['To review', 'Awaiting letter', 'Awaiting card statement', 'Reconciled', 'Moved', 'Reversed', 'Reversed', 'Estimated', null, null]);
  eq('entries: no booking, no mark', L.entryStatus(undefined, { flow: 'spend' }), null);
  // Money in: pay (the reversal isn't); spending: groceries, the tea stall and the EMI's interest; moved: the card bill, the EMI, your own account, the pair; to review: Asha Rao.
  const sums = L.periodTotals(list, c.counted, bookingOf, c.flowOf, day => day.startsWith('2026-11'));
  eq('entries: the month\'s sums', sums, { entries: 10, moneyIn: 85000, spending: 2000 + 300 + 3000, moved: 3036 + 4000 + 15000 + 10000 + 1200 + 1200, toReview: 500 });
}

// ── Budgets ────────────────────────────────────────────────────────────────
{
  eq('budget: 1.14\'s budgets by name carried into groups, with each name\'s limit', L.planFromBudgets({ Groceries: 8000, Dining: 5000, Rent: 22000, Other: 1000, 'Transfer Out': 500, Junk: -5 }),
    { lines: { 'group:Food & Everyday Living': { limit: 13000 }, 'group:Housing & Utilities': { limit: 22000 } }, fields: { 'OUT-001': 8000, 'OUT-002': 5000, 'OUT-005': 22000 }, carried: true });
  eq('budget: plan read back, bad ones left out', L.asBudgetPlan({
    lines: { 'group:Food & Everyday Living': { limit: 12000 }, 'line:OUT-043': { limit: 15000, fixed: true }, 'bad key': { limit: 1 }, 'group:Healthcare': { limit: -1 } },
    fields: { 'OUT-001': 8000, 'IN-001': 5, 'OUT-002': 'x' }, carried: true,
  }), { lines: { 'group:Food & Everyday Living': { limit: 12000 }, 'line:OUT-043': { limit: 15000, fixed: true } }, fields: { 'OUT-001': 8000 }, carried: true });
  ok('budget: lines offered are spending groups and Family Support, no transfers', L.budgetLines().some(l => l.key === 'line:OUT-043') && L.budgetLines().every(l => !/Clearing|Investment|Own Liquid/.test(l.label)));

  const d = (day, extra) => ({ date: `2026-11-${day}`, ...extra });
  const list = [
    inn(85000, 'Salary', 'NEFT/NORTHWIND LABS PVT LTD', { id: 'pay', ...d('01') }),
    out(22000, 'Rent', 'IMPS/P2A/1/SUNRISE HOMES', { id: 'rent', ...d('03') }),
    out(6000, 'Groceries', 'DMART', { id: 'g1', ...d('05') }),
    out(1800, 'Taxi & Cab', 'UBER INDIA', { id: 'taxi', ...d('08') }),
    out(5000, 'Groceries', 'DMART', { id: 'g2', ...d('12') }),
    out(4500, 'Dining', 'THE CURRY LEAF', { id: 'dine', ...d('14') }),
    out(3200, 'Shopping', 'DECATHLON', { id: 'shop', ...d('20') }),
    out(10000, 'Other', 'ITNS 280 TAX', { id: 'tax', ...d('22'), field: 'OUT-046' }),
    out(15000, 'Transfer Out', 'IMPS/P2A/2/SAMPLE MOTHER', { id: 'fam', ...d('25'), field: 'OUT-043' }),
    out(590, 'Bank Charges', 'DEBIT CARD ANNUAL FEE', { id: 'fee', ...d('26') }),
    out(4200, 'Transfer Out', 'UPI/DR/1/ASHA RAO/SBIN/asharao@okaxis', { id: 'uns', ...d('27') }),
  ];
  const wb = L.bookWallet({ entries: list, anchors });
  const plan = {
    lines: {
      'group:Food & Everyday Living': { limit: 12000 }, 'group:Housing & Utilities': { limit: 22000, fixed: true }, 'group:Shopping & Lifestyle': { limit: 3000 },
      'line:OUT-043': { limit: 15000, fixed: true }, 'group:Transport & Travel': { limit: 5000 },
    },
    fields: { 'OUT-001': 8000, 'OUT-002': 5000 },
  };
  const nov = L.monthRange('2026-11');
  const act = L.budgetActuals(wb, nov.from, nov.to);
  const r = L.budgetReport(plan, act, '2026-11', '2026-12-03', wb.chart);
  eq('budget: groups over first, then the rest; fixed ones apart', [r.rows.map(x => [x.label, x.actual, x.state, x.over]), r.fixed.map(x => [x.label, x.actual, x.state])], [
    [['Food & Everyday Living', 15500, 'over', 3500], ['Shopping & Lifestyle', 3200, 'over', 200], ['Transport & Travel', 1800, 'within', 0]],
    [['Housing & Utilities', 22000, 'paid'], ['Family Support', 15000, 'paid']],
  ]);
  eq('budget: totals', [r.budgeted, r.spent, r.within, r.count], [57000, 57500, 3, 5]);
  eq('budget: not budgeted (taxes tracked, a group with no limit), and all of it Cash Flow\'s spending', [r.notBudgeted.map(n => [n.label, n.amount]), r.notBudgetedTotal, r.total, L.cashFlow(wb, nov.from, nov.to).spending.total],
    [[['Taxes', 10000], ['Fees & Charges', 590]], 10590, 68090, 68090]);
  eq('budget: a group\'s categories, with their own limits', r.rows[0].fields.map(f => [f.code, f.actual, f.limit, f.over]), [['OUT-001', 11000, 8000, 3000], ['OUT-002', 4500, 5000, 0]]);
  eq('budget: unsorted money is in no budget', r.spent + r.notBudgetedTotal, 68090);

  // The 12th: Food far ahead of where it should be (12,000 × 12/30), Transport at 90% of it, Shopping not started; Family Support due.
  const mid = L.budgetReport(plan, L.budgetActuals(wb, nov.from, '2026-11-12'), '2026-11', '2026-11-12', wb.chart);
  eq('budget: during the month, against where spending should be by today', mid.rows.map(x => [x.label, x.expected, x.state]),
    [['Food & Everyday Living', 4800, 'over'], ['Transport & Travel', 2000, 'watch'], ['Shopping & Lifestyle', 1200, 'on-track']]);
  eq('budget: fixed items paid or due', mid.fixed.map(x => [x.label, x.state]), [['Housing & Utilities', 'paid'], ['Family Support', 'due']]);
  eq('budget: days gone', [L.daysGone('2026-11', '2026-11-12'), L.daysGone('2026-11', '2026-10-31'), L.daysGone('2026-02', '2026-03-01')], [{ gone: 12, days: 30 }, { gone: 0, days: 30 }, { gone: 28, days: 28 }]);
  eq('budget: before the month starts, nothing is late', L.budgetReport(plan, L.budgetActuals(wb, '2026-12-01', '2026-12-31'), '2026-12', '2026-11-30', wb.chart).rows.map(x => x.state), ['on-track', 'on-track', 'on-track']);

  eq('budget: alerts, near and past the limit, with the days left', L.budgetAlerts(wb, plan, '2026-11').map(a => [a.date, a.label, a.kind, a.daysLeft]), [
    ['2026-11-12', 'Food & Everyday Living', 'near', 18], ['2026-11-14', 'Food & Everyday Living', 'over', 16], ['2026-11-20', 'Shopping & Lifestyle', 'over', 10],
  ]);

  const month = lines => ({ lines: lines.map(([key, actual]) => ({ key, label: key.replace(/^group:/, ''), actual, tracked: 0, fields: new Map() })), total: lines.reduce((s, [, a]) => s + a, 0) });
  const history = [
    month([['group:Food & Everyday Living', 14000], ['group:Housing & Utilities', 22000], ['group:Household Staff', 12000], ['group:Shopping & Lifestyle', 2500]]),
    month([['group:Food & Everyday Living', 15000], ['group:Housing & Utilities', 22000], ['group:Household Staff', 12000]]),
    month([['group:Food & Everyday Living', 16000], ['group:Housing & Utilities', 22000], ['group:Household Staff', 12000], ['group:Shopping & Lifestyle', 3000]]),
  ];
  eq('budget: suggestions from the median of three months', L.budgetSuggestions(plan, history).map(x => [x.kind, x.label, x.from ?? null, x.to]),
    [['change', 'Food & Everyday Living', 12000, 15000], ['fixed', 'Household Staff', null, 12000]]);
  eq('budget: no suggestions from one month', L.budgetSuggestions(plan, history.slice(0, 1)), []);
  const taken = L.budgetSuggestions(plan, history).reduce(L.applySuggestion, plan);
  eq('budget: suggestions taken: the new limit, a group marked fixed at the middle month', [taken.lines['group:Food & Everyday Living'], taken.lines['group:Household Staff'], taken.fields],
    [{ ...plan.lines['group:Food & Everyday Living'], limit: 15000 }, { limit: 12000, fixed: true }, plan.fields]);
  eq('budget: how Left to spend counts, read back', [L.asBudgetPlan({ lines: {}, fields: {}, leftFrom: 'month' }).leftFrom, L.asBudgetPlan({ lines: {}, fields: {}, leftFrom: 'payday' }).leftFrom, 'leftFrom' in L.asBudgetPlan({ lines: {}, fields: {}, leftFrom: 'weekly' })], ['month', 'payday', false]);
  eq('budget: limits people would set', [L.roundLimit(1234), L.roundLimit(14760), L.roundLimit(23400), L.roundLimit(20)], [1200, 15000, 23000, 100]);

  const reach = L.statementReach([{ key: HDFC }, { key: SBI }, { key: 'cash' }, { key: 'old:1', archived: true }, { key: 'typed:2', added: true }],
    [{ account: HDFC, to: '2026-11-30' }, { account: HDFC, to: '2026-10-31' }], new Map([[SBI, '2026-12-02'], [HDFC, '2026-11-28'], ['old:1', '2025-01-01']]));
  eq('months: how far each account\'s statements reach', [...reach].sort(), [[HDFC, '2026-11-30'], [SBI, '2026-12-02']].sort());
  const later = L.statementReach([{ key: HDFC }], [{ account: HDFC, to: '2026-11-20' }], new Map([[HDFC, '2026-12-03']]));
  eq('months: entries after the latest statement (typed in, from your apps) don\'t close a month', [...later], [[HDFC, '2026-11-20']]);
  eq('months: closed when every account reaches its end', [L.monthState('2026-11', reach, []).closed, L.monthState('2026-12', reach, []).closed, L.monthState('2026-11', new Map(), []).closed], [true, false, false]);
  const marks = [{ month: '2026-11', closedAt: '2026-12-01T10:00:00.000Z', reopenedAt: '2026-12-02T10:00:00.000Z' }];
  eq('months: reopened stays open until closed again', [L.monthState('2026-11', reach, marks), L.monthState('2026-11', reach, [{ ...marks[0], closedAt: '2026-12-03T10:00:00.000Z' }]).closed],
    [{ covered: true, closed: false, reopened: true, revised: false }, true]);
  const snap = [{ month: '2026-11', closedAt: '2026-12-01T10:00:00.000Z', snapshot: { at: '2026-12-01T10:00:00.000Z', moneyIn: 85000, spending: 68090, netWorth: 1000 } }];
  eq('months: revised when its numbers change after it closed', [
    L.monthState('2026-11', reach, snap, { moneyIn: 85000, spending: 68090, netWorth: 1000 }).revised,
    L.monthState('2026-11', reach, snap, { moneyIn: 85000, spending: 68090.01, netWorth: 1000 }).revised,
  ], [false, true]);
  eq('months: the log read back, bad ones left out', L.asMonthMarks([marks[0], { month: '2026-13x' }, snap[0], { month: '2026-10', closedAt: 'never' }]).map(m => [m.month, !!m.closedAt, !!m.snapshot]),
    [['2026-10', false, false], ['2026-11', true, true]]);
  eq('ledger settings: every part read back', Object.keys(L.asLedgerSettings({ budget: plan, months: snap })), ['clearings', 'counts', 'valuations', 'budget', 'months', 'loans', 'deposits', 'loanYears', 'holdings', 'tds']);
}

// ── Values set for what's owned and owed (Update values) ───────────────────
{
  const lender = { id: 'r-hdfc', match: 'hdfc ltd', kind: 'loan', out: 'OUT-071', in: 'IN-036', account: 'liability:homeLoan:hdfc', accountLabel: 'HDFC home loan' };
  const list = [
    out(25000, 'Investment', 'NACH/DR/MF SIP/BLUECHIP FUND', { id: 'sip', date: '2026-11-10', field: 'OUT-054' }),
    out(15000, 'Transfer Out', 'NACH/HDFC LTD/EMI', { id: 'emi', date: '2026-11-05' }),
    inn(85000, 'Salary', 'NEFT/NORTHWIND LABS PVT LTD', { id: 'pay', date: '2026-11-01' }),
  ];
  const clearings = [{ id: 'c1', entries: ['emi'], by: 'evidence', date: '2026-11-05', parts: [{ key: 'liability:homeLoan:hdfc', amount: 12000 }, { key: 'expense:OUT-080', amount: 3000 }] }];
  const valuations = L.asValuations([
    { id: 'v1', account: 'asset:owned:property:flat', label: 'Flat', value: 12000000, date: '2026-04-01', basis: 'estimate' },
    { id: 'v2', account: 'asset:owned:property:flat', value: 13000000, date: '2026-11-30', basis: 'estimate' },
    { id: 'v3', account: 'liability:homeLoan:hdfc', value: 3845000, date: '2026-11-30', basis: 'statement' },
    { id: 'v4', account: 'asset:holding:mutualFund', value: 27000, date: '2026-11-30', basis: 'estimate' },
    { id: 'v5', account: 'liquid:cash', value: 10, date: '2026-11-30' },
    { id: 'v6', account: 'asset:owned:land:plot', value: -5, date: '2026-11-30' },
    { id: 'bad id!', account: 'asset:owned:land:plot', value: 5, date: '2026-11-30' },
  ]);
  eq('values: read back, bad ones left out', valuations.map(v => v.id), ['v1', 'v2', 'v3', 'v4']);
  const wb = L.bookWallet({ entries: list, anchors, rules: [lender], clearings, valuations });
  eq('values: nothing wrong', wb.problems, []);
  const ev = id => wb.events.find(e => e.id === `value:${id}`);
  eq('values: the first is an opening, then a change in value; a loan held already is corrected', ['v1', 'v2', 'v3', 'v4'].map(id => [ev(id).field, ev(id).status]),
    [['ADJ-001', 'estimated'], ['ADJ-002', 'estimated'], ['ADJ-009', 'reconciled'], ['ADJ-002', 'estimated']]);
  const bal = L.balances(wb.postings);
  eq('values: what the books hold after', [bal.get('asset:owned:property:flat') / 100, bal.get('liability:homeLoan:hdfc') / 100, bal.get('asset:holding:mutualFund') / 100], [13000000, -3845000, 27000]);
  const nw = L.netWorth(wb, '2026-11-30');
  const line = label => { const l = [...nw.assets.lines, ...nw.liabilities.lines].find(x => x.label === label); return [l.amount, l.basis, l.status, l.asOf]; };
  eq('values: net worth lines with their basis', [line('Property'), line('Home loan'), line('Mutual funds and shares')],
    [[13000000, 'Your value', 'estimated', '2026-11-30'], [-3845000, 'Statement', 'reconciled', '2026-11-30'], [27000, 'Your value', 'estimated', '2026-11-30']]);
  const nov = L.worthBridge(wb, '2026-11-01', '2026-11-30');
  // November: pay less the EMI's interest saved; the flat and the fund rose; the lender's figure is a balance added
  // (taken away): the loan from before the statements, plus the 12,000 of principal the books had already taken off.
  eq('values: November\'s bridge', [nov.surplus, nov.unrealised, nov.added, nov.holds], [85000 - 3000, 1000000 + 2000, -(3845000 + 12000), true]);
  eq('values: April\'s bridge: the flat added', [L.worthBridge(wb, '2026-04-01', '2026-04-30').added, L.worthBridge(wb, '2026-04-01', '2026-04-30').holds], [12000000, true]);
  const cf = L.cashFlow(wb, '2026-11-01', '2026-11-30');
  eq('values: cash flow leaves them out and ties', [cf.investing.lines.map(l => [l.label, l.amount]), cf.financing.lines.map(l => [l.label, l.amount]), cf.added, cf.ties],
    [[['Mutual Fund', -25000]], [['Home Loan', -12000]], 0, true]);
  const unknown = L.bookWallet({ entries: [], anchors, valuations: [{ id: 'x', account: 'asset:owned:spaceship', value: 1, date: '2026-11-30', basis: 'estimate' }] });
  eq('values: something the books can\'t hold is reported', unknown.problems.map(p => [p.rule, p.event]), [['I-1', 'value:x']]);
  const zero = L.bookWallet({ entries: [], anchors, valuations: [{ id: 'z', account: 'asset:owned:land:plot', value: 0, date: '2026-11-30', basis: 'estimate' }] });
  eq('values: nothing to open at zero', zero.events.filter(e => e.id.startsWith('value:')).length, 0);
}

// ── Printed statements: Cash Flow, Budget, Net Worth (the owner's print designs) ──
{
  const d = day => `2026-11-${day}`;
  const list = [
    inn(85000, 'Salary', 'NEFT/NORTHWIND LABS PVT LTD', { id: 'p-pay', date: d('01') }),
    out(22000, 'Rent', 'IMPS/P2A/1/SUNRISE HOMES', { id: 'p-rent', date: d('03') }),
    out(6000, 'Groceries', 'DMART', { id: 'p-g', date: d('05') }),
    out(5000, 'Investment', 'NACH/DR/MF SIP/BLUECHIP FUND', { id: 'p-sip', date: d('10') }),
    out(1200, 'Transfer Out', 'UPI/DR/1/ASHA RAO/SBIN/asha@okaxis', { id: 'p-u', date: d('12') }),
  ];
  const valuations = [{ id: 'v-flat', account: 'asset:owned:property:sample-flat', label: 'Sample flat', value: 5000000, date: d('15'), basis: 'estimate' }];
  const wb = L.bookWallet({ entries: list, anchors, valuations });
  const f = { num: n => `${n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString('en-IN')}`, money: n => `${n < 0 ? '−' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`, symbol: '₹' };
  const meta = { who: 'Asha <Rao> & co', view: 'Personal', period: '1–30 November 2026', through: 'Data through 30 Nov 2026', generated: '4 Dec 2026, 10:00', monthState: 'Month closed' };
  const cf = L.cashFlow(wb, '2026-11-01', '2026-11-30');
  const cfHtml = L.cashFlowStatementHtml({ cf, tiesToStatements: true, awaiting: ['Asha Rao ₹1,200 on 12 Nov (unsorted payment)'], fromDay: '1 Nov 2026', toDay: '30 Nov 2026' }, meta, f);
  ok('statements: a whole page, its title, and who it is for escaped', cfHtml.startsWith('<!doctype html>') && cfHtml.includes('<h1>Cash Flow Statement</h1>') && cfHtml.includes('Asha &lt;Rao&gt; &amp; co') && !cfHtml.includes('<Rao>'));
  ok('statements: cash flow sections with the report\'s numbers', ['1. Money in', '85,000', '2. Spending', f.num(cf.spending.total), '3. Surplus (1 − 2)', f.num(cf.surplus), '8. Net change in cash and bank', '+' + f.num(cf.netCash)].every(x => cfHtml.includes(x)));
  ok('statements: what awaits evidence in note A, Provisional, and the tie', cfHtml.includes('Note A · Awaiting evidence') && cfHtml.includes('(1 item, see note A)') && cfHtml.includes('Provisional [P]') && cfHtml.includes('Ties to statements: Yes'));
  ok('statements: no statement in the month says so', L.cashFlowStatementHtml({ cf, tiesToStatements: null, awaiting: [], fromDay: '1 Nov 2026', toDay: '30 Nov 2026' }, meta, f).includes('No statement in the month'));

  const plan = { lines: { 'group:Food & Everyday Living': { limit: 5000 }, 'group:Housing & Utilities': { limit: 22000, fixed: true } }, fields: {} };
  const report = L.budgetReport(plan, L.budgetActuals(wb, '2026-11-01', '2026-11-30'), '2026-11', '2026-12-04', wb.chart);
  const sum = L.leftInMonth(wb, '2026-11', 20000);
  const paper = { report, spending: cf.spending.total, left: { title: 'Left at month end', sum }, alerts: L.budgetAlerts(wb, plan, '2026-11'), unsorted: { count: 1, amount: 1200 }, monthName: 'November', over: true };
  const bHtml = L.budgetReportHtml(paper, { ...meta, period: 'November 2026' }, f);
  ok('statements: budget rows with their results, checked against Cash Flow', ['Budget Report', 'Food and Everyday Living', 'Over by 1,000', 'Housing and Utilities (fixed)', 'Paid', 'Check: Yes', 'One of two groups stayed within their limit'].every(x => bHtml.includes(x)));
  // Pay less rent and food, the fund, the payment nobody has sorted, and what the goal needs beyond the fund.
  ok('statements: left at month end, what it\'s made of, and the unsorted note', bHtml.includes(`Left at month end: ${f.money(85000 - 28000 - 5000 - 1200 - 15000)}`)
    && bHtml.includes(`Money in ${f.money(85000)} − spent ${f.money(28000)} − invested and still to sort ${f.money(6200)} − savings goal ${f.money(15000)}.`) && bHtml.includes('in no budget until sorted'));
  ok('statements: a budget with nothing to say about what\'s left (a family\'s) leaves it out', !/Left at month end|bank balance/.test(L.budgetReportHtml({ ...paper, left: null }, meta, f).replace(/Not a bank statement/, '')));

  const nw = L.netWorth(wb, '2026-11-30');
  const bridge = L.worthBridge(wb, '2026-11-01', '2026-11-30');
  const nHtml = L.netWorthStatementHtml({ nw, bridge, mix: L.assetMix(nw), trend: L.worthTrend(wb, L.lastMonths('2026-11', 12)), awaitingCount: 1, monthName: 'November', day: x => x, compact: n => String(n) }, { ...meta, period: 'As of 30 November 2026', through: undefined }, f);
  ok('statements: net worth lines with day, basis and status', ['Net Worth Statement', 'Property', '5,000,000'.replace('5,000,000', f.num(5000000)), 'Your estimate', 'Estimated', 'Cash and bank', 'Ties to statements'].every(x => nHtml.includes(x)));
  ok('statements: how much it went up or down leaves out balances added, and says so', bridge.added !== 0
    && nHtml.includes(`${L.worthChange(bridge) >= 0 ? 'up' : 'down'} ${f.money(Math.abs(L.worthChange(bridge)))} in November`)
    && nHtml.includes(`Not counted: ${bridge.added > 0 ? '+' : '−'}${f.money(Math.abs(bridge.added))} of balances added.`));
  ok('statements: the total Provisional with money awaiting evidence, and the change in the month', nHtml.includes(`<b>${f.money(nw.total)}</b> [P]`) && nHtml.includes('Change in November') && nHtml.includes(f.num(bridge.closing)) && bridge.holds);
}

// ── A loan's schedule and a deposit's interest (terms, after 45 days) ─────────
{
  eq('terms: the EMI by the reducing-balance formula', [L.emiOf(1000000, 8.5, 240), L.emiOf(120000, 0, 12)], [8678.23, 10000]);
  const loan = { id: 'l1', account: 'liability:homeLoan:sample-bank', label: 'Home loan', principal: 1000000, rate: 8.5, months: 240, firstEmi: '2026-01-05' };
  const rows = L.loanSchedule(loan);
  eq('terms: a schedule to the last month, ending at nothing', [rows.length, rows[0].due, rows[239].due, rows[239].balance], [240, '2026-01-05', '2045-12-05', 0]);
  eq('terms: principal adds up to what was lent', Math.round(rows.reduce((x, r) => x + r.principal * 100, 0)), 100000000);
  eq('terms: the first EMI\'s interest is a month\'s on the whole', [rows[0].interest, rows[0].principal], [7083.33, 1594.9]);
  eq('terms: an EMI split by the installment due nearest its day', L.splitFromSchedule(loan, '2026-02-06', 8678.23), { interest: rows[1].interest, principal: Math.round((8678.23 - rows[1].interest) * 100) / 100 });
  eq('terms: nothing due near the day, no split', L.splitFromSchedule(loan, '2025-06-01', 8678.23), null);
  const fd = { id: 'd1', account: 'asset:holding:bankFd:sample-fd', label: 'Sample FD', principal: 100000, rate: 7.1, start: '2026-01-10', maturity: '2027-01-10' };
  eq('terms: a year\'s quarterly interest on an FD', L.depositInterest(fd, '2027-01-10'), 7291.28);
  eq('terms: nothing earned before it starts, nothing after it matures', [L.depositInterest(fd, '2026-01-01'), L.depositInterest(fd, '2028-01-01')], [0, 7291.28]);
  const acc = L.depositAccruals(fd, '2026-06-15');
  eq('terms: interest month by month, to today', [acc[0].date, acc[acc.length - 1].date, Math.round(acc.reduce((x, a) => x + a.amount * 100, 0))], ['2026-01-31', '2026-06-15', Math.round(L.depositInterest(fd, '2026-06-15') * 100)]);
  eq('terms: read back, bad ones left out', [L.asLoanTerms([loan, { ...loan, id: 'x', account: 'asset:x' }, { ...loan, account: 'liability:carLoan:x', months: 0 }]).length, L.asDepositTerms([fd, { ...fd, account: 'liability:x' }, { ...fd, account: 'asset:holding:bankFd:y', maturity: '2025-01-01' }]).length], [1, 1]);

  // The wallet: an EMI waiting 60 days splits by the schedule (Estimated); one waiting 10 days still waits.
  const rules = [{ id: 'r-loan', match: 'sample bank', kind: 'loan', out: 'OUT-071', account: loan.account, accountLabel: 'Home loan' }];
  const list = [
    out(8678.23, 'Transfer Out', 'NACH/DR/SAMPLE BANK/EMI', { id: 'emi-1', date: '2026-02-05' }),
    out(8678.23, 'Transfer Out', 'NACH/DR/SAMPLE BANK/EMI', { id: 'emi-2', date: '2026-03-28' }),
    inn(107291.28, 'Redemption proceeds', 'FD MATURITY PROCEEDS', { id: 'fd-m', date: '2027-01-10', field: 'IN-028' }),
  ];
  const wb = L.bookWallet({ entries: list, anchors, rules, loans: [loan], deposits: [fd], today: '2026-04-06', valuations: [{ id: 'v-fd', account: fd.account, label: 'Sample FD', value: 100000, date: '2026-01-10', basis: 'statement' }] });
  eq('terms: no problems', wb.problems, []);
  eq('terms: an EMI 60 days old split by the schedule, one 9 days old still waiting', [wb.entries.get('emi-1').status, wb.entries.get('emi-2').status], ['estimated', 'pending']);
  const bal = L.balances(wb.postings, '2026-04-06');
  eq('terms: its interest is the home loan\'s, its principal reduces the loan', [bal.get('expense:OUT-080'), bal.get(loan.account)], [Math.round(rows[1].interest * 100), Math.round(rows[1].principal * 100)]);
  eq('terms: the FD at what was placed plus interest so far (Estimated), as interest income', [bal.get(fd.account), -bal.get('income:IN-008')], [10000000 + Math.round(L.depositInterest(fd, '2026-04-06') * 100), Math.round(L.depositInterest(fd, '2026-04-06') * 100)]);
  // At maturity, 45 days on: the deposit comes back with all it earned; nothing is left over.
  const later = L.bookWallet({ entries: list, anchors, rules, loans: [loan], deposits: [fd], today: '2027-03-01', valuations: [{ id: 'v-fd', account: fd.account, label: 'Sample FD', value: 100000, date: '2026-01-10', basis: 'statement' }] });
  const b2 = L.balances(later.postings, '2027-03-01');
  eq('terms: an FD\'s maturity 45 days on returns the deposit, interest already counted', [later.entries.get('fd-m').status, b2.get(fd.account) ?? 0, -b2.get('income:IN-008'), later.problems], ['estimated', 0, 729128, []]);
  const tds = L.scheduleClearings([{ id: 't', date: '2027-01-10', amount: 106562.15, field: 'IN-028' }], [], [fd], '2027-03-01');
  eq('terms: paid well short of what it earned: TDS held back, a tax credit', tds[0].parts.map(p => [p.key, p.amount]), [[fd.account, 107291.28], ['asset:tax-credit', -729.13]]);
  const round = L.scheduleClearings([{ id: 't', date: '2027-01-10', amount: 107290.5, field: 'IN-028' }], [], [fd], '2027-03-01');
  eq('terms: a few rupees short: the bank\'s rounding', round[0].parts.map(p => [p.key, p.amount]), [[fd.account, 107291.28], ['income:IN-008', -0.78]]);
  eq('terms: evidence typed first is left alone', L.scheduleClearings([{ id: 'e', date: '2026-01-05', amount: 100, field: 'OUT-071', loan: loan.account }], [loan], [], '2026-06-01', new Set(['e'])), []);
}

// ── A loan's year, from its interest certificate ("reconcile yearly") ──────
{
  const account = 'liability:homeLoan:sample-bank';
  const rules = [{ id: 'r-loan', match: 'sample bank', kind: 'loan', out: 'OUT-071', account, accountLabel: 'Home loan' }];
  const months = ['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];
  const emis = months.map((m, i) => out(20000, 'Transfer Out', 'NACH/DR/SAMPLE BANK/EMI', { id: `y-emi-${i}`, date: `${m}-05` }));
  const year = { id: 'y1', account, label: 'Home loan', year: '2025-26', interest: 150000, principal: 90000 };
  const totals = (wb, day = '2026-04-30') => {
    const bal = L.balances(wb.postings, day);
    return [(bal.get('expense:OUT-080') ?? 0) / 100, (bal.get(account) ?? 0) / 100, (bal.get('clearing:CL-LOAN') ?? 0) / 100, (bal.get('equity:opening') ?? 0) / 100];
  };
  const yearEvent = wb => wb.events.find(e => e.id === 'year:y1');

  const a = L.bookWallet({ entries: emis, anchors, rules, loanYears: [year], today: '2026-05-01' });
  eq('certificate: no problems', a.problems, []);
  eq('certificate: the year\'s EMIs split by its totals, Reconciled', [a.entries.get('y-emi-0').status, a.entries.get('y-emi-11').status, a.entries.get('y-emi-11').cleared], ['reconciled', 'reconciled', 'cert-y-emi-11']);
  eq('certificate: interest and principal what the lender says; nothing left waiting, no correction', [totals(a), yearEvent(a)], [[150000, 90000, 0, 0], undefined]);

  // Evidence for April first: the rest shared by what's left of the year.
  const april = { id: 'c-apr', entries: ['y-emi-0'], by: 'evidence', date: '2025-04-05', parts: [{ key: account, amount: 7400 }, { key: 'expense:OUT-080', amount: 12600 }] };
  const b = L.bookWallet({ entries: emis, anchors, rules, clearings: [april], loanYears: [year], today: '2026-05-01' });
  eq('certificate: evidence first, the rest split by what the year has left', [totals(b), yearEvent(b), b.entries.get('y-emi-0').cleared], [[150000, 90000, 0, 0], undefined, 'c-apr']);

  // A schedule's estimates give way to the certificate once the year is over; before, the schedule stands.
  const loan = { id: 'l1', account, label: 'Home loan', principal: 2500000, rate: 8.5, months: 240, firstEmi: '2025-04-05', emi: 20000 };
  const c = L.bookWallet({ entries: emis, anchors, rules, loans: [loan], loanYears: [year], today: '2026-05-01' });
  eq('certificate: over the schedule once the year is over', [totals(c), c.entries.get('y-emi-3').status], [[150000, 90000, 0, 0], 'reconciled']);
  const mid = L.bookWallet({ entries: emis, anchors, rules, loans: [loan], loanYears: [year], today: '2026-02-01' });
  eq('certificate: a year not over is a projection: the schedule\'s estimates, no correction', [mid.entries.get('y-emi-3').status, yearEvent(mid), mid.problems], ['estimated', undefined, []]);

  // Two EMIs paid from an account the wallet doesn't hold: the certificate's totals still stand.
  const ten = L.bookWallet({ entries: emis.slice(0, 10), anchors, rules, loanYears: [year], today: '2026-05-01' });
  const e1 = yearEvent(ten);
  eq('certificate: EMIs the wallet didn\'t see: interest and principal made up, from money outside the wallet', [totals(ten), e1.field, e1.status, e1.date, ten.problems],
    [[150000, 90000, 0, -40000], 'ADJ-009', 'reconciled', '2026-03-31', []]);

  // Evidence for every EMI, but its interest short of the certificate's: moved from the loan to interest.
  const all = emis.map((t, i) => ({ id: `ev-${i}`, entries: [t.id], by: 'evidence', date: t.date, parts: [{ key: account, amount: i === 0 ? 9500 : 7500 }, { key: 'expense:OUT-080', amount: i === 0 ? 10500 : 12500 }] }));
  const d = L.bookWallet({ entries: emis, anchors, rules, clearings: all, loanYears: [year], today: '2026-05-01' });
  const e2 = yearEvent(d);
  eq('certificate: the year\'s interest short by 2,000: a Lender Balance Correction moves it from the loan', [totals(d), e2.lines.map(l => [l.account.key, l.dr / 100, l.cr / 100])],
    [[150000, 90000, 0, 0], [['expense:OUT-080', 2000, 0], [account, 0, 2000]]]);

  // Read back: bad ones out, one per loan and year (the last kept).
  eq('certificate: read back', L.asLoanYears([year, { ...year, id: 'y2', interest: 149000 }, { ...year, id: 'y3', year: '2025-2026' }, { ...year, id: 'y4', account: 'liability:card:x' }, { ...year, id: 'y5', interest: -1 }]).map(y => [y.id, y.interest]),
    [['y2', 149000]]);
  eq('certificate: a year\'s days', [L.yearDays('2025-26'), L.yearEnded('2025-26', '2026-03-31'), L.yearEnded('2025-26', '2026-04-01')], [{ from: '2025-04-01', to: '2026-03-31' }, false, true]);
}

// ── A kind's holdings valued together (a CAS) ──────────────────────────────
{
  const sip = out(5000, 'Investment', 'NACH/DR/SAMPLE AMC/SIP', { id: 'g-sip', date: '2026-10-05', field: 'OUT-054' });
  const own = { id: 'g-own', account: 'asset:holding:mutualFund:my-fund', label: 'My fund', value: 20000, date: '2026-09-01', basis: 'estimate' };
  const cas = { id: 'g-cas', account: 'asset:holding:mutualFund', value: 31000, date: '2026-11-28', basis: 'statement', group: true };
  const wb = L.bookWallet({ entries: [sip], anchors, valuations: [own, cas] });
  const bal = L.balances(wb.postings, '2026-11-30');
  const all = [...bal.entries()].filter(([k]) => k.startsWith('asset:holding:mutualFund')).reduce((x, [, v]) => x + v, 0);
  eq('group: no problems', wb.problems, []);
  eq('group: the kind\'s accounts together are what the CAS says; the change in value on the kind\'s own account', [all / 100, bal.get('asset:holding:mutualFund:my-fund') / 100, bal.get('asset:holding:mutualFund') / 100],
    [31000, 20000, 11000]);
  const ev = wb.events.find(e => e.id === 'value:g-cas');
  eq('group: booked as a change in value (unrealised), Reconciled', [ev.field, ev.status, -(bal.get('gain:unrealised') ?? 0) / 100], ['ADJ-002', 'reconciled', 6000]);
  // A kind the books hold nothing of: its first value is its opening.
  const first = L.bookWallet({ entries: [], anchors, valuations: [{ id: 'g-sh', account: 'asset:holding:shares', value: 147505, date: '2026-11-28', basis: 'statement', group: true }] });
  eq('group: nothing held before: an opening balance', [first.events.find(e => e.id === 'value:g-sh').field, L.balances(first.postings, '2026-11-30').get('asset:holding:shares') / 100], ['ADJ-001', 147505]);
  eq('group: read back only on a kind\'s own account', L.asValuations([{ ...cas }, { ...cas, id: 'x', account: 'asset:holding:mutualFund:a', date: '2026-11-29' }, { ...own, id: 'y', group: 'yes' }]).map(v => [v.id, v.group ?? null]),
    [['y', null], ['g-cas', true], ['x', null]]);
}

// ── TDS by year: typed for the year, or the AIS's ──────────────────────────
{
  const months = ['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];
  const pay = months.map((m, i) => inn(100000, 'Salary', 'NEFT/SAMPLE EMPLOYER PVT LTD/SALARY', { id: `sal-${i}`, date: `${m}-01`, ...(i === 0 ? { parts: { tds: 20000 } } : {}) }));
  const ais = { id: 't-ais', year: '2025-26', kind: 'salary', tds: 240000, paid: 1440000, source: 'ais' };
  const typed = { id: 't-typed', year: '2025-26', kind: 'salary', tds: 200000, source: 'typed' };
  const sums = wb => {
    const bal = L.balances(wb.postings, '2026-04-30');
    return [-(bal.get('income:IN-001') ?? 0) / 100, (bal.get('asset:tax-credit') ?? 0) / 100];
  };
  const a = L.bookWallet({ entries: pay, anchors, tds: [ais], today: '2026-06-01' });
  const e = a.events.find(x => x.id === 'tds:2025-26:salary');
  eq('tds: the AIS\'s year, less the TDS typed on an entry, grosses up salary', [a.problems, sums(a), e.field, e.date, e.status, e.amount / 100], [[], [1440000, 240000], 'ADJ-007', '2026-03-31', 'reconciled', 220000]);
  eq('tds: Import\'s count of what the books hold agrees with the ledger\'s', [L.heldTds(a.postings, '2025-26', 'salary', L.yearDays('2025-26')) / 100, 240000 - e.amount / 100], [20000, 20000]);
  const b = L.bookWallet({ entries: pay, anchors, tds: [typed], today: '2026-06-01' });
  eq('tds: typed for the year, with no AIS', [sums(b), b.events.find(x => x.id === 'tds:2025-26:salary').status], [[1400000, 200000], 'confirmed']);
  const c = L.bookWallet({ entries: pay, anchors, tds: [typed, ais], today: '2026-06-01' });
  eq('tds: the AIS\'s over what was typed', sums(c), [1440000, 240000]);
  const mid = L.bookWallet({ entries: pay.slice(0, 6), anchors, tds: [ais], today: '2025-10-15' });
  eq('tds: a year not over: booked today', mid.events.find(x => x.id === 'tds:2025-26:salary').date, '2025-10-15');
  const none = L.bookWallet({ entries: pay, anchors, tds: [{ ...ais, tds: 15000 }, { id: 'o', year: '2025-26', kind: 'other', tds: 5000, source: 'ais' }], today: '2026-06-01' });
  eq('tds: entries already hold more; other TDS isn\'t booked', none.events.filter(x => x.id.startsWith('tds:')).length, 0);
  // An FD's TDS read from its advice counts towards the year's interest TDS.
  const fd = inn(106562.15, 'Redemption proceeds', 'FD MATURITY PROCEEDS', { id: 'tds-fd', date: '2025-12-10', field: 'IN-028' });
  const advice = { id: 'tds-adv', entries: ['tds-fd'], by: 'evidence', date: '2025-12-10', parts: [{ key: 'asset:holding:bankFd', amount: 100000 }, { key: 'income:IN-008', amount: 7291.28 }, { key: 'asset:tax-credit', amount: -729.13 }] };
  const f = L.bookWallet({ entries: [fd], anchors, clearings: [advice], tds: [{ id: 'i', year: '2025-26', kind: 'interest', tds: 1000, source: 'ais' }], today: '2026-06-01' });
  eq('tds: an FD\'s TDS from its advice counts; the rest grosses up FD interest', [f.problems, f.events.find(x => x.id === 'tds:2025-26:interest')?.amount / 100, L.balances(f.postings, '2026-04-30').get('asset:tax-credit') / 100], [[], 270.87, 1000]);
  eq('tds: read back', L.asTdsYears([ais, typed, { ...ais, id: 'x', kind: 'bonus' }, { ...ais, id: 'y', year: '2025' }, { ...typed, id: 'z', tds: 210000 }]).map(t => [t.id, t.kind, t.source, t.tds]),
    [['t-ais', 'salary', 'ais', 240000], ['z', 'salary', 'typed', 210000]]);
  eq('tds: AIS codes by kind', ['TDS-192', 'TDS-194A', 'TDS-194', 'TDS-194K', 'TDS-194I(b)', 'TDS-194IA', 'TDS-194J', 'TDS-194N'].map(L.tdsKindOfCode),
    ['salary', 'interest', 'dividend', 'dividend', 'rent', 'other', 'fees', 'other']);
  eq('tds: an income field\'s kind', ['IN-001', 'IN-008', 'IN-011', 'IN-013', 'IN-005', 'IN-016'].map(L.tdsKindOfField), ['salary', 'interest', 'dividend', 'rent', 'fees', null]);
}

// ── An undone reversal stays apart ─────────────────────────────────────────
{
  const pay = out(499, 'Transfer Out', 'UPI/DR/612345678901/ZOMATO/UTIB/zomato@axis', { id: 'p' });
  const back = inn(499, 'Refunds', 'REV/UPI/612345678901/ZOMATO', { id: 'r', date: '2026-11-11' });
  eq('reversals: paired, then undone', [[...L.reversalPartners([pay, back]).entries()], [...L.reversalPartners([pay, back], new Set(['p'])).entries()], [...L.reversalPartners([pay, back], new Set(['r'])).entries()]],
    [[['p', 'r'], ['r', 'p']], [], []]);
}

// ── 300 random wallets ─────────────────────────────────────────────────────
{
  let seed = 1150;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = list => list[Math.floor(rnd() * list.length)];
  const OLD = ['Groceries', 'Dining', 'Utilities', 'Insurance', 'Investment', 'Investment Returns', 'Redemption proceeds', 'Refunds', 'Loan & EMI',
    'Credit Card', 'Cash Withdrawal', 'Cash Deposit', 'Transfer Out', 'Transfer In', 'Other', 'Salary', 'Interest Income', 'Rent', 'Gifts', 'Adjustment', 'Travel'];
  const MERCHANTS = ['UPI/DR/1/RAVI KUMAR/x', 'NACH/HDFC LTD/EMI', 'UPI/GROWW/x', 'UPI/AMAZON/x', 'IMPS/AKSHAY SELF', 'NEFT/ACME', 'UPI/SHREE CAFE/paytmqr1@paytm', 'LIC PREMIUM', 'FD INT', 'ATW'];
  const rules = [rule('ravi kumar', 'family'), rule('hdfc ltd', 'loan'), rule('akshay self', 'mine'), rule('acme', 'salary'), rule('groww', 'investment')];
  const accts = [HDFC, SBI, 'cash', undefined];
  let good = 0;
  for (let w = 0; w < 300; w++) {
    const entries = [];
    const count = 10 + Math.floor(rnd() * 80);
    for (let i = 0; i < count; i++) {
      const t = {
        id: `w${w}-${i}`, amount: Math.round(rnd() * 5000000) / 100 + 0.01, type: rnd() < 0.6 ? 'EXPENSE' : 'INCOME',
        category: pick(OLD), merchant: pick(MERCHANTS), date: `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`,
        account: pick(accts),
      };
      if (rnd() < 0.1) t.field = pick(['OUT-002', 'OUT-066', 'IN-041', 'OUT-054', 'TR-001', 'IN-001', 'OUT-090']);
      if (rnd() < 0.05 && t.type === 'INCOME') t.parts = { tds: Math.round(t.amount * 10) / 100 };
      entries.push(t);
    }
    // Every other wallet has Cash, added on a day, and counted now and then after it.
    const day = () => `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
    const added = w % 2 ? day() : null;
    const walletAnchors = added ? { ...anchors, cash: { bank: 'Cash', last4: '', opening: Math.round(rnd() * 800000) / 100, asOf: added, added: true } } : anchors;
    const counts = added ? Array.from({ length: Math.floor(rnd() * 4) }, () => ({ account: 'cash', date: day(), amount: Math.round(rnd() * 500000) / 100 })) : [];
    const wb = L.bookWallet({ entries, anchors: walletAnchors, rules, unassignedOpening: 321.5, counts });
    const before = failures;
    eq(`wallet ${w}: everything books`, wb.problems.filter(p => p.rule === 'I-1').map(p => p.detail), []);
    eq(`wallet ${w}: every entry has a booking`, wb.entries.size, entries.length);
    // Every account's balance is its opening plus its entries (Bank accounts' sums), with Cash's side of what the
    // ledger books as moved to or from Cash and what each count found (WalletContext's cashMoves), to the paisa.
    const moves = L.cashMoves(entries, walletAnchors, t => {
      const f = wb.entries.get(t.id)?.field;
      return f === 'TR-002' ? 'in' : f === 'TR-003' ? 'out' : null;
    });
    const found = L.countSides([...entries, ...moves], walletAnchors, counts);
    const sums = L.accountSummaries([...entries, ...moves, ...found], walletAnchors, 321.5);
    const bal = L.balances(wb.postings);
    const keyOf = k => (k === 'cash' ? 'liquid:cash' : k === 'other' ? 'liquid:other' : `liquid:${k.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`);
    for (const s of [...sums.accounts, ...(sums.other ? [sums.other] : [])]) {
      // Without Cash added, what the ledger moves into Cash (an explicit choice) has no side in the sums.
      const k = keyOf(s.key);
      const cashSide = s.key === 'cash' && !added ? entries.filter(t => t.account !== 'cash' && wb.entries.get(t.id)?.field === 'TR-002').reduce((x, t) => x + Math.round(t.amount * 100), 0)
        - entries.filter(t => t.account !== 'cash' && wb.entries.get(t.id)?.field === 'TR-003').reduce((x, t) => x + Math.round(t.amount * 100), 0) : 0;
      eq(`wallet ${w}: ${s.key}'s balance`, bal.get(k) ?? 0, Math.round(s.balance * 100) + cashSide);
    }
    const m = L.measure(wb.postings);
    ok(`wallet ${w}: bridge`, L.bridgeHolds(m));
    const c = L.countWallet(wb, entries);
    let spent = 0, got = 0;
    for (const t of c.counted) { if (t.type === 'INCOME') got += Math.round(t.amount * 100); else spent += Math.round(t.amount * 100); }
    eq(`wallet ${w}: counted is the ledger's income and spending`, [got, spent], [m.income, m.spending]);
    // What a count after the day Cash was added found gone reads the same for balances (countSides) and for
    // spending (counted); the day it was added, its opening holds what was in hand.
    const countedGone = c.counted.filter(t => t.countOf && t.date !== added).reduce((x, t) => x + Math.round(t.amount * 100), 0);
    eq(`wallet ${w}: what counts found gone`, countedGone, found.filter(t => t.category === L.COUNT_GONE).reduce((x, t) => x + Math.round(t.amount * 100), 0));
    ok(`wallet ${w}: the opening's part is neither spending nor income`, found.filter(t => t.date === added).every(t => t.category === L.COUNT_FOUND && c.flowOf(t).flow === 'moved'));
    ok(`wallet ${w}: what later counts found is spending or an opening`, found.filter(t => t.date !== added).every(t => c.flowOf(t).flow === (t.type === 'EXPENSE' ? 'spend' : 'moved')));
    ok(`wallet ${w}: no unsorted entry counts`, c.counted.every(t => t.category !== 'To review'));
    if (failures === before) good++;
  }
  eq('random wallets: all 300 hold', good, 300);
}

// ── The tax pack from the ledger (1.15.0) ──────────────────────────────────
{
  const account = 'liability:homeLoan:sample-bank';
  const rules = [{ id: 'r-loan', match: 'sample bank', kind: 'loan', out: 'OUT-071', account, accountLabel: 'Home loan' }];
  const months = ['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];
  const pay = months.map((m, i) => inn(100000, 'Salary', 'NEFT/SAMPLE EMPLOYER PVT LTD/SALARY', { id: `ty-sal-${i}`, date: `${m}-01`, ...(i === 0 ? { parts: { tds: 20000 } } : {}) }));
  const emis = months.map((m, i) => out(20000, 'Transfer Out', 'NACH/DR/SAMPLE BANK/EMI', { id: `ty-emi-${i}`, date: `${m}-05` }));
  const others = [
    out(12000, 'Health Insurance Premium', 'SAMPLE HEALTH INSURANCE', { id: 'ty-health', date: '2025-06-10' }),
    out(150000, 'PPF, NPS or Voluntary PF Contribution', 'PPF DEPOSIT', { id: 'ty-ppf', date: '2025-07-10' }),
    out(50000, 'PPF, NPS or Voluntary PF Contribution', 'NPS TIER 1 PRAN 1234', { id: 'ty-nps', date: '2025-07-11' }),
    out(5000, 'Mutual Fund Purchase or SIP', 'SAMPLE ELSS TAX SAVER FUND', { id: 'ty-elss', date: '2025-08-05' }),
    out(7000, 'Mutual Fund Purchase or SIP', 'SAMPLE FLEXI CAP FUND', { id: 'ty-mf', date: '2025-08-06' }),
    out(2500, 'Charitable Donation', 'PM CARES', { id: 'ty-don', date: '2025-09-01' }),
    out(30000, 'Income Tax Paid', 'ITNS 280 ADVANCE TAX', { id: 'ty-tax', date: '2025-12-15' }),
    inn(850, 'Savings Bank Interest', 'SB INTEREST', { id: 'ty-int', date: '2025-09-30' }),
    inn(24000, 'Residential Rent Received', 'RENT FROM TENANT', { id: 'ty-rent', date: '2025-10-03' }),
  ];
  const year = { id: 'ty-y', account, label: 'Home loan', year: '2025-26', interest: 150000, principal: 90000 };
  const ais = { id: 'ty-ais', year: '2025-26', kind: 'salary', tds: 240000, paid: 1440000, source: 'ais' };
  const wb = L.bookWallet({ entries: [...pay, ...emis, ...others], anchors, rules, loanYears: [year], tds: [ais], today: '2026-06-01' });
  const describe = id => { const e = [...pay, ...emis, ...others].find(x => x.id === id); return e ? { payee: e.merchant } : null; };
  const pack = L.ledgerTaxPack({ postings: wb.postings, chart: wb.chart, fyStart: '2025-04', months, tds: [ais], describe });
  const line = k => pack.lines.find(l => l.key === k);
  const total = k => (line(k)?.total ?? 0) / 100;
  eq('tax year: no problems booking it', wb.problems, []);
  eq('tax year: salary gross of TDS, and the TDS by kind with its source', [total('salary'), total('tds-salary'), line('tds-salary').entries.map(x => x.why)],
    [1440000, 240000, ['From your AIS', 'On the entry']]);
  eq('tax year: home loan interest and principal from the certificate, apart', [total('homeInterest'), total('homePrincipal')], [150000, 90000]);
  eq('tax year: deductions by field, ELSS and NPS by the payee', [total('health'), total('savings'), line('savings').entries.map(x => x.why).sort(), total('nps'), total('donations')],
    [12000, 155000, ['ELSS', 'PPF'], 50000, 2500]);
  eq('tax year: investments bought, interest, rent and tax paid', [total('invested'), total('interest'), total('rentIn'), total('taxPaid')], [12000, 850, 24000, 30000]);
  eq('tax year: TDS lines only for kinds with some', pack.lines.filter(l => l.group === 'tds').map(l => l.key), ['tds-salary']);
  const part = L.ledgerTaxPack({ postings: wb.postings, chart: wb.chart, fyStart: '2025-04', months: months.slice(0, 6), tds: [ais], describe });
  eq('tax year: a share\'s months only (the entry\'s TDS in, the AIS\'s March booking out)', [part.full, part.covered, part.lines.find(l => l.key === 'salary').total / 100, part.lines.find(l => l.key === 'taxPaid').total],
    [false, { from: '2025-04', to: '2025-09' }, 620000, 0]);
  eq('tax year: the months of a year up to a day', [L.yearMonths('2026-04', '2026-06-15'), L.yearMonths('2025-04', '2026-06-15').length], [['2026-04', '2026-05', '2026-06'], 12]);
}

// ── A business's wallet on the ledger (1.15.0) ─────────────────────────────
{
  const rules = [{ id: 'r-me', match: 'my savings', kind: 'mine' }];
  const list = [
    inn(100000, 'Sales', 'NEFT/SAMPLE CUSTOMER', { id: 'bz-1', date: '2026-05-02' }),
    out(30000, 'Purchases', 'SAMPLE SUPPLIER', { id: 'bz-2', date: '2026-05-05' }),
    out(20000, 'Salaries & wages', 'SAMPLE STAFF', { id: 'bz-3', date: '2026-05-31' }),
    out(5000, 'GST paid', 'GST CHALLAN', { id: 'bz-4', date: '2026-06-20' }),
    out(15000, 'Transfer Out', 'TO MY SAVINGS', { id: 'bz-5', date: '2026-06-25' }),
    inn(50000, 'Transfer In', 'FROM MY SAVINGS', { id: 'bz-6', date: '2026-04-10' }),
  ];
  const biz = L.bookWallet({ entries: list, anchors, rules, business: true, today: '2026-12-04' });
  const own = L.bookWallet({ entries: list, anchors, rules, today: '2026-12-04' });
  eq('business: money to and from the owner\'s own account is drawings and capital', [biz.problems, biz.entries.get('bz-5').field, biz.entries.get('bz-6').field, own.entries.get('bz-5').field], [[], 'B-DRW', 'B-CAP', 'TR-001']);
  const y = L.ledgerYearBooks(biz, '2026-04', '2026-12-04');
  eq('business: the year\'s books from the ledger', [y.totals.receipts / 100, y.totals.expenses / 100, y.totals.taxes / 100, y.profit / 100, y.cash.financing.capital / 100, y.cash.financing.drawings / 100, y.receipts.map(l => l.label), y.span],
    [100000, 50000, 5000, 50000, 50000, 15000, ['Sales'], { from: '2026-04', to: '2026-06' }]);
  eq('business: the money that moved is the accounts\' change', y.cash.net / 100, 100000 - 30000 - 20000 - 5000 - 15000 + 50000);
}

// ── A month's statements as a copy carries them (1.15.0) ───────────────────
{
  const wb = L.bookWallet({ entries: [inn(50000, 'Salary', 'NEFT/SAMPLE EMPLOYER', { id: 'st-1', date: '2026-11-01' }), out(8000, 'Groceries', 'SAMPLE MART', { id: 'st-2', date: '2026-11-03' })], anchors, today: '2026-12-04' });
  const waits = L.NO_WAITS;
  const status = { covered: false, closed: false, reopened: false, revised: false };
  const base = { book: wb, plan: { lines: { 'group:Food & Everyday Living': { limit: 10000 } }, fields: {} }, month: '2026-11', today: '2026-12-04', status, waitsOf: () => waits, statements: [], nameOf: () => 'HDFC Bank' };
  const bal = L.monthStatements({ ...base, level: 'balances' });
  eq('statements: Balances carries net worth only, its lines without accounts', [Object.keys(bal).sort(), bal.nw.total, bal.nw.assets.lines.every(l => l.accounts.length === 0), bal.asOf, bal.running],
    [['asOf', 'bridge', 'month', 'nw', 'running', 'status', 'waits'], bal.nw.total, true, '2026-11-30', false]);
  const sum = L.monthStatements({ ...base, level: 'summary' });
  eq('statements: Summary adds cash flow and budget', [sum.cf.moneyIn.total, sum.cf.spending.total, sum.budget.report.spent, sum.budget.over], [50000, 8000, 8000, true]);
}

console.log(`${checks - failures} of ${checks} checks passed`);
if (failures) { console.log(`${failures} failed`); process.exit(1); }
