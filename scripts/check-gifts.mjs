#!/usr/bin/env node
/**
 * Nobody loses a day of a gift or of a friend's month (functions/src/grants.ts
 * layOut, codes.ts, and the app's services/planRules.ts and planWords.ts),
 * without Google or Firestore:
 *   - one after another, Plus first; a gift that stops for a bigger one goes
 *     on afterwards from where it was
 *   - never beside a plan someone pays for: while a store goes on renewing it
 *     they wait, with no day; once it's cancelled they start on its last day;
 *     when it ends, at once
 *   - after the three months for joining early, and after student access
 *   - whatever is bought, cancelled, given and ended, in any order, each runs
 *     for exactly as long as it was given for, one at a time, and nobody is on
 *     Free while some of it is left
 *   - the app and the server's own limits change over on the day by
 *     themselves, from the one document the app reads
 *   - the store that goes on charging is named even when the plan open now
 *     was given
 *   - a gift code has a last day, by India's calendar, and can be switched off
 *   - what the app says once a code is typed, and what comes next
 *
 * Usage: node scripts/check-gifts.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-gifts-'));
const at = (...p) => JSON.stringify(join(root, ...p));
const bundle = async (name, lines, plugins) => {
  const entry = join(tmp, `${name}.ts`);
  writeFileSync(entry, lines.join('\n'));
  await build({ entryPoints: [entry], outfile: join(tmp, `${name}.mjs`), bundle: true, platform: 'node', format: 'esm', logLevel: 'error', resolveExtensions: ['.ts', '.tsx', '.js'], plugins });
  return import(pathToFileURL(join(tmp, `${name}.mjs`)).href);
};
// The functions' sources import './x.js'; esbuild finds the .ts beside it.
const S = await bundle('server', ['grants.ts', 'codes.ts', 'plans.ts'].map(f => `export * from ${at('functions', 'src', f)};`), [
  { name: 'js-to-ts', setup(b) { b.onResolve({ filter: /^\.\/.*\.js$/ }, a => ({ path: join(a.resolveDir, a.path.replace(/\.js$/, '.ts')) })); } },
]);
const A = await bundle('app', [`export * from ${at('services', 'planRules.ts')};`, `export * from ${at('components', 'account', 'planWords.ts')};`], [
  { name: 'phone', setup(b) {
    b.onResolve({ filter: /\/utils\/platform$/ }, () => ({ path: 'platform', namespace: 'phone' }));
    b.onLoad({ filter: /.*/, namespace: 'phone' }, () => ({ contents: 'export const IS_IOS = false;', loader: 'js' }));
  } },
]);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, passed, shown = '') => { checks++; if (!passed) { failures++; console.log(`  FAIL ${label}${shown ? `: ${shown}` : ''}`); } };
const DAY = 86_400_000;
const T = s => new Date(s.length > 10 ? s : `${s}T12:00:00Z`);
const iso = s => T(s).toISOString();
const short = s => (s === null || s === undefined ? s : s.slice(0, 10));

/** What someone holds, by its document: the server's own functions make the gifts. */
const gift = (id, plan, when, months = 12) => ({ id: `gift-${id}`, ...S.givenGrant('gift', plan, months, T(when)) });
const month = (id, plan, when) => ({ id: `reward-${id}`, ...S.givenGrant('reward', plan, 1, T(when)) });
const store = (source, plan, ends, over = {}) => ({
  id: source, source, plan, cycle: 'monthly', open: true, state: 'active', expiresAt: iso(ends), trial: false, autoRenewing: true,
  startedAt: iso('2026-10-01'), firstPaidAt: iso('2026-11-01'), pendingChange: null, test: false, ...over,
});
const cancelled = { autoRenewing: false, state: 'canceled' };
const over = { open: false, autoRenewing: false, state: 'expired' };
const early = ends => ({ id: 'early', source: 'early', plan: 'plus', cycle: null, open: true, state: 'active', expiresAt: iso(ends), trial: false, autoRenewing: false, startedAt: iso('2027-01-15'), pendingChange: null, test: false });
/** Each one's days, after settling: [id, from, until]. */
const days = r => r.held.map(g => [g.id, short(g.startsAt), short(g.expiresAt)]);
const now = '2027-02-10';

// ── One after another ──
{
  const a = gift('A', 'essential', now), b = gift('B', 'essential', now);
  eq('a gift with nothing else: from now, for a year', days(S.settle([a], T(now))), [['gift-A', '2027-02-10', '2028-02-10']]);
  const first = S.settle([a], T(now)).held[0];
  eq('a second one starts when the first ends', days(S.settle([first, { ...b, startedAt: iso('2027-06-10') }], T('2027-06-10'))), [['gift-A', '2027-02-10', '2028-02-10'], ['gift-B', '2028-02-10', '2029-02-10']]);

  const plus = gift('P', 'plus', '2027-06-10');
  const both = S.settle([first, plus], T('2027-06-10'));
  eq('a Plus gift on an Essential one: Plus now, and Essential goes on after it', days(both), [['gift-A', '2028-06-10', '2029-02-10'], ['gift-P', '2027-06-10', '2028-06-10']]);
  eq('…with every hour it had left', Date.parse(both.held[0].expiresAt) - Date.parse(both.held[0].startsAt), Date.parse(iso('2028-02-10')) - Date.parse(iso('2027-06-10')));
  eq('…and the app is told: Plus now, the rest of Essential next', [both.summary.plan, short(both.summary.expiresAt), both.summary.next], ['plus', '2028-06-10', [{ plan: 'essential', source: 'gift', months: null, days: 245, from: iso('2028-06-10'), until: both.held[0].expiresAt }]]);

  const running = S.settle([gift('P', 'plus', now)], T(now)).held[0];
  const after = S.settle([running, gift('E', 'essential', '2027-06-10')], T('2027-06-10'));
  eq('an Essential gift on a Plus one: Plus to its end, then a whole year of Essential', days(after), [['gift-P', '2027-02-10', '2028-02-10'], ['gift-E', '2028-02-10', '2029-02-10']]);
  eq('…so they stay on Plus', [after.summary.plan, after.summary.source, after.summary.next.length], ['plus', 'gift', 1]);

  const three = S.settle([running, gift('E', 'essential', '2027-03-01'), gift('Q', 'plus', '2027-04-01')], T('2027-04-01'));
  eq('three, given in any order: both Plus ones first, the older one before the newer', days(three), [['gift-P', '2027-02-10', '2028-02-10'], ['gift-E', '2029-02-10', '2030-02-10'], ['gift-Q', '2028-02-10', '2029-02-10']]);
  eq('a friend\'s month waits its turn too', days(S.settle([running, month('1', 'plus', '2027-03-01')], T('2027-03-01'))), [['gift-P', '2027-02-10', '2028-02-10'], ['reward-1', '2028-02-10', '2028-03-10']]);
  eq('settling again changes nothing', S.settle(three.held, T('2027-05-01')).moved, []);
  const ended = S.settle(three.held.map(g => (g.id === 'gift-Q' ? { ...g, open: false, state: 'expired', expiresAt: iso('2027-05-01') } : g)), T('2027-05-01'));
  eq('one that the owner ended, still waiting its turn: the next one takes its place', [days(ended)[1], ended.summary.next.map(n => n.plan)], [['gift-E', '2028-02-10', '2029-02-10'], ['essential']]);
}

// ── After what has its own last day ──
{
  const e = early('2027-04-15');
  eq('joined early: a gift of either plan starts when those three months end', [days(S.settle([e, gift('P', 'plus', now)], T(now)))[1], days(S.settle([e, gift('E', 'essential', now)], T(now)))[1]], [['gift-P', '2027-04-15', '2028-04-15'], ['gift-E', '2027-04-15', '2028-04-15']]);
  const running = S.settle([gift('P', 'plus', '2027-01-20')], T('2027-01-20')).held[0];
  const late = S.settle([running, e], T('2027-01-30'));
  eq('…and one already running stops for them, and goes on after', [days(late)[0].slice(0, 2), Date.parse(late.held[0].expiresAt) - Date.parse(late.held[0].startsAt)], [['gift-P', '2027-04-15'], Date.parse(iso('2028-01-20')) - Date.parse(iso('2027-01-30'))]);
  const student = { id: 'student', ...S.studentGrant(T(now), new Date('2027-05-31T23:59:59Z')) };
  eq('student access: a gift of Plus runs over it, one of Essential waits for its end', [days(S.settle([student, gift('P', 'plus', now)], T(now)))[1], days(S.settle([student, gift('E', 'essential', now)], T(now)))[1]], [['gift-P', '2027-02-10', '2028-02-10'], ['gift-E', '2027-05-31', '2028-05-31']]);
}

// ── Never beside a plan they pay for ──
{
  for (const [name, source] of [['Google Play', 'play'], ['the App Store', 'apple']]) {
    const waits = S.settle([store(source, 'essential', '2027-02-20'), gift('E', 'essential', now)], T(now));
    eq(`${name} goes on renewing: the gift waits, with no day`, days(waits)[1], ['gift-E', null, null]);
    eq('…the app shows the plan they pay for, and what waits', [waits.summary.plan, waits.summary.source, waits.summary.autoRenewing, waits.summary.next], ['essential', source, true, [{ plan: 'essential', source: 'gift', months: 12, days: null, from: null, until: null }]]);
    eq('…even a gift of a bigger plan: they keep what they pay for until it ends', days(S.settle([store(source, 'essential', '2027-02-20'), gift('P', 'plus', now)], T(now)))[1], ['gift-P', null, null]);
    const last = S.settle([store(source, 'essential', '2027-02-20', cancelled), waits.held[1]], T('2027-02-12'));
    eq('cancelled there: the gift starts on the last day they\'ve paid for', days(last)[1], ['gift-E', '2027-02-20', '2028-02-20']);
    const back = S.settle([store(source, 'essential', '2027-02-20'), last.held[1]], T('2027-02-13'));
    eq('…changed their mind: it waits again', days(back)[1], ['gift-E', null, null]);
    eq('…nothing heard from the store that day: the gift starts all the same', [S.summarize(last.held, T('2027-02-21')).source, S.settle(last.held, T('2027-02-21')).moved], ['gift', []]);
    eq('the plan ends (a refund, a card that failed): the gift starts at once', days(S.settle([store(source, 'essential', '2027-02-20', over), waits.held[1]], T('2027-02-15')))[1], ['gift-E', '2027-02-15', '2028-02-15']);
  }
  const running = S.settle([gift('E', 'essential', '2026-10-10')], T('2026-10-10')).held[0];
  const pays = S.settle([running, store('play', 'plus', '2027-03-10')], T(now));
  eq('they start paying while a gift runs: it stops, and says how much is left', [days(pays)[0], pays.summary.source, pays.summary.next], [['gift-E', null, null], 'play', [{ plan: 'essential', source: 'gift', months: null, days: 242, from: null, until: null }]]);
  const again = S.settle([pays.held[0], store('play', 'plus', '2027-05-10', over)], T('2027-05-10'));
  eq('…and goes on from there once they stop', Date.parse(again.held[0].expiresAt) - Date.parse('2027-05-10T12:00:00Z'), Date.parse(running.expiresAt) - T(now).getTime());
  const smaller = S.settle([S.settle([gift('P', 'plus', '2026-10-10')], T('2026-10-10')).held[0], store('play', 'essential', '2027-03-10')], T(now));
  eq('a smaller plan bought while a Plus gift runs: they get what they pay for, and keep the gift for later', [smaller.summary.plan, smaller.summary.source, smaller.summary.next[0].plan], ['essential', 'play', 'plus']);
}

{
  const over_ = S.settle([store('play', 'plus', '2027-02-20', cancelled), gift('E', 'essential', now)], T(now)).held;
  eq('a cancelled Plus has ended, and the store hasn\'t said so yet: what they have is the Essential that followed', [S.summarize(over_, T('2027-02-21')).plan, S.summarize(over_, T('2027-02-21')).billed], ['essential', null]);
}

// ── A store that goes on charging is never hidden ──
{
  const r = S.settle([store('play', 'essential', '2027-02-20'), early('2027-04-15')], T(now));
  eq('Plus for joining early, and Essential still paid for: the app is told both', [r.summary.plan, r.summary.source, r.summary.billed], ['plus', 'early', { plan: 'essential', cycle: 'monthly', source: 'play', state: 'active', expiresAt: iso('2027-02-20'), trial: false, autoRenewing: true, pendingChange: null, test: false }]);
  eq('…so it can say where to cancel', [A.storeOf(r.summary), A.storeOf({ plan: 'plus', source: 'gift' }), A.storeOf({ plan: 'plus', source: 'apple' }), A.storeOf(null)], ['play', null, 'apple', null]);
  const twice = S.settle([store('play', 'essential', '2027-02-20'), store('apple', 'plus', '2027-03-01')], T(now)).summary;
  eq('both stores at once (bought on two phones): the bigger plan, and that the other one charges too', [twice.source, twice.billed?.source, A.storeOf(twice)], ['apple', 'play', 'apple']);
  eq('nothing billed: nothing to cancel', S.settle([gift('E', 'essential', now)], T(now)).summary.billed, null);
}

// ── In any order, nothing is lost ──
{
  let seed = 20261226;
  const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = list => list[Math.floor(random() * list.length)];
  const given = g => g.id.startsWith('gift') || g.id.startsWith('reward');
  let stopped = 0, waited = 0, asked = 0;
  const wrong = [];
  for (let s = 0; s < 400; s++) {
    let t = T('2027-01-20').getTime() + Math.floor(random() * 30 * DAY);
    let held = [], n = 0, summary = null;
    /** id → { first, ran }: when it first ran, and for how long in all. */
    const ran = new Map();
    const play = () => held.find(g => g.id === 'play');
    const should = g => { const r = ran.get(g.id); return r ? S.addMonths(new Date(r.first), g.months).getTime() - r.first : -1; };
    const settle = () => {
      const before = new Map(held.map(g => [g.id, g]));
      const r = S.settle(held, new Date(t));
      ({ held, summary } = r);
      for (const g of held.filter(given)) {
        const was = before.get(g.id);
        if (was.startsAt && Date.parse(was.startsAt) < t && Date.parse(was.expiresAt) > t && g.startsAt !== was.startsAt) stopped++;
        if (g.startsAt === null) waited++;
      }
    };
    /** The plan they really have at a moment, worked out here from the documents alone. */
    const really = when => {
      const on = held.filter(g => g.open && (g.id === 'play' ? g.autoRenewing || when < Date.parse(g.expiresAt)
        : given(g) ? g.startsAt && when >= Date.parse(g.startsAt) && when < Date.parse(g.expiresAt) : when < Date.parse(g.expiresAt)));
      return on.some(g => g.plan === 'plus') ? 'plus' : on.length ? 'essential' : 'free';
    };
    /** The clock goes on. The store says when a plan has renewed or ended, up to 40 hours late. */
    const pass = until => {
      while (t < until) {
        const p = play()?.open ? play() : null;
        const word = p ? Math.max(t + 1, Date.parse(p.expiresAt) + Math.floor(random() * 40) * 3_600_000) : Infinity;
        const to = Math.min(until, word);
        const runs = held.filter(g => given(g) && g.open && g.startsAt).map(g => ({ g, from: Math.max(t, Date.parse(g.startsAt)), to: Math.min(to, Date.parse(g.expiresAt)) })).filter(x => x.to > x.from);
        const busy = Math.max(p ? (p.autoRenewing ? to : Date.parse(p.expiresAt)) : t, ...held.filter(g => g.id === 'early').map(g => Date.parse(g.expiresAt)));
        for (const x of runs) {
          const r = ran.get(x.g.id) ?? { first: x.from, ran: 0 };
          ran.set(x.g.id, { ...r, ran: r.ran + x.to - x.from });
          if (x.from < busy) wrong.push(`story ${s}: ${x.g.id} ran beside a plan of theirs`);
          for (const y of runs) if (y !== x && x.from < y.to && y.from < x.to) wrong.push(`story ${s}: ${x.g.id} and ${y.g.id} ran together`);
          const plusWaits = held.some(g => given(g) && g.plan === 'plus' && (!g.startsAt || Date.parse(g.startsAt) > x.from));
          if (x.g.plan === 'essential' && plusWaits) wrong.push(`story ${s}: ${x.g.id} ran while a gift of Plus waited`);
        }
        // What the app and the server's limits say in between, from the summary alone.
        for (let k = 0; k < 4; k++) {
          const when = t + Math.floor(random() * (to - t));
          const plan = really(when);
          asked++;
          if (plan === 'free' && held.some(g => given(g) && (!g.expiresAt || Date.parse(g.expiresAt) > when))) wrong.push(`story ${s}: on Free with something given still to come`);
          // As before: a plan that's over keeps a few days, in case the store's word is late.
          if (plan === 'free' && p && when < Date.parse(p.expiresAt) + 3 * DAY) continue;
          const told = [S.tierOf(summary, when), A.accessOf({ live: true, entitlement: summary, now: when })];
          if (told.some(x => x !== plan)) wrong.push(`story ${s}: told ${told} when it was ${plan} (${new Date(when).toISOString()})`);
        }
        t = to;
        if (p && to === word) {
          held = held.map(g => (g !== p ? g : p.autoRenewing ? { ...g, expiresAt: new Date(Date.parse(g.expiresAt) + 30 * DAY).toISOString() } : { ...g, ...over }));
          settle();
        }
      }
    };
    settle();
    for (let step = 0; step < 14; step++) {
      const p = play();
      const what = pick(['gift', 'gift', 'month', 'buy', 'buy', 'cancel', 'back', 'end', 'early', 'wait']);
      if (what === 'gift') held = [...held, { id: `gift-${++n}`, ...S.givenGrant('gift', pick(['essential', 'plus']), pick([1, 3, 12]), new Date(t)) }];
      else if (what === 'month') held = [...held, { id: `reward-${++n}`, ...S.givenGrant('reward', pick(['essential', 'plus']), 1, new Date(t)) }];
      else if (what === 'early' && !held.some(g => g.id === 'early')) held = [...held, { ...early('2027-04-15'), expiresAt: new Date(t + 80 * DAY).toISOString(), startedAt: new Date(t).toISOString() }];
      else if (what === 'buy' && !p?.open) held = [...held.filter(g => g.id !== 'play'), { ...store('play', pick(['essential', 'plus']), '2027-02-20'), expiresAt: new Date(t + 30 * DAY).toISOString() }];
      else if (p?.open && what === 'cancel') held = held.map(g => (g === p ? { ...g, ...cancelled, expiresAt: new Date(Math.max(t + DAY, Date.parse(g.expiresAt))).toISOString() } : g));
      else if (p?.open && what === 'back' && Date.parse(p.expiresAt) > t) held = held.map(g => (g === p ? { ...g, autoRenewing: true, state: 'active' } : g));
      else if (p?.open && what === 'end') held = held.map(g => (g === p ? { ...g, ...over } : g));
      settle();
      pass(t + Math.floor(random() * 75 * DAY) + 3_600_000);
    }
    // They stop paying, and the years go by.
    held = held.map(g => (g.id === 'play' ? { ...g, ...over } : g));
    settle();
    pass(t + 60 * 366 * DAY);
    for (const g of held.filter(given)) {
      const r = ran.get(g.id);
      if (!r || r.ran !== should(g)) wrong.push(`story ${s}: ${g.id}, ${g.months} months of ${g.plan}, ran ${r ? (r.ran / DAY).toFixed(2) : 'no'} days, not ${(should(g) / DAY).toFixed(2)}`);
    }
  }
  eq(`400 made-up stories (stopped ${stopped} times, waited ${waited}, asked ${asked}): each ran for what it was given for, alone, Plus first, never on Free with some left, and everyone was told right`, [stopped > 200, waited > 200, asked > 20_000, wrong.length, wrong.slice(0, 4)], [true, true, true, 0, []]);
}

// ── No word from the store ──
{
  const quiet = [store('play', 'essential', '2027-02-20'), gift('E', 'essential', now)];
  eq('a renewal that\'s late by less than the days everyone allows it: the gift waits on', days(S.settle(quiet, T('2027-02-22')))[1], ['gift-E', null, null]);
  eq('…later than that, when the app would say Free: the gift starts', days(S.settle(quiet, T('2027-02-25')))[1], ['gift-E', '2027-02-25', '2028-02-25']);
  eq('…and with nothing given, the plan stays as the store last said, for the app to ask again', S.settle([quiet[0]], T('2027-02-25')).summary.plan, 'essential');
}

// ── What the app has kept from before, and what an older record looks like ──
{
  const old = { id: 'gift', source: 'gift', plan: 'essential', cycle: null, open: true, state: 'active', expiresAt: iso('2027-10-10'), trial: false, autoRenewing: false, startedAt: iso('2026-10-10'), pendingChange: null, test: false };
  eq('a gift recorded before this: goes on, and stops for a plan they pay for', [S.settle([old], T(now)).moved, days(S.settle([old, store('play', 'essential', '2027-02-20')], T(now)))[0]], [[], ['gift', null, null]]);
  const e = { plan: 'plus', cycle: null, source: 'gift', state: 'active', expiresAt: iso('2027-02-20'), trial: false, autoRenewing: false, memberSince: null, pendingChange: null, test: false };
  eq('a summary with nothing about what comes next: ends on its day, as before', [A.planNow(e, T('2027-02-19').getTime()).plan, A.planNow(e, T('2027-02-21').getTime()).plan, S.tierOf(e, T('2027-02-21').getTime())], ['plus', null, 'free']);
  const more = { ...e, next: [{ plan: 'essential', source: 'gift', months: 12, days: null, from: iso('2027-02-20'), until: iso('2028-02-20') }, { plan: 'essential', source: 'reward', months: 1, days: null, from: iso('2028-02-20'), until: iso('2028-03-20') }] };
  const then = A.planNow(more, T('2027-03-01').getTime());
  eq('…with one: that one, from its day, and the one after it still to come', [then.plan, then.source, short(then.expiresAt), then.next.length, A.accessOf({ live: true, entitlement: more, now: T('2028-03-01').getTime() }), A.accessOf({ live: true, entitlement: more, now: T('2028-04-01').getTime() })], ['essential', 'gift', '2028-02-20', 1, 'essential', 'free']);
}

// ── The same plan is the same object, so nothing is planned again each time a screen is drawn ──
{
  const summary = S.settle([early('2027-04-15'), gift('P', 'plus', now), gift('E', 'essential', now)], T(now)).summary;
  const at_ = d => A.planNow(summary, T(d).getTime());
  eq('while nothing changes', [at_('2027-03-01') === summary, at_('2027-05-01') === at_('2027-06-01'), at_('2028-05-01') === at_('2028-06-01')], [true, true, true]);
  eq('…and another once the next one\'s day has come', [at_('2027-05-01').plan, at_('2028-05-01').plan, at_('2027-05-01').next.length, at_('2028-05-01').next.length], ['plus', 'essential', 1, 0]);
  const under = S.settle([store('play', 'essential', '2027-02-20'), early('2027-02-15')], T(now)).summary;
  eq('…or the plan a store bills under one that has ended', [A.planNow(under, T('2027-02-16').getTime()) === A.planNow(under, T('2027-02-17').getTime()), A.planNow(under, T('2027-02-16').getTime()).source], [true, 'play']);
}

// ── Codes ──
{
  const ctx = when => ({ uid: 'member', now: T(when), joinedAt: T('2026-11-20'), referred: false, everPaid: false, adult: true });
  eq('a gift code lasts a year unless told otherwise, to the end of its last day in India', [S.GIFT_CODE_MONTHS, S.codeEnds(new Date('2026-12-26T20:00:00Z'), 12)], [12, '2027-12-27T18:29:59.000Z']);
  eq('…from the last day of a long month too', S.codeEnds(new Date('2026-08-31T06:00:00Z'), 6), '2027-02-28T18:29:59.000Z');
  const code = { kind: 'gift', plan: 'plus', months: 12, batch: '1042', expiresAt: S.codeEnds(T('2026-12-26'), 12) };
  eq('it works on its last day, and not the day after', [S.checkRedeem(code, { ...ctx(now), now: new Date('2027-12-26T18:00:00Z') }).ok, S.checkRedeem(code, { ...ctx(now), now: new Date('2027-12-26T18:30:00Z') }).reason], [true, 'expired']);
  eq('a code that was switched off opens nothing', S.checkRedeem({ ...code, offAt: iso('2027-01-05') }, ctx(now)), { ok: false, reason: 'off' });
  eq('each refusal says why, with the day', [S.refusal('off', code), S.refusal('expired', code), S.refusal('expired', { kind: 'gift' }), S.refusal('used', code)], ['That code has been switched off. Ask whoever gave it to you.', 'That code stopped working after 26 December 2027.', 'That code has expired.', 'That code has been used already.']);
  eq('where each code of an order stands', [code, { ...code, usedBy: 'x', usedAt: iso('2027-01-03') }, { ...code, offAt: iso('2027-01-05') }, { ...code, usedBy: 'x', usedAt: iso('2027-01-03'), offAt: iso('2027-01-05') }].map(c => S.giftState(c, T(now))).concat(S.giftState(code, T('2028-01-01'))), ['unused', 'used', 'off', 'off', 'expired']);
}

// ── What the app says ──
{
  const say = (held, id, when) => { const r = S.settle(held, T(when)); const g = r.held.find(x => x.id === id); return A.giftSaid({ plan: g.plan, months: g.months, from: g.startsAt, until: g.expiresAt }, r.summary); };
  const essential = gift('E', 'essential', now);
  eq('typed with nothing else: open now', say([essential], 'gift-E', now), 'Done: Essential until 10 Feb 2028.');
  eq('typed while a store goes on charging: saved, and who goes on charging', [say([store('play', 'plus', '2027-02-20'), essential], 'gift-E', now), say([store('apple', 'essential', '2027-02-20'), essential], 'gift-E', now)], [
    'Saved: a year of Essential. It starts when the plan you pay for ends. Google Play goes on charging you until you cancel there.',
    'Saved: a year of Essential. It starts when the plan you pay for ends. The App Store goes on charging you until you cancel, in Settings → your name → Subscriptions.',
  ]);
  eq('typed once that plan is cancelled: from its last day, and nothing about charging', say([store('play', 'plus', '2027-02-20', cancelled), essential], 'gift-E', now), 'Saved: Essential from 20 Feb 2027 until 20 Feb 2028, after the plan you have now.');
  eq('typed on the three months for joining early', say([early('2027-04-15'), essential], 'gift-E', now), 'Saved: Essential from 15 Apr 2027 until 15 Apr 2028, after the plan you have now.');
  const running = S.settle([gift('E', 'essential', '2026-10-10')], T('2026-10-10')).held[0];
  eq('a Plus gift on a running Essential one: says that the other goes on', say([running, gift('P', 'plus', now)], 'gift-P', now), 'Done: Plus until 10 Feb 2028. Your Essential goes on after that, until 9 Oct 2028.');

  const coming = (held, when) => A.comingUp(S.settle(held, T(when)).summary);
  eq('Membership lists what comes next, with its days', coming([early('2027-04-15'), gift('P', 'plus', now), month('1', 'essential', now)], now), [
    { title: 'Plus for a year', text: 'Your gift: 15 Apr 2027 to 15 Apr 2028.' },
    { title: 'Essential for a month', text: "From a friend's invite: 15 Apr 2028 to 15 May 2028." },
  ]);
  eq('…or that it waits for the plan they pay for', coming([store('play', 'essential', '2027-02-20'), gift('P', 'plus', now, 6), running], now), [
    { title: 'Plus for 6 months', text: 'Your gift. It starts when the plan you pay for ends.' },
    { title: 'The rest of your Essential, 242 days', text: 'Your gift. It goes on after that.' },
  ]);
  const deleting = held => { const { billed, given } = A.deletingSays(held && S.settle(held, T(now)).summary); return [billed, given]; };
  const goesOn = store => `Deleting your account doesn't cancel your plan. It keeps renewing with ${store}.`;
  const lost = "The time left on what you were given goes with the account. A code that's been used doesn't work again.";
  eq('before an account is deleted: a store goes on charging until it\'s cancelled there, under a plan that was given too', [
    deleting([store('play', 'essential', '2027-02-20')]), deleting([store('apple', 'plus', '2027-02-20')]), deleting([store('play', 'essential', '2027-02-20'), early('2027-04-15')]),
  ], [[goesOn('Google Play until you cancel it there'), null], [goesOn('the App Store until you cancel it in Settings → your name → Subscriptions'), null], [goesOn('Google Play until you cancel it there'), null]]);
  eq('…in each store that does', deleting([store('play', 'essential', '2027-02-20'), store('apple', 'plus', '2027-02-20')]), [`${goesOn('the App Store until you cancel it in Settings → your name → Subscriptions')} It keeps renewing with Google Play until you cancel it there.`, null]);
  eq('…time left on a gift goes too, running or waiting', [deleting([essential]), deleting([store('play', 'essential', '2027-02-20'), essential])], [[null, lost], [goesOn('Google Play until you cancel it there'), lost]]);
  eq('…and nothing for a plan that was cancelled already, Plus for joining early, or Free', [deleting([store('play', 'essential', '2027-02-20', cancelled)]), deleting([early('2027-04-15')]), deleting(null)], [[null, null], [null, null], [null, null]]);
  eq('nothing to come: nothing said', [A.comingUp(S.settle([essential], T(now)).summary), A.comingUp(null), A.comingUp({ plan: 'plus' })], [[], [], []]);
}

console.log(failures ? `\n${failures} of ${checks} gift checks failed` : `\nAll ${checks} gift checks passed`);
process.exit(failures ? 1 : 0);
