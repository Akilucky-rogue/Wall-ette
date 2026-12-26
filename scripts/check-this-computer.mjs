#!/usr/bin/env node
/**
 * What the web app leaves on a computer (services/thisComputer.ts and
 * services/browserCopies.ts, 24 Dec 2026). Until then closing the tab signed
 * people out but left every entry readable in the browser's storage. Checks:
 *   - nothing is kept until the person says the computer is their own; the
 *     phone apps always keep their copy
 *   - "Yes" keeps it, with what the tab already had; "No" isn't asked again in
 *     that tab; signing out forgets the answer
 *   - a closed tab opened again (browsers bring back all it held, the sign-in
 *     too) comes back signed out and empty; a refresh doesn't
 *   - what earlier versions left goes at the next start, but changes that never
 *     reached the cloud keep Firestore's cache for up to a week
 *   - clearing removes every person's keys and nothing else
 *   - everything kept per person goes through it, in the app
 *   - the website signs in by the same answer, and its Sign out clears the same
 *   - closing a tab with changes still on their way asks first
 *
 * Usage: node scripts/check-this-computer.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-computer-'));
const load = async (file, name) => {
  const out = join(tmp, `${name}.mjs`);
  await build({ entryPoints: [join(root, file)], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', define: { 'import.meta.env.PROD': 'true' } });
  return import(pathToFileURL(out).href);
};
const C = await load('services/thisComputer.ts', 'computer');
const B = await load('services/browserCopies.ts', 'copies');
const S = await load('services/cloudSaves.ts', 'saves');
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const store = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, clear: () => { m.clear(); }, key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, all: () => Object.fromEntries([...m].sort()) };
};
const no = () => { throw new Error('blocked'); };
const blocked = { getItem: no, setItem: no, removeItem: no, key: no, get length() { return no(); } };
/** Firestore's cache on the computer: holds changes the cloud never got, or not. */
const cache = waiting => { const c = { dropped: 0, waiting: async () => waiting, drop: async () => { c.dropped++; } }; return c; };
const DIYA = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4', RAVI = 'z9Y8x7W6v5U4t3S2r1Q0p9O8n7M6';
const NOW = Date.UTC(2026, 11, 24, 6), DAY = 86_400_000;

// ── What a start keeps ───────────────────────────────────────────────────────
eq('a phone app keeps its copy', C.keepingAt(false, store(), NOW), 'own');
eq('a computer nobody has claimed keeps nothing', C.keepingAt(true, store({ walletThemeMode: 'sage', fxRates_v2: '{}', wallette_entryAccount: 'x' }), NOW), 'nothing');
eq('a computer that is their own keeps it', C.keepingAt(true, store({ walletOwnComputer: '1' }), NOW), 'own');
eq('a copy an earlier version left: the cache stays until it has been looked at', C.keepingAt(true, store({ [`transactions_${DIYA}`]: '[]' }), NOW), 'waiting');
eq('…a profile\'s copy counts too', C.keepingAt(true, store({ [`transactions~p1_${DIYA}`]: '[]' }), NOW), 'waiting');
eq('changes still waiting: the same, for a week', [1, 6, 8].map(d => C.keepingAt(true, store({ walletWaitingToSync: String(NOW - d * DAY) }), NOW)), ['waiting', 'waiting', 'nothing']);
eq('a mark that can\'t be read: nothing', C.keepingAt(true, store({ walletWaitingToSync: 'x' }), NOW), 'nothing');
eq('storage that\'s blocked, or missing: nothing', [C.keepingAt(true, blocked, NOW), C.keepingAt(true, null, NOW)], ['nothing', 'nothing']);

// ── Before the app starts ────────────────────────────────────────────────────
const old = () => ({ walletThemeMode: 'sage', wallette_entryAccount: 'hdfc-bank:8821', [`transactions_${DIYA}`]: '[1]', [`prices_v1_${RAVI}`]: '{}' });
{
  const local = store(old()), c = cache(false);
  eq('an earlier version\'s copies go, with the cache; the page starts again without one', [await C.clearLeftovers('waiting', local, c, NOW), local.all(), c.dropped], [true, { walletThemeMode: 'sage' }, 1]);
  eq('…once', C.keepingAt(true, local, NOW), 'nothing');
}
{
  const local = store(old()), c = cache(true);
  eq('changes the cloud never got: the copies go, the cache stays', [await C.clearLeftovers('waiting', local, c, NOW), local.all(), c.dropped], [false, { walletThemeMode: 'sage', walletWaitingToSync: String(NOW) }, 0]);
  const later = cache(false);
  eq('…and goes once they\'ve been sent', [await C.clearLeftovers('waiting', local, later, NOW + DAY), local.all(), later.dropped], [true, { walletThemeMode: 'sage' }, 1]);
}
{
  const local = store({ walletWaitingToSync: String(NOW - 2 * DAY) }), c = cache(true);
  eq('still not sent: the week isn\'t started again', [await C.clearLeftovers('waiting', local, c, NOW), local.all()], [false, { walletWaitingToSync: String(NOW - 2 * DAY) }]);
  const week = cache(true);
  eq('after a week they go too', [await C.clearLeftovers('nothing', local, week, NOW + 6 * DAY), local.all(), week.dropped], [false, {}, 1]);
}
{
  const local = store(), c = cache(true);
  eq('a cache an earlier version\'s offline sign-out left: found, and the page starts again with it', [await C.clearLeftovers('nothing', local, c, NOW), C.keepingAt(true, local, NOW), c.dropped], [true, 'waiting', 0]);
}
{
  const local = store({ walletThemeMode: 'sage' }), c = cache(false);
  eq('nothing left: nothing to do', [await C.clearLeftovers('nothing', local, c, NOW), local.all()], [false, { walletThemeMode: 'sage' }]);
  const mine = store({ walletOwnComputer: '1', [`transactions_${DIYA}`]: '[1]' }), m = cache(false);
  eq('their own computer is left alone', [await C.clearLeftovers('own', mine, m, NOW), mine.all(), m.dropped], [false, { [`transactions_${DIYA}`]: '[1]', walletOwnComputer: '1' }, 0]);
  const unread = cache(null);
  eq('a cache that can\'t be read is left for the next start', [await C.clearLeftovers('nothing', store(), unread, NOW), unread.dropped], [false, 0]);
  eq('storage that\'s blocked: the app still starts', await C.clearLeftovers('nothing', blocked, cache(true), NOW), false);
}

// ── The question ─────────────────────────────────────────────────────────────
{
  const local = store(), tab = store();
  eq('asked in a new tab', C.shouldAsk('nothing', local, tab), true);
  C.saidShared(tab);
  eq('"No": not asked again in this tab', C.shouldAsk('nothing', local, tab), false);
  eq('…nothing is remembered on the computer', [local.all(), C.keepingAt(true, local, NOW)], [{}, 'nothing']);
  eq('…and the next tab asks again', C.shouldAsk('nothing', local, store()), true);
}
{
  const local = store({ walletThemeMode: 'sage' }), tab = store({ 'firebase:authUser:x': '{}', [`transactions_${DIYA}`]: '[1]', wallette_entryAccount: 'hdfc-bank:8821' });
  C.saidOwn(local, tab);
  eq('"Yes": kept, with what this tab had', [local.all(), tab.all()], [{ [`transactions_${DIYA}`]: '[1]', walletOwnComputer: '1', walletThemeMode: 'sage', wallette_entryAccount: 'hdfc-bank:8821' }, { 'firebase:authUser:x': '{}' }]);
  eq('…from the next start too', C.keepingAt(true, local, NOW), 'own');
  eq('…and not asked again, in this tab or another', [C.shouldAsk('nothing', local, tab), C.shouldAsk('own', local, store())], [false, false]);
  C.signedOutHere(true, 'own', local, tab, NOW);
  eq('signing out forgets it', C.keepingAt(true, store({ walletThemeMode: 'sage', ...(local.getItem('walletOwnComputer') ? { walletOwnComputer: '1' } : {}) }), NOW), 'nothing');
  eq('…and whoever signs in next is asked', C.shouldAsk('nothing', local, tab), true);
}
{
  const local = store({ walletOwnComputer: '1' });
  C.signedOutHere(false, 'own', local, store(), NOW);
  eq('signing out with changes still waiting: they get their week', [C.keepingAt(true, local, NOW + 6 * DAY), C.keepingAt(true, local, NOW + 8 * DAY)], ['waiting', 'nothing']);
  const shared = store();
  C.signedOutHere(false, 'nothing', shared, store(), NOW);
  eq('…on a computer that keeps nothing there\'s nothing to wait for', shared.all(), {});
}
eq('while a cache is waiting nothing is asked', C.shouldAsk('waiting', store(), store()), false);
eq('storage that\'s blocked: not asked, since the answer couldn\'t be kept', C.shouldAsk('nothing', blocked, blocked), false);
const UA = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  pixel: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  tab: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
};
eq('it calls the thing what it is', [UA.windows, UA.pixel, UA.tab, UA.iphone].map(C.deviceWord), ['computer', 'phone', 'tablet', 'phone']);

// ── This run of the app ──────────────────────────────────────────────────────
{
  globalThis.localStorage = store();
  globalThis.sessionStorage = store({ [`activeProfile_${DIYA}`]: 'p1' });
  const where = () => (C.personal() === globalThis.localStorage ? 'here' : C.personal() === globalThis.sessionStorage ? 'the tab' : 'nowhere');
  eq('their things are in the tab until they say so', where(), 'the tab');
  C.claimComputer();
  eq('"Yes": kept here from now on, the tab\'s too', [where(), C.personal().getItem(`activeProfile_${DIYA}`)], ['here', 'p1']);
  C.leaveComputer(false);
  eq('signing out with no connection, which doesn\'t start the page again: whoever signs in next is in the tab', [where(), B.ownComputer()], ['the tab', false]);
}

// ── Clearing ─────────────────────────────────────────────────────────────────
{
  const kept = { walletThemeMode: 'sage', fxRates_v2: '{}', crashReports: 'off', walletOwnComputer: '1' };
  const s = store({ ...kept, wallette_entryAccount: 'hdfc-bank:8821', [`transactions_${DIYA}`]: '[1]', [`ledger~p1_${DIYA}`]: '{}', [`prices_v1_${RAVI}`]: '{}', [`walletNotifications_${RAVI}`]: '{}' });
  B.removeCopies(s, DIYA);
  eq('one person\'s copies, and the last account used', Object.keys(s.all()), [...Object.keys(kept), `prices_v1_${RAVI}`, `walletNotifications_${RAVI}`].sort());
  B.removeCopies(s);
  eq('everyone\'s copies, and nothing else', Object.keys(s.all()), Object.keys(kept).sort());
  eq('storage that\'s blocked clears without failing', (() => { B.removeCopies(blocked); return 'fine'; })(), 'fine');
}

// ── A closed tab, opened again ───────────────────────────────────────────────
{
  const started = Date.now() - performance.now();
  const page = (opened, seen, { discarded = false, own = false } = {}) => {
    performance.getEntriesByType = () => [{ type: opened }];
    globalThis.localStorage = store(own ? { walletOwnComputer: '1' } : {});
    globalThis.sessionStorage = store({ 'firebase:authUser:x': '{}', [`transactions_${DIYA}`]: '[1]', walletSharedComputer: '1', ...(seen === null ? {} : { walletTabSeen: String(seen) }) });
    globalThis.document = { wasDiscarded: discarded };
    const leaving = {};
    globalThis.addEventListener = (type, fn) => { leaving[type] = fn; };
    B.startTab();
    const { walletTabSeen, ...held } = globalThis.sessionStorage.all();
    return { held: Object.keys(held), marked: Date.now() - Number(walletTabSeen) < 1000, leaving };
  };
  const all = ['firebase:authUser:x', `transactions_${DIYA}`, 'walletSharedComputer'].sort();
  const HOUR = 3_600_000;
  eq('a closed tab opened again is empty, and signed out', page('back_forward', started - 5000).held, []);
  eq('Back, to a page that has to load again: they never left', page('back_forward', started + 40).held, all);
  // A slow phone can start the next page before the last one's mark is in, or go on before a page has marked anything.
  eq('a refresh or a link is never a closed tab, however old the mark', [page('reload', started - HOUR).held, page('navigate', started - HOUR).held], [all, all]);
  eq('…nor is a tab they\'ve only just signed in to', page('navigate', null).held, all);
  eq('a tab the browser put to sleep to save memory was never closed', page('back_forward', started - HOUR, { discarded: true }).held, all);
  eq('their own computer is left alone', page('back_forward', started - HOUR, { own: true }).held, all);
  const { marked, leaving } = page('navigate', null);
  eq('the tab is marked as it starts', marked, true);
  globalThis.sessionStorage.setItem('walletTabSeen', '1');
  leaving.pagehide();
  eq('…and as it\'s left', Date.now() - Number(globalThis.sessionStorage.getItem('walletTabSeen')) < 1000, true);
}

// ── The website's Sign out ───────────────────────────────────────────────────
{
  const local = store({ ...old(), walletOwnComputer: '1' }), tab = store({ 'wl-seen': '1', walletSharedComputer: '1', [`transactions_${DIYA}`]: '[1]' }), c = cache(false);
  await B.forgetComputer(local, tab, c, NOW);
  eq('the website\'s Sign out clears the app\'s copies, cache and answer', [local.all(), tab.all(), c.dropped], [{ walletThemeMode: 'sage' }, { 'wl-seen': '1' }, 1]);
}
{
  const local = store({ walletOwnComputer: '1' }), c = cache(true);
  await B.forgetComputer(local, store(), c, NOW);
  eq('…changes still waiting get their week', [local.all(), c.dropped], [{ walletWaitingToSync: String(NOW) }, 0]);
}
eq('the website reads the same answer', [B.ownComputer(store({ walletOwnComputer: '1' })), B.ownComputer(store()), B.ownComputer(blocked)], [true, false, false]);

// ── Closing the tab with changes on their way ────────────────────────────────
{
  let arrive;
  const change = new Promise(r => { arrive = r; });
  eq('nothing on its way', S.changesOnTheWay(), false);
  const sent = S.sendToCloud('tx:1', 1, () => change);
  const split = S.onItsWay(Promise.reject(new Error('permission-denied')));
  eq('a change the server hasn\'t answered yet', S.changesOnTheWay(), true);
  await split.catch(() => {});
  await new Promise(r => setTimeout(r));
  eq('…a refused one is answered, the other still isn\'t', S.changesOnTheWay(), true);
  arrive();
  await sent;
  await new Promise(r => setTimeout(r));
  eq('all answered', S.changesOnTheWay(), false);
}

// ── Where they're used ───────────────────────────────────────────────────────
const text = f => readFileSync(join(root, f), 'utf8');
const code = f => text(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const perPerson = ['components/app/Onboarding.tsx', 'components/home/NewEntry.tsx', 'context/useLedgerSettings.ts', 'services/profileStore.ts', 'services/notifications.ts'];
eq('what\'s kept per person goes through it', perPerson.filter(f => /\blocalStorage\b/.test(code(f)) || !/\bpersonal\(\)/.test(code(f))), []);
const wallet = code('context/WalletContext.tsx').match(/localStorage\.[a-z]+Item\([^,)]*/gi) ?? [];
eq('…the wallet\'s copy too: only exchange rates, which are everyone\'s, go to local storage', wallet.filter(x => !/FX_CACHE_KEY/.test(x)), []);
const fb = code('services/firebase.ts');
eq('the app\'s sign-in and cache follow it', [/KEEPING === 'own' \? browserLocalPersistence : browserSessionPersistence/.test(fb), /KEEPING === 'nothing'\s*\? memoryLocalCache/.test(fb)], [true, true]);
eq('a closed tab is emptied before the sign-in is read, in the app and on the website', [/startTab\(\);[\s\S]*: initializeAuth\(app,/.test(fb), /startTab\(\);[\s\S]*m\.initializeAuth\(a,/.test(code('site/src/lib/firebase.ts'))], [true, true]);
eq('the leftovers go before the app starts', /clearLeftovers\(/.test(code('index.tsx')), true);
eq('Splitz\'s changes count as on their way', /onItsWay\(p\)/.test(code('components/hub/common.tsx')), true);
// A closed tab's storage is gone for whoever uses the browser next, but Chrome can keep traces of it in its own
// files for a while (seen on 25 Dec 2026). So the app says the wallet goes, as the privacy policy does, not that nothing stays.
const asks = text('components/app/OwnComputer.tsx').match(/<p [^>]*>([\s\S]*?)<\/p>/)[1].trim();
const notes = text('services/releaseNotes.ts').split('\n').filter(l => /asks if the computer is your own/.test(l));
eq('it promises that the wallet goes with the tab, not that nothing stays', [asks, ...notes].map(t => [/your wallet goes when you close (this|the) tab/.test(t), /nothing/i.test(t)]), [[true, false], [true, false]]);
eq('the website has the same rules, word for word', text('site/src/lib/browser-copies.ts') === text('services/browserCopies.ts'), true);
eq('the website\'s sign-in follows it', /ownComputer\(\) \? m\.browserLocalPersistence : m\.browserSessionPersistence/.test(code('site/src/lib/firebase.ts')), true);
eq('the website\'s Sign out clears it', /forgetComputer\(\)/.test(code('site/src/hooks/use-auth.tsx')), true);

console.log(failures ? `\n${failures} of ${checks} computer checks failed` : `\nAll ${checks} computer checks passed`);
process.exit(failures ? 1 : 0);
