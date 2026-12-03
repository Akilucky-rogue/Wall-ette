#!/usr/bin/env node
/**
 * What in Splitz needs you (3 Dec 2026 review, services/hubAttention.ts):
 * reminders friends sent you and UPI payments to you waiting to be
 * confirmed, on made-up groups.
 *
 * Checks that:
 *   - a reminder shows while you still owe its sender, with what you owe now
 *   - one you've settled since, or one meant for someone else, doesn't
 *   - a UPI payment to you waiting to be confirmed shows; so does one to a
 *     friend who hasn't joined that you recorded (as the rules let you
 *     confirm it); your own payments, confirmed ones and deleted ones don't
 *   - newest first, and groups still loading are left out
 *
 * Usage (after `npm ci`):
 *   node scripts/check-hub-attention.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-hub-attention-'));
const bundle = join(tmp, 'attention.mjs');
await build({ entryPoints: [join(root, 'services', 'hubAttention.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const A = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// You are u1 (member a). Bala (b, u2) has an account; Chitra (c) hasn't joined.
const group = (id, extra = {}) => ({
  id, name: 'Goa trip', kind: 'group', createdBy: 'u1', simplify: true, memberUids: ['u1', 'u2'],
  members: { a: { name: 'Asha', uid: 'u1' }, b: { name: 'Bala', uid: 'u2' }, c: { name: 'Chitra' } },
  order: ['a', 'b', 'c'], ...extra,
});
let n = 0;
const expense = (paidBy, amount, owed, more = {}) => ({ id: `i${++n}`, kind: 'expense', title: 'x', amount, date: '2026-11-20', paidBy, owed, createdBy: 'u2', ...more });
const settle = (paidBy, to, amount, more = {}) => ({ id: `i${++n}`, kind: 'settle', title: 'Settled up', amount, date: '2026-11-25', paidBy, to, method: 'upi', status: 'pending', createdBy: 'u2', createdAt: '2026-11-25T10:00:00.000Z', ...more });
const nudge = (from, to, amount, at) => ({ id: `${from}_${to}`, from, to, amount, at });

// Bala paid 900 for three: you owe Bala 300, Chitra owes Bala 300.
const items = [expense('b', 900, { a: 300, b: 300, c: 300 })];
const state = (g, its, nudges = [], ready = true) => ({ group: g, items: its, repeats: [], nudges, ready });

console.log('Reminders');
{
  const list = A.splitzAttention([state(group('g1'), items, [nudge('b', 'a', 300, '2026-11-26T09:00:00.000Z'), nudge('b', 'c', 300, '2026-11-26T09:00:00.000Z')])], 'u1');
  eq('a reminder to you, with what you owe now', list.map(x => [x.kind, x.who, x.amount, x.group]), [['reminder', 'Bala', 300, 'Goa trip']]);
  const paidBack = [...items, settle('a', 'b', 300, { status: 'confirmed', createdBy: 'u1' })];
  eq('settled since: gone', A.splitzAttention([state(group('g1'), paidBack, [nudge('b', 'a', 300, '2026-11-26T09:00:00.000Z')])], 'u1').length, 0);
  const partly = [...items, settle('a', 'b', 100, { status: 'confirmed', createdBy: 'u1' })];
  eq('partly paid: what\'s left', A.splitzAttention([state(group('g1'), partly, [nudge('b', 'a', 300, '2026-11-26T09:00:00.000Z')])], 'u1').map(x => x.amount), [200]);
  eq('not in the group: nothing', A.splitzAttention([state(group('g1'), items, [nudge('b', 'a', 300, '2026-11-26T09:00:00.000Z')])], 'u9').length, 0);
  eq('signed out: nothing', A.splitzAttention([state(group('g1'), items)], null).length, 0);
}

console.log('Payments to confirm');
{
  // You (a) paid Bala 900 earlier; Bala says he paid you 200 by UPI.
  const its = [expense('a', 900, { a: 300, b: 300, c: 300 }, { createdBy: 'u1' }),
    settle('b', 'a', 200),                                                   // to you: confirm
    settle('a', 'b', 50, { createdBy: 'u1' }),                               // yours to Bala: not yours to confirm
    settle('b', 'a', 70, { status: 'confirmed' }),                           // already confirmed
    settle('b', 'a', 80, { deleted: true }),                                 // deleted
    settle('b', 'c', 40, { createdBy: 'u1', createdAt: '2026-11-27T10:00:00.000Z' }), // to Chitra, recorded by you: you confirm
  ];
  const list = A.splitzAttention([state(group('g1'), its)], 'u1');
  eq('the ones for you, newest first', list.map(x => [x.kind, x.who, x.amount, x.paidTo]), [['confirm', 'Bala', 40, 'Chitra'], ['confirm', 'Bala', 200, null]]);
  eq('…with the payment, to open it', list.every(x => x.item && x.item.kind === 'settle'), true);
}

console.log('Order and loading');
{
  const g1 = state(group('g1'), items, [nudge('b', 'a', 300, '2026-11-20T09:00:00.000Z')]);
  const g2 = state(group('g2', { name: 'Flat' }), [expense('b', 600, { a: 300, b: 300 })], [nudge('b', 'a', 300, '2026-11-28T09:00:00.000Z')]);
  eq('newest first across groups', A.splitzAttention([g1, g2], 'u1').map(x => x.group), ['Flat', 'Goa trip']);
  eq('a group still loading is left out', A.splitzAttention([{ ...g2, ready: false }], 'u1').length, 0);
  const pair = state({ ...group('g3'), kind: 'pair', members: { a: { name: 'Asha', uid: 'u1' }, b: { name: 'Bala', uid: 'u2' } }, order: ['a', 'b'] },
    [expense('b', 600, { a: 300, b: 300 })], [nudge('b', 'a', 300, '2026-11-28T09:00:00.000Z')]);
  eq('a pair goes by the friend\'s name', A.splitzAttention([pair], 'u1').map(x => x.group), ['Bala']);
}

console.log(failures ? `\n${failures} of ${checks} Splitz attention checks failed` : `\nAll ${checks} Splitz attention checks passed`);
process.exit(failures ? 1 : 0);
