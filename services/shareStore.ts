/**
 * Shared in Firestore (docs: "Plan Shared, profiles and money terms" §3):
 * letting someone see part of your money. The server makes, changes, opens
 * and ends each share (functions/src/index.ts: shareCreate, shareChange,
 * shareAccept, shareStop; services/shareInvites.ts calls them), so the
 * three-person limit and the owner's record can't be skipped. Here:
 *
 *   shares/{shareId}: the share, read by its owner and its viewer
 *   shares/{shareId}/data/{doc}: the copy the owner's device writes
 *     (services/sharedCopy.ts): balances, m_YYYY-MM, e_YYYY-MM_N
 *   shares/{shareId}/questions/{id}: the viewer's questions, the owner's answers
 *   users/{uid}/shareKeys/accounts: each share's accounts by key (owner only)
 *   users/{uid}/shareLog/{id}: the owner's record (read only)
 *
 * firestore.rules (SHARED) hold the app to this; scripts/check-shared-rules.mjs
 * checks this store against them on the emulator.
 */
import {
  addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, setDoc, updateDoc, where,
  type Firestore, type Unsubscribe,
} from 'firebase/firestore';

import { LIMITS, type CopyDoc, type Share, type ShareLogEntry, type ShareQuestion } from './shareTypes';

export * from './shareTypes';

type Snap = { id: string; data: () => Record<string, unknown> };

/** A share as Firestore has it, its end as a Date. */
export function asShare(id: string, data: Record<string, unknown>): Share {
  const { until, ...rest } = data as Record<string, unknown> & { until?: { toDate?: () => Date } };
  const end = until && typeof until.toDate === 'function' ? until.toDate() : undefined;
  return { ...(rest as Omit<Share, 'id' | 'until'>), id, ...(end ? { until: end } : {}) };
}

const sortShares = (list: Share[]): Share[] => list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

/** The shares this account made, oldest first. */
export function listenSharesIOwn(db: Firestore, uid: string, next: (shares: Share[]) => void, fail?: (e: Error) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'shares'), where('ownerUid', '==', uid)),
    snap => next(sortShares(snap.docs.map((d: Snap) => asShare(d.id, d.data())))), e => fail?.(e));
}

/** The shares other people made for this account, oldest first. */
export function listenSharesISee(db: Firestore, uid: string, next: (shares: Share[]) => void, fail?: (e: Error) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'shares'), where('viewerUid', '==', uid)),
    snap => next(sortShares(snap.docs.map((d: Snap) => asShare(d.id, d.data())))), e => fail?.(e));
}

/** A share's copy, every document of it, by id. */
export function listenCopy(db: Firestore, shareId: string, next: (docs: Map<string, CopyDoc>) => void, fail?: (e: Error) => void): Unsubscribe {
  return onSnapshot(collection(db, 'shares', shareId, 'data'),
    snap => next(new Map(snap.docs.map((d: Snap) => [d.id, d.data() as unknown as CopyDoc]))), e => fail?.(e));
}

/** What the server has of a share's copy now (the owner's device, before writing). */
export async function copyDocs(db: Firestore, shareId: string): Promise<Map<string, CopyDoc>> {
  const snap = await getDocs(collection(db, 'shares', shareId, 'data'));
  return new Map(snap.docs.map((d: Snap) => [d.id, d.data() as unknown as CopyDoc]));
}

export const writeCopyDoc = (db: Firestore, shareId: string, docId: string, data: CopyDoc): Promise<void> =>
  setDoc(doc(db, 'shares', shareId, 'data', docId), data);

export const deleteCopyDoc = (db: Firestore, shareId: string, docId: string): Promise<void> =>
  deleteDoc(doc(db, 'shares', shareId, 'data', docId));

/** A share's questions, newest first. */
export function listenQuestions(db: Firestore, shareId: string, next: (qs: ShareQuestion[]) => void, fail?: (e: Error) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'shares', shareId, 'questions'), orderBy('askedAt', 'desc')),
    snap => next(snap.docs.map((d: Snap) => ({ ...(d.data() as unknown as Omit<ShareQuestion, 'id'>), id: d.id }))), e => fail?.(e));
}

/** The viewer asks about an entry. */
export async function askQuestion(db: Firestore, shareId: string, q: Omit<ShareQuestion, 'id' | 'answer' | 'answeredAt'>): Promise<string> {
  const ref = await addDoc(collection(db, 'shares', shareId, 'questions'), {
    entryId: q.entryId,
    month: q.month,
    entry: { d: q.entry.d, p: q.entry.p.slice(0, LIMITS.payee), a: q.entry.a },
    text: q.text.trim().slice(0, LIMITS.question),
    askedAt: q.askedAt,
  });
  return ref.id;
}

/** The owner answers. */
export const answerQuestion = (db: Firestore, shareId: string, questionId: string, answer: string, at: string): Promise<void> =>
  updateDoc(doc(db, 'shares', shareId, 'questions', questionId), { answer: answer.trim().slice(0, LIMITS.answer), answeredAt: at });

export const deleteQuestion = (db: Firestore, shareId: string, questionId: string): Promise<void> =>
  deleteDoc(doc(db, 'shares', shareId, 'questions', questionId));

/**
 * Each share's accounts by key ({shareId: keys}), for shares of some accounts
 * only (allAccounts false). Written by the server with the share; a share of
 * some accounts with none here shows nothing until they arrive.
 */
export function listenShareAccounts(db: Firestore, uid: string, next: (byShare: Record<string, string[]>) => void, fail?: (e: Error) => void): Unsubscribe {
  return onSnapshot(doc(db, 'users', uid, 'shareKeys', 'accounts'), snap => {
    const raw = (snap.exists() ? snap.data() : {}) as Record<string, unknown>;
    const out: Record<string, string[]> = {};
    for (const [id, keys] of Object.entries(raw)) if (Array.isArray(keys)) out[id] = keys.filter((k): k is string => typeof k === 'string');
    next(out);
  }, e => fail?.(e));
}

/** The owner's record, newest first. */
export function listenShareLog(db: Firestore, uid: string, next: (log: ShareLogEntry[]) => void, fail?: (e: Error) => void): Unsubscribe {
  return onSnapshot(query(collection(db, 'users', uid, 'shareLog'), orderBy('at', 'desc'), limit(100)),
    snap => next(snap.docs.map((d: Snap) => ({ ...(d.data() as unknown as Omit<ShareLogEntry, 'id'>), id: d.id }))), e => fail?.(e));
}
