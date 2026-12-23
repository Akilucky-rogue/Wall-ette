#!/usr/bin/env node
/**
 * The ledger (services/ledger), 1.15.0: the owner's booking framework as tests.
 *
 * Checks that:
 *   - the 36 Booking Examples post exactly the sheet's lines, in its order,
 *     and give the Checks sheet's income, spending, cash change and net worth
 *     change; each balances (I-1) and its bridge holds (I-5); all 36 together
 *     give the sheet's totals
 *   - booked together they leave the right accounts open: net worth to the
 *     paisa, Provisional while a clearing account is open, nothing cleared
 *     past zero (I-6)
 *   - every field of the chart, posted on its own, counts as income or
 *     spending the way its row says it does
 *   - the templates the examples don't reach: a sale at a gain and at a loss
 *     (from the gain or from the cost), a tax refund with interest, a card's
 *     refund, fee and EMI, a card bill before its statement, an opening loan,
 *     a value going down, TDS, a write-off, a business's capital and
 *     drawings, a bond bought with accrued interest, a property with stamp
 *     duty, a purchase reversed
 *   - an event that can't be booked, or doesn't balance, is left out and
 *     reported; a clearing account cleared past zero is reported
 *   - the reports (services/ledger/reports.ts) on the examples: Cash Flow's
 *     money in, spending by line (refunds reducing theirs, Family Support on
 *     its own), investing, lending, financing (the card's balance), awaiting
 *     evidence and balances added come to the change in cash; budget
 *     actuals come to Cash Flow's spending; Net Worth's lines come to its
 *     total, with what awaits evidence; the bridge holds
 *   - on 300 random wallets: every event balances, and for the wallet, the
 *     bridge holds, net worth is its accounts added up and the cash change is
 *     its liquid accounts'; each month's Cash Flow ties to its cash, budget
 *     actuals match its spending, Net Worth matches the books and the
 *     bridge holds month by month
 *
 * Usage (after `npm ci`):
 *   node scripts/check-ledger.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-ledger-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'services', 'ledger', 'index.ts'))};`);
const bundle = join(tmp, 'ledger.mjs');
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

const P = rupees => Math.round(rupees * 100); // paise
const R = paise => paise / 100;
const shown = lines => lines.map(l => [l.account.name, L.CLASS_LABEL[l.account.cls], R(l.dr), R(l.cr)]);
const four = m => [R(m.income), R(m.spending), R(m.cash), R(m.worth)];

// ── The accounts of the examples ────────────────────────────────────────────
const XYZ = L.liquid('xyz', 'XYZ Bank');
const PQR = L.liquid('pqr', 'PQR Bank');
const CASH = L.CASH_ON_HAND;
const BROKER = L.brokerLedger();
const CARD = L.card('abc');
const HOME_LOAN = L.liability('homeLoan');

const ev = (id, field, rupees, extra = {}) => ({ id, date: '', field, amount: P(rupees), source: XYZ, status: 'confirmed', ...extra });
const evidence = (id, code, parts, status = 'reconciled') =>
  ({ id, date: '', field: 'ADJ-005', amount: 0, status, lines: L.clearLines(code, parts.map(([account, rupees]) => ({ account, paise: P(rupees) }))) });

// The sheet's events, in its order; amounts in rupees.
const EXAMPLES = [
  ev('OPN000', 'ADJ-001', 5295, { source: undefined, counter: XYZ }),
  ev('SAL001', 'IN-001', 85000),
  ev('UPI002', 'OUT-001', 3000),
  ev('CHQ003', 'OUT-006', 24568),
  ev('GFT004', 'OUT-043', 15000),
  ev('GFT005', 'IN-016', 25000),
  ev('OWN006', 'TR-001', 50000, { counter: PQR, status: 'matched' }),
  ev('ATM007', 'TR-002', 10000, { counter: CASH }),
  ev('CASH008', 'OUT-001', 2000, { source: CASH }),
  ev('DEP009', 'TR-003', 3000, { source: CASH, counter: XYZ }),
  ev('FD010', 'OUT-053', 100000),
  ev('FD011a', 'IN-029', 108000, { status: 'pending' }),
  evidence('FD011b', 'CL-FDM', [[L.holding('corporateFd'), 100000], [L.income('IN-008'), 8000]]),
  ev('BND012', 'IN-030', 105000, { status: 'pending' }),
  ev('BND013a', 'IN-031', 97500, { status: 'pending' }),
  evidence('BND013b', 'CL-BND', [[L.expense('OUT-050'), -100], [L.holding('bond'), 95000], [L.income('IN-009'), 2100], [L.GAIN_REALISED, 500]]),
  ev('LND014', 'OUT-066', 50000),
  ev('BOR015', 'IN-036', 200000, { counter: HOME_LOAN }),
  ev('EMI016a', 'OUT-071', 15000, { status: 'pending' }),
  evidence('EMI016b', 'CL-LOAN', [[HOME_LOAN, 12000], [L.expense('OUT-080'), 3000]]),
  ev('PRE017a', 'OUT-072', 25000, { status: 'pending' }),
  evidence('PRE017b', 'CL-LOAN', [[HOME_LOAN, 25000]]),
  ev('CRD020', 'ADJ-012', 3000, { source: CARD, category: 'OUT-002' }),
  ev('CCR018', 'TR-010', 5000, { counter: CARD }),
  ev('REV019a', 'IN-046', 1000, { direction: 'out', status: 'matched' }),
  ev('REV019b', 'IN-046', 1000, { status: 'matched' }),
  ev('RFD021', 'IN-045', 1499, { category: 'OUT-040' }),
  ev('FDI022', 'IN-008', 9000, { split: { tds: P(1000) } }),
  ev('VAL023', 'ADJ-002', 2000, { source: undefined, counter: L.holding('mutualFund'), delta: P(2000) }),
  ev('AIF024', 'OUT-058', 500000),
  ev('BRK025', 'TR-007', 230000, { source: BROKER, counter: XYZ, status: 'matched' }),
  ev('UNS026', 'IN-053', 100000, { status: 'pending' }),
  ev('SPL027', 'OUT-068', 4000, { split: { own: P(1000) }, category: 'OUT-002' }),
  ev('SPL028', 'IN-042', 3000),
  ev('INS029', 'IN-032', 3036, { status: 'pending' }),
  ev('DIR030', 'IN-003', 30000),
];

// Booking Examples: [account, class, Dr ₹, Cr ₹], line by line.
const LINES = {
  OPN000: [['XYZ Bank', 'Asset (liquid)', 5295, 0], ['Equity: Opening Balances', 'Equity', 0, 5295]],
  SAL001: [['XYZ Bank', 'Asset (liquid)', 85000, 0], ['Income: Salary & Wages', 'Income', 0, 85000]],
  UPI002: [['Expense: Groceries', 'Expense', 3000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 3000]],
  CHQ003: [['Expense: Society Maintenance', 'Expense', 24568, 0], ['XYZ Bank', 'Asset (liquid)', 0, 24568]],
  GFT004: [['Expense: Family Support Given', 'Expense', 15000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 15000]],
  GFT005: [['XYZ Bank', 'Asset (liquid)', 25000, 0], ['Income: Gift Received', 'Income', 0, 25000]],
  OWN006: [['PQR Bank', 'Asset (liquid)', 50000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 50000]],
  ATM007: [['Cash on Hand', 'Asset (liquid)', 10000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 10000]],
  CASH008: [['Expense: Groceries', 'Expense', 2000, 0], ['Cash on Hand', 'Asset (liquid)', 0, 2000]],
  DEP009: [['XYZ Bank', 'Asset (liquid)', 3000, 0], ['Cash on Hand', 'Asset (liquid)', 0, 3000]],
  FD010: [['Holding: Corporate FD', 'Asset', 100000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 100000]],
  FD011a: [['XYZ Bank', 'Asset (liquid)', 108000, 0], ['Clearing: FD Maturity', 'Clearing', 0, 108000]],
  FD011b: [['Clearing: FD Maturity', 'Clearing', 108000, 0], ['Holding: Corporate FD', 'Asset', 0, 100000], ['Income: FD Interest', 'Income', 0, 8000]],
  BND012: [['XYZ Bank', 'Asset (liquid)', 105000, 0], ['Clearing: Bond Receipts', 'Clearing', 0, 105000]],
  BND013a: [['XYZ Bank', 'Asset (liquid)', 97500, 0], ['Clearing: Bond Receipts', 'Clearing', 0, 97500]],
  BND013b: [['Clearing: Bond Receipts', 'Clearing', 97500, 0], ['Expense: Brokerage & Charges', 'Expense', 100, 0], ['Holding: Bond', 'Asset', 0, 95000], ['Income: Bond Interest', 'Income', 0, 2100], ['Gain/Loss: Realised', 'Gain/Loss', 0, 500]],
  LND014: [['Receivable: Loan Given to Family', 'Asset', 50000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 50000]],
  BOR015: [['XYZ Bank', 'Asset (liquid)', 200000, 0], ['Liability: Home Loan', 'Liability', 0, 200000]],
  EMI016a: [['Clearing: Loan Payments', 'Clearing', 15000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 15000]],
  EMI016b: [['Liability: Home Loan', 'Liability', 12000, 0], ['Expense: Home Loan Interest', 'Expense', 3000, 0], ['Clearing: Loan Payments', 'Clearing', 0, 15000]],
  PRE017a: [['Clearing: Loan Payments', 'Clearing', 25000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 25000]],
  PRE017b: [['Liability: Home Loan', 'Liability', 25000, 0], ['Clearing: Loan Payments', 'Clearing', 0, 25000]],
  CRD020: [['Expense: Dining Out', 'Expense', 3000, 0], ['Liability: Credit Card Payable', 'Liability', 0, 3000]],
  CCR018: [['Liability: Credit Card Payable', 'Liability', 5000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 5000]],
  REV019a: [['Clearing: Payment Reversals', 'Clearing', 1000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 1000]],
  REV019b: [['XYZ Bank', 'Asset (liquid)', 1000, 0], ['Clearing: Payment Reversals', 'Clearing', 0, 1000]],
  RFD021: [['XYZ Bank', 'Asset (liquid)', 1499, 0], ['Expense: Subscriptions', 'Expense', 0, 1499]],
  FDI022: [['XYZ Bank', 'Asset (liquid)', 9000, 0], ['Tax Credit Receivable', 'Asset', 1000, 0], ['Income: FD Interest', 'Income', 0, 10000]],
  VAL023: [['Holding: Mutual Fund', 'Asset', 2000, 0], ['Gain/Loss: Unrealised', 'Gain/Loss', 0, 2000]],
  AIF024: [['Holding: AIF', 'Asset', 500000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 500000]],
  BRK025: [['XYZ Bank', 'Asset (liquid)', 230000, 0], ['Broker Ledger', 'Asset (liquid)', 0, 230000]],
  UNS026: [['XYZ Bank', 'Asset (liquid)', 100000, 0], ['Clearing: Unsorted Inflow', 'Clearing', 0, 100000]],
  SPL027: [['Expense: Dining Out', 'Expense', 1000, 0], ['Receivable: Shared Expense', 'Asset', 3000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 4000]],
  SPL028: [['XYZ Bank', 'Asset (liquid)', 3000, 0], ['Receivable: Shared Expense', 'Asset', 0, 3000]],
  INS029: [['XYZ Bank', 'Asset (liquid)', 3036, 0], ['Clearing: Insurance Payouts', 'Clearing', 0, 3036]],
  DIR030: [['XYZ Bank', 'Asset (liquid)', 30000, 0], ['Income: Director Remuneration', 'Income', 0, 30000]],
};

// Checks: expected [income, spending, cash change, net worth change], in rupees.
const EXPECTED = {
  OPN000: [0, 0, 5295, 5295], SAL001: [85000, 0, 85000, 85000], UPI002: [0, 3000, -3000, -3000],
  CHQ003: [0, 24568, -24568, -24568], GFT004: [0, 15000, -15000, -15000], GFT005: [25000, 0, 25000, 25000],
  OWN006: [0, 0, 0, 0], ATM007: [0, 0, 0, 0], CASH008: [0, 2000, -2000, -2000], DEP009: [0, 0, 0, 0],
  FD010: [0, 0, -100000, 0], FD011a: [0, 0, 108000, 0], FD011b: [8000, 0, 0, 8000], BND012: [0, 0, 105000, 0],
  BND013a: [0, 0, 97500, 0], BND013b: [2100, 100, 0, 2500], LND014: [0, 0, -50000, 0], BOR015: [0, 0, 200000, 0],
  EMI016a: [0, 0, -15000, 0], EMI016b: [0, 3000, 0, -3000], PRE017a: [0, 0, -25000, 0], PRE017b: [0, 0, 0, 0],
  CRD020: [0, 3000, 0, -3000], CCR018: [0, 0, -5000, 0], REV019a: [0, 0, -1000, 0], REV019b: [0, 0, 1000, 0],
  RFD021: [0, -1499, 1499, 1499], FDI022: [10000, 0, 9000, 10000], VAL023: [0, 0, 0, 2000], AIF024: [0, 0, -500000, 0],
  BRK025: [0, 0, 0, 0], UNS026: [0, 0, 100000, 0], SPL027: [0, 1000, -4000, -1000], SPL028: [0, 0, 3000, 0],
  INS029: [0, 0, 3036, 0], DIR030: [30000, 0, 30000, 30000],
};

// ── The 36 Booking Examples ─────────────────────────────────────────────────
{
  eq('examples: 36 of them', [EXAMPLES.length, Object.keys(LINES).length, Object.keys(EXPECTED).length], [36, 36, 36]);
  const all = [];
  let passed = 0;
  for (const e of EXAMPLES) {
    const lines = L.post(e);
    all.push(...lines);
    const m = L.measure(lines);
    const before = failures;
    eq(`${e.id}: lines`, shown(lines), LINES[e.id]);
    ok(`${e.id}: balances (I-1)`, L.balanced(lines));
    ok(`${e.id}: bridge (I-5)`, L.bridgeHolds(m));
    eq(`${e.id}: income, spending, cash, net worth`, four(m), EXPECTED[e.id]);
    if (failures === before) passed++;
  }
  eq('examples: all pass', passed, 36);
  const t = L.measure(all);
  // Checks sheet, row Total: Dr 20,62,498; income 1,60,100; spending 50,169; cash 28,762; net worth 1,17,726.
  eq('examples: totals', [R(t.dr), R(t.cr), ...four(t)], [2062498, 2062498, 160100, 50169, 28762, 117726]);
  ok('examples: totals bridge', L.bridgeHolds(t));
}

// ── Booked together ─────────────────────────────────────────────────────────
{
  const dated = EXAMPLES.map((e, i) => ({ ...e, date: `2026-11-${String(i % 28 + 1).padStart(2, '0')}` }));
  // Keep each pair in order across the month's end: day by index, months by position.
  const events = dated.map((e, i) => ({ ...e, date: i < 28 ? e.date : `2026-12-${String(i - 27).padStart(2, '0')}` }));
  const b = L.book(events);
  eq('book: no problems', b.problems, []);
  eq('book: every line posted', b.postings.length, EXAMPLES.reduce((n, e) => n + L.post(e).length, 0));
  const w = L.worth(b);
  eq('book: net worth', R(w.total), 117726);
  ok('book: provisional while bond receipts, unsorted money in and the insurer\'s credit are open', w.provisional);
  const bal = L.balances(b.postings);
  eq('book: open clearing accounts', [...bal].filter(([k, v]) => k.startsWith('clearing:') && v).map(([k, v]) => [k, R(v)]).sort(),
    [['clearing:CL-BND', -105000], ['clearing:CL-INS', -3036], ['clearing:CL-UIN', -100000]]);
  eq('book: cleared accounts are back at zero', ['clearing:CL-FDM', 'clearing:CL-LOAN', 'clearing:CL-REV'].map(k => bal.get(k)), [0, 0, 0]);
  eq('book: home loan after the EMI and the prepayment', R(bal.get(HOME_LOAN.key)), -(200000 - 12000 - 25000));
  eq('book: a card paid 2,000 more than was spent on it holds 2,000 (a debit balance)', R(bal.get(CARD.key)), 2000);
  eq('book: corporate FD gone, bond still held', [bal.get(L.holding('corporateFd').key), R(bal.get(L.holding('bond').key) ?? 0)], [0, -95000]);
  eq('book: cash at hand', R(bal.get(CASH.key)), 10000 - 2000 - 3000);
  eq('book: worth by part', [R(w.liquid), R(w.assets), R(w.clearing), R(w.liabilities)],
    // Assets: the FD placed and repaid; a bond sold that the examples never bought (−95,000); the loan to
    // family; TDS; the fund's rise; the AIF; the dinner's share, given and recovered.
    [R(bal.get(XYZ.key) + bal.get(PQR.key) + bal.get(CASH.key) + bal.get(BROKER.key)),
      100000 - 100000 - 95000 + 50000 + 1000 + 2000 + 500000 + 3000 - 3000, -208036, 163000 - 2000]);
  eq('book: November only', R(L.measure(L.between(b.postings, '2026-11-01', '2026-11-30')).worth), R(L.measure(events.slice(0, 28).flatMap(L.post)).worth));
  eq('book: balance at a date', R(L.balances(b.postings, '2026-11-01').get(XYZ.key)), 5295);
}

// ── Every field counts the way its row says ─────────────────────────────────
{
  const WALLET = L.wallet('w');
  const SWEEP = L.liquid('sweep', 'Sweep FD', 'A-002');
  const TR = {
    'TR-001': [XYZ, PQR], 'TR-002': [XYZ, CASH], 'TR-003': [CASH, XYZ], 'TR-004': [XYZ, WALLET], 'TR-005': [WALLET, XYZ],
    'TR-006': [XYZ, BROKER], 'TR-007': [BROKER, XYZ], 'TR-008': [XYZ, SWEEP], 'TR-009': [XYZ, L.liquid('joint', 'Joint Account')], 'TR-010': [XYZ, CARD],
  };
  const ADJ = {
    'ADJ-001': { counter: XYZ },
    'ADJ-002': { counter: L.holding('mutualFund'), delta: P(1000) },
    'ADJ-003': { counter: L.holding('bankFd'), delta: P(1000) },
    'ADJ-004': {},
    'ADJ-005': { lines: L.clearLines('CL-FDM', [{ account: L.holding('bankFd'), paise: P(1000) }]) },
    'ADJ-006': { lines: L.clearLines('CL-LOAN', [{ account: HOME_LOAN, paise: P(800) }, { account: L.expense('OUT-080'), paise: P(200) }]) },
    'ADJ-007': { category: 'IN-008' },
    'ADJ-008': {},
    'ADJ-009': { lines: [{ account: HOME_LOAN, dr: P(1000), cr: 0 }, { account: L.clearing('CL-LOAN'), dr: 0, cr: P(1000) }] },
    'ADJ-010': { category: 'OUT-080', counter: HOME_LOAN },
    'ADJ-011': { counter: L.receivable('otherLoan') },
    'ADJ-012': { source: CARD, category: 'OUT-036' },
  };
  const NEEDS = { // what the field needs from the entry
    'IN-045': { category: 'OUT-036' }, 'IN-050': { category: 'OUT-018' },
    'OUT-049': { source: CARD }, 'OUT-084': { source: CARD }, 'OUT-077': { source: CARD },
    'OUT-068': { category: 'OUT-002', split: { own: P(250) } }, 'OUT-078': { counter: L.liability('otherLoan') },
  };
  let fields = 0;
  for (const f of L.FIELDS) {
    const base = f.kind === 'tr' ? { source: TR[f.code][0], counter: TR[f.code][1] } : f.kind === 'adj' ? { source: undefined, ...ADJ[f.code] } : NEEDS[f.code] ?? {};
    const e = ev(f.code, f.code, 1000, base);
    let lines;
    try { lines = L.post(e); } catch (err) { ok(`${f.code}: posts (${err.message})`, false); continue; }
    fields++;
    const m = L.measure(lines);
    ok(`${f.code}: balances`, L.balanced(lines));
    ok(`${f.code}: bridge`, L.bridgeHolds(m));
    const a = P(1000);
    if (f.income === 'yes' || f.income === 'other') eq(`${f.code} ${f.name}: counts as income`, m.income, a);
    if (f.income === 'no') eq(`${f.code} ${f.name}: not income`, m.income, 0);
    if (f.spending === 'yes') eq(`${f.code} ${f.name}: counts as spending`, m.spending, a);
    if (f.spending === 'reduces') eq(`${f.code} ${f.name}: reduces spending`, m.spending, -a);
    if (f.spending === 'no') eq(`${f.code} ${f.name}: not spending`, m.spending, 0);
    if (f.kind === 'tr' && f.code !== 'TR-010') eq(`${f.code}: between your own accounts, cash doesn't change (I-4)`, m.cash, 0);
    if (f.nature === 'asset-swap' || f.nature === 'borrowing' || f.nature === 'repayment' || f.nature === 'clearing' || f.nature === 'reversal' || f.nature === 'transfer') {
      if (f.code !== 'OUT-068') eq(`${f.code} ${f.name}: net worth doesn't change`, m.worth, 0);
    }
  }
  eq('fields: every one posts', fields, L.FIELDS.length);
  eq('fields: the chart', [L.FIELDS.filter(f => /^IN-/.test(f.code)).length, L.FIELDS.filter(f => /^OUT-/.test(f.code)).length,
    L.FIELDS.filter(f => /^TR-/.test(f.code)).length, L.FIELDS.filter(f => /^ADJ-/.test(f.code)).length], [53, 90, 10, 12]);
}

// ── Templates beyond the examples ───────────────────────────────────────────
{
  const one = e => shown(L.post({ id: 'x', date: '2026-11-01', status: 'confirmed', source: XYZ, ...e }));
  eq('sale at a gain, from the gain', one({ field: 'IN-021', amount: P(52000), split: { gain: P(2000) } }),
    [['XYZ Bank', 'Asset (liquid)', 52000, 0], ['Holding: Mutual Fund', 'Asset', 0, 50000], ['Gain/Loss: Realised', 'Gain/Loss', 0, 2000]]);
  eq('sale at a gain, from the cost', one({ field: 'IN-021', amount: P(52000), split: { carrying: P(50000) } }),
    [['XYZ Bank', 'Asset (liquid)', 52000, 0], ['Holding: Mutual Fund', 'Asset', 0, 50000], ['Gain/Loss: Realised', 'Gain/Loss', 0, 2000]]);
  eq('sale at a loss, with brokerage', one({ field: 'IN-022', amount: P(9000), source: BROKER, split: { carrying: P(10000), fees: P(50) } }),
    [['Broker Ledger', 'Asset (liquid)', 9000, 0], ['Expense: Brokerage & Charges', 'Expense', 50, 0], ['Gain/Loss: Realised', 'Gain/Loss', 950, 0], ['Holding: Shares/ETF', 'Asset', 0, 10000]]);
  eq('an AIF\'s distribution with capital back', one({ field: 'IN-026', amount: P(30000), split: { income: P(5000), gain: P(1000) } }),
    [['XYZ Bank', 'Asset (liquid)', 30000, 0], ['Holding: AIF', 'Asset', 0, 24000], ['Income: Fund Distributions (IDCW)', 'Income', 0, 5000], ['Gain/Loss: Realised', 'Gain/Loss', 0, 1000]]);
  eq('an AIF\'s distribution, all income: no zero line', one({ field: 'IN-026', amount: P(5000), split: { income: P(5000) } }),
    [['XYZ Bank', 'Asset (liquid)', 5000, 0], ['Income: Fund Distributions (IDCW)', 'Income', 0, 5000]]);
  eq('tax refund with interest', one({ field: 'IN-048', amount: P(12000), split: { income: P(500) } }),
    [['XYZ Bank', 'Asset (liquid)', 12000, 0], ['Tax Credit Receivable', 'Asset', 0, 11500], ['Income: Interest on Refund', 'Income', 0, 500]]);
  eq('a refund on the card', one({ field: 'IN-045', amount: P(700), source: CARD, category: 'OUT-036' }),
    [['Liability: Credit Card Payable', 'Liability', 700, 0], ['Expense: Clothing', 'Expense', 0, 700]]);
  eq('card fees', one({ field: 'OUT-049', amount: P(590), source: CARD }),
    [['Expense: Card Fees', 'Expense', 590, 0], ['Liability: Credit Card Payable', 'Liability', 0, 590]]);
  eq('card EMI principal', one({ field: 'OUT-077', amount: P(4000), source: CARD }),
    [['Liability: Card EMI Conversion', 'Liability', 4000, 0], ['Liability: Credit Card Payable', 'Liability', 0, 4000]]);
  eq('a card bill before its statement', one({ field: 'TR-010', amount: P(5000), counter: L.clearing('CL-CARD') }),
    [['Clearing: Card Bills', 'Clearing', 5000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 5000]]);
  eq('…cleared by the statement', shown(L.clearLines('CL-CARD', [{ account: CARD, paise: P(5000) }])),
    [['Liability: Credit Card Payable', 'Liability', 5000, 0], ['Clearing: Card Bills', 'Clearing', 0, 5000]]);
  eq('an opening loan', one({ field: 'ADJ-001', amount: P(150000), source: undefined, counter: HOME_LOAN }),
    [['Equity: Opening Balances', 'Equity', 150000, 0], ['Liability: Home Loan', 'Liability', 0, 150000]]);
  eq('a value going down', one({ field: 'ADJ-002', amount: P(1500), source: undefined, counter: L.holding('shares'), delta: P(-1500) }),
    [['Gain/Loss: Unrealised', 'Gain/Loss', 1500, 0], ['Holding: Shares/ETF', 'Asset', 0, 1500]]);
  eq('a vehicle\'s depreciation', one({ field: 'ADJ-004', amount: P(20000), source: undefined }),
    [['Gain/Loss: Unrealised', 'Gain/Loss', 20000, 0], ['Asset: Vehicle', 'Asset', 0, 20000]]);
  eq('TDS from the AIS', one({ field: 'ADJ-007', amount: P(800), source: undefined, category: 'IN-001' }),
    [['Tax Credit Receivable', 'Asset', 800, 0], ['Income: Salary & Wages', 'Income', 0, 800]]);
  eq('tax credit used at filing', one({ field: 'ADJ-008', amount: P(800), source: undefined }),
    [['Expense: Income Tax Paid', 'Expense', 800, 0], ['Tax Credit Receivable', 'Asset', 0, 800]]);
  eq('interest capitalised', one({ field: 'ADJ-010', amount: P(900), source: undefined, category: 'OUT-082', counter: L.liability('personalLoan') }),
    [['Expense: Personal Loan Interest', 'Expense', 900, 0], ['Liability: Personal Loan', 'Liability', 0, 900]]);
  eq('a loan written off', one({ field: 'ADJ-011', amount: P(5000), source: undefined, counter: L.receivable('otherLoan') }),
    [['Expense: Bad Debts & Write-offs', 'Expense', 5000, 0], ['Receivable: Loan Given to Others', 'Asset', 0, 5000]]);
  eq('a business\'s capital', one({ field: 'B-CAP', amount: P(100000) }),
    [['XYZ Bank', 'Asset (liquid)', 100000, 0], ['Equity: Capital Introduced', 'Equity', 0, 100000]]);
  eq('a business\'s drawings', one({ field: 'B-DRW', amount: P(20000) }),
    [['Equity: Drawings', 'Equity', 20000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 20000]]);
  eq('a bond bought with accrued interest', one({ field: 'OUT-056', amount: P(101000), split: { accrued: P(1000) } }),
    [['Holding: Bond', 'Asset', 100000, 0], ['Receivable: Accrued Interest Purchased', 'Asset', 1000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 101000]]);
  eq('a property with stamp duty', one({ field: 'OUT-061', amount: P(5000000), split: { duty: P(300000) } }),
    [['Asset: Property', 'Asset', 4700000, 0], ['Expense: Stamp Duty & Registration', 'Expense', 300000, 0], ['XYZ Bank', 'Asset (liquid)', 0, 5000000]]);
  eq('shares bought with brokerage', one({ field: 'OUT-055', amount: P(10020), source: BROKER, split: { fees: P(20) } }),
    [['Holding: Shares/ETF', 'Asset', 10000, 0], ['Expense: Brokerage & Charges', 'Expense', 20, 0], ['Broker Ledger', 'Asset (liquid)', 0, 10020]]);
  eq('a purchase reversed', one({ field: 'OUT-054', amount: P(5000), direction: 'in' }),
    [['XYZ Bank', 'Asset (liquid)', 5000, 0], ['Holding: Mutual Fund', 'Asset', 0, 5000]]);
  eq('salary with TDS', one({ field: 'IN-001', amount: P(90000), split: { tds: P(10000) } }),
    [['XYZ Bank', 'Asset (liquid)', 90000, 0], ['Tax Credit Receivable', 'Asset', 10000, 0], ['Income: Salary & Wages', 'Income', 0, 100000]]);
  eq('a named instance keeps its type\'s name', [L.holding('bankFd', 'FD 2', 'ABC Bank FD').name, L.holding('bankFd', 'FD 2').key], ['Holding: Bank FD', 'asset:holding:bankFd:fd-2']);
}

// ── What can't be booked ────────────────────────────────────────────────────
{
  const b = L.book([
    { id: 'no-source', date: '2026-11-01', field: 'OUT-001', amount: P(100), status: 'confirmed' },
    { id: 'lopsided', date: '2026-11-01', field: 'ADJ-009', amount: 0, status: 'confirmed', lines: [{ account: HOME_LOAN, dr: P(10), cr: 0 }, { account: XYZ, dr: 0, cr: P(9) }] },
    { id: 'fractional', date: '2026-11-01', field: 'ADJ-009', amount: 0, status: 'confirmed', lines: [{ account: HOME_LOAN, dr: 10.5, cr: 0 }, { account: XYZ, dr: 0, cr: 10.5 }] },
    { id: 'fine', date: '2026-11-01', field: 'OUT-001', amount: P(100), source: XYZ, status: 'confirmed' },
    { id: 'emi', date: '2026-11-02', field: 'OUT-071', amount: P(1000), source: XYZ, status: 'pending' },
    { id: 'too-much', date: '2026-11-03', field: 'ADJ-005', amount: 0, status: 'reconciled', lines: L.clearLines('CL-LOAN', [{ account: HOME_LOAN, paise: P(1200) }]) },
    { id: 'maturity', date: '2026-11-04', field: 'IN-028', amount: P(500), source: XYZ, status: 'pending' },
    { id: 'evidence', date: '2026-11-04', field: 'ADJ-005', amount: 0, status: 'reconciled', lines: L.clearLines('CL-FDM', [{ account: L.holding('bankFd'), paise: P(500) }]) },
  ]);
  eq('problems: three left out, one cleared past zero', b.problems.map(p => [p.rule, p.event ?? p.account, p.date]),
    [['I-1', 'no-source', '2026-11-01'], ['I-1', 'lopsided', '2026-11-01'], ['I-1', 'fractional', '2026-11-01'], ['I-6', 'clearing:CL-LOAN', '2026-11-03']]);
  ok('problems: says what\'s missing', /needs a source account/.test(b.problems[0].detail));
  eq('problems: the rest are booked', [...new Set(b.postings.map(p => p.event))], ['fine', 'emi', 'too-much', 'maturity', 'evidence']);
  // A maturity and its evidence on the same day: checked at the day's end, so not past zero in between.
  ok('problems: same-day clearing is fine', !b.problems.some(p => p.account === 'clearing:CL-FDM'));
}

// ── Reports: Cash Flow, budget actuals, Net Worth ───────────────────────────
{
  const dated = EXAMPLES.map((e, i) => ({ ...e, date: `2026-11-${String(i % 28 + 1).padStart(2, '0')}` }));
  const events = dated.map((e, i) => ({ ...e, date: i < 28 ? e.date : `2026-12-${String(i - 27).padStart(2, '0')}` }));
  const b = L.book(events);
  const cf = L.cashFlow(b, '2026-11-01', '2026-12-31');
  const lines = s => s.lines.map(l => [l.label, l.amount, l.status]);
  eq('cash flow: money in by line, in the report\'s order', lines(cf.moneyIn),
    [['Earned income', 115000, 'confirmed'], ['Interest & distributions', 20100, 'confirmed'], ['Other money in', 25000, 'confirmed']]);
  eq('cash flow: spending by group, Family Support on its own, a refund reducing its group', lines(cf.spending), [
    ['Housing & Utilities', 24568, 'confirmed'], ['Family Support', 15000, 'confirmed'], ['Food & Everyday Living', 9000, 'confirmed'],
    ['Interest & Financing Costs', 3000, 'reconciled'], ['Shopping & Lifestyle', -1499, 'confirmed'], ['Fees & Charges', 100, 'reconciled'],
  ]);
  eq('cash flow: the Checks sheet\'s income and spending', [cf.moneyIn.total, cf.spending.total, cf.surplus], [160100, 50169, 109931]);
  eq('cash flow: savings rate', Math.round(cf.savingsRate * 10000), Math.round(109931 / 160100 * 10000));
  // FD placed and repaid, a bond sold at its carrying value with a gain, the AIF; the fund's rise moves no cash.
  eq('cash flow: investing', [cf.investing.total, cf.investing.bought, cf.investing.sold], [-404500, 600000, 195500]);
  eq('cash flow: lending (the family loan, TDS to claim, the dinner given and recovered)', [cf.lending.total, cf.lending.given, cf.lending.recovered], [-51000, 54000, 3000]);
  eq('cash flow: financing (the home loan, its principal, the card: swipe and bill)', [cf.financing.total, cf.financing.borrowed, cf.financing.repaid, cf.financing.swipes, cf.financing.billsPaid],
    [200000 - 37000 + 3000 - 5000, 200000, 37000, 3000, 5000]);
  eq('cash flow: awaiting evidence (bonds, unsorted money in, the insurer\'s credit)', [cf.awaiting.total, cf.awaiting.status], [208036, 'provisional']);
  eq('cash flow: the opening balance added', cf.added, 5295);
  eq('cash flow: net change in cash is the Checks sheet\'s, and ties', [cf.netCash, cf.opening, cf.closing, cf.ties, cf.provisional], [28762, 0, 28762, true, true]);
  const nov = L.cashFlow(b, '2026-11-01', '2026-11-30'), dec = L.cashFlow(b, '2026-12-01', '2026-12-31');
  eq('cash flow: two months add up and each ties', [nov.ties, dec.ties, nov.netCash + dec.netCash, nov.closing, dec.opening], [true, true, 28762, nov.closing, nov.closing]);

  const ba = L.budgetActuals(b, '2026-11-01', '2026-12-31');
  eq('budget: actuals by line come to Cash Flow\'s spending', [ba.total, ba.lines.reduce((s, l) => s + l.actual + l.tracked, 0)], [50169, 50169]);
  eq('budget: a line\'s fields', [...ba.lines.find(l => l.label === 'Food & Everyday Living').fields], [['OUT-001', 5000], ['OUT-002', 4000]]);

  const nw = L.netWorth(b, '2026-12-31');
  eq('net worth: the total is the books\'', [nw.total, nw.provisional], [117726, true]);
  eq('net worth: lines add up', Math.round((nw.assets.lines.reduce((s, l) => s + l.amount, 0) + nw.liabilities.lines.reduce((s, l) => s + l.amount, 0) + nw.awaiting) * 100), Math.round(nw.total * 100));
  eq('net worth: assets by line', nw.assets.lines.map(l => [l.label, l.amount, l.basis]), [
    ['Cash and bank', 28762, 'Ledger'], ['Mutual funds and shares', -93000, 'Cost, Your value'], ['AIF and PMS', 500000, 'Cost'],
    ['Loans you gave', 50000, 'Ledger'], ['Owed to you', 1000, 'Ledger'],
  ]);
  eq('net worth: liabilities (a card paid over shows its debit balance)', nw.liabilities.lines.map(l => [l.label, l.amount]), [['Home loan', -163000], ['Credit cards', 2000]]);
  eq('net worth: what awaits evidence', nw.awaiting, -208036);
  eq('net worth: the cash line\'s date: its last movement (the director\'s pay, the 36th event)', nw.assets.lines[0].asOf, '2026-12-08');
  const old = L.netWorth(b, '2027-12-31');
  ok('net worth: a value not updated for its type\'s days is stale', old.assets.lines.find(l => l.label === 'AIF and PMS').status === 'stale');

  const br = L.worthBridge(b, '2026-11-01', '2026-12-31');
  eq('bridge: opening + surplus + gains + balances added = closing', [br.opening, br.surplus, br.realised, br.unrealised, br.added, br.closing, br.holds], [0, 109931, 500, 2000, 5295, 117726, true]);
  eq('bridge: month by month', [L.worthBridge(b, '2026-11-01', '2026-11-30').holds, L.worthBridge(b, '2026-12-01', '2026-12-31').holds, L.worthBridge(b, '2026-12-01', '2026-12-31').opening], [true, true, L.worthTrend(b, ['2026-11'])[0].total]);
  // The headline (24 Dec 2026): adding a home loan someone already had read "Down ₹37.6L this month".
  const short = n => `₹${n}`;
  eq('change: kept, gains and values, without the balances added', [L.worthChange(br), L.worthChange(br) + br.added], [112431, br.closing - br.opening]);
  eq('change: said with what it leaves out', L.worthChangeWords(br, 'this month', short), 'Up ₹112431 this month, not counting +₹5295 of balances added');
  const loanAdded = { ...br, opening: 7126412, surplus: 40497, realised: 0, unrealised: 36400, added: -3838150, closing: 3365159 };
  eq('change: a loan you already had doesn\'t make it down', L.worthChangeWords(loanAdded, 'this month', short), 'Up ₹76897 this month, not counting −₹3838150 of balances added');
  eq('change: down', L.worthChangeWords({ ...br, surplus: -5000, realised: 0, unrealised: 1000.25, added: 0 }, 'in November', short), 'Down ₹3999.75 in November');
  eq('change: none', L.worthChangeWords({ ...br, surplus: 0, realised: 0, unrealised: 0, added: 0 }, 'this month', short), 'No change this month');
  eq('trend: each month\'s end', L.worthTrend(b, ['2026-10', '2026-11', '2026-12']).map(t => t.total), [0, R(L.worth(b, '2026-11-30').total), 117726]);
  eq('trend: the last twelve months', L.lastMonths('2026-03', 4), ['2025-12', '2026-01', '2026-02', '2026-03']);
  eq('months: ranges', [L.monthRange('2026-02'), L.monthRange('2024-02'), L.monthRange('2026-12'), L.prevMonth('2026-01'), L.dayBefore('2026-03-01')],
    [{ from: '2026-02-01', to: '2026-02-28' }, { from: '2024-02-01', to: '2024-02-29' }, { from: '2026-12-01', to: '2026-12-31' }, '2025-12', '2026-02-28']);
  eq('statements: the latest up to the day, against the books (within a rupee)', L.statementTies(b, [
    { account: XYZ.key, to: '2026-11-15', closing: R(L.balances(b.postings, '2026-11-15').get(XYZ.key)) },
    { account: XYZ.key, to: '2026-11-30', closing: R(L.balances(b.postings, '2026-11-30').get(XYZ.key)) + 0.5 },
    { account: PQR.key, to: '2026-11-30', closing: 1 },
    { account: CASH.key, to: '2026-11-30' },
    { account: XYZ.key, to: '2027-01-31', closing: 0 },
  ], '2026-12-31').map(t => [t.account, t.day, t.ties]), [[PQR.key, '2026-11-30', false], [XYZ.key, '2026-11-30', true]]);
  const mix = L.assetMix(nw);
  eq('mix: shares of what\'s owned', mix.map(m => [m.label, Math.round(m.share * 1000)]), [['Market and AIF', Math.round(500000 / 579762 * 1000)], ['Other', Math.round(51000 / 579762 * 1000)], ['Cash and deposits', Math.round(28762 / 579762 * 1000)]]);
}

// ── 300 random wallets ──────────────────────────────────────────────────────
{
  let seed = 20261203;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = list => list[Math.floor(rnd() * list.length)];
  const amount = () => P(Math.round(rnd() * 100000) / 100 + 1);
  const banks = [XYZ, PQR, CASH, BROKER, L.wallet('w')];
  const expenses = L.FIELDS.filter(f => f.kind === 'out' && f.nature === 'expense' && !/^OUT-0(49|84)$/.test(f.code));
  const incomes = L.FIELDS.filter(f => f.kind === 'in' && f.nature === 'income');
  const make = [
    () => ({ field: pick(expenses).code }),
    () => ({ field: pick(incomes).code, split: rnd() < 0.3 ? { tds: amount() } : undefined }),
    () => ({ field: 'TR-001', counter: pick(banks) }),
    () => ({ field: 'TR-010', counter: CARD }),
    () => ({ field: 'ADJ-012', source: CARD, category: pick(expenses).code }),
    () => ({ field: 'IN-045', category: pick(expenses).code }),
    () => ({ field: pick(['OUT-052', 'OUT-054', 'OUT-055', 'OUT-059', 'OUT-066', 'OUT-070']) }),
    () => ({ field: pick(['IN-021', 'IN-022', 'IN-027']), split: { gain: Math.round((rnd() - 0.4) * 50000) } }),
    () => ({ field: 'OUT-068', category: 'OUT-002', split: { own: P(10) } }),
    () => ({ field: 'IN-036', counter: HOME_LOAN }),
    () => ({ field: 'OUT-073' }),
    () => ({ field: 'OUT-071' }),
    () => ({ field: 'IN-053' }),
    () => ({ field: 'ADJ-002', source: undefined, counter: L.holding('mutualFund'), delta: Math.round((rnd() - 0.5) * 100000) }),
    () => ({ field: 'IN-046', direction: pick(['in', 'out']) }),
  ];
  let wallets = 0;
  for (let w = 0; w < 300; w++) {
    const events = [];
    const n = 20 + Math.floor(rnd() * 60);
    for (let i = 0; i < n; i++) {
      const e = { id: `w${w}e${i}`, date: `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`, amount: amount(), source: pick(banks), status: 'confirmed', ...pick(make)() };
      if (e.split && e.split.own) e.split = { own: Math.min(e.split.own, e.amount) };
      events.push(e);
    }
    const b = L.book(events);
    const before = failures;
    eq(`wallet ${w}: nothing left out`, b.problems.filter(p => p.rule === 'I-1'), []);
    const m = L.measure(b.postings);
    ok(`wallet ${w}: balances`, m.dr === m.cr);
    ok(`wallet ${w}: bridge`, L.bridgeHolds(m));
    eq(`wallet ${w}: net worth is the accounts added up`, L.worth(b).total, m.worth);
    const bal = L.balances(b.postings);
    eq(`wallet ${w}: cash change is the liquid accounts'`, [...bal].filter(([k]) => b.accounts.get(k).cls === 'liquid').reduce((s, [, v]) => s + v, 0), m.cash);
    const year = L.measure(L.between(b.postings, '2026-01-01', '2026-06-30')), rest = L.measure(L.between(b.postings, '2026-07-01'));
    eq(`wallet ${w}: two halves add up`, [year.income + rest.income, year.spending + rest.spending, year.worth + rest.worth], [m.income, m.spending, m.worth]);
    for (const month of ['2026-02', '2026-07', '2026-12']) {
      const { from, to } = L.monthRange(month);
      const cf = L.cashFlow(b, from, to);
      ok(`wallet ${w} ${month}: cash flow ties to cash`, cf.ties);
      eq(`wallet ${w} ${month}: budget actuals are cash flow's spending`, P(L.budgetActuals(b, from, to).total), P(cf.spending.total));
      ok(`wallet ${w} ${month}: bridge`, L.worthBridge(b, from, to).holds);
      eq(`wallet ${w} ${month}: surplus is the ledger's`, P(cf.surplus), (() => { const x = L.measure(L.between(b.postings, from, to)); return x.income - x.spending; })());
    }
    const nw = L.netWorth(b, '2026-12-31');
    eq(`wallet ${w}: net worth's lines are the books'`, P(nw.total), L.worth(b).total);
    if (failures === before) wallets++;
  }
  eq('random wallets: all 300 hold', wallets, 300);
}

console.log(`${checks - failures} of ${checks} checks passed`);
if (failures) { console.log(`${failures} failed`); process.exit(1); }
