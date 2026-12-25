/**
 * Which plan this member is on, for the screens (docs/PLAN_1.6.0.md).
 *
 * Two inputs: the switch `plansLive` in config/app (off until the
 * production release, and then everything stays open as before; a tester
 * listed in planTesters/{uid} gets plans on early), and entitlements/{uid},
 * which only the server writes (functions/src). The rules are in
 * planRules.ts.
 *
 * Test builds (__QA_BUILD__) can preview a plan without the server:
 * Self → About → Preview a plan, kept on this device only.
 *
 * App.tsx calls watchPlan() when the signed-in user changes; screens use
 * usePlan() and useLimits().
 */
import { useMemo, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { doc, getDoc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
import { db } from './firebase';
import { log } from '../utils/log';
import { indiaDay, shortDay } from './noticeRules';
import {
  accessOf, limitsFor, needsRefresh, planNow, PRICES,
  type Access, type Entitlement, type Limits, type PlanId,
} from './planRules';

export interface PlanState {
  uid: string | null;
  /** config/app.plansLive, or this member is a plan tester. */
  live: boolean;
  entitlement: Entitlement | null;
  /** The entitlement has been read (or failed to). */
  loaded: boolean;
}

let state: PlanState = { uid: null, live: false, entitlement: null, loaded: false };
const subscribers = new Set<() => void>();

function set(patch: Partial<PlanState>): void {
  state = { ...state, ...patch };
  subscribers.forEach(fn => fn());
}

export function subscribePlan(fn: () => void): () => void {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}
export const getPlanState = (): PlanState => state;

// ── Test builds: preview a plan ──────────────────────────────────────────────

/**
 * What a test build can pretend: paid plans on with Free (no paid plan),
 * Essential, Essential after Plus, Plus, or Essential's free month 5 days
 * from its end.
 */
export type Preview = 'free' | 'essential' | 'essential-after-plus' | 'plus' | 'free-month';
export const PREVIEWS: readonly Preview[] = ['free', 'essential', 'essential-after-plus', 'plus', 'free-month'];
const PREVIEW_KEY = 'wallette.planPreview';

export function getPreview(): Preview | null {
  if (!__QA_BUILD__) return null;
  try {
    const v = localStorage.getItem(PREVIEW_KEY);
    return (PREVIEWS as readonly string[]).includes(v ?? '') ? (v as Preview) : null;
  } catch {
    return null;
  }
}

export function setPreview(p: Preview | null): void {
  if (!__QA_BUILD__) return;
  try {
    if (p) localStorage.setItem(PREVIEW_KEY, p);
    else localStorage.removeItem(PREVIEW_KEY);
  } catch { /* storage unavailable: nothing to keep */ }
  set({});
}

function previewEntitlement(p: Preview, now: Date): Entitlement {
  const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000).toISOString();
  const plan: PlanId | null = p === 'free' ? null : p === 'plus' ? 'plus' : 'essential';
  return {
    plan,
    cycle: plan ? 'monthly' : null,
    // The store this phone buys through, so the preview reads as it would here.
    source: plan ? (Capacitor.getPlatform() === 'ios' ? 'apple' : 'play') : null,
    state: plan ? 'active' : 'expired',
    expiresAt: plan ? day(p === 'free-month' ? 5 : 20) : day(-10),
    trial: p === 'free-month',
    autoRenewing: Boolean(plan),
    // Essential after Plus: joined well over a year ago.
    memberSince: plan ? day(p === 'essential-after-plus' ? -500 : p === 'free-month' ? -25 : -40) : null,
    pendingChange: null,
    test: true,
  };
}

// ── Following the member's plan ──────────────────────────────────────────────

let stopWatching: Unsubscribe | null = null;
/** iPhone: StoreKit's updates (renewals, purchases made outside the app) go to the server. */
let stopStoreUpdates: (() => void) | null = null;
/** Asked the store/the server once this session already. */
let checkedThisSession = false;

/** Follow the signed-in member's entitlement and the switch. */
export function watchPlan(uid: string | null): void {
  if (uid === state.uid) return;
  stopWatching?.();
  stopWatching = null;
  stopStoreUpdates?.();
  stopStoreUpdates = null;
  checkedThisSession = false;
  set({ uid, live: false, entitlement: null, loaded: false });
  if (!uid) return;
  void readSwitch(uid);
  stopWatching = onSnapshot(
    doc(db, 'entitlements', uid),
    snap => {
      set({ entitlement: snap.exists() ? (snap.data() as Entitlement) : null, loaded: true });
      void followUp();
    },
    e => {
      // Rules not deployed yet, or offline: no plan known, which with the
      // switch off changes nothing.
      log.debug('Plan unavailable', e);
      set({ loaded: true });
    },
  );
}

async function readSwitch(uid: string): Promise<void> {
  try {
    const [app, tester] = await Promise.all([
      getDoc(doc(db, 'config', 'app')),
      // Before the rules that allow it are deployed, this is refused: not a tester.
      getDoc(doc(db, 'planTesters', uid)).catch(() => null),
    ]);
    if (state.uid === uid) set({ live: app.get('plansLive') === true || tester?.exists() === true });
    void followUp();
  } catch (e) {
    log.debug('App config unavailable', e);
  }
}

/**
 * Once per session, with paid plans on: if the plan's period has passed,
 * ask the server to read it from the store again, and if it still looks
 * ended, send this phone's own subscriptions; with no plan on a phone, send
 * them too (a payment that went through later, or a purchase made before
 * signing in). On iPhone, StoreKit's updates are followed from here on.
 * Never the App Store's sign-in prompt: that's only for Restore purchases.
 */
async function followUp(): Promise<void> {
  if (checkedThisSession || !state.live || !state.loaded || !state.uid || getPreview()) return;
  checkedThisSession = true;
  const uid = state.uid;
  try {
    const billing = await import('./billing');
    if (billing.billingStore() === 'apple' && !stopStoreUpdates) {
      const stop = await billing.followStoreUpdates(() => state.uid === uid);
      if (state.uid === uid) stopStoreUpdates = stop;
      else stop();
    }
    if (needsRefresh({ live: state.live, entitlement: state.entitlement, now: Date.now() })) {
      const fresh = await billing.refresh();
      if (billing.billingSupported() && needsRefresh({ live: true, entitlement: fresh ?? state.entitlement, now: Date.now() })) {
        await billing.restore();
      }
    } else if (!state.entitlement?.plan && billing.billingSupported()) {
      await billing.restore();
    }
  } catch (e) {
    log.debug('Plan check skipped', e);
  }
}

/** The server's answer after a purchase, a code or a restore, before the listener catches up. */
export function applyEntitlement(entitlement: Entitlement | null): void {
  if (entitlement) set({ entitlement, loaded: true });
}

export interface PlanView {
  access: Access;
  /** Paid plans are switched on (or previewed). */
  live: boolean;
  entitlement: Entitlement | null;
  /** A test build's preview is showing. */
  preview: Preview | null;
}

export function usePlan(): PlanView {
  const s = useSyncExternalStore(subscribePlan, getPlanState);
  const preview = getPreview();
  if (preview) {
    const entitlement = previewEntitlement(preview, new Date());
    return { access: accessOf({ live: true, entitlement, now: Date.now() }), live: true, entitlement, preview };
  }
  // Until the plan is read, don't lock anything for people who've paid.
  const access = !s.live ? 'open' : !s.loaded ? 'plus' : accessOf({ live: s.live, entitlement: s.entitlement, now: Date.now() });
  return { access, live: s.live, entitlement: planNow(s.entitlement, Date.now()), preview: null };
}

/**
 * Membership's line in Account and the menu from the top bar: the plan now,
 * with the last day of one that joining before paid plans gave, and on Free
 * the price of the cheapest paid plan. `startsOn`: the day paid plans start,
 * once it's set (services/notices.ts).
 */
export function membershipLine(v: PlanView, startsOn: string | null = null): string {
  if (!v.live) return `Everything is open until ${startsOn ? shortDay(startsOn) : 'paid plans start'}`;
  const e = v.entitlement;
  const early = e?.source === 'early' ? indiaDay(e.expiresAt) : null;
  if (e?.plan) return `${e.plan === 'plus' ? 'Plus' : 'Essential'}${e.trial ? ', free month' : early ? `, free until ${shortDay(early)}` : ''}`;
  if (v.access === 'free') return `Free · Essential from ₹${PRICES.essential.monthly} a month`;
  return 'Your plan, invites and codes';
}

/** Today in this device's time zone, YYYY-MM-DD. */
const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The plan's limits on this wallet (planRules.ts limitsFor: its months, the accounts and cards it keeps). */
export function useLimits(accounts: Readonly<Record<string, { asOf: string | null }>>): Limits {
  const { access } = usePlan();
  return useMemo(() => limitsFor(access, accounts, today()), [access, accounts]);
}
