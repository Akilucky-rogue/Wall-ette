#!/usr/bin/env node
/**
 * Bank accounts (services/accounts.ts accountSummaries, entryAccount).
 *
 * Checks, on made-up wallets, that:
 *   - each account's balance is its opening balance plus its own entries,
 *     and the accounts and other entries add up to the wallet's balance,
 *     to the paisa, on 300 random wallets
 *   - rows imported before 1.5.9 count in the account that took over the
 *     opening balance from then, from that balance's day on; entries typed
 *     in count as other entries
 *   - every entry is in exactly one place, so Vault's account filter shows
 *     each entry under one account
 *   - accounts come busiest first, named as the statement named them, and an
 *     account the settings don't know is still named from its key
 *   - from 1.9.0: one account's period for Home's cards (accountPeriod): its
 *     balance at a month's end, and (from 1.13.0) that month's inflow and
 *     outflow, every entry as its statement shows it, so its balance moves
 *     by exactly inflow − outflow; with what no account claims, the
 *     wallet's own, to the paisa, on 200 random wallets; and (after 1.9.0)
 *     the web app's longer periods, 3, 6 or 12 months: inflow and outflow
 *     over all their months, the balance at their end
 *   - from 1.8.0: Cash and accounts added by hand. Withdrawals and cash
 *     deposits after the day Cash was counted have a Cash side (cashMoves) that
 *     leaves the wallet's balance where the money is: banks and Cash add up
 *     to opening + entries + Cash's side, to the paisa, on 300 random
 *     wallets; ones before the count, ones from Cash and the Cash side
 *     itself have none; names, archiving and Cash survive being saved and
 *     read back (and junk doesn't); Cash comes after the banks, archived
 *     ones last; pickers leave archived accounts out; an alert's last
 *     digits find the one account they name
 *
 * Usage (after `npm ci`):
 *   node scripts/check-accounts.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-accounts-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'services', 'accounts.ts'))};\n`);
const bundle = join(tmp, 'accounts.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const A = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; if (failures <= 30) console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, cond) => { checks++; if (!cond) { failures++; if (failures <= 30) console.log(`  FAIL ${label}`); } };

const hdfc = A.accountKey('HDFC Bank', '1234');
const equitas = A.accountKey('Equitas Small Finance Bank', '5678');
const e = (id, amount, type, date, extra = {}) => ({ id, amount, type, category: 'Dining', date, ...extra });

// ── A hand-worked wallet ─────────────────────────────────────────────────────
{
  const anchors = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 10000, asOf: '2026-01-01', legacy: true },
    [equitas]: { bank: 'Equitas Small Finance Bank', last4: '5678', opening: 2500.5, asOf: '2026-03-01' },
  };
  const list = [
    e('a', 50000, 'INCOME', '2026-01-01', { account: hdfc }),
    e('b', 1200.25, 'EXPENSE', '2026-01-05', { account: hdfc }),
    e('c', 300, 'EXPENSE', '2026-02-10'),                                  // imported before 1.5.9: HDFC's
    e('d', 99.99, 'EXPENSE', '2025-12-20'),                                // before HDFC's opening day: other
    e('f', 750, 'EXPENSE', '2026-03-04', { account: equitas }),
    e('g', 40, 'EXPENSE', '2026-03-05', { createdAt: '2026-03-05T10:00:00.000Z' }), // typed in
    e('h', 5, 'INCOME', '2026-04-01', { account: 'sbi:9999' }),            // an account the settings don't name
  ];
  const s = A.accountSummaries(list, anchors, 150);
  eq('accounts, busiest first', s.accounts.map(a => [a.label, a.balance, a.entries, a.latest]), [
    ['HDFC Bank ••1234', 10000 + 50000 - 1200.25 - 300, 3, '2026-02-10'],
    ['Equitas Small Finance Bank ••5678', 2500.5 - 750, 1, '2026-03-04'],
    ['Sbi ••9999', 5, 1, '2026-04-01'],
  ]);
  eq('other entries', [s.other.label, s.other.balance, s.other.entries], ['Other entries', Math.round((150 - 99.99 - 40) * 100) / 100, 2]);
  const wallet = 150 + 10000 + 2500.5 + list.reduce((x, t) => x + (t.type === 'INCOME' ? t.amount : -t.amount), 0);
  eq('together, the wallet balance', Math.round(s.total * 100), Math.round(wallet * 100));
  const legacy = A.legacyAccount(anchors);
  eq('the account that took over', legacy, { key: hdfc, asOf: '2026-01-01' });
  eq('each entry in one place', list.map(t => A.entryAccount(t, legacy)), [hdfc, hdfc, hdfc, A.OTHER_ENTRIES, equitas, A.OTHER_ENTRIES, 'sbi:9999']);
  eq('no other entries when there are none', A.accountSummaries([list[0]], { [hdfc]: anchors[hdfc] }, 0).other, null);
  eq('an empty wallet', A.accountSummaries([], {}, 0), { accounts: [], other: null, total: 0 });
}

// ── 300 random wallets ───────────────────────────────────────────────────────
let seed = 11;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pad = n => String(n).padStart(2, '0');
for (let w = 0; w < 300; w++) {
  const keys = [hdfc, equitas, A.accountKey('Kotak Mahindra Bank', String(1000 + w).slice(-4))].slice(0, 1 + Math.floor(rand() * 3));
  const anchors = {};
  keys.forEach((k, i) => {
    const [bank, last4] = [['HDFC Bank', '1234'], ['Equitas Small Finance Bank', '5678'], ['Kotak Mahindra Bank', String(1000 + w).slice(-4)]][i];
    anchors[k] = { bank, last4, opening: Math.round(rand() * 10_000_000) / 100, asOf: `2026-0${1 + i}-01`, ...(i === 0 && rand() < 0.5 ? { legacy: true } : {}) };
  });
  const unassigned = rand() < 0.3 ? Math.round(rand() * 500000) / 100 : 0;
  const list = Array.from({ length: 50 + Math.floor(rand() * 400) }, (_, i) => {
    const r = rand();
    const extra = r < 0.6 ? { account: keys[Math.floor(rand() * keys.length)] } : r < 0.8 ? { createdAt: '2026-05-01T09:00:00.000Z' } : {};
    return e(`w${w}-${i}`, Math.round(rand() * 2_000_000) / 100, rand() < 0.2 ? 'INCOME' : 'EXPENSE', `2026-${pad(1 + Math.floor(rand() * 9))}-${pad(1 + Math.floor(rand() * 28))}`, extra);
  });
  const s = A.accountSummaries(list, anchors, unassigned);
  const wallet = Math.round(A.totalOpening(unassigned, anchors) * 100) + list.reduce((x, t) => x + (t.type === 'INCOME' ? 1 : -1) * Math.round(t.amount * 100), 0);
  ok(`wallet ${w}: accounts and other entries add up to the balance`, Math.round(s.total * 100) === wallet);
  const counted = s.accounts.reduce((n, a) => n + a.entries, 0) + (s.other?.entries ?? 0);
  ok(`wallet ${w}: every entry counted once`, counted === list.length);
  const legacy = A.legacyAccount(anchors);
  const byFilter = new Map();
  for (const t of list) { const k = A.entryAccount(t, legacy); byFilter.set(k, (byFilter.get(k) ?? 0) + 1); }
  ok(`wallet ${w}: Vault's filter agrees with the counts`, [...s.accounts, ...(s.other ? [s.other] : [])].every(a => (byFilter.get(a.key) ?? 0) === a.entries));
  ok(`wallet ${w}: busiest first`, s.accounts.every((a, i) => i === 0 || s.accounts[i - 1].entries >= a.entries));
}

// ── Cash and accounts added by hand (1.8.0) ──────────────────────────────────
{
  const cashKey = A.CASH_KEY;
  const anchors = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 20000, asOf: '2026-01-01', name: 'Salary' },
    [cashKey]: A.cashAnchor(1500, '2026-02-01'),
  };
  const w = (id, amount, date, extra = {}) => ({ id, amount, type: 'EXPENSE', category: 'Cash Withdrawal', date, account: hdfc, ...extra });
  const list = [
    w('w-before', 2000, '2026-01-20'),                                    // before Cash was counted: spending, no Cash side
    w('w-same-day', 1000, '2026-02-01'),                                  // the counting day: already in hand
    w('w-after', 3000, '2026-02-05'),
    { id: 'dep', amount: 500, type: 'INCOME', category: 'Cash Deposit', date: '2026-02-10', account: hdfc },
    { id: 'spent', amount: 250.75, type: 'EXPENSE', category: 'Groceries', date: '2026-02-06', account: cashKey, createdAt: '2026-02-06T10:00:00.000Z' },
    w('w-from-cash', 100, '2026-02-07', { account: cashKey }),           // in Cash already: no Cash side
    { id: 'salary', amount: 50000, type: 'INCOME', category: 'Salary', date: '2026-02-01', account: hdfc },
  ];
  const moves = A.cashMoves(list, anchors);
  eq('cash: a Cash side for withdrawals and deposits after the count only', moves.map(m => [m.id, m.type, m.amount, m.account, m.cashOf]),
    [['cash-w-after', 'INCOME', 3000, cashKey, 'w-after'], ['cash-dep', 'EXPENSE', 500, cashKey, 'dep']]);
  eq('cash: named after the bank', moves.map(m => m.merchant), ['From Salary', 'Into Salary']);
  eq('cash: no Cash account, no Cash side', A.cashMoves(list, { [hdfc]: anchors[hdfc] }).length, 0);
  eq('cash: the Cash side has no Cash side', A.cashMoves(moves, anchors).length, 0);
  eq('cash: moved from the day counted, with a Cash side only after it',
    [list[0], list[1], list[2]].map(t => [A.movesCash(t, '2026-02-01'), A.hasCashSide(t, '2026-02-01')]),
    [[false, false], [true, false], [true, true]]);
  const s = A.accountSummaries([...list, ...moves], anchors, 0);
  const cash = s.accounts.find(a => a.key === cashKey);
  eq('cash: Cash holds its count, plus withdrawals, less deposits and spends', cash?.balance, 1500 + 3000 - 500 - 250.75 - 100);
  const bank = s.accounts.find(a => a.key === hdfc);
  eq('cash: the bank is unchanged by its Cash side', bank?.balance, 20000 - 2000 - 1000 - 3000 + 500 + 50000);
  eq('cash: named accounts show the name, with bank and digits beside it', [bank?.label, bank?.plain], ['Salary', 'HDFC Bank ••1234']);
  const wallet = Math.round(A.totalOpening(0, anchors) * 100)
    + [...list, ...moves].reduce((x, t) => x + (t.type === 'INCOME' ? 1 : -1) * Math.round(t.amount * 100), 0);
  ok('cash: banks and Cash add up to the balance', Math.round(s.total * 100) === wallet);
  eq('cash: Cash after the banks', s.accounts.map(a => a.key), [hdfc, cashKey]);
}
{
  // Saved and read back.
  const saved = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 100, asOf: '2026-01-01', name: '  Joint   account  ', archived: true, added: true },
    cash: { bank: 'Cash', last4: '', opening: 42.5, asOf: '2026-02-01', added: true, name: 'Wallet' },
    'cash:': { bank: 'Cash', last4: '', opening: 1, asOf: null },               // not Cash's key
    [equitas]: { bank: 'Equitas Small Finance Bank', last4: '5678', opening: 1, asOf: null, name: 7, archived: 'yes' },
    bad: { bank: 'HDFC Bank', last4: '12', opening: 1, asOf: null },
  };
  const back = A.asAccountAnchors(saved);
  eq('read back: names cleaned, archived and added kept', back[hdfc], { bank: 'HDFC Bank', last4: '1234', opening: 100, asOf: '2026-01-01', name: 'Joint account', archived: true, added: true });
  eq('read back: Cash', back.cash, { bank: 'Cash', last4: '', opening: 42.5, asOf: '2026-02-01', name: 'Wallet', added: true });
  eq('read back: junk names and flags dropped', back[equitas], { bank: 'Equitas Small Finance Bank', last4: '5678', opening: 1, asOf: null });
  ok('read back: bad keys left out', !('cash:' in back) && !('bad' in back));
  eq('read back: a long name cut to 30 characters', A.cleanAccountName('x'.repeat(40))?.length, A.ACCOUNT_NAME_MAX);
  eq('labels: Cash, a name, a bank', [A.accountLabel(back.cash), A.accountLabel(back[hdfc]), A.accountLabel({ bank: 'HDFC Bank', last4: '9999' })], ['Wallet', 'Joint account', 'HDFC Bank ••9999']);
  // Equitas's junk 'archived' was dropped, so it stays a choice; banks by name, Cash last.
  eq('pickers: archived left out unless the entry is in it', A.accountChoices(back).map(c => c.key), [equitas, 'cash']);
  eq('pickers: archived kept for its own entry', A.accountChoices(back, hdfc).map(c => c.key), [equitas, hdfc, 'cash']);
  const anchors = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 0, asOf: null },
    [equitas]: { bank: 'Equitas Small Finance Bank', last4: '5678', opening: 0, asOf: null },
    [A.accountKey('Kotak Mahindra Bank', '1678')]: { bank: 'Kotak Mahindra Bank', last4: '1678', opening: 0, asOf: null },
    cash: A.cashAnchor(0, '2026-01-01'),
  };
  eq('digits: XX1234 finds HDFC', A.accountByDigits(anchors, 'XX1234'), hdfc);
  eq('digits: 0005678 finds Equitas', A.accountByDigits(anchors, '0005678'), equitas);
  eq('digits: 678 matches two, so none', A.accountByDigits(anchors, '678'), undefined);
  eq('digits: 234 matches one', A.accountByDigits(anchors, '234'), hdfc);
  eq('digits: no match', A.accountByDigits(anchors, '4321'), undefined);
  eq('digits: archived not matched', A.accountByDigits({ ...anchors, [hdfc]: { ...anchors[hdfc], archived: true } }, '1234'), undefined);
  eq('bank keys: Cash left out', A.bankKeys(anchors).length, 3);
  eq('short names: for chips and rows', ['Equitas Small Finance Bank', 'HDFC Bank', 'State Bank of India', 'Yes Bank', 'Indian Bank', 'Bank of Baroda', 'Cosmos Co-operative Bank Ltd', 'Bank'].map(A.shortBank),
    ['Equitas', 'HDFC', 'SBI', 'Yes Bank', 'Indian Bank', 'Bank of Baroda', 'Cosmos Co-operative', 'Bank']);
  eq('short labels: a name stays, digits kept, Cash is Cash', [A.accountShortLabel(back[hdfc]), A.accountShortLabel(back[equitas]), A.accountShortLabel({ bank: 'Cash', last4: '' })],
    ['Joint account', 'Equitas ••5678', 'Cash']);
  eq('choices carry the short label', A.accountChoices(back).map(c => c.short), ['Equitas ••5678', 'Wallet']);
  eq('summaries carry it too', A.accountSummaries([], { [equitas]: back[equitas] }, 0).accounts.map(a => [a.label, a.short]), [['Equitas Small Finance Bank ••5678', 'Equitas ••5678']]);
  eq('banks: the readers\' names come first, so a statement joins an account added by hand',
    A.BANKS.slice(0, 7), ['HDFC Bank', 'State Bank of India', 'IDFC FIRST Bank', 'Kotak Mahindra Bank', 'Union Bank of India', 'Saraswat Co-operative Bank', 'Equitas Small Finance Bank']);
}
{
  // 300 random wallets with Cash: banks and Cash still add up, to the paisa.
  let seed2 = 23;
  const rnd = () => { seed2 = (seed2 * 1103515245 + 12345) % 2147483648; return seed2 / 2147483648; };
  for (let n = 0; n < 300; n++) {
    const anchors = {
      [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: Math.round(rnd() * 5_000_000) / 100, asOf: '2026-01-01' },
      [equitas]: { bank: 'Equitas Small Finance Bank', last4: '5678', opening: Math.round(rnd() * 5_000_000) / 100, asOf: '2026-02-01' },
      cash: A.cashAnchor(Math.round(rnd() * 500_000) / 100, `2026-0${1 + Math.floor(rnd() * 5)}-15`),
    };
    const places = [hdfc, equitas, 'cash'];
    const cats = ['Cash Withdrawal', 'Cash Deposit', 'Dining', 'Groceries'];
    const list = Array.from({ length: 30 + Math.floor(rnd() * 200) }, (_, i) => {
      const category = cats[Math.floor(rnd() * cats.length)];
      const type = category === 'Cash Deposit' ? 'INCOME' : category === 'Cash Withdrawal' ? 'EXPENSE' : rnd() < 0.2 ? 'INCOME' : 'EXPENSE';
      return { id: `c${n}-${i}`, amount: Math.round(rnd() * 2_000_000) / 100, type, category, date: `2026-${pad(1 + Math.floor(rnd() * 9))}-${pad(1 + Math.floor(rnd() * 28))}`, account: places[Math.floor(rnd() * 3)] };
    });
    const moves = A.cashMoves(list, anchors);
    const s = A.accountSummaries([...list, ...moves], anchors, 0);
    const wallet = Math.round(A.totalOpening(0, anchors) * 100)
      + [...list, ...moves].reduce((x, t) => x + (t.type === 'INCOME' ? 1 : -1) * Math.round(t.amount * 100), 0);
    ok(`cash wallet ${n}: banks and Cash add up`, Math.round(s.total * 100) === wallet);
    // A withdrawal after the count leaves the total where it was.
    const since = anchors.cash.asOf;
    const moving = list.filter(t => t.account !== 'cash' && t.date > since && (t.category === 'Cash Withdrawal' || t.category === 'Cash Deposit'));
    ok(`cash wallet ${n}: one Cash side for each withdrawal or deposit after the count`, moves.length === moving.length);
    ok(`cash wallet ${n}: every Cash side in Cash`, moves.every(m => m.account === 'cash' && m.cashOf));
  }
}

// ── One account's period, for Home's account cards (1.9.0) ──────────────────
// From 1.13.0 a card says Inflow and Outflow: every entry of the account, as
// its statement shows them (money moved too), not only income and spending.
{
  const anchors = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 1000, asOf: '2026-09-01' },
    [equitas]: { bank: 'Equitas Small Finance Bank', last4: '5678', opening: 50, asOf: '2026-09-01' },
  };
  const list = [
    e('pay', 500, 'INCOME', '2026-10-05', { account: hdfc }),
    e('food', 200, 'EXPENSE', '2026-11-03', { account: hdfc }),
    e('cab', 100.25, 'EXPENSE', '2026-11-30', { account: hdfc }),
    e('self', 300, 'EXPENSE', '2026-11-10', { account: hdfc, category: 'Transfer Out' }), // money moved: still outflow
    e('other', 75, 'EXPENSE', '2026-11-12', { account: equitas }),
    e('typed', 40, 'EXPENSE', '2026-11-12', { createdAt: '2026-11-12T08:00:00.000Z' }),
  ];
  const P = (month, key = hdfc) => A.accountPeriod(key, list, anchors, month, '2026-11-30');
  eq('period: its balance at the end of an earlier month', P('2026-10').balance, 1500);
  eq('period: this month, and all time, now', [P('2026-11').balance, P(null).balance], [899.75, 899.75]);
  eq('period: outflow is every debit, money moved too', [P('2026-11').outflow, P('2026-11').debits], [600.25, 3]);
  eq('period: what came in, that month', [P('2026-10').inflow, P('2026-10').credits, P('2026-11').inflow], [500, 1, 0]);
  eq('period: today', [P('2026-11').todayIn, P('2026-11').todayOut, P('2026-10').todayOut], [0, 100.25, 100.25]);
  eq('period: only its own entries', [P('2026-11', equitas).balance, P('2026-11', equitas).outflow], [-25, 75]);
  eq('period: before anything, its opening', P('2026-08').balance, 1000);
  eq('period: the balance at the start + inflow − outflow is the balance at the end',
    Math.round((P('2026-10').balance + P('2026-11').inflow - P('2026-11').outflow) * 100) / 100, P('2026-11').balance);
  eq('period: an account with nothing', A.accountPeriod('sbi:0000', list, anchors, '2026-11', '2026-11-30'),
    { balance: 0, inflow: 0, outflow: 0, credits: 0, debits: 0, todayIn: 0, todayOut: 0 });
  // The web app's longer periods (after 1.9.0): the months from `from` to the month.
  const L = (month, from, key = hdfc) => A.accountPeriod(key, list, anchors, month, '2026-11-30', from);
  eq('longer period: inflow and outflow over its months, the balance at its end',
    [L('2026-11', '2026-10').inflow, L('2026-11', '2026-10').credits, L('2026-11', '2026-10').outflow, L('2026-11', '2026-10').debits, L('2026-11', '2026-10').balance],
    [500, 1, 600.25, 3, 899.75]);
  eq('longer period: from its own month is that month', L('2026-11', '2026-11'), P('2026-11'));
  eq('longer period: from left out or null is the month', [L('2026-10', undefined), L('2026-10', null)], [P('2026-10'), P('2026-10')]);
  eq('longer period: months before anything', [L('2026-09', '2026-07').inflow, L('2026-09', '2026-07').outflow, L('2026-09', '2026-07').balance], [0, 0, 1000]);
  // On random wallets, every account's month-end balance and month, with
  // what no account claims, is the wallet's, to the paisa; and each
  // account's balance moves from one month's end to the next by exactly its
  // inflow less its outflow.
  let seed3 = 41;
  const rnd = () => { seed3 = (seed3 * 1103515245 + 12345) % 2147483648; return seed3 / 2147483648; };
  for (let n = 0; n < 200; n++) {
    const anchors = {
      [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: Math.round(rnd() * 5_000_000) / 100, asOf: '2026-01-01', ...(rnd() < 0.5 ? { legacy: true } : {}) },
      [equitas]: { bank: 'Equitas Small Finance Bank', last4: '5678', opening: Math.round(rnd() * 5_000_000) / 100, asOf: '2026-02-01' },
    };
    const unassigned = Math.round(rnd() * 300_000) / 100;
    const list = Array.from({ length: 20 + Math.floor(rnd() * 300) }, (_, i) => {
      const r = rnd();
      const extra = r < 0.6 ? { account: r < 0.3 ? hdfc : equitas } : r < 0.8 ? { createdAt: '2026-05-01T09:00:00.000Z' } : {};
      return e(`p${n}-${i}`, Math.round(rnd() * 2_000_000) / 100, rnd() < 0.25 ? 'INCOME' : 'EXPENSE', `2026-${pad(1 + Math.floor(rnd() * 9))}-${pad(1 + Math.floor(rnd() * 28))}`, extra);
    });
    const month = `2026-${pad(2 + Math.floor(rnd() * 8))}`;
    const before = `2026-${pad(+month.slice(5) - 1)}`;
    const keys = [hdfc, equitas, A.OTHER_ENTRIES];
    const parts = keys.map(k => A.accountPeriod(k, list, anchors, month, '2026-09-30'));
    const prior = keys.map(k => A.accountPeriod(k, list, anchors, before, '2026-09-30'));
    const cents = x => Math.round(x * 100);
    const wallet = cents(A.totalOpening(unassigned, anchors))
      + list.filter(t => t.date.slice(0, 7) <= month).reduce((x, t) => x + (t.type === 'INCOME' ? 1 : -1) * cents(t.amount), 0);
    ok(`period wallet ${n}: accounts and other entries make the month-end balance`,
      parts.reduce((x, f) => x + cents(f.balance), 0) + cents(unassigned) === wallet);
    const inMonth = list.filter(t => t.date.slice(0, 7) === month);
    const out = inMonth.filter(t => t.type === 'EXPENSE').reduce((x, t) => x + cents(t.amount), 0);
    const got = inMonth.filter(t => t.type === 'INCOME').reduce((x, t) => x + cents(t.amount), 0);
    ok(`period wallet ${n}: and the month's outflow and inflow`,
      parts.reduce((x, f) => x + cents(f.outflow), 0) === out && parts.reduce((x, f) => x + cents(f.inflow), 0) === got);
    ok(`period wallet ${n}: each account's balance moves by its inflow less its outflow`,
      parts.every((f, i) => cents(f.balance) === cents(prior[i].balance) + cents(f.inflow) - cents(f.outflow)));
    // A longer period ending with the month: its months' outflow and inflow, and the same month-end balance.
    const from = `2026-${pad(Math.max(1, +month.slice(5) - Math.floor(rnd() * 6)))}`;
    const longer = keys.map(k => A.accountPeriod(k, list, anchors, month, '2026-09-30', from));
    const inSpan = list.filter(t => t.date.slice(0, 7) >= from && t.date.slice(0, 7) <= month);
    ok(`period wallet ${n}: a longer period's outflow and inflow, ${from} to ${month}`,
      longer.reduce((x, f) => x + cents(f.outflow), 0) === inSpan.filter(t => t.type === 'EXPENSE').reduce((x, t) => x + cents(t.amount), 0)
      && longer.reduce((x, f) => x + cents(f.inflow), 0) === inSpan.filter(t => t.type === 'INCOME').reduce((x, t) => x + cents(t.amount), 0));
    ok(`period wallet ${n}: a longer period ends on the same balance`,
      longer.every((f, i) => f.balance === parts[i].balance));
  }
}

console.log(`accounts: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
