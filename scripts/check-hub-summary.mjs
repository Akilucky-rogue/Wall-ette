#!/usr/bin/env node
/**
 * A Splitz group's summary and exports (3 Dec 2026 review,
 * services/hubSummary.ts), on made-up groups.
 *
 * Checks that:
 *   - what each person paid, and their shares, add up to what the group
 *     spent; categories and months add up to it too
 *   - where each person stands matches the group's balances and sums to zero
 *   - deleted items are left out; UPI payments not yet confirmed are counted
 *     apart, not as settled
 *   - the spreadsheet has a row per expense and settlement, oldest first,
 *     each expense's share columns adding up to its amount; text that would
 *     read as a formula or break a cell is made safe
 *   - the page to print carries the figures and escapes what people typed
 *
 * Usage (after `npm ci`):
 *   node scripts/check-hub-summary.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-hub-summary-'));
const bundle = join(tmp, 'summary.mjs');
await build({ entryPoints: [join(root, 'services', 'hubSummary.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const S = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);

// Made-up people: Asha (you), Bala (joined), Chitra (not joined), Dev (left).
const group = {
  id: 'g1', name: 'Goa trip', kind: 'group', createdBy: 'u1', simplify: true, memberUids: ['u1', 'u2'],
  members: {
    a: { name: 'Asha', uid: 'u1' }, b: { name: 'Bala', uid: 'u2' }, c: { name: 'Chitra' }, d: { name: 'Dev', left: true },
  },
  order: ['a', 'b', 'c', 'd'],
};
let n = 0;
const expense = (paidBy, amount, owed, more = {}) => ({ id: `i${++n}`, kind: 'expense', title: 'x', amount, date: '2026-11-20', paidBy, owed, createdBy: 'u1', ...more });
const settle = (paidBy, to, amount, more = {}) => ({ id: `i${++n}`, kind: 'settle', title: 'Settled up', amount, date: '2026-11-25', paidBy, to, status: 'confirmed', method: 'cash', createdBy: 'u1', ...more });
const items = [
  expense('a', 240000, { a: 80000, b: 80000, c: 80000 }, { title: 'Villa', category: 'Hotel', date: '2026-11-21' }),
  expense('b', 32000, { a: 8000, b: 8000, c: 8000, d: 8000 }, { title: 'Scooters', category: 'Transport', date: '2026-11-22' }),
  expense('c', 4860, { a: 1620, b: 1620, c: 1620 }, { title: 'Dinner, with "drinks"', category: 'Dining', date: '2026-12-01' }),
  expense('c', 900, { c: 900 }, { title: '=HYPERLINK("x")', date: '2026-12-02' }),
  expense('a', 99900, { a: 99900 }, { title: 'Deleted', deleted: true, date: '2026-12-02' }),
  settle('b', 'a', 30000, { method: 'upi' }),
  settle('c', 'a', 20000, { status: 'pending', method: 'upi', date: '2026-12-02' }),
];

console.log('Summary');
const s = S.groupSummary(group, items, 'u1');
eq('what the group spent, deleted left out', [s.expenses, s.spent], [4, 240000 + 32000 + 4860 + 900]);
eq('paid adds up to it', sum(s.byPerson, p => p.paid), s.spent);
eq('shares add up to it', sum(s.byPerson, p => p.share), s.spent);
eq('categories add up to it', sum(s.byCategory, c => c.amount), s.spent);
eq('…biggest first, none given counts as Other', s.byCategory.map(c => c.category), ['Hotel', 'Transport', 'Dining', 'Other']);
eq('months add up to it, oldest first', [s.byMonth.map(m => m.month), sum(s.byMonth, m => m.amount)], [['2026-11', '2026-12'], s.spent]);
eq('balances sum to zero', sum(s.byPerson, p => p.net), 0);
eq('Asha: paid, share, got, stands', ['paid', 'share', 'sent', 'received', 'net'].map(k => s.byPerson[0][k]), [240000, 89620, 0, 30000, 240000 - 89620 - 30000]);
eq('Dev left but took part', s.byPerson.map(p => [p.name, p.left]), [['Asha', false], ['Bala', false], ['Chitra', false], ['Dev', true]]);
eq('you are marked', s.byPerson.filter(p => p.you).map(p => p.name), ['Asha']);
eq('settled up: confirmed only', [s.settlements, s.settled, s.pending], [1, 30000, 1]);
eq('days covered', [s.from, s.to], ['2026-11-21', '2026-12-02']);
eq('who pays whom settles everyone', (() => {
  const net = Object.fromEntries(s.byPerson.map(p => [p.id, p.net]));
  for (const t of s.debts) { net[t.from] += t.amount; net[t.to] -= t.amount; }
  return Object.values(net).every(v => v === 0);
})(), true);
eq('rupees as the screens show them', [S.rupees(125050), S.rupees(30000), S.rupees(-500)], ['₹1,250.50', '₹300', '−₹5']);
eq('a month and a day in words', [S.monthLabel('2026-11'), S.dayText('2026-12-02')], ['Nov 2026', '2 Dec 2026']);

console.log('Spreadsheet');
const csv = S.groupCsv(group, items);
const lines = csv.trim().split('\r\n');
eq('a header and a row per item that counts or waits', lines.length, 1 + 6);
eq('the header', lines[0], 'Date,Type,What for,Category,Amount (INR),Paid by,Paid to,Share: Asha,Share: Bala,Share: Chitra,Share: Dev,Note,Status');
eq('oldest first', lines.slice(1).map(l => l.slice(0, 10)), ['2026-11-21', '2026-11-22', '2026-11-25', '2026-12-01', '2026-12-02', '2026-12-02']);
eq('quotes are doubled', lines[4].includes('"Dinner, with ""drinks"""'), true);
eq('a formula is made plain text', lines.some(l => l.includes(`"'=HYPERLINK(""x"")"`)), true);
eq('a pending UPI payment says so', lines.some(l => l.includes('Not confirmed yet')), true);
// Each expense row's share columns add up to its amount.
const parse = l => { const out = []; let cur = '', q = false; for (const ch of l) { if (q) { if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
const ok = lines.slice(1).map(parse).filter(r => r[1].startsWith('Expense')).every(r => Math.round(r.slice(7, 11).reduce((t, v) => t + (v ? Number(v) * 100 : 0), 0)) === Math.round(Number(r[4]) * 100));
eq('each expense’s shares add up to its amount', ok, true);

console.log('Page to print');
const sneaky = { ...group, name: 'Trip <script>alert(1)</script>', members: { ...group.members, b: { name: 'B<b>ala</b>', uid: 'u2' } } };
const html = S.groupSummaryHtml(sneaky, items, 'u1', new Date(2026, 11, 3));
eq('a whole page', [html.startsWith('<!DOCTYPE html>'), html.trim().endsWith('</html>')], [true, true]);
eq('what people typed is escaped', [html.includes('<script>alert'), html.includes('Trip &lt;script&gt;'), html.includes('B&lt;b&gt;ala')], [false, true, true]);
eq('the total spent', html.includes('₹2,777.60'), true);
eq('when it was made', html.includes('made 3 December 2026'), true);
eq('the pending payment is mentioned', html.includes('1 UPI payment is waiting to be confirmed'), true);

// ── Someone whose account is gone ──
eq('"(left)" after someone who has left; "Former member" says it already', [S.leftMark('Dev', true), S.leftMark('Bala', false), S.leftMark('Former member', true), S.leftMark('Former member 2', true)], [' (left)', '', '', '']);

console.log(failures ? `\n${failures} of ${checks} summary checks failed` : `\nAll ${checks} summary checks passed`);
process.exit(failures ? 1 : 0);
