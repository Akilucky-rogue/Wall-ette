#!/usr/bin/env node
/**
 * Shared on the server, without Firestore (functions/src/shared.ts):
 *   - months: the last 12 (rolling on), from a month (36 back at most), or a
 *     financial year (April to March, never starting in the future)
 *   - until: none, or the end of a day in India after today, within two
 *     years; impossible days refused
 *   - accounts: all, or the ones picked, whose names lose any account number
 *   - making a share: each choice checked, with words for the app; three at
 *     most; the share never holds account keys
 *   - changing one: only what's given; the record says what changed; taking
 *     the end date away; a last-12-months share rolls from now
 *   - opening a link: once, by someone else; the owner can't, nor a second
 *     person; what they're told first; who may stop it
 *   - the copy: which documents a share may hold, at each level and period,
 *     and on each day for a rolling one
 *   - the owner's record of each change, with no account keys
 *
 * Usage: node scripts/check-shared.mjs
 * The callables themselves: scripts/check-shared-server.mjs (emulator).
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-shared-'));
const bundle = join(tmp, 'shared.mjs');
await build({ entryPoints: [join(root, 'functions', 'src', 'shared.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const S = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// 2 Dec 2026, 19:30 in India.
const NOW = new Date('2026-12-02T14:00:00Z');

// ── Months ──────────────────────────────────────────────────────────────────
eq('india: the day and month there', [S.indiaDay(new Date('2026-12-31T19:00:00Z')), S.indiaMonth(NOW)], ['2027-01-01', '2026-12']);
eq('fy: the year a month is in', ['2026-02', '2026-03', '2026-04', '2026-12'].map(S.fyStart), ['2025-04', '2025-04', '2026-04', '2026-04']);
eq('period: the last 12 months', S.cleanPeriod({ period: 'last12' }, NOW), { period: 'last12', from: '2026-01' });
eq('period: from a month', S.cleanPeriod({ period: 'from', from: '2025-07' }, NOW), { period: 'from', from: '2025-07' });
eq('period: from a month, at most 36 back', S.cleanPeriod({ period: 'from', from: '2019-01' }, NOW), { period: 'from', from: '2024-01' });
eq('period: not from a month to come', S.cleanPeriod({ period: 'from', from: '2027-01' }, NOW), null);
eq('period: a financial year, April to March', S.cleanPeriod({ period: 'fy', from: '2025-09' }, NOW), { period: 'fy', from: '2025-04', to: '2026-03' });
eq('period: this financial year', S.cleanPeriod({ period: 'fy', from: '2026-12' }, NOW), { period: 'fy', from: '2026-04', to: '2027-03' });
eq('period: not a financial year still to start', S.cleanPeriod({ period: 'fy', from: '2027-04' }, NOW), null);
eq('period: three financial years back at most', [S.cleanPeriod({ period: 'fy', from: '2023-04' }, NOW)?.from, S.cleanPeriod({ period: 'fy', from: '2022-04' }, NOW)], ['2023-04', null]);
eq('period: nonsense', [S.cleanPeriod({ period: 'forever' }, NOW), S.cleanPeriod({ period: 'from', from: '2026-13' }, NOW), S.cleanPeriod({ period: 'fy' }, NOW)], [null, null, null]);
eq('months: the last 12, rolling on from when it began', S.shareMonths({ period: 'last12', from: '2025-06' }, NOW).join(' '),
  '2026-01 2026-02 2026-03 2026-04 2026-05 2026-06 2026-07 2026-08 2026-09 2026-10 2026-11 2026-12');
eq('months: from a month to now', S.shareMonths({ period: 'from', from: '2026-10' }, NOW), ['2026-10', '2026-11', '2026-12']);
eq('months: a financial year, never past now', S.shareMonths({ period: 'fy', from: '2026-04', to: '2027-03' }, NOW).length, 9);
eq('months: a year that has ended, all of it', S.shareMonths({ period: 'fy', from: '2024-04', to: '2025-03' }, NOW).length, 12);
eq('period text', [S.periodText({ period: 'last12', from: '2026-01' }), S.periodText({ period: 'from', from: '2025-07' }), S.periodText({ period: 'fy', from: '2025-04', to: '2026-03' })],
  ['The last 12 months', 'From Jul 2025', 'FY 2025–26']);

// ── Until ───────────────────────────────────────────────────────────────────
eq('until: none', [S.cleanUntil(null, NOW), S.cleanUntil(undefined, NOW), S.cleanUntil('', NOW)], [null, null, null]);
const july = S.cleanUntil('2027-07-31', NOW);
eq('until: the end of the day in India', [july.untilDay, july.until.toISOString()], ['2027-07-31', '2027-07-31T18:30:00.000Z']);
eq('until: not today or before', [S.cleanUntil('2026-12-02', NOW), S.cleanUntil('2026-11-30', NOW)], [undefined, undefined]);
eq('until: tomorrow is fine', S.cleanUntil('2026-12-03', NOW).until.toISOString(), '2026-12-03T18:30:00.000Z');
eq('until: within two years', [S.cleanUntil('2028-12-01', NOW) !== undefined, S.cleanUntil('2028-12-05', NOW)], [true, undefined]);
eq('until: days that don\'t exist', [S.cleanUntil('2027-02-30', NOW), S.cleanUntil('31-07-2027', NOW), S.cleanUntil(20270731, NOW)], [undefined, undefined, undefined]);
eq('until text', [S.untilText({ untilDay: '2027-07-31' }), S.untilText({})], ['31 Jul 2027', 'Until you stop it']);

// ── Accounts ────────────────────────────────────────────────────────────────
eq('accounts: all', [S.cleanAccounts(undefined, undefined), S.cleanAccounts([], [])], [{ allAccounts: true, keys: [], names: [] }, { allAccounts: true, keys: [], names: [] }]);
eq('accounts: picked, by key and by name', S.cleanAccounts(['hdfc-bank:1234', 'cash', 'hdfc-bank:1234'], ['HDFC Bank', 'Cash']),
  { allAccounts: false, keys: ['hdfc-bank:1234', 'cash'], names: ['HDFC Bank', 'Cash'] });
eq('accounts: names lose any account number', ['HDFC Bank ••1234', 'Salary 50100012345678', 'SBI xx5678', 'Cash'].map(S.cleanAccountName),
  ['HDFC Bank', 'Salary', 'SBI', 'Cash']);
eq('accounts: a name that was only a number', S.cleanAccounts(['sbi:5678'], ['••5678']).names, ['Account 1']);
eq('accounts: keys as the app makes them, twenty at most',
  [S.cleanAccounts(['HDFC:1234'], []), S.cleanAccounts(['hdfc-bank:12345'], []), S.cleanAccounts(Array.from({ length: 21 }, (_, i) => `b${i}:1234`), []), S.cleanAccounts('cash', [])],
  [null, null, null, null]);

// ── Making a share ──────────────────────────────────────────────────────────
const choice = {
  label: '  My   CA ', ownerName: 'Asha Rao', level: 'entries', period: 'fy', from: '2025-04', notes: true, untilDay: '2027-07-31',
  accounts: ['hdfc-bank:1234', 'cash'], accountNames: ['HDFC Bank ••1234', 'Cash'],
};
const made = S.cleanShareChoice(choice, NOW);
eq('make: the choices, cleaned', made.ok && [made.share.label, made.share.level, made.share.from, made.share.to, made.share.notes, made.share.untilDay, made.share.accountNames, made.share.accountKeys],
  ['My CA', 'entries', '2025-04', '2026-03', true, '2027-07-31', ['HDFC Bank', 'Cash'], ['hdfc-bank:1234', 'cash']]);
const refusal = c => { const r = S.cleanShareChoice({ ...choice, ...c }, NOW); return r.ok ? 'ok' : r.reason; };
eq('make: each choice checked', [
  refusal({ label: ' ' }), refusal({ ownerName: '' }), refusal({ level: 'everything' }), refusal({ period: 'x' }),
  refusal({ untilDay: '2026-12-01' }), refusal({ accounts: ['nope'] }), refusal({ profile: 'a/b' }),
], ['no-label', 'no-name', 'bad-level', 'bad-period', 'bad-until', 'bad-accounts', 'bad-profile']);
eq('make: notes only with every entry', S.cleanShareChoice({ ...choice, level: 'summary' }, NOW).share.notes, false);
eq('make: words for each refusal', Object.keys(S.SHARE_REFUSALS).every(k => typeof S.SHARE_REFUSALS[k] === 'string' && S.SHARE_REFUSALS[k].length > 10), true);
eq('make: three at most, waiting or opened', [0, 1, 2, 3, 4].map(n => S.canMakeShare(n)), [true, true, true, false, false]);
// From the release with paid plans: three on Free and Essential, ten with Plus (functions/src/plans.ts SHARE_LIMITS).
eq('make: ten with Plus', [9, 10].map(n => S.canMakeShare(n, 10)), [true, false]);
eq('make: at the limit, what a bigger plan holds, or that it\'s the most', [/Plus shares with up to 10/.test(S.shareLimitMessage(3)), /the most there can be/.test(S.shareLimitMessage(10))], [true, true]);
const doc = S.newShareDoc('asha', made.share, NOW);
eq('make: the share holds no account keys', Object.keys(doc).sort(),
  ['accountNames', 'allAccounts', 'createdAt', 'from', 'label', 'level', 'notes', 'ownerName', 'ownerUid', 'period', 'to', 'until', 'untilDay', 'updatedAt']);
eq('make: no viewer until the link is opened', [doc.viewerUid, doc.viewerName], [undefined, undefined]);
const forProfile = S.newShareDoc('asha', S.cleanShareChoice({ ...choice, profile: 'biz1', untilDay: null, accounts: [] }, NOW).share, NOW);
eq('make: a profile\'s wallet, all accounts, no end', [forProfile.profile, forProfile.allAccounts, 'until' in forProfile], ['biz1', true, false]);

// ── Changing it ─────────────────────────────────────────────────────────────
const before = { ...doc, viewerUid: 'ravi', viewerName: 'Ravi K' };
const later = new Date('2027-01-10T06:00:00Z');
const c1 = S.applyChange(before, { level: 'summary', untilDay: null }, later);
eq('change: only what\'s given', [c1.after.level, c1.after.label, c1.after.from, c1.after.viewerUid, 'until' in c1.after, c1.accountKeys], ['summary', 'My CA', '2025-04', 'ravi', false, null]);
eq('change: notes go with every entry', c1.after.notes, false);
eq('change: what changed, in words', c1.changes, ['Level: Every entry to Summary', 'Until: 31 Jul 2027 to Until you stop it', 'Notes: not shared']);
const c2 = S.applyChange(before, { accounts: [] }, later);
eq('change: back to all accounts', [c2.after.allAccounts, c2.after.accountNames, c2.accountKeys, c2.changes], [true, [], [], ['Accounts: HDFC Bank, Cash to All accounts']]);
const c3 = S.applyChange({ ...before, period: 'last12', from: '2026-01', to: undefined }, { untilDay: '2027-03-31' }, later);
eq('change: a last-12-months share rolls from now', [c3.after.from, 'to' in c3.after], ['2026-02', false]);
eq('change: refused like making one', S.applyChange(before, { level: 'all' }, later), { ok: false, reason: 'bad-level' });
eq('change: nothing given, nothing changes', S.applyChange(before, {}, later).changes, []);

// ── Opening a link ──────────────────────────────────────────────────────────
eq('open: by someone else, once', [
  S.planAccept({ ownerUid: 'asha' }, 'ravi'), S.planAccept({ ownerUid: 'asha' }, 'asha'),
  S.planAccept({ ownerUid: 'asha', viewerUid: 'ravi' }, 'ravi'), S.planAccept({ ownerUid: 'asha', viewerUid: 'ravi' }, 'meera'),
], [{ kind: 'accept' }, { kind: 'refuse', reason: 'own' }, { kind: 'already' }, { kind: 'refuse', reason: 'taken' }]);
eq('open: what they\'re told first', S.sharePeek(doc, 'ravi'), {
  ownerName: 'Asha Rao', level: 'entries', levelName: 'Every entry', period: 'FY 2025–26', accounts: 'HDFC Bank, Cash', until: '31 Jul 2027',
  notes: true, already: false, own: false, taken: false,
});
eq('stop: the owner or the viewer, no one else', [S.stopper(before, 'asha'), S.stopper(before, 'ravi'), S.stopper(before, 'meera'), S.stopper(doc, 'ravi')], ['owner', 'viewer', null, null]);
eq('ended: once its day is over', [S.ended({ until: new Date('2027-07-31T18:30:00Z') }, new Date('2027-07-31T18:29:59Z')), S.ended({ until: new Date('2027-07-31T18:30:00Z') }, new Date('2027-07-31T18:30:00Z')), S.ended({}, NOW)], [false, true, false]);

// ── The copy ────────────────────────────────────────────────────────────────
eq('copy: a document\'s month', ['m_2026-04', 'e_2026-04_1', 'e_2026-04_12', 'balances', 'm_2026-13', 'x_2026-04'].map(S.monthOfDoc), ['2026-04', '2026-04', '2026-04', null, null, null]);
const at = level => ({ level, from: '2025-04', to: '2026-03' });
eq('copy: balances at every level', ['balances', 'summary', 'entries'].map(l => S.docAllowed(at(l), 'balances')), [true, true, true]);
eq('copy: a month\'s summary from Summary up', ['balances', 'summary', 'entries'].map(l => S.docAllowed(at(l), 'm_2025-06')), [false, true, true]);
eq('copy: its entries at Every entry only', ['balances', 'summary', 'entries'].map(l => S.docAllowed(at(l), 'e_2025-06_1')), [false, false, true]);
eq('copy: only within the period', ['m_2025-03', 'm_2025-04', 'm_2026-03', 'm_2026-04', 'e_2026-04_1'].map(d => S.docAllowed(at('entries'), d)), [false, true, true, false, false]);
eq('copy: nothing else', ['notes', 'm_2025-06_1', 'e_2025-06', 'balances2'].map(d => S.docAllowed(at('entries'), d)), [false, false, false, false]);
const rolling = { level: 'summary', period: 'last12', from: '2025-06' };
eq('copy: a rolling share lets its oldest month go', ['m_2025-12', 'm_2026-01', 'm_2026-12'].map(d => S.docAllowedNow(rolling, d, NOW)), [false, true, true]);

// ── Links and the record ────────────────────────────────────────────────────
const inv = (code, days, revoked) => ({ code, shareId: 's1', createdBy: 'asha', createdAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + days * 86400000).toISOString(), ...(revoked ? { revoked } : {}) });
eq('links: one with a week left is sent again', [S.reusableShareInvite([inv('A', 3), inv('B', 10)], NOW), S.reusableShareInvite([inv('A', 3), inv('B', 10, true)], NOW)], ['B', null]);
eq('links: never one already used', S.reusableShareInvite([{ ...inv('B', 10), usedBy: 'ravi' }], NOW), null);
const used = { ...inv('B', -2), usedBy: 'ravi' };
eq('links: a used link takes its viewer back to the share, even after its 14 days, and no one else', [
  S.shareInviteState(used, 'ravi', NOW), S.shareInviteState(used, 'meera', NOW), S.shareInviteState(inv('C', 5), 'meera', NOW),
  S.shareInviteState(inv('D', -1), 'meera', NOW), S.shareInviteState(inv('E', 5, true), 'meera', NOW), S.shareInviteState(null, 'meera', NOW),
], [{ ok: true, used: true }, { ok: false, reason: 'taken' }, { ok: true, used: false },
  { ok: false, reason: 'expired' }, { ok: false, reason: 'revoked' }, { ok: false, reason: 'not-found' }]);
const entry = S.logEntry('changed', 's1', c1.after, later, c1.changes);
eq('record: what was shared, with whom, and what changed', entry, {
  at: '2027-01-10T06:00:00.000Z', event: 'changed', shareId: 's1', label: 'My CA', viewerName: 'Ravi K', level: 'summary', period: 'FY 2025–26',
  accounts: 'HDFC Bank, Cash', until: 'Until you stop it', notes: false, changes: c1.changes,
});
eq('record: no account keys in it', JSON.stringify(S.logEntry('created', 's1', doc, NOW)).includes('1234'), false);

console.log(`shared: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
