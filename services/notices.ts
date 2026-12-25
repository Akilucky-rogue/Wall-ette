/**
 * The notice that paid plans are about to start, new terms to accept,
 * whether this is a child's account, and messages from Wall·ette
 * (noticeRules.ts has the rules and says what the owner sets).
 *
 * Reads config/app once at sign-in and follows users/{uid}. What a member was
 * shown and what they accepted is kept there: `plansNotice`, `termsVersion`,
 * `termsAcceptedAt`, and in `termsBefore` the acceptances before.
 *
 * Until new terms are accepted, reading and exporting stay open; adding an
 * entry, importing and choosing a plan ask again (askTerms, AfterTerms.tsx).
 * If the record can't be read, nobody is stopped.
 *
 * App.tsx calls watchNotices() when the signed-in user changes, and
 * watchMessage() once, at the start: config/message is followed before
 * signing in too, because it also says when Wall·ette is closed for now.
 */
import { useSyncExternalStore } from 'react';
import { arrayUnion, doc, getDoc, onSnapshot, serverTimestamp, setDoc, type Unsubscribe } from 'firebase/firestore';
import { auth, db } from './firebase';
import { localDay } from '../utils/dates';
import { log } from '../utils/log';
import {
  closedFor, configDay, earlyUntil, indiaDay, messageOf, messagesFor, plansStartedSince, TERMS_VERSION, termsDue, termsInForce, upcomingStart,
  type Closed, type MemberRecord, type Message,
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
  /** Messages from Wall·ette for this member, seen or not, until they're taken back. */
  messages: readonly Message[];
  /** The one that's open. */
  message: Message | null;
  /** The sheet that's open. */
  open: 'message' | 'notice' | 'terms' | null;
}

const NOTHING: Notices = { startsOn: null, mustAgree: false, child: false, plansStarted: false, termsVersion: null, earlyUntil: null, messages: [], message: null, open: null };

let uid: string | null = null;
let config: { plansLive: boolean; plansStartOn: string | null; termsVersion: string | null } | null = null;
let record: MemberRecord | null = null;
/** Someone who signed up during this run has just agreed, and has set-up to go through. */
let signedUp: string | null = null;
let open: Notices['open'] = null;
/** The sheet opens by itself once a run. A message always does. */
let openedItself = false;
let stop: Unsubscribe | null = null;
/** The message for everyone, as config/message has it. */
let forEveryone: Message | null = null;
/** The message that's open, and the ones closed in this run: their record may still be on its way. */
let reading: string | null = null;
const read = new Set<string>();
let closed: Closed | null = null;

let view: Notices = NOTHING;
const subscribers = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { subscribers.add(fn); return () => { subscribers.delete(fn); }; };
export const useNotices = (): Notices => useSyncExternalStore(subscribe, () => view);
/** Wall·ette is closed for now, or null. The app shows only that then (components/app/ClosedForNow.tsx). */
export const useClosed = (): Closed | null => useSyncExternalStore(subscribe, () => closed);

/** When this member joined, from their account; null while it isn't known. */
const joinedAt = (): string | null => {
  const user = auth.currentUser;
  return user && user.uid === uid ? user.metadata.creationTime ?? null : null;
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
    const messages = record ? messagesFor({ own: messageOf(record.message), everyone: forEveryone, joinedAt: joinedAt() }) : [];
    // First, and in the middle of a run too: something has happened. The other notices wait for the next start.
    const unread = messages.find(m => !read.has(m.id) && !(m.id in (record!.messageSeen ?? {})));
    if (unread && open !== 'message') {
      openedItself = true;
      open = 'message';
      reading = unread.id;
    }
    const message = open === 'message' ? messages.find(m => m.id === reading) ?? null : null;
    if (open === 'message' && !message) open = null;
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
      earlyUntil: earlyUntil({ plansStartOn: startsOn, joinedOn: indiaDay(joinedAt()) }),
      messages,
      message,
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
  read.clear();
  settle();
  if (!next) return;
  void readConfig(next);
  stop = onSnapshot(
    doc(db, 'users', next),
    snap => { record = (snap.data() as MemberRecord | undefined) ?? {}; settle(); },
    e => log.debug('Member record unavailable', e),
  );
}

/**
 * Follows config/message from the app's start, signed in or not. Only the
 * server's own word closes the app, never the copy this phone kept.
 * `startAgain`: Wall·ette is open again, and the app has to start afresh,
 * because everything it was listening to was turned away meanwhile.
 */
export function watchMessage(startAgain: () => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'config', 'message'),
    // Told again when a kept copy turns out to be what the server has.
    { includeMetadataChanges: true },
    snap => {
      const data = snap.data();
      if (!snap.metadata.fromCache) {
        const now = closedFor(data);
        // The closed page stays until the app has started afresh.
        if (closed && !now) startAgain(); else closed = now;
      }
      forEveryone = messageOf(data);
      settle();
    },
    e => log.debug('No message from Wall·ette to read', e),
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

/** A message again, from the bell. */
export function showMessage(id: string): void {
  open = 'message';
  reading = id;
  settle();
}

/**
 * Closes whichever sheet is open. The notice, or the message, counts as given
 * from then on (`shown`: false when it couldn't be drawn); new terms go on
 * waiting.
 */
export function closeNotice(shown = true): void {
  const told = shown && open === 'notice' ? view.startsOn : null;
  const message = open === 'message' ? view.message : null;
  open = null;
  if (told && record?.plansNotice?.startsOn !== told) save({ plansNotice: { startsOn: told, shownAt: serverTimestamp() } });
  if (message) {
    read.add(message.id);
    if (shown && !(message.id in (record?.messageSeen ?? {}))) save({ messageSeen: { [message.id]: serverTimestamp() } });
  }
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
