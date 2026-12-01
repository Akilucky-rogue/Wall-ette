#!/usr/bin/env node
/**
 * Hub arithmetic check (1.7.0, docs/PLAN_1.7.0_HUB.md).
 *
 * Runs services/hub.ts on made-up groups and checks that:
 *   - rupees typed in become exact paise, and nonsense doesn't
 *   - every split (equal, amounts, percent, shares) adds up to the paisa, the
 *     odd paise going to the largest remainders, then in member order
 *   - splits that don't add up say by how much
 *   - nets sum to zero; deleted items and pending UPI settlements don't count
 *   - simplified debts settle every net in at most members − 1 payments, and
 *     pair-by-pair debts net each pair
 *   - your balance with each person adds up across groups, an account being
 *     one person everywhere and a placeholder its own person
 *   - UPI IDs are checked and the pay link carries the amount in rupees
 *
 * Usage (after `npm ci`):
 *   node scripts/check-hub.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-hub-'));
const bundle = join(tmp, 'hub.mjs');
await build({ entryPoints: [join(root, 'services', 'hub.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const H = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`  FAIL ${label}: got ${a}, expected ${e}`);
  }
};
const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0);

// Made-up people: a, b, c, d (members), with accounts u1, u2.
const group = (members, extra = {}) => ({
  id: extra.id ?? 'g1', name: 'Goa trip', kind: 'group', createdBy: 'u1', simplify: true,
  memberUids: Object.values(members).map(m => m.uid).filter(Boolean),
  members, order: Object.keys(members), ...extra,
});
let n = 0;
const expense = (paidBy, amount, owed, more = {}) => ({ id: `i${++n}`, kind: 'expense', title: 'x', amount, date: '2026-11-20', paidBy, owed, createdBy: 'u1', ...more });
const settle = (paidBy, to, amount, more = {}) => ({ id: `i${++n}`, kind: 'settle', title: 'Settled', amount, date: '2026-11-21', paidBy, to, status: 'confirmed', createdBy: 'u1', ...more });

console.log('Money');
eq('rupees to paise', [H.toPaise('1,250.5'), H.toPaise('₹ 99'), H.toPaise('0.07'), H.toPaise(12.5)], [125050, 9900, 7, 1250]);
eq('not amounts', [H.toPaise('12.345'), H.toPaise('abc'), H.toPaise('-5'), H.toPaise('')], [null, null, null, null]);

console.log('Splits');
const order = ['a', 'b', 'c', 'd'];
{
  const r = H.splitAmount(10000, { how: 'equal', parts: { a: 1, b: 1, c: 1 } }, order);
  eq('₹100 equally among three: the odd paisa to the first', r.owed, { a: 3334, b: 3333, c: 3333 });
  const r2 = H.splitAmount(10001, { how: 'equal', parts: { b: 1, c: 1, d: 1 } }, order);
  eq('…two odd paise go in member order', r2.owed, { b: 3334, c: 3334, d: 3333 });
  eq('equal among chosen members only', Object.keys(H.splitAmount(500, { how: 'equal', parts: { a: 1, d: 1 } }, order).owed), ['a', 'd']);
  const amounts = H.splitAmount(150000, { how: 'amounts', parts: { a: 100000, b: 50000 } }, order);
  eq('exact amounts', amounts.owed, { a: 100000, b: 50000 });
  eq('amounts short', H.splitAmount(150000, { how: 'amounts', parts: { a: 100000, b: 40000 } }, order).message, '₹100 still to share out.');
  eq('amounts over', H.splitAmount(150000, { how: 'amounts', parts: { a: 100000, b: 50050 } }, order).message, "That's ₹0.50 too much.");
  const pct = H.splitAmount(99999, { how: 'percent', parts: { a: 50, b: 25, c: 25 } }, order);
  // 49,999.5 / 24,999.75 / 24,999.75: the two odd paise go to the largest remainders.
  eq('percent: adds up exactly', [sum(pct.owed), pct.owed], [99999, { a: 49999, b: 25000, c: 25000 }]);
  eq('percent short', H.splitAmount(1000, { how: 'percent', parts: { a: 60, b: 30 } }, order).message, '10% still to share out.');
  eq('percent with decimals', sum(H.splitAmount(1000, { how: 'percent', parts: { a: 33.33, b: 33.33, c: 33.34 } }, order).owed), 1000);
  const shares = H.splitAmount(70000, { how: 'shares', parts: { a: 2, b: 1, c: 4 } }, order);
  eq('shares: in proportion', shares.owed, { a: 20000, b: 10000, c: 40000 });
  eq('shares with an odd total', sum(H.splitAmount(1000, { how: 'shares', parts: { a: 1, b: 1, c: 1 } }, order).owed), 1000);
  eq('nobody chosen', H.splitAmount(1000, { how: 'equal', parts: {} }, order).message, 'Choose who this is split between.');
  eq('no amount', H.splitAmount(0, { how: 'equal', parts: { a: 1 } }, order).ok, false);
  eq('a member with a zero share is left out', Object.keys(H.splitAmount(1000, { how: 'shares', parts: { a: 1, b: 0 } }, order).owed), ['a']);
  // Every equal split of 1..2000 paise among 1..4 people adds up.
  let bad = 0;
  for (let amt = 1; amt <= 2000; amt++) for (let k = 1; k <= 4; k++) {
    const parts = Object.fromEntries(order.slice(0, k).map(id => [id, 1]));
    const r = H.splitAmount(amt, { how: 'equal', parts }, order);
    const vals = Object.values(r.owed);
    if (sum(r.owed) !== amt || Math.max(...vals) - Math.min(...(vals.length === k ? vals : [...vals, 0])) > 1) bad++;
  }
  eq('8,000 equal splits all add up, no share more than a paisa apart', bad, 0);
}

console.log('Balances');
{
  const g = group({ a: { name: 'Asha', uid: 'u1' }, b: { name: 'Bala', uid: 'u2' }, c: { name: 'Chitra' }, d: { name: 'Dev' } });
  const items = [
    expense('a', 1200, { a: 300, b: 300, c: 300, d: 300 }),   // Asha paid dinner
    expense('b', 600, { a: 200, b: 200, c: 200 }),            // Bala paid cabs
    expense('c', 400, { c: 200, d: 200 }),                    // Chitra paid snacks
    expense('d', 9999, { a: 9999 }, { deleted: true }),       // deleted
    settle('d', 'a', 300),                                    // Dev paid Asha back
    settle('c', 'a', 100, { status: 'pending', method: 'upi' }), // pending: not counted
  ];
  const net = H.groupNets(g, items);
  eq('nets', net, { a: 1200 - 300 - 200 + 0 - 300, b: 600 - 300 - 200, c: 400 - 300 - 200 - 200, d: -300 - 200 + 300 });
  eq('nets sum to zero', sum(net), 0);
  const simple = H.simplifiedDebts(net, H.memberOrder(g));
  const after = { ...net };
  for (const t of simple) { after[t.from] += t.amount; after[t.to] -= t.amount; }
  eq('simplified debts settle everyone', Object.values(after).every(v => v === 0), true);
  eq('…in at most members − 1 payments', simple.length <= 3, true);
  // Nets: Asha +400, Bala +100, Chitra −300, Dev −200.
  eq('the simplified payments', simple, [{ from: 'c', to: 'a', amount: 300 }, { from: 'd', to: 'a', amount: 100 }, { from: 'd', to: 'b', amount: 100 }]);
  const pairs = H.pairDebts(g, items);
  // Bala owes Asha 300 for dinner, Asha owes Bala 200 for cabs: Bala owes 100. Dev paid Asha back.
  eq('pair by pair', pairs, [
    { from: 'b', to: 'a', amount: 100 },
    { from: 'c', to: 'a', amount: 300 },
    { from: 'c', to: 'b', amount: 200 },
    { from: 'd', to: 'c', amount: 200 },
  ]);
  const pairNet = { a: 0, b: 0, c: 0, d: 0 };
  for (const t of pairs) { pairNet[t.from] -= t.amount; pairNet[t.to] += t.amount; }
  eq('pair debts add up to the same nets', pairNet, net);
  eq('your net (Asha)', H.yourNet(g, items, 'u1'), net.a);
  eq('a stranger has no net', H.yourNet(g, items, 'u9'), 0);
  eq('the group shows simplified debts when asked', H.groupDebts(g, items), simple);
  eq('…or pair by pair', H.groupDebts({ ...g, simplify: false }, items), pairs);
  const confirmed = items.map(i => (i.status === 'pending' ? { ...i, status: 'confirmed' } : i));
  eq('a confirmed UPI settlement counts', H.groupNets(g, confirmed).c, net.c + 100);
}

console.log('People');
{
  const g1 = group({ a: { name: 'Asha', uid: 'u1' }, b: { name: 'Bala', uid: 'u2' }, c: { name: 'Chitra' } }, { id: 'g1' });
  const g2 = group({ x: { name: 'Asha', uid: 'u1' }, y: { name: 'Bala R', uid: 'u2' }, z: { name: 'Chitra' } }, { id: 'g2', simplify: false });
  const data = [
    { group: g1, items: [expense('a', 900, { a: 300, b: 300, c: 300 })] },   // Bala and Chitra owe Asha 300 each
    { group: g2, items: [expense('y', 1000, { x: 500, y: 500 }), expense('z', 200, { x: 100, z: 100 })] },
  ];
  const people = H.counterparts(data, 'u1');
  eq('an account is one person across groups', people.find(p => p.key === 'u:u2'), { key: 'u:u2', name: 'Bala', net: 300 - 500, groups: [{ groupId: 'g1', net: 300 }, { groupId: 'g2', net: -500 }] });
  eq('a placeholder is its own person in each group', people.filter(p => p.key.startsWith('g:')).map(p => [p.key, p.net]), [['g:g1:c', 300], ['g:g2:z', -100]]);
  eq('your totals', H.yourTotals(data, 'u1'), { owedToYou: 600, youOwe: 600 });
}

console.log('UPI');
eq('a UPI ID', [H.cleanUpi(' Asha.R@okhdfc '), H.cleanUpi('9876543210@ybl')], ['asha.r@okhdfc', '9876543210@ybl']);
eq('not a UPI ID', [H.cleanUpi('asha'), H.cleanUpi('@ybl'), H.cleanUpi('a@1bank')], [null, null, null]);
eq('the pay link', H.upiPayLink({ name: 'Asha R', upi: 'asha.r@okhdfc' }, 30050, 'Goa trip'),
  'upi://pay?pa=asha.r%40okhdfc&pn=Asha+R&am=300.50&cu=INR&tn=Goa+trip');

console.log(failures ? `\n${failures} of ${checks} Hub checks failed` : `\nAll ${checks} Hub checks passed`);
process.exit(failures ? 1 : 0);
