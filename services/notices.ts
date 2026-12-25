/**
 * The notice that paid plans are about to start, new terms to accept, and
 * whether this is a child's account (noticeRules.ts has the rules and says
 * what the owner sets).
 *
 * Reads config/app once at sign-in and follows users/{uid}. What a member was
 * shown and what they accepted is kept there: `plansNotice`, `termsVersion`,
 * `termsAcceptedAt`, and in `termsBefore` the acceptances before.
 *
 * Until new terms are accepted, reading and exporting stay open; adding an
 * entry, importing and choosing a plan ask again (askTerms, AfterTerms.tsx).
 * If the record can't be read, nobody is stopped.
 *
 * App.tsx calls watchNotices() when the signed-in user changes.
 */
import { useSyncExternalStore } from 'react';
import { arrayUnion, doc, getDoc, onSnapshot, serverTimestamp, setDoc, type Unsubscribe } from 'firebase/firestore';
import { auth, db } from './firebase';
import { localDay } from '../utils/dates';
import { log } from '../utils/log';
import {
  configDay, earlyUntil, indiaDay, plansStartedSince, TERMS_VERSION, termsDue, termsInForce, upcomingStart, type MemberRecord,
} from './noticeRules';

export interface Notices {
  /** The day paid plans start, while it's ahead. */
  startsOn: string | null;
  /** …and the last day of the Plus this member then has at ₹0, because they joined before it. */
  earlyUntil: string | null;
  /** New terms wait for this member's answer. */
  mustAgree: boolean;
  /** The terms in question, 'YYYY-MM-DD'. */
  termsVersion: string | null;
  /** They bring paid plans, which hadn't started in the ones accepted before. */
  plansStarted: boolean;
  /** A child's account (under 18), handed over by a parent or guardian. */
  child: boolean;
  /** The sheet that's open. */
  open: 'notice' | 'terms' | null;
}

const NOTHING = { startsOn: null, mustAgree: false, child: false, plansStarted: false, termsVersion: null, earlyUntil: null, open: null } as const satisfies Notices;

let uid: string | null = null;
let config: { plansLive: boolean; plansStartOn: string | null; termsVersion: string | null } | null = null;
let record: MemberRecord | null = null;
/** Someone who signed up during this run has just agreed, and has set-up to go through. */
let signedUp: string | null = null;
let open: Notices['open'] = null;
/** The sheet opens by itself once a run. */
let openedItself = false;
let stop: Unsubscribe | null = null;

let view: Notices = NOTHING;
const subscribers = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { subscribers.add(fn); return () => { subscribers.delete(fn); }; };
export const useNotices = (): Notices => useSyncExternalStore(subscribe, () => view);

/** The day this member joined, from their account; null while it isn't known. */
const joinedOn = (): string | null => {
  const user = auth.currentUser;
  return user && user.uid === uid ? indiaDay(user.metadata.creationTime) : null;
};

/** Works out what to show from what is known now, and tells the screens. */
function settle(): void {
  if (!uid) view = NOTHING;
  else {
    const today = localDay();
    const accepted = record?.termsVersion ?? null;
    const known = config !== null && record !== null && signedUp !== uid;
    const startsOn = config ? upcomingStart({ ...config, today }) : null;
    const mustAgree = known && termsDue({ termsVersion: config!.termsVersion, accepted, today });
    const untold = known && startsOn !== null && record!.plansNotice?.startsOn !== startsOn;
    if (!openedItself && (mustAgree || untold)) {
      openedItself = true;
      open = mustAgree ? 'terms' : 'notice';
    }
    if (open === 'terms' && !mustAgree) open = null;
    view = {
      startsOn,
      mustAgree,
      child: record?.ageConfirmed === 'child',
      plansStarted: mustAgree && plansStartedSince({ ...config!, accepted }),
      termsVersion: mustAgree ? config!.termsVersion : null,
      earlyUntil: earlyUntil({ plansStartOn: startsOn, joinedOn: joinedOn() }),
      open,
    };
  }
  subscribers.forEach(fn => fn());
}

export function watchNotices(next: string | null): void {
  if (next === uid) return;
  stop?.();
  stop = null;
  uid = next;
  config = null;
  record = null;
  open = null;
  openedItself = false;
  settle();
  if (!next) return;
  void readConfig(next);
  stop = onSnapshot(
    doc(db, 'users', next),
    snap => { record = (snap.data() as MemberRecord | undefined) ?? {}; settle(); },
    e => log.debug('Member record unavailable', e),
  );
}

async function readConfig(whose: string): Promise<void> {
  try {
    const app = await getDoc(doc(db, 'config', 'app'));
    if (uid !== whose) return;
    config = { plansLive: app.get('plansLive') === true, plansStartOn: configDay(app.get('plansStartOn')), termsVersion: configDay(app.get('termsVersion')) };
    settle();
  } catch (e) {
    log.debug('App config unavailable', e);
  }
}

const save = (fields: Record<string, unknown>): void => {
  if (uid) void setDoc(doc(db, 'users', uid), fields, { merge: true }).catch(e => log.warn('Saving the answer failed:', e?.code || e?.message));
};

/** The notice again: from the bell, or Account → Membership. */
export function showPlansNotice(): void {
  if (!view.startsOn) return;
  open = 'notice';
  settle();
}

/**
 * Closes whichever sheet is open. The notice counts as given from then on
 * (`shown`: false when it couldn't be drawn); new terms go on waiting.
 */
export function closeNotice(shown = true): void {
  const told = shown && open === 'notice' ? view.startsOn : null;
  open = null;
  if (told && record?.plansNotice?.startsOn !== told) save({ plansNotice: { startsOn: told, shownAt: serverTimestamp() } });
  settle();
}

/** Before adding an entry, importing or choosing a plan: true, and asks, while new terms wait for an answer. */
export function askTerms(): boolean {
  if (!view.mustAgree) return false;
  open = 'terms';
  settle();
  return true;
}

/** They agree (for a child, their parent or guardian does). The acceptance before is kept too. */
export function acceptTerms(): void {
  if (!view.mustAgree) return;
  const before = record?.termsVersion ? { version: record.termsVersion, acceptedAt: record.termsAcceptedAt ?? null } : null;
  save({
    termsAccepted: true,
    termsVersion: view.termsVersion,
    termsAcceptedAt: serverTimestamp(),
    ...(view.child ? { termsAcceptedBy: 'guardian' } : {}),
    ...(before ? { termsBefore: arrayUnion(before) } : {}),
  });
}

/**
 * What a new account agreed to: the terms, when, how they signed up, and
 * what they said about their age. First with the version this app was built
 * with, at once, so a dropped connection loses nothing; then, if the terms
 * on wall-ette.com are newer than this app, with theirs.
 */
export async function recordSignUp(whose: string, o: { ageConfirmed: string; via?: 'google' | 'apple' }): Promise<void> {
  signedUp = whose;
  settle();
  const ref = doc(db, 'users', whose);
  const first = setDoc(ref, {
    termsAccepted: true,
    termsVersion: TERMS_VERSION,
    termsAcceptedAt: serverTimestamp(),
    ...(o.via ? { termsAcceptedVia: o.via } : {}),
    ageConfirmed: o.ageConfirmed,
  }, { merge: true });
  const live = await getDoc(doc(db, 'config', 'app')).then(app => configDay(app.get('termsVersion')), () => null);
  const version = termsInForce({ built: TERMS_VERSION, live, today: localDay() });
  if (version !== TERMS_VERSION) await setDoc(ref, { termsVersion: version }, { merge: true });
  await first;
}
