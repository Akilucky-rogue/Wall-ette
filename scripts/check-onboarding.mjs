#!/usr/bin/env node
/**
 * Set-up for new members and Home's Getting started list (from 1.8.0).
 *
 * Runs services/onboarding.ts on made-up wallets and checks that:
 *   - set-up waits for the settings and the wallet, shows only for an empty
 *     wallet with nothing recorded, and a wallet from before 1.8.0 is
 *     recorded as existing instead (no steps)
 *   - a saved record reads back, and a malformed one reads as none
 *   - Home's list: new members get accounts, entries, the month, the lock
 *     (only where the phone can), two-factor and Hub; existing members get
 *     what's new; each is done when the wallet shows it; the list goes when
 *     everything is done, when dismissed, or before set-up is done
 *   - the name to start with: saved, else Google's, else the email's first
 *     part, tidied; pay days are 1 to 31
 *
 * Usage (after `npm ci`):
 *   node scripts/check-onboarding.mjs
 *
 * Exits with code 1 if any check fails. Names and addresses are made up.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-onboarding-'));
const bundle = join(tmp, 'onboarding.mjs');
await build({ entryPoints: [join(root, 'services', 'onboarding.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const O = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const empty = { entries: 0, accounts: 0, budgets: 0, savingsGoal: 0, payeeRules: 0 };
const done = { version: 1, done: true, at: '2026-11-29T10:00:00.000Z' };

// ── When set-up shows ────────────────────────────────────────────────────────
eq('wait: settings not known yet', O.decide(null, false, true, empty), 'wait');
eq('wait: the wallet still arriving', O.decide(null, true, false, empty), 'wait');
eq('steps: an empty wallet with nothing recorded', O.decide(null, true, true, empty), 'steps');
eq('existing: entries from before 1.8.0', O.decide(null, true, true, { ...empty, entries: 12 }), 'existing');
eq('existing: only budgets', O.decide(null, true, true, { ...empty, budgets: 2 }), 'existing');
eq('existing: only an account', O.decide(null, true, true, { ...empty, accounts: 1 }), 'existing');
eq('existing: only a rule or a goal', [O.decide(null, true, true, { ...empty, payeeRules: 1 }), O.decide(null, true, true, { ...empty, savingsGoal: 5000 })], ['existing', 'existing']);
eq('done: recorded, even with an empty wallet', O.decide(done, true, true, empty), 'done');

// ── Reading the record back ──────────────────────────────────────────────────
eq('record: read back', O.asOnboarding({ ...done, existing: true, listDismissed: true, extra: 'x' }), { ...done, existing: true, listDismissed: true });
eq('record: malformed is none', [O.asOnboarding(null), O.asOnboarding([]), O.asOnboarding({ version: 'one', done: true }), O.asOnboarding({ version: 1 })], [null, null, null, null]);
eq('record: flags only when true', O.asOnboarding({ ...done, existing: 'yes', listDismissed: 1 }), done);

// ── Home's list ─────────────────────────────────────────────────────────────
const base = {
  record: done, entries: 0, bankAccounts: 0, hasCash: false, namedAccount: false, budgets: 0, savingsGoal: 0,
  lockOn: false, canLock: true, twoFactorOn: false, inHub: false, inFamily: false,
};
{
  const l = O.checklist(base);
  eq('new: the items', [l.title, l.items.map(i => i.id)], ['Getting started', ['accounts', 'entries', 'month', 'lock', 'twoFactor', 'family', 'hub']]);
  eq('new: none done', l.items.filter(i => i.done).length, 0);
  const some = O.checklist({ ...base, hasCash: true, entries: 3, savingsGoal: 10000, twoFactorOn: true });
  eq('new: done as the wallet shows', some.items.filter(i => i.done).map(i => i.id), ['accounts', 'entries', 'month', 'twoFactor']);
  eq('new: no lock item where the phone can\'t', O.checklist({ ...base, canLock: false }).items.some(i => i.id === 'lock'), false);
  eq('new: all done, no list', O.checklist({ ...base, bankAccounts: 1, entries: 1, budgets: 1, lockOn: true, twoFactorOn: true, inHub: true, inFamily: true }).items.length, 0);
  eq('dismissed, no list', O.checklist({ ...base, record: { ...done, listDismissed: true } }).items.length, 0);
  eq('before set-up is done, no list', [O.checklist({ ...base, record: null }).items.length, O.checklist({ ...base, record: { ...done, done: false } }).items.length], [0, 0]);
  const old = O.checklist({ ...base, record: { ...done, existing: true }, entries: 900, bankAccounts: 2 });
  eq('existing: what\'s new', [old.title, old.items.map(i => i.id)], ['New in Wall·ette', ['accounts', 'cash', 'twoFactor', 'family']]);
  eq('existing: accounts done once one is named', O.checklist({ ...base, record: { ...done, existing: true }, namedAccount: true }).items.find(i => i.id === 'accounts').done, true);
}

// ── Names and pay days ──────────────────────────────────────────────────────
eq('name: the saved one first', O.startingName('Sample Person', 'Other Name', 'x@example.com'), 'Sample Person');
eq('name: Google\'s next', O.startingName('', 'Sample Person', 'x@example.com'), 'Sample Person');
eq('name: from the email', [O.startingName('', null, 'sample.person42@example.com'), O.startingName('', '', 'QA1@example.com'), O.startingName('', null, '1234@example.com'), O.startingName('', null, null)],
  ['Sample Person', 'Qa', '', '']);
eq('pay day: 1 to 31', [1, 31, '15', 0, 32, 1.5, 'x', null].map(O.cleanPayDay), [1, 31, 15, null, null, null, null, null]);
eq('steps: eight, welcome first and done last', [O.STEPS.length, O.STEPS[0], O.STEPS[7]], [8, 'welcome', 'done']);

console.log(`onboarding: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
