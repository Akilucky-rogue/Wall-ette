#!/usr/bin/env node
/**
 * What a share shows (services/sharedCopy.ts): the copy the owner's device
 * writes for the person they shared with.
 *
 * Checks, on made-up wallets, that:
 *   - the months a share covers, the day in India and the financial year are
 *     the server's (functions/src/shared.ts), on any day, so the device never
 *     writes a month the rules refuse
 *   - what each entry was (its nature) follows how the wallet counts it
 *   - account names carry no account number, and two alike are told apart
 *   - Balances: only the balances; every account's balance, or the chosen
 *     ones', adding up to the wallet's (or their) total; what went into and
 *     came out of investments and loans over the share's months
 *   - Summary: each month's inflow and outflow are Home's for the same
 *     accounts (money moved between two shared accounts left out), the
 *     natures add up to them, income and spending are Pulse's, spending by
 *     category adds up to spending, with no more than 60 categories
 *   - Every entry: each entry of the month once, newest first, in parts of
 *     at most 2,000 and well inside a document's size; account names only
 *     when there are several; notes only when the owner chose them
 *   - every document has the shape the rules ask for and a place the server
 *     allows today
 *   - writing: only what changed, entries before their month and the
 *     balances last; a last-12-months share lets its oldest month go
 *   - 300 random wallets and choices of accounts: Home's figures, to the paisa
 *   - the CSV the person shared with downloads: months and entries in
 *     rupees, formulas written as text
 *   - for Books (from 1.13.0): a business's or an HUF's wallet says what it
 *     is on the balances (never its GSTIN); an entry in Cash says so, and
 *     each half of a move inside the wallet names the other when that half
 *     is shared too; on 300 random wallets the person's Books, from the copy
 *     alone, are the owner's for the same accounts, and a year's change in
 *     the accounts is its months' inflow less outflow
 *
 * Usage (after `npm ci`):
 *   node scripts/check-shared-copy.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-shared-copy-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'sharedCopy.ts'))};`,
  `export { LIMITS } from ${JSON.stringify(join(root, 'services', 'shareTypes.ts'))};`,
  `export { cashFlow, insidePairs, monthsPeriod } from ${JSON.stringify(join(root, 'services', 'cashflow.ts'))};`,
  `export { accountKey, accountSummaries, cashMoves, CASH_KEY, OTHER_ENTRIES, entryAccount, legacyAccount } from ${JSON.stringify(join(root, 'services', 'accounts.ts'))};`,
  `export { bookEntries, sharedBookEntries, yearBooks } from ${JSON.stringify(join(root, 'services', 'books.ts'))};`,
].join('\n'));
const clientBundle = join(tmp, 'client.mjs');
const serverBundle = join(tmp, 'server.mjs');
await build({ entryPoints: [entry], outfile: clientBundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
await build({ entryPoints: [join(root, 'functions', 'src', 'shared.ts')], outfile: serverBundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const C = await import(pathToFileURL(clientBundle).href);
const S = await import(pathToFileURL(serverBundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; if (failures <= 40) console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, cond) => { checks++; if (!cond) { failures++; if (failures <= 40) console.log(`  FAIL ${label}`); } };

const pad = n => String(n).padStart(2, '0');
/** An object with its keys in order, to compare maps whatever order they were filled in. */
const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const paise = x => Math.round(x * 100);
const sum = list => list.reduce((s, v) => s + v, 0);

// 2 Dec 2026, 19:30 in India.
const NOW = new Date('2026-12-02T14:00:00Z');
const TODAY = C.indiaDay(NOW);
const UPDATED = '2026-12-02T14:00:00.000Z';

// ── Months, as the server reckons them ──────────────────────────────────────
{
  eq('india: the day there', [C.indiaDay(new Date('2026-12-31T19:00:00Z')), C.indiaDay(new Date('2026-12-31T18:29:00Z')), TODAY],
    ['2027-01-01', '2026-12-31', '2026-12-02']);
  let same = true;
  for (let t = Date.parse('2025-01-01T00:00:00Z'); t < Date.parse('2029-01-01T00:00:00Z'); t += 3_600_000 * 7) {
    if (C.indiaDay(new Date(t)) !== S.indiaDay(new Date(t))) { same = false; break; }
  }
  ok('india: the same day as the server, every 7 hours for four years', same);
  const months = [];
  for (let y = 2023; y <= 2028; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${pad(m)}`);
  eq('fy: the year each month is in, as the server has it', months.map(C.fyStart), months.map(S.fyStart));

  // Every kind of period, made as the server makes it, on many days.
  let agree = 0, tried = 0;
  const days = [];
  for (let t = Date.parse('2026-12-02T14:00:00Z'); t < Date.parse('2029-02-01T00:00:00Z'); t += 86_400_000 * 5 + 3_600_000 * 5) days.push(new Date(t));
  const made = [S.cleanPeriod({ period: 'last12' }, NOW), S.cleanPeriod({ period: 'from', from: '2024-03' }, NOW),
    S.cleanPeriod({ period: 'from', from: '2026-12' }, NOW), S.cleanPeriod({ period: 'fy', from: '2025-06' }, NOW),
    S.cleanPeriod({ period: 'fy', from: '2026-12' }, NOW)];
  for (const share of made) for (const day of days) {
    tried++;
    if (JSON.stringify(C.shareMonths(share, C.indiaDay(day))) === JSON.stringify(S.shareMonths(share, day))) agree++;
  }
  eq('months: the server\'s, for every kind of period, on every fifth day for two years', agree, tried);
  eq('months: the last 12', C.shareMonths(made[0], TODAY), ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  eq('months: the last 12 roll on', C.shareMonths(made[0], '2027-01-01').slice(0, 1).concat(C.shareMonths(made[0], '2027-01-01').slice(-1)), ['2026-02', '2027-01']);
  eq('months: a financial year, and never after this month', [C.shareMonths(made[3], TODAY).length, C.shareMonths(made[4], TODAY)],
    [12, ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']]);
}

// ── Natures ─────────────────────────────────────────────────────────────────
{
  const f = (flow, moved = null) => ({ flow, moved, rule: null });
  eq('nature: income, refunds, spending', [
    C.natureOf({ category: 'Salary' }, f('income')), C.natureOf({ category: 'Refunds' }, f('income')), C.natureOf({ category: 'Refunds' }, f('spend')),
  ], ['income', 'refund', 'spending']);
  eq('nature: money moved, by why', ['mine', 'family', 'investment', 'loan', 'hub', 'cash', 'reversal', 'ignore', 'adjustment']
    .map(m => C.natureOf({ category: 'Other' }, f('moved', m))),
  ['own', 'family', 'investment', 'loan', 'friends', 'cash', 'reversal', 'other', 'other']);
}

// ── Names, with no account numbers ──────────────────────────────────────────
{
  const names = ['Salary 50100123456789', 'HDFC ••1234', 'Joint XX4321', 'Flat 12 rent', 'Card *9876 bills', 'Savings'];
  eq('names: the server takes out the same digits', names.map(C.withoutNumbers), names.map(n => S.cleanAccountName(n)));
  const hdfc = C.accountKey('HDFC Bank', '1234');
  const sbi = C.accountKey('State Bank of India', '5678');
  const sbi2 = C.accountKey('State Bank of India', '9999');
  const kotak = C.accountKey('Kotak Mahindra Bank', '4321');
  const anchors = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 0, asOf: null, name: 'Salary' },
    [sbi]: { bank: 'State Bank of India', last4: '5678', opening: 0, asOf: null },
    [sbi2]: { bank: 'State Bank of India', last4: '9999', opening: 0, asOf: null },
    [kotak]: { bank: 'Kotak Mahindra Bank', last4: '4321', opening: 0, asOf: null, name: 'Kotak 50100987654' },
    cash: { bank: 'Cash', last4: '', opening: 0, asOf: null, added: true },
  };
  const out = C.shareAccountNames([hdfc, sbi, sbi2, kotak, 'cash', 'other', 'axis-bank:1111'], anchors);
  eq('names: as the owner named them, or the bank; Cash; other entries; two alike numbered', [...out.values()],
    ['Salary', 'State Bank of India', 'State Bank of India (2)', 'Kotak', 'Cash', 'Other entries', 'Axis Bank']);
}

// ── A made-up wallet ────────────────────────────────────────────────────────
const hdfc = C.accountKey('HDFC Bank', '1234');
const sbi = C.accountKey('State Bank of India', '5678');
const e = (id, amount, type, date, extra = {}) => ({ id, amount, type, date, category: 'Other', merchant: id, ...extra });
const moved = { mine: 'mine', inv: 'investment', loan: 'loan', fam: 'family', hub: 'hub', rev: 'reversal' };

/** A wallet as the context has it: entries as they count (the ledger), how each counts, the pairs inside it. */
function wallet(list, anchors, own = new Map(), rev = new Map(), unassignedOpening = 0) {
  const cashSide = C.cashMoves(list, anchors);
  const ledger = [...list, ...cashSide];
  const flowOf = t => {
    if (t.cashOf || (t.category === 'Cash Withdrawal' && anchors.cash)) return { flow: 'moved', moved: 'cash', rule: null };
    if (t._moved) return { flow: 'moved', moved: t._moved, rule: null };
    if (own.has(t.id)) return { flow: 'moved', moved: 'mine', rule: null };
    if (rev.has(t.id)) return { flow: 'moved', moved: 'reversal', rule: null };
    return { flow: t.type === 'INCOME' ? 'income' : 'spend', moved: null, rule: null };
  };
  const counted = ledger.filter(t => flowOf(t).flow !== 'moved');
  const pairs = C.insidePairs(cashSide, own, rev);
  return { ledger, counted, flowOf, anchors, unassignedOpening, pairs };
}

const shareOf = (level, periodChoice, extra = {}) => ({
  level, notes: false, allAccounts: true, ...S.cleanPeriod(periodChoice, NOW), ...extra,
});

function copy(w, share, keys = null, today = TODAY, wallet = undefined) {
  return C.buildCopy({
    share, keys, entries: w.ledger, counted: w.counted, flowOf: w.flowOf, anchors: w.anchors,
    unassignedOpening: w.unassignedOpening, pairs: w.pairs, today, updatedAt: UPDATED, wallet,
  });
}

// The rules' shapes (firestore.rules, shareDocShape), checked here as there.
const PAISE_MAX = 100_000_000_000;
const isPaise = v => Number.isInteger(v) && v >= -PAISE_MAX && v <= PAISE_MAX;
const hasOnly = (o, keys) => Object.keys(o).every(k => keys.includes(k));
function shapeOk(id, d) {
  if (typeof d.updatedAt !== 'string') return false;
  if (id === 'balances') {
    const w = d.wallet;
    const walletOk = w === undefined || (w.type === 'huf' ? hasOnly(w, ['type'])
      : w.type === 'business' && hasOnly(w, ['type', 'does', 'form', 'gst'])
        && ['freelance', 'professional', 'agency', 'shop', 'other'].includes(w.does ?? 'other')
        && ['proprietorship', 'partnership', 'llp'].includes(w.form ?? 'proprietorship') && typeof (w.gst ?? false) === 'boolean');
    return hasOnly(d, ['kind', 'asOf', 'accounts', 'total', 'investing', 'borrowing', 'wallet', 'updatedAt']) && d.kind === 'balances'
      && /^\d{4}-\d{2}-\d{2}$/.test(d.asOf) && Array.isArray(d.accounts) && d.accounts.length <= 21 && isPaise(d.total)
      && [d.investing, d.borrowing].every(m => hasOnly(m, ['in', 'out']) && isPaise(m.in ?? 0) && isPaise(m.out ?? 0)) && walletOk;
  }
  if (id.startsWith('m_')) {
    return hasOnly(d, ['kind', 'month', 'inflow', 'outflow', 'income', 'spending', 'inBy', 'outBy', 'byCategory', 'parts', 'updatedAt'])
      && d.kind === 'month' && d.month === id.split('_')[1] && [d.inflow, d.outflow, d.income, d.spending].every(isPaise)
      && Object.keys(d.inBy).length <= 12 && Object.keys(d.outBy).length <= 12 && Object.keys(d.byCategory).length <= 60
      && (!('parts' in d) || (Number.isInteger(d.parts) && d.parts >= 0 && d.parts <= 20));
  }
  if (id.startsWith('e_')) {
    return hasOnly(d, ['kind', 'month', 'part', 'entries', 'updatedAt']) && d.kind === 'entries' && d.month === id.split('_')[1]
      && d.part === Number(id.split('_')[2]) && Array.isArray(d.entries) && d.entries.length <= 2000;
  }
  return false;
}
/** Firestore's size of a document of the copy (with its name), to stay under 1 MiB. */
const docBytes = (id, d) => {
  const val = v => typeof v === 'string' ? Buffer.byteLength(v) + 1 : typeof v === 'number' || typeof v === 'boolean' ? 8
    : Array.isArray(v) ? sum(v.map(val)) : v && typeof v === 'object' ? sum(Object.entries(v).map(([k, x]) => Buffer.byteLength(k) + 1 + val(x))) : 1;
  return val(d) + 32 + Buffer.byteLength(`projects/p/databases/(default)/documents/shares/abcdefghijklmnopqrst/data/${id}`) + 16;
};

function allShapes(label, docs, share, now = NOW) {
  let shapes = true, allowed = true, sized = true;
  for (const [id, d] of docs) {
    if (!shapeOk(id, d)) { shapes = false; console.log(`    shape: ${id}`); }
    if (!S.docAllowedNow(share, id, now)) { allowed = false; console.log(`    not allowed: ${id}`); }
    if (docBytes(id, d) > 1_048_487) sized = false;
  }
  ok(`${label}: every document has the rules' shape`, shapes);
  ok(`${label}: every document is one the server allows today`, allowed);
  ok(`${label}: every document fits in Firestore`, sized);
}

{
  const anchors = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 25000, asOf: '2026-01-01', name: 'Salary 5010012345' },
    [sbi]: { bank: 'State Bank of India', last4: '5678', opening: 10000.5, asOf: '2026-01-01' },
    cash: { bank: 'Cash', last4: '', opening: 3000, asOf: '2026-01-01', added: true },
  };
  const list = [
    e('pay-nov', 90000, 'INCOME', '2026-11-01', { account: hdfc, category: 'Salary', note: 'November pay' }),
    e('rent-nov', 22000, 'EXPENSE', '2026-11-05', { account: hdfc, category: 'Rent' }),
    e('swiggy', 640.5, 'EXPENSE', '2026-11-06', { account: sbi, category: 'Food & Dining', merchant: 'SWIGGY BANGALORE' }),
    e('refund', 640.5, 'INCOME', '2026-11-09', { account: sbi, category: 'Refunds' }),
    e('sip', 5000, 'EXPENSE', '2026-11-10', { account: hdfc, category: 'Investment', _moved: 'investment' }),
    e('loan-in', 100000, 'INCOME', '2026-11-12', { account: sbi, category: 'Loan & EMI', _moved: 'loan' }),
    e('emi', 4500, 'EXPENSE', '2026-11-15', { account: hdfc, category: 'Loan & EMI', _moved: 'loan' }),
    e('to-sbi', 15000, 'EXPENSE', '2026-11-20', { account: hdfc, category: 'Transfer' }),
    e('from-hdfc', 15000, 'INCOME', '2026-11-20', { account: sbi, category: 'Transfer' }),
    e('atm', 2000, 'EXPENSE', '2026-11-21', { account: hdfc, category: 'Cash Withdrawal' }),
    e('chai', 40, 'EXPENSE', '2026-11-21', { account: 'cash', category: 'Food & Dining' }),
    e('mum', 5000, 'EXPENSE', '2026-11-25', { account: sbi, category: 'Family', _moved: 'family' }),
    e('split', 250, 'EXPENSE', '2026-11-26', { account: hdfc, category: 'Food & Dining' }),
    e('split~lent', 750, 'EXPENSE', '2026-11-26', { account: hdfc, category: 'Food & Dining', _moved: 'hub', note: 'Lent to friends in Split', hubPart: 'lent' }),
    e('typed', 300, 'EXPENSE', '2026-11-27', { category: 'Shopping', createdAt: '2026-11-27T10:00:00Z' }),
    // On its way at the month's end: out on the 30th, in on the 1st.
    e('late-out', 7000, 'EXPENSE', '2026-11-30', { account: hdfc, category: 'Transfer' }),
    e('late-in', 7000, 'INCOME', '2026-12-01', { account: sbi, category: 'Transfer' }),
    e('pay-dec', 90000, 'INCOME', '2026-12-01', { account: hdfc, category: 'Salary' }),
    e('old', 1200, 'EXPENSE', '2025-12-31', { account: hdfc, category: 'Shopping' }),
  ];
  const own = new Map([['to-sbi', 'from-hdfc'], ['from-hdfc', 'to-sbi'], ['late-out', 'late-in'], ['late-in', 'late-out']]);
  const w = wallet(list, anchors, own);

  // Balances only.
  const share = shareOf('balances', { period: 'from', from: '2026-01' });
  const b = copy(w, share);
  eq('balances: only the balances', [...b.keys()], ['balances']);
  const bal = b.get('balances');
  const sums = C.accountSummaries(w.ledger, anchors, 0);
  eq('balances: every account\'s, to the paisa, adding up to the wallet\'s', [sum(bal.accounts.map(a => a.b)), bal.total], [paise(sums.total), paise(sums.total)]);
  eq('balances: names without numbers, and what each account is', bal.accounts.map(a => [a.n, a.k]),
    [['Salary', 'bank'], ['State Bank of India', 'bank'], ['Cash', 'bank'].slice(0, 1).concat('cash'), ['Other entries', 'other']]);
  eq('balances: as far as the newest entry', bal.asOf, '2026-12-01');
  eq('balances: investing and borrowing over the share\'s months', [bal.investing, bal.borrowing],
    [{ in: 0, out: 500000 }, { in: 10000000, out: 450000 }]);
  const lastYear = copy(w, shareOf('balances', { period: 'fy', from: '2025-06' })).get('balances');
  eq('balances: only the share\'s months count for investing and borrowing', [lastYear.investing, lastYear.borrowing], [{ in: 0, out: 0 }, { in: 0, out: 0 }]);
  allShapes('balances', b, share);

  // Summary.
  const sShare = shareOf('summary', { period: 'from', from: '2026-01' });
  const s = copy(w, sShare);
  const ids = [...s.keys()];
  eq('summary: the balances and one summary for each month, no entries', [ids.length, ids.filter(i => i.startsWith('e_')).length, s.has('m_2026-01'), s.has('m_2026-12'), s.has('m_2025-12')], [13, 0, true, true, false]);
  const nov = s.get('m_2026-11');
  const home = C.cashFlow(w.ledger, C.monthsPeriod('2026-11'), TODAY, w.pairs);
  eq('summary: inflow and outflow are Home\'s, money moved inside left out', [nov.inflow, nov.outflow], [paise(home.inflow), paise(home.outflow)]);
  eq('summary: what came in, by what it was', sorted(nov.inBy), sorted({ income: 9000000, refund: 64050, loan: 10000000 }));
  eq('summary: what went out, by what it was', sorted(nov.outBy), sorted({ spending: 2323050, investment: 500000, loan: 450000, own: 700000, family: 500000, friends: 75000 }));
  eq('summary: the natures add up', [sum(Object.values(nov.inBy)), sum(Object.values(nov.outBy))], [nov.inflow, nov.outflow]);
  eq('summary: income and spending as Pulse counts them', [nov.income, nov.spending], [9064050, 2323050]);
  eq('summary: spending by category adds up', [sum(Object.values(nov.byCategory)), nov.byCategory['Rent'], nov.byCategory['Food & Dining']], [nov.spending, 2200000, 93050]);
  ok('summary: no parts at this level', !('parts' in nov));
  const dec = s.get('m_2026-12');
  eq('summary: a transfer still on its way counts in each month', [dec.inflow, sorted(dec.inBy)], [9700000, sorted({ income: 9000000, own: 700000 })]);
  eq('summary: an empty month', [s.get('m_2026-03').inflow, s.get('m_2026-03').outflow, s.get('m_2026-03').byCategory], [0, 0, {}]);
  allShapes('summary', s, sShare);

  // Every entry.
  const eShare = shareOf('entries', { period: 'from', from: '2026-01' });
  const all = copy(w, eShare);
  const part = all.get('e_2026-11_1');
  const novEntries = w.ledger.filter(t => t.date.startsWith('2026-11'));
  eq('entries: each of the month once, in one part', [all.get('m_2026-11').parts, part.entries.length, new Set(part.entries.map(x => x.id)).size], [1, novEntries.length, novEntries.length]);
  eq('entries: what came in and went out, gross', [sum(part.entries.filter(x => x.t === 'i').map(x => x.a)), sum(part.entries.filter(x => x.t === 'o').map(x => x.a))],
    [paise(sum(novEntries.filter(t => t.type === 'INCOME').map(t => t.amount))), paise(sum(novEntries.filter(t => t.type === 'EXPENSE').map(t => t.amount)))]);
  ok('entries: newest first', part.entries.every((x, i, l) => i === 0 || l[i - 1].d >= x.d));
  const swiggy = part.entries.find(x => x.id === 'swiggy');
  eq('entries: an entry as Vault shows it', swiggy, { id: 'swiggy', d: '2026-11-06', p: swiggy.p, c: 'Food & Dining', n: 'spending', a: 64050, t: 'o', ac: 'State Bank of India' });
  ok('entries: its payee tidied', swiggy.p.length > 0 && swiggy.p !== 'SWIGGY BANGALORE');
  eq('entries: payees with no account numbers or references', ['From HDFC Bank ••1234', 'NEFT/50100123456789/RAVI KUMAR', 'UPI-9876543210@ybl', 'Store 42']
    .map(m => C.sharePayee({ merchant: m, category: 'Transfer' })).map(p => /\d{4,}/.test(p)), [false, false, false, false]);
  eq('entries: Cash\'s side names the bank, not its number', part.entries.find(x => x.id === 'cash-atm').p.includes('5010012345'), false);
  eq('entries: a split payment as your share and the part lent', part.entries.filter(x => x.id.startsWith('split')).map(x => [x.n, x.a]).sort(), [['friends', 75000], ['spending', 25000]]);
  eq('entries: the account each came from, by name', [...new Set(part.entries.map(x => x.ac))].sort(), ['Cash', 'Other entries', 'Salary', 'State Bank of India']);
  ok('entries: no notes unless chosen', part.entries.every(x => !('no' in x)));
  const withNotes = copy(w, { ...eShare, notes: true }).get('e_2026-11_1').entries;
  eq('entries: notes when chosen', withNotes.filter(x => x.no).map(x => [x.id, x.no]).sort(), [['pay-nov', 'November pay'], ['split~lent', 'Lent to friends in Split']]);
  const empty = all.get('m_2026-03');
  eq('entries: a month with none has no parts', [empty.parts, all.has('e_2026-03_1')], [0, false]);
  allShapes('entries', all, eShare);
  // For Books (from 1.13.0): moves inside the wallet name their other half, and Cash's entries say so.
  const byId = Object.fromEntries([...part.entries, ...all.get('e_2026-12_1').entries].map(x => [x.id, x]));
  eq('books: each half of a move between two accounts names the other', [byId['to-sbi'].o, byId['from-hdfc'].o], ['from-hdfc', 'to-sbi']);
  eq('books: across a month\'s end too', [byId['late-out'].o, byId['late-in'].o], ['late-in', 'late-out']);
  eq('books: a withdrawal and Cash\'s side of it', [byId['atm'].o, byId['cash-atm'].o], ['cash-atm', 'atm']);
  eq('books: Cash\'s entries say so, and only they', part.entries.filter(x => x.k).map(x => [x.id, x.k]).sort(), [['cash-atm', 'cash'], ['chai', 'cash']]);
  ok('books: no other entry is linked', part.entries.filter(x => x.o).every(x => ['to-sbi', 'from-hdfc', 'late-out', 'atm', 'cash-atm'].includes(x.id)));
  const hdfcOnly = copy(w, { ...eShare, allAccounts: false }, [hdfc]).get('e_2026-11_1').entries;
  ok('books: a move to an account not shared names nothing', hdfcOnly.every(x => !('o' in x)));
  const decOnly = copy(w, shareOf('entries', { period: 'from', from: '2026-12' })).get('e_2026-12_1').entries;
  ok('books: nor one whose other half is in a month not shared', !('o' in decOnly.find(x => x.id === 'late-in')));
  eq('books: a business says what it is on the balances, nothing more',
    copy(w, eShare, null, TODAY, { type: 'business', does: 'shop', form: 'partnership', gst: false, gstin: '27AAPFU0939F1ZV', name: 'Northwind' }).get('balances').wallet,
    { type: 'business', does: 'shop', form: 'partnership', gst: false });
  eq('books: a business with nothing said is a proprietorship doing something else', copy(w, eShare, null, TODAY, { type: 'business' }).get('balances').wallet,
    { type: 'business', does: 'other', form: 'proprietorship', gst: false });
  eq('books: an HUF, and only that', copy(w, eShare, null, TODAY, { type: 'huf', does: 'shop', karta: 'Ravi' }).get('balances').wallet, { type: 'huf' });
  ok('books: a personal wallet says nothing', !('wallet' in all.get('balances')));
  const business = copy(w, eShare, null, TODAY, { type: 'business', does: 'freelance', form: 'proprietorship', gst: true });
  allShapes('a business\'s copy', business, eShare);
  eq('books: a business\'s "my own account" moves stay own moves when both halves are its own', business.get('m_2026-11').outBy.own, 700000);
  const text = JSON.stringify([...all.values()]);
  ok('entries: no account key or number anywhere in the copy', !text.includes(hdfc) && !text.includes(sbi) && !text.includes('5010012345') && !text.includes('1234') && !text.includes('5678'));

  // Chosen accounts.
  const one = copy(w, { ...eShare, allAccounts: false }, [hdfc]);
  const oneBal = one.get('balances');
  const hdfcSum = sums.accounts.find(a => a.key === hdfc);
  eq('accounts: only the one chosen, and its balance', [oneBal.accounts.map(a => a.n), oneBal.total], [['Salary'], paise(hdfcSum.balance)]);
  const oneNov = one.get('m_2026-11');
  const hdfcHome = C.cashFlow(w.ledger.filter(t => t.account === hdfc), C.monthsPeriod('2026-11'), TODAY, w.pairs);
  eq('accounts: a move to an account not shared counts, as on its own card', [oneNov.inflow, oneNov.outflow, oneNov.outBy.own], [paise(hdfcHome.inflow), paise(hdfcHome.outflow), 2200000]);
  eq('accounts: income and spending of that account only', [oneNov.income, oneNov.spending], [9000000, 2225000]);
  ok('accounts: no account names on entries when there is one', one.get('e_2026-11_1').entries.every(x => !('ac' in x)));
  ok('accounts: nothing from the others', one.get('e_2026-11_1').entries.every(x => !['swiggy', 'refund', 'from-hdfc', 'chai'].includes(x.id)));
  const two = copy(w, { ...eShare, allAccounts: false }, [hdfc, sbi]);
  eq('accounts: a move between two shared accounts is left out', [two.get('m_2026-11').inBy.own, two.get('m_2026-11').outBy.own], [undefined, 700000]);
  const twoHome = C.cashFlow(w.ledger.filter(t => t.account === hdfc || t.account === sbi), C.monthsPeriod('2026-11'), TODAY, w.pairs);
  eq('accounts: two accounts\' inflow and outflow are Home\'s for them', [two.get('m_2026-11').inflow, two.get('m_2026-11').outflow], [paise(twoHome.inflow), paise(twoHome.outflow)]);
  eq('accounts: an account no longer in the wallet is left out', copy(w, shareOf('balances', { period: 'last12' }), [hdfc, 'axis-bank:1111']).get('balances').accounts.length, 1);

  // The tax pack is Plus's (the release with paid plans): a plan without it writes none and says so.
  const pack = () => ({ lines: [] });
  const withTax = (open) => C.buildCopy({
    share: eShare, keys: null, entries: w.ledger, counted: w.counted, flowOf: w.flowOf, anchors, unassignedOpening: 0, pairs: w.pairs,
    today: TODAY, updatedAt: '2026-12-03T09:00:00.000Z', taxPack: pack, ...(open === undefined ? {} : { taxPackOpen: open }),
  });
  const taxIds = c => [...c.keys()].filter(id => id.startsWith('tx_'));
  eq('tax pack: with Plus, a year\'s pack and nothing said', [taxIds(withTax(true)).length > 0, 'taxPack' in withTax(true).get('balances')], [true, false]);
  eq('tax pack: before plans, as with Plus', taxIds(withTax(undefined)).length > 0, true);
  eq('tax pack: without Plus, none, and the balances say so', [taxIds(withTax(false)), withTax(false).get('balances').taxPack], [[], false]);

  // Writing what changed.
  const have = new Map([...all].map(([id, d]) => [id, C.copySignature(d)]));
  eq('writing: nothing when nothing changed', C.copyPlan(all, have), { write: [], remove: [] });
  const later = C.buildCopy({ share: eShare, keys: null, entries: w.ledger, counted: w.counted, flowOf: w.flowOf, anchors, unassignedOpening: 0, pairs: w.pairs, today: TODAY, updatedAt: '2026-12-03T09:00:00.000Z' });
  eq('writing: nothing when only the time is new', C.copyPlan(later, have), { write: [], remove: [] });
  const changed = list.map(t => (t.id === 'rent-nov' ? { ...t, amount: 23000 } : t));
  const w2 = wallet(changed, anchors, own);
  eq('writing: only the month that changed, entries first, the balances last', C.copyPlan(copy(w2, eShare), have),
    { write: ['e_2026-11_1', 'm_2026-11', 'balances'], remove: [] });
  const rolled = copy(w, shareOf('entries', { period: 'last12' }), null, '2027-01-01');
  const plan = C.copyPlan(rolled, new Map([...copy(w, shareOf('entries', { period: 'last12' }))].map(([id, d]) => [id, C.copySignature(d)])));
  eq('writing: a last-12-months share lets its oldest month go and adds the new one', [plan.remove, plan.write.filter(id => id.includes('2027'))], [['m_2026-01'], ['m_2027-01']]);
  allShapes('rolled on', rolled, shareOf('entries', { period: 'last12' }), new Date('2026-12-31T19:00:00Z'));
  const fy = copy(w, shareOf('entries', { period: 'fy', from: '2025-06' }));
  eq('writing: a financial year\'s months only', [...fy.keys()].filter(id => id.startsWith('m_')).sort().slice(0, 1).concat([...fy.keys()].filter(id => id.startsWith('m_')).sort().slice(-1)), ['m_2025-04', 'm_2026-03']);
  ok('writing: the December entry before the year began is in it', fy.get('e_2025-12_1')?.entries.some(x => x.id === 'old'));
}

// ── For the person it's shared with: CSV ────────────────────────────────────
{
  const anchors = {
    [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 1000, asOf: '2026-10-01', name: 'Salary' },
    [sbi]: { bank: 'State Bank of India', last4: '5678', opening: 0, asOf: '2026-10-01' },
  };
  const list = [
    e('a', 50000, 'INCOME', '2026-10-01', { account: hdfc, category: 'Salary', merchant: 'NORTHWIND LABS', note: 'October, "with bonus"' }),
    e('b', 1200.5, 'EXPENSE', '2026-10-04', { account: sbi, category: 'Groceries', merchant: '=HYPERLINK("x")' }),
    e('c', 300, 'EXPENSE', '2026-11-02', { account: hdfc, category: 'Dining', merchant: 'CAFE' }),
  ];
  const w = wallet(list, anchors);
  const docs = copy(w, { ...shareOf('entries', { period: 'from', from: '2026-10' }), notes: true });
  eq('csv: the months the copy holds, oldest first', C.copyMonths(docs), ['2026-10', '2026-11', '2026-12']);
  eq('csv: a month\'s entries, newest first', C.monthEntries(docs, '2026-10').map(x => x.id), ['b', 'a']);
  const sum1 = C.summaryCsv(docs);
  eq('csv: one row a month, in rupees', [sum1.rows, sum1.csv.split('\n')[1].split(',').slice(0, 5)], [3, ['2026-10', '50000.00', '1200.50', '50000.00', '1200.50']]);
  ok('csv: the summary\'s kinds in columns', sum1.csv.split('\n')[0].includes('"In: Income"') && sum1.csv.split('\n')[0].includes('"Out: Spending"'));
  const all = C.entriesCsv(docs);
  const lines = all.csv.split('\n');
  eq('csv: every entry, oldest first', [all.rows, lines.slice(1).map(l => l.slice(0, 10))], [3, ['2026-10-01', '2026-10-04', '2026-11-02']]);
  ok('csv: inflow and outflow in their own columns', lines[1].includes(',Income,50000.00,,') && lines[2].includes(',Spending,,1200.50,'));
  const formula = lines[2].split(',')[1];
  ok('csv: a payee that looks like a formula is written as text', !formula.startsWith('"=') && !formula.startsWith('='));
  ok('csv: quotes in a note are doubled', lines[1].includes('"October, ""with bonus"""'));
  ok('csv: the account by name', lines[1].includes('"Salary"') && lines[2].includes('"State Bank of India"'));
  eq('csv: one month', C.entriesCsv(docs, '2026-11').rows, 1);
}

// ── Big months ──────────────────────────────────────────────────────────────
{
  const anchors = { [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 0, asOf: '2026-01-01' } };
  const many = [];
  for (let i = 0; i < 4500; i++) many.push(e(`m${i}`, 1 + (i % 97), 'EXPENSE', `2026-10-${pad(1 + (i % 28))}`, { account: hdfc, category: `Cat ${i % 70}` }));
  const w = wallet(many, anchors);
  const share = shareOf('entries', { period: 'from', from: '2026-10' });
  const big = copy(w, share);
  const oct = big.get('m_2026-10');
  eq('big: 4,500 entries in three parts of at most 2,000', [oct.parts, [1, 2, 3].map(p => big.get(`e_2026-10_${p}`).entries.length)], [3, [2000, 2000, 500]]);
  eq('big: every entry once', new Set([1, 2, 3].flatMap(p => big.get(`e_2026-10_${p}`).entries.map(x => x.id))).size, 4500);
  eq('big: 70 categories as 60, the rest as Other, adding up', [Object.keys(oct.byCategory).length, sum(Object.values(oct.byCategory)) === oct.spending, 'Other' in oct.byCategory], [60, true, true]);
  allShapes('big', big, share);

  // Long notes in another script: parts by size, not only by count.
  const noted = many.slice(0, 3000).map(t => ({ ...t, note: 'खर्च '.repeat(60), merchant: 'दुकान '.repeat(20) }));
  const wn = wallet(noted, anchors);
  const heavy = copy(wn, { ...share, notes: true });
  const parts = heavy.get('m_2026-10').parts;
  ok('big: long notes split into more parts', parts > 2);
  ok('big: each part well inside a document', [...heavy].filter(([id]) => id.startsWith('e_')).every(([id, d]) => docBytes(id, d) < 900_000));
  eq('big: every noted entry once', sum([...heavy].filter(([id]) => id.startsWith('e_')).map(([, d]) => d.entries.length)), 3000);
  ok('big: notes cut to 200 letters', [...heavy].filter(([id]) => id.startsWith('e_')).every(([, d]) => d.entries.every(x => (x.no ?? '').length <= 200 && x.p.length <= 80)));
  allShapes('noted', heavy, share);
}

// ── Random wallets: Home's figures for any choice of accounts ───────────────
{
  let seed = 11;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const money = () => Math.round(rnd() * 5_000_000) / 100;
  const day = () => `2026-${pad(1 + Math.floor(rnd() * 11))}-${pad(1 + Math.floor(rnd() * 28))}`;
  const next = d => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + Math.floor(rnd() * 4)); return x.toISOString().slice(0, 10); };
  const kotak = C.accountKey('Kotak Mahindra Bank', '4321');
  const keys = [hdfc, sbi, kotak, 'cash', 'other'];
  let homeOk = 0, natureOk = 0, pulseOk = 0, entryOk = 0, balanceOk = 0, months = 0, shapes = true, booksOk = 0, netOk = 0;
  for (let n = 0; n < 300; n++) {
    const anchors = {
      [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: money(), asOf: '2026-01-01' },
      [sbi]: { bank: 'State Bank of India', last4: '5678', opening: money(), asOf: '2026-01-01' },
      [kotak]: { bank: 'Kotak Mahindra Bank', last4: '4321', opening: money(), asOf: '2026-01-01' },
      cash: { bank: 'Cash', last4: '', opening: Math.round(rnd() * 500_000) / 100, asOf: '2026-01-01', added: true },
    };
    const banks = [hdfc, sbi, kotak];
    const list = [];
    const own = new Map(), rev = new Map();
    const kinds = ['investment', 'loan', 'family', 'hub', null, null, null, null];
    for (let i = 0; i < 30 + Math.floor(rnd() * 150); i++) {
      const id = `w${n}-${i}`;
      const bank = banks[Math.floor(rnd() * 3)];
      const d = day();
      const r = rnd();
      if (r < 0.12) {
        const to = banks.filter(k => k !== bank)[Math.floor(rnd() * 2)];
        const a = money();
        list.push(e(`${id}o`, a, 'EXPENSE', d, { account: bank, category: 'Transfer' }), e(`${id}i`, a, 'INCOME', next(d), { account: to, category: 'Transfer' }));
        own.set(`${id}o`, `${id}i`); own.set(`${id}i`, `${id}o`);
      } else if (r < 0.2) {
        list.push(e(id, money(), 'EXPENSE', d, { account: bank, category: 'Cash Withdrawal' }));
      } else if (r < 0.26) {
        const a = money();
        list.push(e(`${id}p`, a, 'EXPENSE', d, { account: bank }), e(`${id}r`, a, 'INCOME', next(d), { account: bank, category: 'Refunds' }));
        rev.set(`${id}p`, `${id}r`); rev.set(`${id}r`, `${id}p`);
      } else if (r < 0.3) {
        list.push(e(id, Math.round(rnd() * 50_000) / 100, 'EXPENSE', d, { account: 'cash', category: `C${Math.floor(rnd() * 8)}` }));
      } else if (r < 0.33) {
        list.push(e(id, money(), rnd() < 0.5 ? 'INCOME' : 'EXPENSE', d, { createdAt: `${d}T09:00:00Z` }));
      } else {
        const kind = kinds[Math.floor(rnd() * kinds.length)];
        list.push(e(id, money(), rnd() < 0.3 ? 'INCOME' : 'EXPENSE', d, { account: bank, category: `C${Math.floor(rnd() * 8)}`, ...(kind ? { _moved: kind } : {}) }));
      }
    }
    const w = wallet(list, anchors, own, rev, Math.round(rnd() * 100_000) / 100);
    const chosen = rnd() < 0.3 ? null : keys.filter(() => rnd() < 0.5);
    if (chosen && !chosen.length) chosen.push(hdfc);
    const share = shareOf('entries', { period: 'from', from: '2026-01' }, { allAccounts: !chosen });
    const docs = copy(w, share, chosen);
    const inShare = t => !chosen || chosen.includes(t.account ?? 'other');
    const mine = w.ledger.filter(inShare);
    const summaries = C.accountSummaries(w.ledger, anchors, w.unassignedOpening);
    const wantTotal = [...summaries.accounts, ...(summaries.other ? [summaries.other] : [])].filter(s => !chosen || chosen.includes(s.key)).reduce((s, a) => s + paise(a.balance), 0);
    if (docs.get('balances').total === wantTotal) balanceOk++;
    for (const m of C.shareMonths(share, TODAY)) {
      months++;
      const doc = docs.get(`m_${m}`);
      const home = C.cashFlow(mine, C.monthsPeriod(m), TODAY, w.pairs);
      if (doc.inflow === paise(home.inflow) && doc.outflow === paise(home.outflow)) homeOk++;
      if (sum(Object.values(doc.inBy)) === doc.inflow && sum(Object.values(doc.outBy)) === doc.outflow) natureOk++;
      const counted = w.counted.filter(t => inShare(t) && t.date.startsWith(m));
      if (doc.income === sum(counted.filter(t => t.type === 'INCOME').map(t => paise(t.amount)))
        && doc.spending === sum(counted.filter(t => t.type === 'EXPENSE').map(t => paise(t.amount)))
        && sum(Object.values(doc.byCategory)) === doc.spending) pulseOk++;
      const rows = Array.from({ length: doc.parts }, (_, p) => docs.get(`e_${m}_${p + 1}`).entries).flat();
      if (rows.length === mine.filter(t => t.date.startsWith(m)).length && new Set(rows.map(x => x.id)).size === rows.length) entryOk++;
    }
    for (const [id, d] of docs) if (!shapeOk(id, d) || !S.docAllowedNow(share, id, NOW)) shapes = false;

    // Books: the person's, from the copy alone, are the owner's for the same accounts (this financial year).
    const shareRows = C.shareMonths(share, TODAY).flatMap(m => Array.from({ length: docs.get(`m_${m}`).parts }, (_, p) => docs.get(`e_${m}_${p + 1}`).entries).flat());
    const legacy = C.legacyAccount(anchors);
    const ownerBooks = C.yearBooks(C.bookEntries({
      entries: mine, flowOf: w.flowOf, pairs: w.pairs, business: false, payee: t => t.merchant,
      isCash: t => C.entryAccount(t, legacy) === C.CASH_KEY,
    }), '2026-04', TODAY);
    const theirs = C.yearBooks(C.sharedBookEntries(shareRows), '2026-04', TODAY);
    const figures = b => JSON.stringify([b.totals, b.profit, b.refunds, b.cashReceipts, b.cash]);
    if (figures(theirs) === figures(ownerBooks)) booksOk++;
    else if (booksOk + 5 > n) console.log('    books differ:', figures(theirs), figures(ownerBooks));
    const yearMonths = C.shareMonths(share, TODAY).filter(m => m >= '2026-04');
    if (theirs.cash.net === sum(yearMonths.map(m => docs.get(`m_${m}`).inflow - docs.get(`m_${m}`).outflow))) netOk++;
  }
  eq('random: balances add up for the accounts chosen, 300 wallets', balanceOk, 300);
  eq('random: each month\'s inflow and outflow are Home\'s for the accounts chosen', homeOk, months);
  eq('random: natures add up to inflow and outflow', natureOk, months);
  eq('random: income, spending and categories are Pulse\'s', pulseOk, months);
  eq('random: every entry once', entryOk, months);
  ok('random: every document has the rules\' shape and a place the server allows', shapes);
  eq('random: the person\'s Books from the copy are the owner\'s for the accounts chosen', booksOk, 300);
  eq('random: a year\'s change in the accounts is its months\' inflow less outflow', netOk, 300);
}

console.log(`${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
