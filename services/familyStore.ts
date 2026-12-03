/**
 * Family mode in Firestore (from 1.9.0, docs/PLAN_1.9.0.md). The app starts
 * a family, its owner renames it, and each member changes only its own
 * member and writes only its own months; firestore.rules (FAMILY) holds the
 * app to that, and scripts/check-family-rules.mjs checks this store against
 * them. Joining, leaving and removing go through the server
 * (services/familyInvites.ts).
 *
 *   families/{familyId}: name, createdBy, ownerUid, memberUids, createdAt, updatedAt,
 *     budgets (from 1.10.0: category → paise, the owner's, services/familyBudgets.ts)
 *   families/{familyId}/members/{uid}: name, role, share, shareFrom, joinedAt, updatedAt
 *   families/{familyId}/months/{uid}_{YYYY-MM}: what that member shares of that month
 */
import {
  collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, updateDoc, where, writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { asFamilyBudgets } from './familyBudgets';
import type { MemberStatements } from './ledger/snapshots';

/** As the rules and the server have them (functions/src/family.ts). */
export const LIMITS = { members: 10, memberName: 40, familyName: 60, categories: 60, entries: 3000, monthsBack: 12 } as const;

export type Share = 'none' | 'totals' | 'entries';

export interface Family {
  id: string;
  name: string;
  createdBy: string;
  ownerUid: string;
  memberUids: string[];
  /** Household budgets (from 1.10.0): category → paise, set by the owner. */
  budgets: Record<string, number>;
  createdAt?: string;
  updatedAt?: string;
}

export interface FamilyMember {
  /** The account's uid, or a profile's key: {uid}~{pid}. */
  uid: string;
  name: string;
  role: 'owner' | 'member' | 'profile';
  /** A profile's account. */
  managedBy?: string;
  share: Share;
  /** The first month shared, YYYY-MM. */
  shareFrom: string;
  /** From 1.15.0: their net worth is in the household's (Vault › Family), off by default. */
  worth?: boolean;
  joinedAt: string;
  updatedAt?: string;
}

/** One entry as a member who shares every entry shares it. Amount in paise. */
export interface FamilyEntry {
  /** Day, YYYY-MM-DD. */
  d: string;
  /** Payee. */
  p: string;
  /** Category. */
  c: string;
  /** Amount, paise. */
  a: number;
  /** Spent, in, sent to family, or moved within the household. */
  k: 's' | 'i' | 'f' | 'h';
}

/** What a member shares of one month. Amounts in paise. */
export interface FamilyMonth {
  member: string;
  month: string;
  level: 'totals' | 'entries';
  spent: number;
  in: number;
  /** Sent to family outside the household. */
  family: number;
  /** Moved to other members of the household. */
  household: number;
  byCategory: Record<string, number>;
  entries?: FamilyEntry[];
  /**
   * From 1.15.0: the month's cash flow and spending by budget line from the
   * member's ledger, what moved between them and the household, and (with
   * their family net worth switch on) their net worth (services/ledger/
   * snapshots.ts), for Vault › Family.
   */
  st?: MemberStatements;
  updatedAt: string;
}

export const monthDocId = (uid: string, month: string): string => `${uid}_${month}`;
const familyDoc = (db: Firestore, familyId: string) => doc(db, 'families', familyId);
const stamp = (): string => new Date().toISOString();

const cut = (s: string, max: number): string => s.replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** Starts a family with this account as its one member and owner. Returns its id. */
export async function startFamily(
  db: Firestore,
  uid: string,
  o: { name: string; memberName: string; share: Share; shareFrom: string },
): Promise<string> {
  const name = cut(o.name, LIMITS.familyName);
  const memberName = cut(o.memberName, LIMITS.memberName);
  if (!name || !memberName) throw new Error('A family and your name in it both need a name.');
  const ref = doc(collection(db, 'families'));
  const at = stamp();
  const batch = writeBatch(db);
  batch.set(ref, { name, createdBy: uid, ownerUid: uid, memberUids: [uid], createdAt: at, updatedAt: at });
  batch.set(doc(ref, 'members', uid), { name: memberName, role: 'owner', share: o.share, shareFrom: o.shareFrom, joinedAt: at, updatedAt: at });
  await batch.commit();
  return ref.id;
}

/**
 * The owner sets the household's budgets, all at once (services/
 * familyBudgets.ts): categories on the list, whole paise, twenty at most.
 */
export async function setFamilyBudgets(db: Firestore, familyId: string, budgets: Record<string, number>): Promise<void> {
  await updateDoc(familyDoc(db, familyId), { budgets: asFamilyBudgets(budgets), updatedAt: stamp() });
}

/** The owner renames the family. */
export async function renameFamily(db: Firestore, familyId: string, name: string): Promise<void> {
  const clean = cut(name, LIMITS.familyName);
  if (!clean) throw new Error('A family needs a name.');
  await updateDoc(familyDoc(db, familyId), { name: clean, updatedAt: stamp() });
}

/** A profile's key in the family. */
export const profileKey = (uid: string, profileId: string): string => `${uid}~${profileId}`;

/**
 * Adds a profile this account manages to the family, with what it shares
 * and from when (services/profileStore.ts). Taking it out goes through the
 * server (services/familyInvites.ts removeFromFamily), its months with it.
 */
export async function addProfileToFamily(
  db: Firestore,
  familyId: string,
  uid: string,
  profile: { id: string; name: string },
  share: Share,
  shareFrom: string,
): Promise<void> {
  const at = stamp();
  await setDoc(doc(familyDoc(db, familyId), 'members', profileKey(uid, profile.id)), {
    name: cut(profile.name, LIMITS.memberName), role: 'profile', managedBy: uid, share, shareFrom, joinedAt: at, updatedAt: at,
  });
}

/** Your own member: your name in the family, what you share and from which month. */
export const updateMe = (
  db: Firestore,
  familyId: string,
  uid: string,
  changes: Partial<Pick<FamilyMember, 'name' | 'share' | 'shareFrom' | 'worth'>>,
): Promise<void> => updateMember(db, familyId, uid, changes);

/** Your member, or a profile's you manage (its key). */
export async function updateMember(
  db: Firestore,
  familyId: string,
  memberId: string,
  changes: Partial<Pick<FamilyMember, 'name' | 'share' | 'shareFrom' | 'worth'>>,
): Promise<void> {
  const next: Record<string, string | boolean> = { updatedAt: stamp() };
  if (changes.name !== undefined) {
    const name = cut(changes.name, LIMITS.memberName);
    if (!name) throw new Error('Add your name.');
    next.name = name;
  }
  if (changes.share !== undefined) next.share = changes.share;
  if (changes.shareFrom !== undefined) next.shareFrom = changes.shareFrom;
  if (changes.worth !== undefined) next.worth = changes.worth;
  await updateDoc(doc(familyDoc(db, familyId), 'members', memberId), next);
}

/** Writes one of your months (services/familyShare.ts makes it). */
export async function writeMonth(db: Firestore, familyId: string, uid: string, month: FamilyMonth): Promise<void> {
  await setDoc(doc(familyDoc(db, familyId), 'months', monthDocId(uid, month.month)), month);
}

export async function deleteMonth(db: Firestore, familyId: string, uid: string, month: string): Promise<void> {
  await deleteDoc(doc(familyDoc(db, familyId), 'months', monthDocId(uid, month)));
}

/** The months you have shared with the family, as written, oldest first. */
export async function myMonthDocs(db: Firestore, familyId: string, uid: string): Promise<FamilyMonth[]> {
  const snap = await getDocs(query(collection(familyDoc(db, familyId), 'months'), where('member', '==', uid)));
  return snap.docs.map(d => d.data() as FamilyMonth).filter(m => typeof m.month === 'string').sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Takes out at once what a member no longer shares: every month for Nothing,
 * the months before their first month, and the entries when it's totals now.
 * Works from any device and whichever wallet is open, so sharing less never
 * waits; sharing more waits for the member's own wallet to be open, which
 * writes the months (components/app/FamilyShareHost.tsx).
 */
export async function trimShared(db: Firestore, familyId: string, member: string, share: Share, shareFrom: string): Promise<void> {
  for (const m of await myMonthDocs(db, familyId, member)) {
    if (share === 'none' || m.month < shareFrom) {
      await deleteMonth(db, familyId, member, m.month);
    } else if (share === 'totals' && m.level === 'entries') {
      const totals: FamilyMonth = { ...m, level: 'totals', updatedAt: stamp() };
      delete totals.entries;
      await writeMonth(db, familyId, member, totals);
    }
  }
}

/** The months you have shared with the family, YYYY-MM, oldest first. */
export async function myMonths(db: Firestore, familyId: string, uid: string): Promise<string[]> {
  return (await myMonthDocs(db, familyId, uid)).map(m => m.month);
}

const asFamily = (id: string, d: Record<string, unknown>): Family => ({
  id,
  name: String(d.name ?? ''),
  createdBy: String(d.createdBy ?? ''),
  ownerUid: String(d.ownerUid ?? ''),
  memberUids: Array.isArray(d.memberUids) ? d.memberUids.filter((u): u is string => typeof u === 'string') : [],
  budgets: asFamilyBudgets(d.budgets),
  createdAt: typeof d.createdAt === 'string' ? d.createdAt : undefined,
  updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
});

/**
 * This account's family, or null. An account has one; if it somehow has
 * more, the oldest is the one shown. `saved`: the server has it. A family
 * just started on this device shows at once, before the server has it, and
 * the server refuses to list its members or months until then.
 */
export function listenFamily(
  db: Firestore,
  uid: string,
  onFamily: (family: Family | null, saved: boolean) => void,
  onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, 'families'), where('memberUids', 'array-contains', uid)),
    // Metadata changes too, to hear when a family started here reaches the server.
    { includeMetadataChanges: true },
    snap => {
      const all = snap.docs
        .map(d => ({ family: asFamily(d.id, d.data()), saved: !d.metadata.hasPendingWrites }))
        .sort((a, b) => (a.family.createdAt ?? '').localeCompare(b.family.createdAt ?? '') || a.family.id.localeCompare(b.family.id));
      onFamily(all[0]?.family ?? null, all[0]?.saved ?? true);
    },
    e => onError?.(e),
  );
}

/** The family's members, by how long they've been in it. */
export function listenMembers(
  db: Firestore,
  familyId: string,
  onMembers: (members: FamilyMember[]) => void,
  onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    collection(familyDoc(db, familyId), 'members'),
    snap => onMembers(
      snap.docs
        .map(d => ({ uid: d.id, ...(d.data() as Omit<FamilyMember, 'uid'>) }))
        .sort((a, b) => (a.joinedAt ?? '').localeCompare(b.joinedAt ?? '') || a.uid.localeCompare(b.uid)),
    ),
    e => onError?.(e),
  );
}

/** What the members share of one month (YYYY-MM). */
/** Every member's months from `from` (YYYY-MM) on, for Vault › Family's statements and their trend. */
export function listenMonthsFrom(
  db: Firestore,
  familyId: string,
  from: string,
  onMonths: (months: FamilyMonth[]) => void,
  onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(familyDoc(db, familyId), 'months'), where('month', '>=', from)),
    snap => onMonths(snap.docs.map(d => d.data() as FamilyMonth)),
    e => onError?.(e),
  );
}

export function listenMonth(
  db: Firestore,
  familyId: string,
  month: string,
  onMonths: (months: FamilyMonth[]) => void,
  onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(familyDoc(db, familyId), 'months'), where('month', '==', month)),
    snap => onMonths(snap.docs.map(d => d.data() as FamilyMonth)),
    e => onError?.(e),
  );
}
