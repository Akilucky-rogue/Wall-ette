#!/usr/bin/env node
/**
 * Left to spend (services/leftToSpend.ts, services/ledger/left.ts).
 *
 * Books made-up wallets with the real ledger and checks that:
 *   - with a confirmed pay, the period runs from the last pay to the next
 *   - what came in, what was spent, what left without being spent, bills
 *     still to come and the savings goal add up to what's left, per day
 *   - money between your own accounts is left out both ways, and so is what
 *     an employer pays back
 *   - investing counts toward the savings goal, and so does an investment
 *     still to come, so it isn't set aside twice and paying it changes nothing
 *   - a weekly bill counts each time it falls in the period; a bill a few
 *     days late still counts, a long-stopped one doesn't; cash taken out isn't
 *     a bill
 *   - a budget line marked fixed and not paid yet is a bill, once: with a
 *     repeating payment on it, only what that payment doesn't cover
 *   - without a known pay the period is the calendar month; a late pay gives
 *     one day left; nothing in yet gives nothing to show
 *   - a figure from entries several days old says so
 *   - (1.13.0) a loan paid out isn't what came in; a repayment has left the
 *     account, and an EMI still to come is set aside as a bill
 *   - (24 Dec 2026) money that left without being spent is named by what it was
 *   - (26 Dec 2026) a card purchase counts on the day, its bill never again;
 *     your share of what a friend paid counts when they pay, paying them back
 *     never again; sorting a payment moves nothing; on 300 random wallets the
 *     sum is the change in cash and bank, less what was borrowed and what's
 *     newly owed on cards and to friends, and Money in and Spent are Cash flow's
 *
 * Usage (after `npm ci`):
 *   node scripts/check-left-to-spend.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.TZ = 'Asia/Kolkata';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-left-'));
const src = (...path) => JSON.stringify(join(root, 'services', ...path));
writeFileSync(join(tmp, 'entry.ts'), [
  `export * from ${src('leftToSpend.ts')};`,
  `export * from ${src('ledger', 'left.ts')};`,
  `export { bookWallet } from ${src('ledger', 'wallet.ts')};`,
  `export { countWallet } from ${src('ledger', 'counting.ts')};`,
  `export { cashFlow } from ${src('ledger', 'reports.ts')};`,
  `export { accountKey, cardKey } from ${src('accounts.ts')};`,
  `export { cardPaymentPairs, ownTransferPairs } from ${src('ownTransfers.ts')};`,
].join('\n'));
const bundle = join(tmp, 'left.mjs');
await build({ entryPoints: [join(tmp, 'entry.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const L = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; if (failures <= 40) console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const NOW = new Date(2026, 10, 23, 18, 0); // Mon 23 Nov 2026
const BANK = L.accountKey('HDFC Bank', '1234'), CARD = L.cardKey('ICICI Bank', '9012');
const anchors = {
  [BANK]: { bank: 'HDFC Bank', last4: '1234', opening: 40000, asOf: '2026-01-01' },
  [CARD]: { bank: 'ICICI Bank', last4: '9012', opening: 0, asOf: '2026-01-01' },
};
let seq = 0;
const tx = (date, type, amount, category, merchant, extra = {}) => ({ id: `t${++seq}`, date, type, amount, category, merchant, note: '', account: BANK, ...extra });
const out = (d, a, c, m, extra) => tx(d, 'EXPENSE', a, c, m, extra);
const inc = (d, a, c, m, extra) => tx(d, 'INCOME', a, c, m, extra);
// "MOM" is family, "SELF" is your own account, "SAMPLE LENDER" is a loan, "WORK TRIP" is paid back by an employer.
const rules = [
  { id: 'r1', match: 'mom', kind: 'family' }, { id: 'r2', match: 'self savings', kind: 'mine' },
  { id: 'r3', match: 'sample lender', kind: 'loan', out: 'OUT-071' }, { id: 'r4', match: 'work trip', kind: 'ignore' },
];
const dayOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** What's left for a list of entries, from its books as the wallet makes them (context/WalletContext.tsx). */
function left(entries, { now = NOW, input = {}, ...options } = {}) {
  const ownPairs = new Map([...L.ownTransferPairs(entries, anchors), ...L.cardPaymentPairs(entries, anchors)]);
  const book = L.bookWallet({ entries, anchors, rules, ownPairs, today: dayOf(now), ...input });
  const owed = input.splitz?.owed ?? [];
  const c = L.countWallet(book, entries, owed);
  return L.leftToSpend({ book, transactions: c.shown, owed, flowOf: c.flowOf, savingsGoal: 0, now, ...options });
}
const salary = d => inc(d, 85000, 'Salary', 'NEFT/N312/NORTHWIND LABS PVT LTD/HDFC0000123');
const netflix = d => out(d, 649, 'Streaming', 'UPI/DR/62000000001/NETFLIX COM/ICIC/netflix@icici/UPI');
const rent = d => out(d, 22000, 'Rent', 'IMPS/P2A/512000000005/SUNRISE HOMES/ICIC0000456');

// ── Pay to pay ─────────────────────────────────────────────────────────────
{
  const list = [
    salary('2026-09-01'), salary('2026-10-01'), salary('2026-11-01'),
    netflix('2026-08-25'), netflix('2026-09-25'), netflix('2026-10-25'),
    rent('2026-09-03'), rent('2026-10-03'), rent('2026-11-03'),
    out('2026-11-10', 6000, 'Groceries', 'UPI/DR/1/FRESHMART/x/y'),
    out('2026-11-20', 22000, 'Shopping', 'UPI/DR/2/DECATHLON/x/y'),
    out('2026-11-05', 10000, 'Family', 'UPI/DR/3/MOM/x/y'),
    out('2026-11-18', 5000, 'Investment', 'NACH/DR/MF SIP/BLUECHIP FUND'),
    out('2026-11-02', 20000, 'Transfer Out', 'IFT/4/SELF SAVINGS/1'),
    inc('2026-11-12', 20000, 'Transfer In', 'IFT/5/SELF SAVINGS/1'),
    out('2026-10-28', 3000, 'Dining', 'UPI/DR/6/CAFE/x/y'), // before this pay
  ];
  const r = left(list, { savingsGoal: 20000 });
  eq('pay: basis and period', [r.basis, r.from, r.until, r.daysLeft], ['pay', '2026-11-01', '2026-12-01', 8]);
  eq('pay: money in (own account left out)', [r.moneyIn, r.otherIn], [85000, 0]);
  eq('pay: spent since pay, support for family with it as in Cash flow', r.spent, 22000 + 6000 + 22000 + 10000);
  eq('pay: invested', [r.moved, r.movedBy], [5000, { investment: 5000 }]);
  eq('pay: bills to come (Netflix on the 25th, not rent on 3 Dec)', r.bills.map(b => [b.due, b.amount]), [['2026-11-25', 649]]);
  eq('pay: the goal less what was invested', r.toSetAside, 15000);
  eq('pay: left', r.left, 85000 - 60000 - 5000 - 649 - 15000);
  eq('pay: per day', Math.round(r.perDay), Math.round(4351 / 8));
  eq('pay: not behind, not late', [r.behind, r.payLate], [false, false]);
  eq('pay: share used', Math.round(r.used * 100), Math.round(((60000 + 5000 + 649 + 15000) / 85000) * 100));

  const noGoal = left(list);
  eq('no goal: nothing set aside', [noGoal.toSetAside, noGoal.left], [0, 85000 - 60000 - 5000 - 649]);
  eq('goal below what was invested: nothing more set aside', left(list, { savingsGoal: 3000 }).toSetAside, 0);

  const over = left([...list, out('2026-11-22', 9000, 'Travel', 'UPI/DR/7/AIRLINE/x/y')], { savingsGoal: 20000 });
  eq('over: negative, nothing per day', [over.left, over.perDay], [4351 - 9000, 0]);

  const behind = left(list.filter(t => t.date <= '2026-11-18'));
  eq('behind: newest entry several days old', [behind.newest, behind.behind], ['2026-11-18', true]);
}

// ── Bills: weekly, late, stopped, cash ─────────────────────────────────────
{
  const maid = d => out(d, 1500, 'Household', 'UPI/DR/8/HOUSE HELP/x/y');
  const list = [
    salary('2026-10-01'), salary('2026-11-01'),
    ...['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16'].map(maid), // weekly: next 23 Nov, then 30 Nov
    netflix('2026-08-20'), netflix('2026-09-20'), netflix('2026-10-20'), // due 20 Nov, 3 days late
    ...['2026-05-15', '2026-06-15', '2026-07-15'].map(d => out(d, 299, 'Streaming', 'UPI/DR/9/OLD SUB/x/y')), // stopped
    ...['2026-08-28', '2026-09-28', '2026-10-28'].map(d => out(d, 3000, 'Cash Withdrawal', 'ATW/NFS/MG ROAD')), // cash, monthly
  ];
  const r = left(list);
  eq('bills: weekly twice, late one today, stopped one out, cash not a bill', r.bills.map(b => [b.due, b.amount]),
    [['2026-11-23', 1500], ['2026-11-23', 649], ['2026-11-30', 1500]]);
  eq('bills: the late one says when it was due', r.bills.map(b => b.wasDue), [null, '2026-11-20', null]);
}

// ── Without a known pay; pay late; nothing in ──────────────────────────────
{
  const freelance = [inc('2026-11-04', 30000, 'Freelance', 'NEFT/N9/CLIENT CO/HDFC0000001'), out('2026-11-06', 4000, 'Dining', 'x')];
  const m = left(freelance);
  eq('month: no pay known', [m.basis, m.from, m.until, m.daysLeft, m.left], ['month', '2026-11-01', '2026-12-01', 8, 26000]);

  const l = left([salary('2026-09-20'), salary('2026-10-20'), out('2026-11-01', 1000, 'Dining', 'x')]);
  eq('late pay: one day left', [l.basis, l.payLate, l.daysLeft, l.until], ['pay', true, 1, '2026-11-24']);

  const e = left([salary('2026-08-01'), salary('2026-09-01'), salary('2026-10-01'), salary('2026-10-30'), out('2026-11-03', 1000, 'Dining', 'x')]);
  eq('early pay: still this month\'s', [e.payLate, e.from, e.until], [false, '2026-10-30', '2026-12-01']);

  eq('nothing in: nothing to show', left([out('2026-11-06', 4000, 'Dining', 'x')]), null);
  eq('empty wallet', left([]), null);
  const first = left([inc('2026-11-04', 30000, 'Transfer In', 'NEFT/N9/SOMEONE'), out('2026-11-06', 4000, 'Dining', 'x')]);
  eq('money in that nobody has sorted is something to divide', [first.moneyIn, first.otherIn, L.otherInWords(first), first.left], [0, 30000, 'Still to sort', 26000]);
}

// ── Cash (1.8.0) ───────────────────────────────────────────────────────────
{
  // Counted, a withdrawal moves money to Cash: still yours. What's spent from Cash, or found gone, counts.
  const base = [salary('2026-11-01'), out('2026-11-02', 1000, 'Dining', 'x')];
  const cashAnchors = { ...anchors, cash: { bank: 'Cash', last4: '', opening: 500, asOf: '2026-11-01', added: true } };
  const withdrawal = out('2026-11-05', 3000, 'Cash Withdrawal', 'ATM WDL');
  const tea = out('2026-11-06', 60, 'Coffee', 'Tea stall', { account: 'cash' });
  const without = left(base);
  const withCash = left([...base, withdrawal, tea], { input: { anchors: cashAnchors } });
  eq('cash: a withdrawal changes nothing; spending from Cash counts',
    [withCash.moneyIn, withCash.spent, withCash.moved, withCash.left], [without.moneyIn, without.spent + 60, without.moved, without.left - 60]);
  const counted = left([...base, withdrawal, tea], { input: { anchors: cashAnchors, counts: [{ account: 'cash', date: '2026-11-20', amount: 2440 }] } });
  eq('cash: what a count found gone is spent', [counted.spent, counted.left], [without.spent + 60 + 1000, without.left - 1060]);
  const more = left([...base, withdrawal, tea], { input: { anchors: cashAnchors, counts: [{ account: 'cash', date: '2026-11-20', amount: 9000 }] } });
  eq('cash: more in hand than the books say isn\'t money in', more.left, without.left - 60);
}

// ── Pay day (1.8.0) ────────────────────────────────────────────────────────
{
  const list = [inc('2026-10-25', 60000, 'Transfer In', 'NEFT/EMPLOYER'), out('2026-11-02', 1000, 'Dining', 'x')];
  const l = left(list, { payDay: 25 });
  eq('pay day: from the last one to the next', [l.basis, l.from, l.until, l.daysLeft], ['payday', '2026-10-25', '2026-11-25', 2]);
  eq('pay day: what came in since then counts', l.moneyIn + l.otherIn, 60000);
  const first = left([inc('2026-11-01', 5000, 'Transfer In', 'x')], { payDay: 1 });
  eq('pay day on the 1st: this month to next', [first.basis, first.from, first.until], ['payday', '2026-11-01', '2026-12-01']);
  const feb = left([inc('2027-01-31', 5000, 'Transfer In', 'x')], { payDay: 31, now: new Date(2027, 1, 10, 12) });
  eq('pay day 31: a short month pays on its last day', [feb.from, feb.until], ['2027-01-31', '2027-02-28']);
  const dec = left([inc('2026-12-20', 5000, 'Transfer In', 'x')], { payDay: 20, now: new Date(2026, 11, 28, 12) });
  eq('pay day in December: until January', [dec.from, dec.until], ['2026-12-20', '2027-01-20']);
  const seen = [salary('2026-09-01'), salary('2026-10-01'), salary('2026-11-01'), out('2026-11-03', 500, 'Dining', 'x')];
  eq('a confirmed pay wins over the day given', left(seen, { payDay: 25 }).basis, 'pay');
  eq('no pay day: the calendar month', left(list.slice(1).concat(inc('2026-11-01', 100, 'Transfer In', 'x')), { payDay: null }).basis, 'month');
  // 1.15.0: a setting in Vault › Budget, the calendar month or from pay day.
  const asMonth = left(seen, { payDay: 25, from: 'month' });
  eq('counting by the month: a confirmed pay and a pay day both left aside', [asMonth.basis, asMonth.from, asMonth.until], ['month', '2026-11-01', '2026-12-01']);
  eq('counting by the month: only this month\'s money in', asMonth.moneyIn, 85000);
  eq('counting from pay day: as before', left(seen, { payDay: 25, from: 'payday' }).basis, 'pay');
}

// ── Loans (1.13.0): borrowing isn't pay; repaying has left the account ──────
{
  const emi = d => out(d, 9000, 'Loan & EMI', 'NACH/SAMPLE LENDER/EMI');
  const list = [
    salary('2026-09-01'), salary('2026-10-01'), salary('2026-11-01'),
    inc('2026-11-04', 200000, 'Transfer In', 'NEFT/CR/SAMPLE LENDER/LOAN DISB'),
    emi('2026-09-07'), emi('2026-10-07'), emi('2026-11-07'),
    out('2026-11-05', 10000, 'Family', 'UPI/DR/3/MOM/x/y'),
  ];
  const r = left(list);
  eq('loan: a loan paid out isn\'t what came in', [r.moneyIn, r.otherIn], [85000, 0]);
  eq('loan: an EMI paid is repaid, though its interest isn\'t split yet', [r.moved, r.movedBy, L.movedWords(r)], [9000, { loan: 9000 }, 'Repaid']);
  eq('loan: the next EMI is in December, after this pay period', r.bills.length, 0);
  const early = left(list.filter(t => t.date !== '2026-11-07'), { now: new Date(2026, 10, 5, 12) });
  eq('loan: an EMI due before the period ends is set aside as a bill', early.bills.map(b => [b.due, b.amount]), [['2026-11-06', 9000]]);
  // Split into interest and principal, the same money has gone.
  const terms = [{ id: 'l1', account: 'liability:personalLoan:sample', label: 'Sample loan', principal: 200000, rate: 12, months: 24, firstEmi: '2026-09-07' }];
  const split = left(list, { input: { loans: terms, rules: rules.map(x => (x.id === 'r3' ? { ...x, account: 'liability:personalLoan:sample' } : x)), clearings: [
    { id: 'c1', entries: [list[6].id], by: 'evidence', date: '2026-11-07', parts: [{ key: 'expense:OUT-082', amount: 2000 }, { key: 'liability:personalLoan:sample', amount: 7000 }] },
  ] } });
  eq('loan: split or not, what\'s left is the same', split.left, r.left);
  // An overdraft drawn and paid back in the month: what it paid for has counted already.
  const od = left([salary('2026-11-01'), inc('2026-11-10', 5000, 'Transfer In', 'OD DRAWN', { field: 'IN-040' }), out('2026-11-11', 5000, 'Groceries', 'FRESHMART'), out('2026-11-20', 5000, 'Transfer Out', 'OD REPAID', { field: 'OUT-079' })]);
  eq('loan: an overdraft paid back doesn\'t count the same spending twice', [od.spent, od.moved, od.left], [5000, 0, 80000]);
}

// ── A budget's fixed lines (26 Dec 2026) ───────────────────────────────────
{
  const support = d => out(d, 15000, 'Transfer Out', 'IMPS/P2A/2/MOM');
  const list = [salary('2026-09-01'), salary('2026-10-01'), salary('2026-11-01'), rent('2026-09-03'), rent('2026-10-03'), rent('2026-11-03'),
    support('2026-08-26'), support('2026-09-26'), support('2026-10-26')];
  const fixed = lines => ({ lines: Object.fromEntries(Object.entries(lines).map(([k, limit]) => [k, { limit, fixed: true }])), fields: {} });
  const named = r => r.bills.map(b => [b.due, b.name.includes('MOM') ? 'MOM' : b.name, b.amount]);
  eq('fixed: a line whose payment repeats is that payment, once', named(left(list, { plan: fixed({ 'line:OUT-043': 15000, 'group:Housing & Utilities': 22000 }) })), [['2026-11-26', 'MOM', 15000]]);
  eq('fixed: what the payment doesn\'t cover is still due', named(left(list, { plan: fixed({ 'line:OUT-043': 18000 }) })), [['2026-11-26', 'MOM', 15000], [null, 'Family Support', 3000]]);
  eq('fixed: a line with nothing on it yet is due in full', named(left(list, { plan: fixed({ 'group:Household Staff': 6000 }) })), [['2026-11-26', 'MOM', 15000], [null, 'Household Staff', 6000]]);
  eq('fixed: a limit that isn\'t fixed is no bill', named(left(list, { plan: { lines: { 'group:Household Staff': { limit: 6000 } }, fields: {} } })), [['2026-11-26', 'MOM', 15000]]);
  // Paid on the 25th of each month: on the 23rd the period ends before the support goes out on the 26th.
  const before = left([inc('2026-10-25', 85000, 'Salary', 'PAY'), ...list.filter(t => t.type === 'EXPENSE')], { payDay: 25, from: 'payday', plan: fixed({ 'line:OUT-043': 15000 }) });
  eq('fixed: a payment due after the next pay isn\'t set aside from this one', [before.until, named(before)], ['2026-11-25', []]);
  const late = left([salary('2026-09-20'), salary('2026-10-20')], { plan: fixed({ 'group:Household Staff': 6000 }) });
  eq('fixed: with the pay late, only today counts', [late.payLate, late.bills.length], [true, 0]);
  const loan = left([...list, out('2026-11-07', 9000, 'Loan & EMI', 'NACH/SAMPLE LENDER/EMI')], { plan: fixed({ 'group:Interest & Financing Costs': 3000 }) });
  eq('fixed: an EMI paid covers its interest line before it\'s split', named(loan), [['2026-11-26', 'MOM', 15000]]);
}

// ── Paying what was set aside changes nothing (26 Dec 2026) ─────────────────
{
  const sip = d => out(d, 5000, 'Investment', 'NACH/DR/MF SIP/BLUECHIP FUND');
  const base = [salary('2026-11-01'), sip('2026-08-27'), sip('2026-09-27'), sip('2026-10-27')];
  const before = left(base, { savingsGoal: 20000 }), after = left([...base, sip('2026-11-27')], { savingsGoal: 20000, now: new Date(2026, 10, 27, 18) });
  eq('an investment still to come counts toward the goal', [before.billsTotal, before.toSetAside, before.left], [5000, 15000, 65000]);
  eq('…and paying it leaves the figure where it was', [after.billsTotal, after.toSetAside, after.left], [0, 15000, 65000]);
}

// ── Sorting changes nothing (26 Dec 2026) ───────────────────────────────────
{
  const base = [salary('2026-11-01'), out('2026-11-14', 1800, 'Transfer Out', 'UPI/DR/1/ASHA RAO', { id: 'out' }), inc('2026-11-16', 2000, 'Transfer In', 'UPI/CR/2/MEERA NAIR', { id: 'in' })];
  const as = fields => left(base.map(t => (fields[t.id] ? { ...t, field: fields[t.id] } : t)));
  const waiting = as({});
  eq('to sort: counted both ways, each said', [waiting.otherInBy, waiting.movedBy, waiting.left], [{ unsorted: 2000 }, { unsorted: 1800 }, 85200]);
  eq('sorted as spending, an investment or money lent: the same left', [as({ out: 'OUT-001' }).left, as({ out: 'OUT-054' }).left, as({ out: 'OUT-067' }).left], [85200, 85200, 85200]);
  eq('sorted as a gift, or a loan paid back to you: the same left', [as({ in: 'IN-016' }).left, as({ in: 'IN-041' }).left], [85200, 85200]);
  eq('sorted as your own money or borrowed: it was never yours to spend', [as({ in: 'TR-001' }).left, as({ in: 'IN-036' }).left], [83200, 83200]);
}

// ── Cards and friends count once (26 Dec 2026) ──────────────────────────────
{
  const swipe = (d, a) => out(d, a, 'Shopping', 'CROMA', { account: CARD });
  const list = [salary('2026-10-01'), salary('2026-11-01'), swipe('2026-10-18', 4000), swipe('2026-11-12', 3200),
    out('2026-11-15', 4000, 'Credit Card', 'BILLPAY ICICI CARD XX9012'), inc('2026-11-16', 4000, 'Credit Card', 'PAYMENT RECEIVED THANK YOU', { account: CARD })];
  const r = left(list);
  eq('card: this month\'s swipe, not the bill for last month\'s', [r.spent, r.moved, r.left], [3200, 0, 81800]);
  const waiting = left(list.filter(t => t.account !== CARD), { input: { anchors: { [BANK]: anchors[BANK] } } });
  eq('card: with no statement from it, the bill has left the account', [waiting.spent, waiting.moved, L.movedWords(waiting)], [0, 4000, 'Repaid']);

  const dinner = out('2026-11-21', 4800, 'Dining', 'BEACH SHACK', { id: 'dinner', hub: { group: 'g', item: 'd', kind: 'expense' } });
  const back = inc('2026-11-22', 3200, 'Transfer In', 'RAVI', { hub: { group: 'g', item: 'b', kind: 'settle' } });
  const theirs = d => ({ id: `hub:g:${d}`, amount: 800, type: 'EXPENSE', category: 'Transport', date: d, merchant: 'Scooter', hub: { group: 'g', item: d, kind: 'expense' }, hubPart: 'owed' });
  const settle = out('2026-11-22', 800, 'Transfer Out', 'RAVI', { hub: { group: 'g', item: 's', kind: 'settle' } });
  const shares = new Map([['dinner', 1600]]);
  const of = (extra, owed = []) => left([salary('2026-11-01'), ...extra], { input: { splitz: { shares, owed } } });
  eq('friends: your share is spent, theirs is lent until it comes back', [of([dinner]).spent, of([dinner]).movedBy, of([dinner]).left, of([dinner, back]).left], [1600, { lent: 3200 }, 80200, 83400]);
  const share = of([], [theirs('2026-11-20')]);
  eq('friends: your share of what they paid counts when they pay', [share.spent, share.left], [800, 84200]);
  eq('…and paying it back doesn\'t count it again', of([settle], [theirs('2026-11-20')]).left, 84200);
  eq('…nor when they paid last month: it counted then', of([settle], [theirs('2026-10-20')]).left, 85000);
  const flat = of([], ['2026-08-28', '2026-09-28', '2026-10-28'].map(theirs));
  eq('friends: a share that repeats is a bill to come', flat.bills.map(b => [b.due, b.amount]), [['2026-11-28', 800]]);
}

// ── What passes through, and what comes back ────────────────────────────────
{
  const trip = [salary('2026-11-01'), out('2026-11-08', 7000, 'Travel', 'WORK TRIP HOTEL'), inc('2026-11-20', 5000, 'Transfer In', 'WORK TRIP REFUND')];
  eq('an employer\'s expense is left out both ways', [left(trip).moved, left(trip).otherIn, left(trip).left], [0, 0, 85000]);
  const sold = left([salary('2026-11-01'), out('2026-11-05', 5000, 'Investment', 'NACH/DR/MF SIP/BLUECHIP FUND'), inc('2026-11-15', 30000, 'Redemption proceeds', 'NEFT/BLUECHIP MF REDEMPTION')], { savingsGoal: 10000 });
  eq('more sold than invested came out of investments, and the goal is still to set aside', [sold.moneyIn, sold.otherInBy, L.otherInWords(sold), sold.toSetAside, sold.left], [85000, { investment: 25000 }, 'Taken out of investments', 10000, 100000]);
  const taxed = left([inc('2026-11-01', 76500, 'Salary', 'PAY', { parts: { tds: 8500 } })]);
  eq('tax deducted: in the pay, and gone', [taxed.moneyIn, taxed.movedBy, L.movedWords(taxed), taxed.left], [85000, { tax: 8500 }, 'Deducted as tax', 76500]);
  const gold = left([salary('2026-11-01'), out('2026-11-12', 20000, 'Investment', 'SAMPLE JEWELLERS', { account: CARD, field: 'OUT-059' })]);
  eq('gold bought on the card is money gone the day it\'s bought', [gold.movedBy, gold.left], [{ investment: 20000 }, 65000]);
  const valued = left([salary('2026-11-01')], { input: { valuations: [
    { id: 'v1', account: 'asset:holding:shares', value: 50000, date: '2026-11-05', basis: 'estimate' }, { id: 'v2', account: 'asset:holding:shares', value: 60000, date: '2026-11-20', basis: 'estimate' },
    { id: 'v3', account: 'liability:homeLoan:sample', value: 900000, date: '2026-11-05', basis: 'statement' }, { id: 'v4', account: 'liability:homeLoan:sample', value: 890000, date: '2026-11-20', basis: 'statement' },
  ] } });
  eq('a value or a balance typed in moves no money', [valued.moneyIn, valued.otherIn, valued.moved, valued.left], [85000, 0, 0, 85000]);
  const refund = left([salary('2026-11-01'), out('2026-10-28', 3000, 'Shopping', 'AJIO'), inc('2026-11-04', 3000, 'Refunds', 'AJIO REFUND')]);
  eq('a refund of last month\'s spending comes off this month\'s', [refund.spent, refund.left], [-3000, 88000]);
}

// ── In the right words (24 Dec 2026) ────────────────────────────────────────
{
  const of = (...kinds) => left([salary('2026-11-01'), ...kinds.map(([field, a], i) => out(`2026-11-${String(10 + i).padStart(2, '0')}`, a, 'Transfer Out', `PAYEE ${i}`, { field }))]);
  const invested = of(['OUT-054', 10000], ['OUT-090', 7300], ['OUT-090', 2400], ['OUT-090', 1800]);
  eq('moved: how much of each kind', invested.movedBy, { investment: 10000, unsorted: 11500 });
  eq('moved: the kinds add up to what moved', Object.values(invested.movedBy).reduce((s, v) => s + v, 0), invested.moved);
  eq('moved: unsorted payments are not family', L.movedWords(invested), 'Invested and still to sort');
  eq('moved: only unsorted', L.movedWords(of(['OUT-090', 500])), 'Still to sort');
  eq('moved: family support is spending, a loan to family is lent', [of(['OUT-043', 5000]).moved, L.movedWords(of(['OUT-066', 5000]))], [0, 'Lent']);
  eq('moved: several, in order', L.movedWords(of(['OUT-071', 9000], ['OUT-054', 5000], ['OUT-067', 5000])), 'Invested, repaid and lent');
  eq('moved: a business owner\'s drawings', L.movedWords(of(['B-DRW', 20000])), 'Taken out by the owner');
  eq('moved: nothing', [of().movedBy, L.movedWords(of())], [{}, '']);
  eq('in one line', L.leftInWords(left([salary('2026-11-01'), out('2026-11-10', 5000, 'Investment', 'NACH/DR/MF SIP/BLUECHIP FUND')], { savingsGoal: 8000 }), n => `₹${n}`),
    'Money in ₹85000 − spent ₹0 − invested ₹5000 − savings goal ₹3000');
}

// ── 300 random wallets: the same money, worked out from the cash ────────────
{
  let seed = 2612;
  const rnd = () => { // mulberry32
    seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const pick = list => list[Math.floor(rnd() * list.length)];
  const day = () => `2026-${pick(['09', '10', '11'])}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
  const money = most => Math.round(rnd() * most * 100) / 100 + 0.01;
  const OUT = ['OUT-001', 'OUT-005', 'OUT-043', 'OUT-046', 'OUT-054', 'OUT-064', 'OUT-066', 'OUT-067', 'OUT-069', 'OUT-070', 'OUT-071', 'OUT-075', 'OUT-079', 'OUT-090', 'TR-001', 'TR-002', 'TR-004', 'TR-010', 'B-DRW', undefined];
  const IN = ['IN-001', 'IN-016', 'IN-021', 'IN-028', 'IN-036', 'IN-040', 'IN-041', 'IN-043', 'IN-044', 'IN-045', 'IN-048', 'IN-053', 'TR-001', 'TR-003', 'B-CAP', undefined];
  let good = 0;
  for (let w = 0; w < 300; w++) {
    const entries = [], owed = [], shares = new Map();
    for (let i = 0, count = 10 + Math.floor(rnd() * 60); i < count; i++) {
      const isOut = rnd() < 0.6;
      const field = pick(isOut ? OUT : IN);
      const t = tx(day(), isOut ? 'EXPENSE' : 'INCOME', money(40000), isOut ? 'Shopping' : 'Gifts', pick(['SHOP A', 'PERSON B', 'LENDER C']), { ...(field ? { field } : {}), account: rnd() < 0.25 ? CARD : BANK });
      if (t.field === 'IN-001' && rnd() < 0.5) t.parts = { tds: Math.round(t.amount * 10) / 100 };
      if (isOut && !field && rnd() < 0.5) { t.hub = { group: 'g', item: `i${i}`, kind: 'expense' }; shares.set(t.id, Math.round(t.amount * rnd() * 100) / 100); }
      else if (!field && rnd() < 0.3) t.hub = { group: 'g', item: `s${i}`, kind: 'settle' };
      entries.push(t);
    }
    for (let i = 0; i < rnd() * 5; i++) owed.push({ id: `hub:g:${w}-${i}`, amount: money(5000), type: 'EXPENSE', category: 'Dining', date: day(), merchant: 'Theirs', hubPart: 'owed', hub: { group: 'g', item: `o${i}`, kind: 'expense' } });
    const deposits = rnd() < 0.3 ? [{ id: 'd1', account: 'asset:holding:bankFd:sample', label: 'Sample FD', principal: 100000, rate: 7, start: '2026-09-10', maturity: '2027-09-10' }] : [];
    const tds = rnd() < 0.3 ? [{ id: 'x', year: '2026-27', kind: 'salary', tds: 12000, source: 'ais' }] : [];
    const book = L.bookWallet({ entries, anchors, today: '2026-11-23', splitz: { shares, owed }, deposits, tds, counts: rnd() < 0.3 ? [{ account: 'cash', date: '2026-11-15', amount: money(3000) }] : [] });
    const from = pick(['2026-11-01', '2026-10-25']), to = '2026-11-23';

    // By the cash: what bank and cash changed by, without openings, less what was borrowed (beyond what the same
    // loan was repaid), what an employer owes, what the cards are owed and what friends are newly owed.
    const paise = { cash: 0, away: 0 };
    const loans = new Map();
    const byEvent = new Map();
    for (const p of book.postings) if (p.date >= from && p.date <= to) byEvent.set(p.event, [...(byEvent.get(p.event) ?? []), p]);
    for (const list of byEvent.values()) {
      const liquid = list.filter(p => p.account.cls === 'liquid');
      for (const p of list) {
        const { key, cls, type } = p.account, brought = p.cr - p.dr;
        if (cls === 'liquid') paise.cash -= brought;
        if ((key === 'equity:opening' && liquid.length) || key.startsWith('asset:receivable:reimbursement') || type === 'L-014') paise.away += brought;
        if (cls === 'liability' && type !== 'L-014' && liquid.length) loans.set(key, (loans.get(key) ?? 0) + brought);
      }
    }
    for (const v of loans.values()) paise.away += Math.max(0, v);
    const friends = until => -book.postings.filter(p => p.account.key === 'asset:receivable:sharedExpense' && p.date <= until).reduce((s, p) => s + p.dr - p.cr, 0);
    paise.away += Math.max(0, friends(to)) - Math.max(0, friends(from === '2026-11-01' ? '2026-10-31' : '2026-10-24'));

    const before = failures;
    const m = L.moneyOf(book, from, to), cf = L.cashFlow(book, from, to);
    eq(`wallet ${w}: what came and went is the change in cash, less what isn't yours`, Math.round((m.moneyIn + m.otherIn - m.spent - m.moved) * 100), paise.cash - paise.away);
    eq(`wallet ${w}: Money in and Spent are Cash flow's`, [m.moneyIn, m.spent], [cf.moneyIn.total, cf.spending.total]);
    const sum = by => Math.round(Object.values(by).reduce((s, v) => s + v, 0) * 100);
    eq(`wallet ${w}: each line is its kinds added up`, [sum(m.otherInBy), sum(m.movedBy)], [Math.round(m.otherIn * 100), Math.round(m.moved * 100)]);
    if (failures === before) good++;
  }
  eq('random wallets: all 300 hold', good, 300);
}

console.log(`${checks - failures}/${checks} left-to-spend checks passed`);
if (failures) process.exit(1);
