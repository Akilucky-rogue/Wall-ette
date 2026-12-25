#!/usr/bin/env node
/**
 * Telling members that paid plans are about to start, and asking them to
 * accept new terms (services/noticeRules.ts, services/notices.ts):
 *   - nothing shows until config/app has a real day in it
 *   - the notice: shown once to each member until paid plans start, and
 *     again if the day moves; when it was shown is kept
 *   - new terms: from their day on, until the member accepts them; the
 *     acceptance before is kept beside the new one
 *   - "Not now" leaves the question open: adding entries, importing and
 *     buying ask again (askTerms)
 *   - a sign-up records the terms on wall-ette.com, from a phone app built
 *     before they changed too, and even if the connection drops
 *   - someone who has just signed up is asked nothing
 *   - a child's account is known, and a parent or guardian accepts for it
 *   - the app and the website record the same version: the date on the policies
 *
 * The rules run as they are; the service runs against stand-ins for Firestore.
 *
 * Usage: node scripts/check-notices.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.TZ = 'Asia/Kolkata';
// The clock runs ten days ahead: the days below have to come after the terms
// the app is built with, on the day those change too.
{
  const Real = Date, ahead = 10 * 86_400_000;
  globalThis.Date = class extends Real {
    constructor(...given) { super(...(given.length ? given : [Real.now() + ahead])); }
    static now() { return Real.now() + ahead; }
  };
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-notices-'));
const at = (...path) => JSON.stringify(join(root, ...path));

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const settle = () => new Promise(r => setTimeout(r, 5));

// A Firestore in memory: documents by path, their listeners, and what was written.
const stubs = {
  'firebase/firestore': `
    const s = () => globalThis.__cloud;
    const snap = path => ({ exists: () => path in s().docs, data: () => s().docs[path], get: k => s().docs[path]?.[k] });
    export const doc = (_db, ...parts) => parts.join('/');
    export const serverTimestamp = () => 'now';
    export const arrayUnion = (...items) => ({ __union: items });
    export const getDoc = async path => { s().reads.push(path); if (s().offline) throw Object.assign(new Error('offline'), { code: 'unavailable' }); return snap(path); };
    export const onSnapshot = (path, next, failed) => {
      const l = { path, next }; s().listeners.add(l);
      queueMicrotask(() => { if (s().listeners.has(l)) { if (s().refused) failed(new Error('refused')); else next(snap(path)); } });
      return () => s().listeners.delete(l);
    };
    export const setDoc = async (path, data, options) => {
      s().writes.push({ path, data, merge: options?.merge === true });
      const was = options?.merge ? s().docs[path] ?? {} : {};
      const now = { ...was };
      for (const [k, v] of Object.entries(data)) now[k] = v?.__union ? [...(was[k] ?? []), ...v.__union] : v;
      s().docs[path] = now;
      for (const l of s().listeners) if (l.path === path) l.next(snap(path));
    };`,
  firebase: 'export const db = {};',
  log: 'export const log = { debug() {}, info() {}, warn() {}, error() {} };',
  react: 'export const useSyncExternalStore = (_subscribe, get) => get();',
};
const stand = [[/^firebase\/firestore$/, 'firebase/firestore'], [/\/firebase$/, 'firebase'], [/\/log$/, 'log'], [/^react$/, 'react']];
writeFileSync(join(tmp, 'entry.ts'), `
  export * from ${at('services', 'noticeRules.ts')};
  export * as S from ${at('services', 'notices.ts')};
`);
await build({
  entryPoints: [join(tmp, 'entry.ts')], outfile: join(tmp, 'notices.mjs'), bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  plugins: [{
    name: 'stand-ins',
    setup(b) {
      b.onResolve({ filter: /.*/ }, a => {
        const found = a.kind === 'entry-point' ? null : stand.find(([re]) => re.test(a.path));
        return found ? { path: found[1], namespace: 'stand-in' } : undefined;
      });
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, a => ({ contents: stubs[a.path], loader: 'js' }));
    },
  }],
});
const url = pathToFileURL(join(tmp, 'notices.mjs')).href;
const R = await import(url);

// ── A day from the console ──
eq('a real day, or nothing', ['2027-01-15', '2027-1-15', '15 Jan 2027', '2027-02-30', '', null, 20270115, ' 2027-01-15 '].map(R.configDay), ['2027-01-15', null, null, null, null, null, null, '2027-01-15']);

// ── The day paid plans start ──
{
  const ahead = (plansStartOn, today, plansLive = false) => R.upcomingStart({ plansStartOn, plansLive, today });
  eq('ahead, and on the day until the switch', [ahead('2027-01-15', '2027-01-01'), ahead('2027-01-15', '2027-01-15')], ['2027-01-15', '2027-01-15']);
  eq('not set, past, or started: nothing to say', [ahead(null, '2027-01-01'), ahead('2027-01-15', '2027-01-16'), ahead('2027-01-15', '2027-01-15', true)], [null, null, null]);
}

// ── Terms ──
{
  const due = (termsVersion, accepted, today = '2027-01-20') => R.termsDue({ termsVersion, accepted, today });
  eq('new terms, older accepted or none', [due('2027-01-15', '2026-12-03'), due('2027-01-15', null)], [true, true]);
  eq('accepted already, or later ones', [due('2027-01-15', '2027-01-15'), due('2027-01-15', '2027-05-13')], [false, false]);
  eq('no new terms, or not in force yet', [due(null, '2026-12-03'), due(null, null), due('2027-01-15', '2026-12-03', '2027-01-14')], [false, false, false]);

  const inForce = (live, today = '2027-01-20') => R.termsInForce({ built: '2026-12-03', live, today });
  eq('a phone app built before the terms changed records the new ones', inForce('2027-01-15'), '2027-01-15');
  eq('…but not before their day, nor older ones', [inForce('2027-01-15', '2027-01-14'), inForce('2026-11-30'), inForce(null)], ['2026-12-03', '2026-12-03', '2026-12-03']);

  const started = (plansLive, plansStartOn, accepted) => R.plansStartedSince({ plansLive, plansStartOn, termsVersion: '2027-05-13', accepted });
  eq('paid plans started since the terms they accepted', [started(true, '2027-01-15', '2026-12-03'), started(true, '2027-01-15', null), started(true, null, '2026-12-03')], [true, true, true]);
  eq('…or before, or not at all', [started(true, '2027-01-15', '2027-01-15'), started(false, '2027-01-15', '2026-12-03')], [false, false]);
  eq('a day in words', [R.longDay('2027-01-15'), R.shortDay('2027-01-05')], ['15 January 2027', '5 January']);

  // The launch-day build of the website takes the day from site/src/lib/launch.ts.
  const site = /TERMS_VERSION = (?:LAUNCH_DAY \|\| )?"([^"]+)"/.exec(readFileSync(join(root, 'site', 'src', 'lib', 'auth-rules.ts'), 'utf8'));
  eq('the website records the same version', site?.[1], R.TERMS_VERSION);
  // The date at the top of the policies: a sign-up accepts what's on the page that day.
  const shown = /(?:dateTime="|UPDATED = LAUNCH_DAY \|\| ")([^"]+)"/.exec(readFileSync(join(root, 'site', 'src', 'components', 'site', 'LegalPage.tsx'), 'utf8'));
  eq('and it is the date on the policies', shown?.[1], R.TERMS_VERSION);
}

// ── The service ──
const day = offset => { const d = new Date(Date.now() + offset * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ME = 'users/member-1';
let run = 0;
/** The app started afresh, signed in, with what the cloud holds. */
async function start(app, record, { signIn = true } = {}) {
  globalThis.__cloud = { docs: { ...(app ? { 'config/app': app } : {}), ...(record ? { [ME]: record } : {}) }, listeners: new Set(), writes: [], reads: [], offline: false, refused: false };
  const { S } = await import(`${url}?${++run}`);
  if (signIn) { S.watchNotices('member-1'); await settle(); }
  return S;
}
const cloud = () => globalThis.__cloud;
const OLD = { termsAccepted: true, termsVersion: '2026-12-03', termsAcceptedAt: 'then', ageConfirmed: 'adult' };

{
  const S = await start({ plansLive: false }, OLD);
  eq('neither day set: nothing shows, nothing is written', [S.useNotices(), cloud().writes], [{ startsOn: null, mustAgree: false, child: false, plansStarted: false, termsVersion: null, open: null }, []]);
}
{
  const S = await start({ plansStartOn: day(20) }, OLD);
  eq('the notice opens by itself', [S.useNotices().open, S.useNotices().startsOn], ['notice', day(20)]);
  S.closeNotice(); await settle();
  eq('closed: when it was shown is kept', [S.useNotices().open, cloud().writes], [null, [{ path: ME, data: { plansNotice: { startsOn: day(20), shownAt: 'now' } }, merge: true }]]);
  S.showPlansNotice();
  eq('it can be opened again', S.useNotices().open, 'notice');
  S.closeNotice(); await settle();
  eq('…without another record', cloud().writes.length, 1);
  const again = await start({ plansStartOn: day(20) }, { ...OLD, plansNotice: { startsOn: day(20), shownAt: 'then' } });
  eq('the next start: not again', [again.useNotices().open, again.useNotices().startsOn], [null, day(20)]);
  const moved = await start({ plansStartOn: day(27) }, { ...OLD, plansNotice: { startsOn: day(20), shownAt: 'then' } });
  eq('the day moved: told again', moved.useNotices().open, 'notice');
  const slip = await start({ plansStartOn: '15/01/2027', termsVersion: 'soon' }, OLD);
  eq('a slip in the console asks nothing', [slip.useNotices().open, slip.useNotices().mustAgree], [null, false]);
}
{
  const S = await start({ plansLive: true, plansStartOn: day(-1), termsVersion: day(-1) }, OLD);
  eq('new terms: asked by itself, with what paid plans changed', S.useNotices(), { startsOn: null, mustAgree: true, child: false, plansStarted: true, termsVersion: day(-1), open: 'terms' });
  S.closeNotice(); await settle();
  eq('Not now: still open, and nothing recorded', [S.useNotices().open, S.useNotices().mustAgree, cloud().writes], [null, true, []]);
  eq('adding or buying asks again', [S.askTerms(), S.useNotices().open], [true, 'terms']);
  S.acceptTerms(); await settle();
  eq('accepted: the version, the time, and the acceptance before', cloud().writes, [{ path: ME, data: { termsAccepted: true, termsVersion: day(-1), termsAcceptedAt: 'now', termsBefore: { __union: [{ version: '2026-12-03', acceptedAt: 'then' }] } }, merge: true }]);
  eq('…and nothing waits any more', [S.useNotices().open, S.useNotices().mustAgree, S.askTerms()], [null, false, false]);
  const none = await start({ termsVersion: day(0) }, { lastLogin: 'then' });
  none.acceptTerms(); await settle();
  eq('no acceptance before: none is made up', cloud().writes.at(-1).data, { termsAccepted: true, termsVersion: day(0), termsAcceptedAt: 'now' });
}
{
  const S = await start({ termsVersion: day(0) }, { ...OLD, ageConfirmed: 'child' });
  eq('a child\'s account is known', [S.useNotices().child, S.useNotices().mustAgree], [true, true]);
  S.acceptTerms(); await settle();
  eq('its parent or guardian accepts for it, and that is kept', cloud().writes.at(-1).data.termsAcceptedBy, 'guardian');
  const later = await start({}, OLD);
  cloud().docs[ME] = { ...OLD, ageConfirmed: 'child' };
  for (const l of cloud().listeners) l.next({ exists: () => true, data: () => cloud().docs[ME] });
  eq('a wallet handed to a child during the run counts at once', later.useNotices().child, true);
}
{
  // Signing up, from an app built before the terms changed.
  const S = await start({ plansStartOn: day(20), termsVersion: day(-1) }, null, { signIn: false });
  S.watchNotices('member-1');
  const recorded = S.recordSignUp('member-1', { ageConfirmed: 'adult', via: 'google' });
  await recorded; await settle();
  eq('sign-up: the app\'s own version at once, then the one on wall-ette.com', cloud().writes, [
    { path: ME, data: { termsAccepted: true, termsVersion: R.TERMS_VERSION, termsAcceptedAt: 'now', termsAcceptedVia: 'google', ageConfirmed: 'adult' }, merge: true },
    { path: ME, data: { termsVersion: day(-1) }, merge: true },
  ]);
  eq('…and someone who has just agreed is asked nothing', [S.useNotices().open, S.useNotices().mustAgree, S.askTerms()], [null, false, false]);
  const plain = await start({ plansLive: false }, null, { signIn: false });
  await plain.recordSignUp('member-1', { ageConfirmed: 'at-handover' }); await settle();
  eq('no new terms: one record, as before', cloud().writes, [{ path: ME, data: { termsAccepted: true, termsVersion: R.TERMS_VERSION, termsAcceptedAt: 'now', ageConfirmed: 'at-handover' }, merge: true }]);
  const cut = await start({ termsVersion: day(-1) }, null, { signIn: false });
  cloud().offline = true;
  await cut.recordSignUp('member-1', { ageConfirmed: 'adult' }); await settle();
  eq('the connection drops: the record is kept all the same', cloud().writes.map(w => w.data.termsVersion), [R.TERMS_VERSION]);
}
{
  const S = await start({ plansStartOn: day(20) }, OLD);
  S.watchNotices(null);
  eq('signed out: nothing of them stays', [S.useNotices(), cloud().listeners.size], [{ startsOn: null, mustAgree: false, child: false, plansStarted: false, termsVersion: null, open: null }, 0]);
  const refused = await start({ termsVersion: day(-1) }, OLD, { signIn: false });
  cloud().refused = true;
  refused.watchNotices('member-1'); await settle();
  eq('their record can\'t be read: nobody is stopped on a guess', [refused.useNotices().mustAgree, refused.useNotices().open], [false, null]);
}

rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} of ${checks} notice checks failed` : `\nAll ${checks} notice checks passed`);
process.exit(failures ? 1 : 0);
