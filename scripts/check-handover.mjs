#!/usr/bin/env node
/**
 * Handing a profile over (from 1.13.0, functions/src/handover.ts): the
 * decisions, with no Firestore (check-handover-server.mjs runs the
 * functions on the emulator).
 *
 * Checks that:
 *   - a link can be taken by someone else's account while it works; its
 *     manager can't; once begun, only by the account that began (again, if
 *     a step failed), and never once done
 *   - only a family member's profile (or one from before types) hands over
 *   - the settings the account taking it ends up with: the wallet's own
 *     (and none of the wallet's it lacks), the account's own kept (name,
 *     two-step sign-in, Split), set up, kept by month, the profile's name if
 *     the account had none
 *   - an account's wallet is empty with no entries in any month and none in
 *     the old layout
 *   - the family's months of the profile, under the account's uid
 *   - a child's link: only with the switch on and the consent box ticked;
 *     anything but `child: true` is an adult's; a link is sent again only
 *     for the same kind of person, and the other kind's untaken link is
 *     tidied; a taken child's link outlives its maker's account (the
 *     consent record), nothing else does; what a link says includes
 *     whether a parent agreed for the person taking it
 *   - "parent or lawful guardian", as India's Digital Personal Data
 *     Protection Act says it, in the app, the server's words and the website;
 *     and the policies say what a child's account can't do
 *
 * Usage (after `npm ci`): node scripts/check-handover.mjs
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'wallette-handover-'));
const outfile = join(dir, 'handover.mjs');
await build({ entryPoints: [join(root, 'functions/src/handover.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' });
const H = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const NOW = new Date('2026-12-02T10:00:00Z');
const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const link = (over = {}) => ({ from: 'asha', fromName: 'Amma', profile: 'riya', name: 'Riya', createdAt: '2026-11-30T00:00:00Z', expiresAt: '2026-12-14T00:00:00Z', ...over });
eq('no link', H.handoverState(null, 'riya', NOW), { ok: false, reason: 'not-found' });
eq('someone else, while it works', H.handoverState(link(), 'riyaNew', NOW), { ok: true, again: false });
eq('its manager', H.handoverState(link(), 'asha', NOW), { ok: false, reason: 'own' });
eq('expired', H.handoverState(link({ expiresAt: '2026-12-01T00:00:00Z' }), 'riyaNew', NOW), { ok: false, reason: 'expired' });
eq('stopped', H.handoverState(link({ revoked: true }), 'riyaNew', NOW), { ok: false, reason: 'revoked' });
eq('begun by someone else', H.handoverState(link({ usedBy: 'x', state: 'moving' }), 'riyaNew', NOW), { ok: false, reason: 'taken' });
eq('begun by this account: again, even expired', H.handoverState(link({ usedBy: 'riyaNew', state: 'moving', expiresAt: '2026-01-01T00:00:00Z' }), 'riyaNew', NOW), { ok: true, again: true });
eq('done', H.handoverState(link({ usedBy: 'riyaNew', state: 'done' }), 'riyaNew', NOW), { ok: false, reason: 'done' });
eq('every refusal has words', Object.values(H.HANDOVER_REFUSALS).every(s => typeof s === 'string' && s.length > 10), true);

eq('which profiles hand over', [undefined, {}, { type: 'family' }, { type: 'business' }, { type: 'huf' }].map(H.handsOver), [true, true, true, false, false]);

const wallet = { currency: 'INR', accounts: { a: 1 }, budgets: { Dining: 2000 }, payeeRules: [1], payDay: 5, profileName: 'Riya', onboarding: { done: true }, entriesIn: 'months', mfaEnabled: false };
const mine = { currency: 'USD', dailyLimit: 9, mfaEnabled: true, hubShares: false, savingsGoal: 100 };
eq('settings: the wallet\'s, the account\'s own kept, set up, by month, the profile\'s name',
  sorted(H.takenPreferences(wallet, mine, 'Riya', NOW)),
  sorted({ currency: 'INR', mfaEnabled: true, hubShares: false, budgets: { Dining: 2000 }, accounts: { a: 1 }, payeeRules: [1], payDay: 5, entriesIn: 'months',
    onboarding: { version: 1, done: true, at: NOW.toISOString(), listDismissed: false }, profileName: 'Riya' }));
eq('the account\'s own name and finished set-up stay', (({ profileName, onboarding }) => ({ profileName, onboarding }))(H.takenPreferences(wallet, { profileName: 'Riya Rao', onboarding: { version: 1, done: true, at: 'x' } }, 'Riya', NOW)),
  { profileName: 'Riya Rao', onboarding: { version: 1, done: true, at: 'x' } });
eq('a blank name is no name', H.takenPreferences({}, { profileName: '  ' }, 'Riya', NOW).profileName, 'Riya');
eq('the wallet fields', [...H.WALLET_FIELDS], ['currency', 'payeeRules', 'importReceipts', 'dailyLimit', 'budgets', 'savingsGoal', 'openingBalance', 'openingBalanceAsOf', 'accounts', 'notPaired', 'payDay', 'ownFields']);
// 1.15.0: the wallet's ledger settings move with it, whole; none leaves the account with none.
eq('the ledger settings move whole', H.takenLedger({ clearings: [{ id: 'c1' }], budget: { lines: {} } }), { clearings: [{ id: 'c1' }], budget: { lines: {} } });
eq('no ledger settings: none', [H.takenLedger(undefined), H.takenLedger({})], [null, null]);

eq('empty wallets', [H.walletEmpty([], 0), H.walletEmpty([0, 0], 0), H.walletEmpty([0, 1], 0), H.walletEmpty([], 1)], [true, true, false, false]);

eq('the family\'s months, under the account', H.rekeyedMonths([
  { id: 'asha~riya_2026-10', data: { member: 'asha~riya', month: '2026-10', spent: 5 } },
  { id: 'asha~riya_bad', data: { member: 'asha~riya', month: 'October' } },
], 'riyaNew'), [{ id: 'riyaNew_2026-10', data: { member: 'riyaNew', month: '2026-10', spent: 5 } }]);

const peek = H.peekOf(link(), { entries: 7, first: '2026-09', accounts: 2 });
eq('what a link says', peek, { fromName: 'Amma', name: 'Riya', expiresAt: '2026-12-14T00:00:00Z', child: false, entries: 7, first: '2026-09', accounts: 2 });
eq('what a child\'s link says', H.peekOf(link({ child: true, consentAt: NOW.toISOString() }), { entries: 0, first: null, accounts: 0 }).child, true);

// A child's link: the switch, then the consent box.
eq('an adult\'s link, switch off or on', [H.linkKind({}, false), H.linkKind({ child: false }, true)], [{ ok: true, child: false }, { ok: true, child: false }]);
eq('only `true` asks for a child\'s', [H.linkKind({ child: 'yes', consent: true }, true), H.linkKind({ child: 1 }, true)], [{ ok: true, child: false }, { ok: true, child: false }]);
eq('a child\'s, switch off', H.linkKind({ child: true, consent: true }, false), { ok: false, reason: 'child-closed' });
eq('a child\'s, no consent', [H.linkKind({ child: true }, true), H.linkKind({ child: true, consent: 'yes' }, true)], [{ ok: false, reason: 'no-consent' }, { ok: false, reason: 'no-consent' }]);
eq('a child\'s, with consent', H.linkKind({ child: true, consent: true }, true), { ok: true, child: true });

const adult = { ...link(), code: 'A' };
const kid = { ...link({ child: true, consentAt: '2026-11-30T00:00:00Z' }), code: 'K' };
const soon = { ...link({ expiresAt: '2026-12-05T00:00:00Z' }), code: 'S' };
eq('sent again: the same kind only', [H.reusableHandover([adult, kid], false, NOW)?.code, H.reusableHandover([adult, kid], true, NOW)?.code, H.reusableHandover([adult], true, NOW)], ['A', 'K', null]);
eq('sent again: a week or more left, untaken, not stopped', [H.reusableHandover([soon], false, NOW), H.reusableHandover([{ ...adult, usedBy: 'x' }], false, NOW), H.reusableHandover([{ ...adult, revoked: true }], false, NOW)], [null, null, null]);
eq('tidied before a child\'s: the adult\'s untaken link', H.spentHandovers([adult, kid, { ...adult, code: 'T', usedBy: 'x' }], true, NOW).map(l => l.code), ['A']);
eq('tidied before an adult\'s: the child\'s, and stopped or expired ones', H.spentHandovers([adult, kid, { ...adult, code: 'R', revoked: true }, { ...adult, code: 'E', expiresAt: '2026-12-01T00:00:00Z' }], false, NOW).map(l => l.code), ['K', 'R', 'E']);
eq('kept when its maker leaves: a taken child\'s only', [kid, { ...kid, usedBy: 'riyaNew' }, { ...adult, usedBy: 'riyaNew' }, adult].map(H.keptAfterMakerLeaves), [false, true, false, false]);

// The words.
const files = ['components', 'services', 'functions/src', 'site/src'].flatMap(d => readdirSync(join(root, d), { recursive: true }).map(f => join(d, String(f)))).filter(f => /\.tsx?$/.test(f));
eq('"lawful guardian", never "legal guardian"', files.filter(f => /legal guardian/i.test(readFileSync(join(root, f), 'utf8'))), []);
eq('the consent box says it', /parent or lawful guardian\. I agree to/.test(readFileSync(join(root, 'components/account/HandoverSheets.tsx'), 'utf8')), true);
const policies = readFileSync(join(root, 'site/src/components/site/LegalPage.tsx'), 'utf8');
eq('the terms: a child\'s account can\'t buy a plan, nor is told to ask first', [/a plan can’t be bought from your account/.test(policies), /ask your parent or guardian before buying a plan/.test(policies)], [true, false]);
eq('the policy: what else it can\'t do', /A child’s account can’t buy a paid plan or show its entries to anyone through Shared, and can only be in a family that the parent or guardian who handed it over is in\./.test(policies), true);

console.log(failures ? `\n${failures} of ${checks} hand-over checks failed` : `\n${checks}/${checks} hand-over checks passed`);
process.exit(failures ? 1 : 0);
