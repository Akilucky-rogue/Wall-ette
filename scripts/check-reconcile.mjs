#!/usr/bin/env node
/**
 * Checking payments (services/reconcile.ts): Money moved as a
 * reconciliation, from 1.13.0.
 *
 * Checks, on made-up statements, that:
 *   - a payment's age is by calendar month: this month, 1–2 months back,
 *     older, across a year's end too
 *   - the review groups payees by their oldest payment still waiting, the
 *     oldest group first and the largest payee first in each, with the money
 *     at stake; a payee sorted leaves its group
 *   - progress counts the rupees of transfers: sorted by a rule or found in
 *     a pair is checked; to review is what Money moved lists a card for
 *     (money out to a named payee, and money in from one from ₹5,000);
 *     nothing to check is all checked
 *   - matched pairs show both sides and the reference, newest first; a rule
 *     saying a paired transfer was something else takes it out
 *   - between your own accounts, what's paired nets to zero and a payee
 *     sorted as your own account with no other side is flagged, by payee
 *
 * Usage (after `npm ci`):
 *   node scripts/check-reconcile.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-reconcile-'));
const bundle = join(tmp, 'reconcile.mjs');
await build({
  stdin: {
    contents: [
      `export * from ${JSON.stringify(join(root, 'services', 'reconcile.ts'))};`,
      `export { flowClassifier } from ${JSON.stringify(join(root, 'services', 'spend.ts'))};`,
      `export { withShownCategories } from ${JSON.stringify(join(root, 'services', 'review.ts'))};`,
      `export { reversalPartners } from ${JSON.stringify(join(root, 'services', 'reversals.ts'))};`,
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
});
const R = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

let n = 0;
const tx = (date, type, amount, category, merchant, extra = {}) => ({ id: `t${++n}`, date, type, amount, category, merchant, note: '', ...extra });
const out = (date, amount, merchant, extra) => tx(date, 'EXPENSE', amount, 'Transfer Out', merchant, extra);
const inc = (date, amount, merchant, extra) => tx(date, 'INCOME', amount, 'Transfer In', merchant, extra);
const TODAY = '2026-12-02';

// ── Ages ────────────────────────────────────────────────────────────────────
eq('age: by calendar month', ['2026-12-01', '2026-11-30', '2026-10-01', '2026-09-30', '2025-12-25'].map(d => R.ageOf(d, TODAY)),
  ['month', 'recent', 'recent', 'older', 'older']);
eq('age: across a year\'s end', ['2026-12-20', '2026-11-01', '2026-10-31'].map(d => R.ageOf(d, '2027-01-05')), ['recent', 'recent', 'older']);
eq('age: labels, oldest first', R.AGES.map(a => R.AGE_LABELS[a]), ['Older', '1–2 months', 'This month']);

// ── The review by age ───────────────────────────────────────────────────────
{
  const raw = [
    out('2026-08-14', 3000, 'UPI/DR/612300000001/SAMPLE TUTOR/YESB/t@ybl/UPI'),
    out('2026-11-14', 3000, 'UPI/DR/612300000002/SAMPLE TUTOR/YESB/t@ybl/UPI'),
    out('2026-10-20', 900, 'UPI/DR/612300000003/CORNER DAIRY/YESB/d@ybl/UPI'),
    out('2026-11-03', 15000, 'UPI/DR/612300000004/SUNRISE CHS/YESB/s@ybl/UPI'),
    out('2026-12-01', 250, 'UPI/DR/612300000005/TEA POINT/YESB/c@ybl/UPI'),
    out('2026-12-01', 400, 'UPI/DR/612300000006/MR SAMPLE PERSON/YESB/p@ybl/UPI'),
  ];
  const flowOf = R.flowClassifier([]);
  const shown = R.withShownCategories(raw, flowOf);
  const groups = R.agedReview(shown, flowOf, TODAY);
  eq('aged: oldest group first, each payee by its oldest payment', groups.map(g => [g.age, g.payees.map(p => p.name)]),
    [['older', ['SAMPLE TUTOR']], ['recent', ['SUNRISE CHS', 'CORNER DAIRY']], ['month', ['MR SAMPLE PERSON', 'TEA POINT']]]);
  eq('aged: the money at stake in each, and its payments', groups.map(g => [g.amount, g.count]), [[6000, 2], [15900, 2], [650, 2]]);
  const sorted = R.flowClassifier([{ id: 'r', match: 'sample tutor', kind: 'counts', category: 'Education' }]);
  eq('aged: a payee sorted leaves its group, and an empty group goes',
    R.agedReview(R.withShownCategories(raw, sorted), sorted, TODAY).map(g => g.age), ['recent', 'month']);
}

// ── Progress in rupees ──────────────────────────────────────────────────────
{
  const raw = [
    out('2026-11-01', 10000, 'UPI/DR/612300000011/MOM/YESB/m@ybl/UPI'),
    out('2026-11-02', 2500.5, 'UPI/DR/612300000012/UNKNOWN SHOP/YESB/u@ybl/UPI'),
    inc('2026-11-03', 6000, 'UPI/CR/612300000013/SAMPLE FRIEND/YESB/f@ybl/UPI'),
    tx('2026-11-04', 'EXPENSE', 800, 'Groceries', 'UPI/DR/612300000014/BIG BASKET/YESB/b@ybl/UPI'),
    out('2026-11-05', 5000, 'NEFT/DR/HDFC000123456/SELF/HDFC0000001', { id: 'own-out' }),
  ];
  const flowOf = R.flowClassifier([{ id: 'm', match: 'mom', kind: 'family' }], new Set(), { ownPairs: new Map([['own-out', 'own-in'], ['own-in', 'own-out']]) });
  const shown = R.withShownCategories(raw, flowOf);
  const p = R.checkProgress(shown, flowOf);
  eq('progress: sorted or paired is checked, the rest to review', [p.checked, p.toReview], [15000, 8500.5]);
  eq('progress: the share checked', Math.round(p.share * 1000) / 1000, 0.638);
  eq('progress: spending with a category of its own needs no decision', R.checkProgress(R.withShownCategories([raw[3]], flowOf), flowOf), { checked: 0, toReview: 0, share: 1 });
  const small = inc('2026-11-06', 300, 'UPI/CR/612300000015/SMALL SENDER/YESB/s@ybl/UPI');
  eq('progress: money in under what Money moved lists isn\'t waiting on you', R.checkProgress(R.withShownCategories([...raw, small], flowOf), flowOf).toReview, 8500.5);
}

// ── Matched pairs ───────────────────────────────────────────────────────────
{
  const sent = out('2026-11-10', 5000, 'NEFT/DR/SRCB012345678901/SAMPLE PERSON/SRCB0000001', { id: 'o1', account: 'hdfc-bank:1234' });
  const got = inc('2026-11-11', 5000, 'NEFT/CR/SRCB012345678901/SAMPLE PERSON', { id: 'i1', account: 'state-bank-of-india:5678' });
  const paid = out('2026-11-20', 750, 'UPI/DR/612345678901/SAMPLE SHOP/YESB/x@ybl/UPI', { id: 'p1' });
  const back = tx('2026-11-21', 'INCOME', 750, 'Refunds', 'REV/UPI/612345678901/SAMPLE SHOP', { id: 'r1' });
  const list = [sent, got, paid, back];
  const own = new Map([['o1', 'i1'], ['i1', 'o1']]);
  const rev = R.reversalPartners(list);
  const flowOf = R.flowClassifier([], new Set(rev.keys()), { ownPairs: own });
  const pairs = R.matchedPairs(list, own, rev, flowOf);
  eq('matched: newest first, both sides', pairs.map(p => [p.kind, p.out.id, p.in.id]), [['reversal', 'p1', 'r1'], ['own', 'o1', 'i1']]);
  eq('matched: the reference as the statement prints it', pairs.map(p => p.reference), ['612345678901', 'SRCB012345678901']);
  const said = R.flowClassifier([{ id: 'c', match: 'sample person', kind: 'counts' }], new Set(rev.keys()), { ownPairs: own });
  eq('matched: a rule saying the transfer was something else takes it out', R.matchedPairs(list, own, rev, said).map(p => p.kind), ['reversal']);
}

// ── Between your own accounts ───────────────────────────────────────────────
{
  const rules = [{ id: 'self', match: 'sample owner', kind: 'mine' }];
  const list = [
    out('2026-11-01', 20000, 'NEFT/DR/HDFC000000001/SAMPLE OWNER/HDFC0000001', { id: 'a' }),
    inc('2026-11-01', 20000, 'NEFT/CR/HDFC000000001/SAMPLE OWNER', { id: 'b' }),
    out('2026-11-12', 15000, 'NEFT/DR/HDFC000000002/SAMPLE OWNER/HDFC0000001', { id: 'c' }),
    out('2026-11-20', 5000, 'UPI/DR/612300000021/SAMPLE OWNER/YESB/a@ybl/UPI', { id: 'd' }),
    inc('2026-11-25', 2000, 'UPI/CR/612300000022/SAMPLE OWNER/YESB/a@ybl/UPI', { id: 'e' }),
    out('2026-11-26', 900, 'UPI/DR/612300000023/CORNER DAIRY/YESB/d@ybl/UPI', { id: 'f' }),
  ];
  const own = new Map([['a', 'b'], ['b', 'a']]);
  const flowOf = R.flowClassifier(rules, new Set(), { ownPairs: own });
  const c = R.ownAccountsCheck(list, own, flowOf);
  eq('own: out and in between your accounts', [c.out, c.in], [40000, 22000]);
  eq('own: what\'s paired nets to zero, counted once', c.matched, 20000);
  eq('own: what has no other side, by payee', [c.unmatchedOut, c.unmatchedIn, c.unmatched.map(u => [u.name, u.out, u.in, u.count, u.last])],
    [20000, 2000, [['SAMPLE OWNER', 20000, 2000, 3, '2026-11-25']]]);
  eq('own: everything paired leaves nothing to flag', R.ownAccountsCheck(list.slice(0, 2), own, flowOf).unmatched.length, 0);
}

console.log(`reconcile: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
