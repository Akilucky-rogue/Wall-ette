/**
 * Payments from your apps while Wall-ette is closed (Android, from 1.10.0).
 *
 * When a payment notification is kept and the app isn't in front,
 * CaptureRunner.java loads capture.html in a hidden WebView on the app's own
 * origin, so this page has the signed-in session and the phone's storage the
 * app uses. It does what the open app does (components/PaymentIntake.tsx;
 * keep the two in step): reads the payments the phone kept, adds the sure
 * ones, keeps the rest for "Add this?", and hands back what happened for the
 * phone's notifications. Their buttons come back here: Undo, Add and Not a
 * payment. Without the native bridge (the web app's copy of this page) it
 * does nothing.
 *
 * Firestore here keeps nothing on the phone (memory cache), so it never
 * competes with the app's own copy. A write that isn't confirmed in time
 * counts as failed and the phone tries again later; entry ids come from the
 * notification, so a write that did land is never added twice.
 */
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import {
  collection, doc, documentId, getDoc, getDocs, initializeFirestore, memoryLocalCache, query, where,
} from 'firebase/firestore';
import type { Transaction } from '../types';
import { firebaseConfig } from '../services/firebaseConfig';
import { planIntake } from '../services/captured';
import { askFirst, getInbox, loadInbox, loadSeen, removeToCheck, saveSeen, setToCheck } from '../services/paymentInbox';
import { checkedVerdicts, trustedApp, undoneVerdicts } from '../services/addedApps';
import { MONTH_DOC_ID, monthOf, planChanges, readMonths, type MonthDoc } from '../services/months';
import { commitChanges } from '../services/monthStore';
import { accountByDigits, asAccountAnchors } from '../services/accounts';
import { accessOf, canAdd, type Entitlement } from '../services/planRules';
import { addedNote, checkNote } from '../services/captureText';
import type { Notice } from '../services/paymentAlerts';

/** What CaptureRunner.java offers the page. */
interface Bridge {
  /** The job, as JSON: what to do. */
  job(): string;
  /** The payments the phone kept, as JSON (for a `notices` job). */
  notices(): string;
  /** What happened, as JSON (Result). */
  done(result: string): void;
}

export type Job =
  | { kind: 'notices' }
  | { kind: 'undo' | 'add' | 'skip'; ids: string[]; dates: string[] };

export interface Result {
  /**
   * `ok`: done; `retry`: offline or not confirmed in time, try again later;
   * `signed-out`: nobody to add for; `paused`: no plan (with paid plans on),
   * so the payments wait on the phone, as in the app.
   */
  status: 'ok' | 'retry' | 'signed-out' | 'paused';
  /** The notices read: the phone forgets them. */
  read?: string[];
  /** The notification for what was added, with the ids and days Undo needs. */
  added?: { title: string; text: string; ids: string[]; dates: string[] } | null;
  /** One notification each to check. */
  check?: { id: string; date: string; title: string; text: string }[];
  error?: string;
}

const WRITE_TIMEOUT_MS = 25_000;
const DAY_MS = 24 * 60 * 60 * 1000;

async function main(b: Bridge): Promise<void> {
  let result: Result;
  try {
    result = await run(JSON.parse(b.job()) as Job, () => JSON.parse(b.notices()) as Notice[]);
  } catch (e) {
    result = { status: 'retry', error: e instanceof Error ? e.message : String(e) };
  }
  b.done(JSON.stringify(result));
}

const app = initializeApp(firebaseConfig);
// The app's own sign-in, from this device's storage (as services/firebase.ts on Android).
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
const db = initializeFirestore(app, { localCache: memoryLocalCache() });

async function run(job: Job, notices: () => Notice[]): Promise<Result> {
  await auth.authStateReady();
  const uid = auth.currentUser?.uid;
  if (!uid) return { status: 'signed-out' };
  loadInbox(uid);
  switch (job.kind) {
    case 'notices': return intake(uid, notices());
    case 'undo': return undo(uid, job.ids, job.dates);
    case 'add': return addChecked(uid, job.ids);
    case 'skip':
      checkedVerdicts(getInbox().toCheck, job.ids, false);
      removeToCheck(job.ids);
      return { status: 'ok' };
  }
}

/** The phone's notices, as PaymentIntake reads them: added, to check, or in the wallet already. */
async function intake(uid: string, notices: Notice[]): Promise<Result> {
  if (notices.length === 0) return { status: 'ok', read: [] };
  if (!(await mayAdd(uid))) return { status: 'paused' };
  // Around each notice: a bank alert's own day can be some days before it arrived.
  const days = notices.flatMap(n => [localDay(n.posted - 7 * DAY_MS), localDay(n.posted + DAY_MS)]);
  const [{ entries, layout }, accounts] = await Promise.all([readMonthsOf(uid, days), readAccounts(uid)]);
  const waiting = getInbox().toCheck;
  const seen = loadSeen(uid);
  const plan = planIntake(notices, entries, waiting, seen, {
    askFirst: askFirst(),
    accountFor: digits => accountByDigits(accounts, digits),
    trusted: trustedApp,
  });
  if (plan.add.length > 0) await commit(uid, planChanges(layout, plan.add));
  if (plan.check.length > 0) setToCheck([...plan.check, ...waiting]);
  saveSeen(uid, [...seen, ...plan.seen]);
  return {
    status: 'ok',
    read: plan.read,
    added: plan.add.length > 0
      ? { ...addedNote(plan.add), ids: plan.add.map(t => t.id), dates: plan.add.map(t => t.date) }
      : null,
    check: plan.check.map(w => ({ id: w.entry.id, date: w.entry.date, ...checkNote(w) })),
  };
}

/** Undo on an "Added" notification: takes those entries out again. */
async function undo(uid: string, ids: string[], dates: string[]): Promise<Result> {
  const { layout } = await readMonthsOf(uid, dates);
  await commit(uid, planChanges(layout, [], ids.map((id, i) => ({ id, date: dates[i] ?? dates[0] }))));
  undoneVerdicts(loadSeen(uid), ids);
  return { status: 'ok' };
}

/** Add on an "Add this?" notification: into the wallet, off the list. */
async function addChecked(uid: string, ids: string[]): Promise<Result> {
  const list = getInbox().toCheck.filter(w => ids.includes(w.entry.id));
  // Answered in the app meanwhile: nothing left to do.
  if (list.length === 0) return { status: 'ok' };
  if (!(await mayAdd(uid))) return { status: 'paused' };
  const { entries, layout } = await readMonthsOf(uid, list.map(w => w.entry.date));
  const have = new Set(entries.map(t => t.id));
  const fresh: Transaction[] = list.map(w => w.entry).filter(t => !have.has(t.id));
  if (fresh.length > 0) await commit(uid, planChanges(layout, fresh));
  checkedVerdicts(list, ids, true);
  removeToCheck(ids);
  return { status: 'ok' };
}

/** As usePlan: everything is open until paid plans are on; then a plan is needed to add. */
async function mayAdd(uid: string): Promise<boolean> {
  const [config, tester, entitlement] = await Promise.all([
    getDoc(doc(db, 'config', 'app')).catch(() => null),
    getDoc(doc(db, 'planTesters', uid)).catch(() => null),
    getDoc(doc(db, 'entitlements', uid)).catch(() => null),
  ]);
  const live = config?.get('plansLive') === true || tester?.exists() === true;
  if (!live) return true;
  const ent = entitlement?.exists() ? (entitlement.data() as Entitlement) : null;
  return canAdd(accessOf({ live, entitlement: ent, now: Date.now() }));
}

/** The month documents covering `days` (YYYY-MM-DD), with every part of each month. */
async function readMonthsOf(uid: string, days: readonly string[]): Promise<ReturnType<typeof readMonths>> {
  const months = [...new Set(days.map(monthOf))].sort();
  const snap = await getDocs(query(
    collection(db, `users/${uid}/months`),
    where(documentId(), '>=', months[0]),
    where(documentId(), '<=', `${months[months.length - 1]}-`),
  ));
  const docs: MonthDoc[] = snap.docs
    .filter(d => MONTH_DOC_ID.test(d.id))
    .map(d => ({ id: d.id, entries: d.get('entries') as Record<string, unknown> | undefined }));
  return readMonths(docs);
}

/** The wallet's accounts, to tell which one an alert's last digits name. */
async function readAccounts(uid: string): Promise<ReturnType<typeof asAccountAnchors>> {
  const prefs = await getDoc(doc(db, `users/${uid}/settings/preferences`));
  return asAccountAnchors(prefs.get('accounts'));
}

/** Writes the changes, or throws when the server hasn't confirmed them in time. */
async function commit(uid: string, changes: Parameters<typeof commitChanges>[2]): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Not confirmed in time')), WRITE_TIMEOUT_MS);
  });
  try {
    await Promise.race([Promise.all(commitChanges(db, uid, changes)), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The phone's own day for a time (entries keep local days). */
function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Last, once every constant above exists: main runs at once, and a constant
// it reaches before its line has run throws (auth, db, …).
const bridge = (window as unknown as { WalletteCapture?: Bridge }).WalletteCapture;
if (bridge) void main(bridge);
