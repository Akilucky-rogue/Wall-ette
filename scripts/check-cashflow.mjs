#!/usr/bin/env node
/**
 * Inflow and outflow (services/cashflow.ts), Home's cards from 1.13.0.
 *
 * Checks, on made-up wallets, that:
 *   - without pairs, inflow and outflow are every credit and debit in the
 *     period, to the paisa, with today's
 *   - moves inside the wallet pair up once each, a payment and its reversal
 *     first, then cash moves, then transfers between your accounts, and
 *     both ways
 *   - on All accounts a move whose two sides are both in the period is left
 *     out of both, counted once under "between your accounts" or
 *     "reversed"; one still on its way at a month's end counts in each month
 *   - on 300 random wallets with transfers, cash moves and reversals, for
 *     every month and for all time: the balance at the start + inflow −
 *     outflow = the balance at the end, to the paisa; and every account's
 *     inflow added up, less All accounts', is exactly what was left out
 *   - a period of months is the months from its first to its last
 *
 * Usage (after `npm ci`):
 *   node scripts/check-cashflow.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-cashflow-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'cashflow.ts'))};`,
  `export { accountPeriod, cashMoves, accountKey, CASH_KEY } from ${JSON.stringify(join(root, 'services', 'accounts.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'cashflow.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const C = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; if (failures <= 30) console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, cond) => { checks++; if (!cond) { failures++; if (failures <= 30) console.log(`  FAIL ${label}`); } };

const pad = n => String(n).padStart(2, '0');
const e = (id, amount, type, date, extra = {}) => ({ id, amount, type, date, category: 'Other', merchant: id, ...extra });
const hdfc = C.accountKey('HDFC Bank', '1234');
const sbi = C.accountKey('State Bank of India', '5678');
const NONE = new Map();

// ── Without pairs: every credit and debit ───────────────────────────────────
{
  const list = [
    e('pay', 50000, 'INCOME', '2026-11-01', { account: hdfc }),
    e('loan', 200000, 'INCOME', '2026-11-04', { account: hdfc, category: 'Loan & EMI' }),
    e('rent', 18000.5, 'EXPENSE', '2026-11-05', { account: hdfc }),
    e('emi', 9000, 'EXPENSE', '2026-11-30', { account: hdfc, category: 'Loan & EMI' }),
    e('old', 999, 'EXPENSE', '2026-10-30', { account: hdfc }),
  ];
  const f = C.cashFlow(list, C.monthsPeriod('2026-11'), '2026-11-30');
  eq('gross: a loan paid out is inflow, an EMI outflow', [f.inflow, f.outflow, f.credits, f.debits], [250000, 27000.5, 2, 2]);
  eq('gross: today', [f.todayIn, f.todayOut], [0, 9000]);
  eq('gross: nothing left out', [f.between, f.reversed], [0, 0]);
  const all = C.cashFlow(list, C.monthsPeriod(null), '2026-11-30');
  eq('gross: all time', [all.inflow, all.outflow], [250000, 27999.5]);
}

// ── Pairs inside the wallet ────────────────────────────────────────────────
{
  const cash = [{ id: 'cash-atm', cashOf: 'atm' }];
  const own = new Map([['t-out', 't-in'], ['t-in', 't-out'], ['rev-pay', 'x'], ['x', 'rev-pay']]);
  const rev = new Map([['rev-pay', 'rev-back'], ['rev-back', 'rev-pay']]);
  const p = C.insidePairs(cash, own, rev);
  eq('pairs: a reversal pairs first, so the side can\'t pair again', [p.other.get('rev-pay'), p.kind.get('rev-pay'), p.other.has('x')], ['rev-back', 'reversal', false]);
  eq('pairs: both ways', [p.other.get('rev-back'), p.other.get('t-out'), p.other.get('t-in')], ['rev-pay', 't-in', 't-out']);
  eq('pairs: cash moves pair with their Cash side', [p.other.get('atm'), p.other.get('cash-atm'), p.kind.get('atm')], ['cash-atm', 'atm', 'cash']);
  eq('pairs: one-way entries are not pairs', C.insidePairs([], new Map([['a', 'b']]), NONE).other.size, 0);
}

// ── All accounts leaves out what moved inside the wallet ───────────────────
{
  const list = [
    e('pay', 60000, 'INCOME', '2026-11-01', { account: hdfc }),
    e('t-out', 10000, 'EXPENSE', '2026-11-10', { account: hdfc }),
    e('t-in', 10000, 'INCOME', '2026-11-10', { account: sbi }),
    e('rev-pay', 500, 'EXPENSE', '2026-11-12', { account: sbi }),
    e('rev-back', 500, 'INCOME', '2026-11-13', { account: sbi }),
    e('atm', 2000, 'EXPENSE', '2026-11-15', { account: hdfc, category: 'Cash Withdrawal' }),
    e('cash-atm', 2000, 'INCOME', '2026-11-15', { account: 'cash', cashOf: 'atm' }),
    e('tea', 20, 'EXPENSE', '2026-11-15', { account: 'cash' }),
    // On its way at the month's end: out on the 30th, in on the 2nd.
    e('late-out', 7000, 'EXPENSE', '2026-11-30', { account: hdfc }),
    e('late-in', 7000, 'INCOME', '2026-12-02', { account: sbi }),
  ];
  const cashSide = list.filter(t => t.cashOf);
  const own = new Map([['t-out', 't-in'], ['t-in', 't-out'], ['late-out', 'late-in'], ['late-in', 'late-out']]);
  const rev = new Map([['rev-pay', 'rev-back'], ['rev-back', 'rev-pay']]);
  const pairs = C.insidePairs(cashSide, own, rev);
  const nov = C.cashFlow(list, C.monthsPeriod('2026-11'), '2026-11-15', pairs);
  eq('all accounts: only money from outside counts, and what\'s on its way', [nov.inflow, nov.outflow], [60000, 7020]);
  eq('all accounts: left out once per move', [nov.between, nov.reversed], [12000, 500]);
  eq('all accounts: counts are of what counted', [nov.credits, nov.debits], [1, 2]);
  eq('all accounts: today leaves out a cash move both of whose sides are today', [nov.todayIn, nov.todayOut], [0, 20]);
  const dec = C.cashFlow(list, C.monthsPeriod('2026-12'), '2026-12-02', pairs);
  eq('all accounts: the other side comes in next month', [dec.inflow, dec.outflow, dec.between], [7000, 0, 0]);
  const both = C.cashFlow(list, C.monthsPeriod('2026-12', '2026-11'), '2026-12-02', pairs);
  eq('all accounts: over both months it moved inside the wallet', [both.inflow, both.outflow, both.between], [60000, 20, 19000]);
  const gross = C.cashFlow(list, C.monthsPeriod('2026-11'), '2026-11-15');
  eq('one account at a time: everything, as statements show it', [gross.inflow, gross.outflow], [72500, 19520]);
}

// ── Random wallets: the balance moves by exactly inflow − outflow ──────────
{
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const money = () => Math.round(rnd() * 5_000_000) / 100;
  const day = () => `2026-${pad(1 + Math.floor(rnd() * 9))}-${pad(1 + Math.floor(rnd() * 28))}`;
  const next = d => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + Math.floor(rnd() * 4)); return x.toISOString().slice(0, 10); };
  const cents = x => Math.round(x * 100);
  for (let n = 0; n < 300; n++) {
    const anchors = {
      [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: money(), asOf: '2026-01-01' },
      [sbi]: { bank: 'State Bank of India', last4: '5678', opening: money(), asOf: '2026-01-01' },
      cash: { bank: 'Cash', last4: '', opening: Math.round(rnd() * 500_000) / 100, asOf: '2026-01-01', added: true },
    };
    const list = [];
    const own = new Map(), rev = new Map();
    const banks = [hdfc, sbi];
    for (let i = 0; i < 30 + Math.floor(rnd() * 200); i++) {
      const r = rnd();
      const id = `w${n}-${i}`;
      const bank = banks[Math.floor(rnd() * 2)];
      const d = day();
      if (r < 0.12) {
        // A transfer between the two banks, sometimes arriving days later.
        const amount = money();
        const to = bank === hdfc ? sbi : hdfc;
        list.push(e(`${id}-o`, amount, 'EXPENSE', d, { account: bank }), e(`${id}-i`, amount, 'INCOME', next(d), { account: to }));
        own.set(`${id}-o`, `${id}-i`); own.set(`${id}-i`, `${id}-o`);
      } else if (r < 0.2) {
        list.push(e(id, money(), 'EXPENSE', d, { account: bank, category: 'Cash Withdrawal' }));
      } else if (r < 0.26) {
        const amount = money();
        list.push(e(`${id}-p`, amount, 'EXPENSE', d, { account: bank }), e(`${id}-r`, amount, 'INCOME', next(d), { account: bank }));
        rev.set(`${id}-p`, `${id}-r`); rev.set(`${id}-r`, `${id}-p`);
      } else if (r < 0.32) {
        list.push(e(id, Math.round(rnd() * 100_000) / 100, 'EXPENSE', d, { account: 'cash' }));
      } else {
        list.push(e(id, money(), rnd() < 0.35 ? 'INCOME' : 'EXPENSE', d, { account: bank }));
      }
    }
    const cashSide = C.cashMoves(list, anchors);
    const every = [...list, ...cashSide];
    const pairs = C.insidePairs(cashSide, own, rev);
    const opening = Object.values(anchors).reduce((x, a) => x + cents(a.opening), 0);
    const balanceAt = month => opening + every.filter(t => !month || t.date.slice(0, 7) <= month)
      .reduce((x, t) => x + (t.type === 'INCOME' ? 1 : -1) * cents(t.amount), 0);
    for (let m = 1; m <= 9; m++) {
      const month = `2026-${pad(m)}`;
      const start = m === 1 ? opening : balanceAt(`2026-${pad(m - 1)}`);
      const f = C.cashFlow(every, C.monthsPeriod(month), '2026-09-30', pairs);
      ok(`wallet ${n} ${month}: start + inflow − outflow = end`, start + cents(f.inflow) - cents(f.outflow) === balanceAt(month));
      const parts = [hdfc, sbi, 'cash'].map(k => C.accountPeriod(k, every, anchors, month, '2026-09-30'));
      const grossIn = parts.reduce((x, p) => x + cents(p.inflow), 0);
      const grossOut = parts.reduce((x, p) => x + cents(p.outflow), 0);
      ok(`wallet ${n} ${month}: accounts less All accounts is what was left out`,
        grossIn - cents(f.inflow) === cents(f.between) + cents(f.reversed)
        && grossOut - cents(f.outflow) === cents(f.between) + cents(f.reversed));
    }
    const all = C.cashFlow(every, C.monthsPeriod(null), '2026-09-30', pairs);
    ok(`wallet ${n} all time: opening + inflow − outflow = now`, opening + cents(all.inflow) - cents(all.outflow) === balanceAt(null));
  }
}

// ── Periods of months ──────────────────────────────────────────────────────
{
  const q = C.monthsPeriod('2026-11', '2026-09');
  eq('period: its months, from the first day of the first', ['2026-08-31', '2026-09-01', '2026-11-30', '2026-12-01'].map(q), [false, true, true, false]);
  eq('period: one month', ['2026-10-31', '2026-11-01', '2026-11-30'].map(C.monthsPeriod('2026-11')), [false, true, true]);
  eq('period: all time', C.monthsPeriod(null)('1999-01-01'), true);
}

console.log(`cash flow: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
