/**
 * Your own bank (from 1.10.0, docs/PLAN_YOUR_BANK.md): the set-ups an
 * account keeps for statements Wall-ette can't read yet.
 *
 *   users/{uid}/bankProfiles/{id}: v, name, bank, signature, columns, dates,
 *   amounts, createdAt, updatedAt (services/bankProfile.ts profileDoc)
 *
 * Only the layout: no rows, amounts or names from a statement. They belong
 * to the account, not a wallet, so a statement imported into a profile you
 * manage reads with them too. firestore.rules keeps them the account's own
 * and checks their shape; scripts/check-bank-profile-rules.mjs checks this
 * store against them. Deleting the account deletes them (Profile's
 * wipeCloudData, and forgetProfiles on the server).
 */
import {
  collection, deleteDoc, doc, getDocs, onSnapshot, setDoc, updateDoc, writeBatch, type Firestore,
} from 'firebase/firestore';
import { asBankProfile, cleanProfileName, profileDoc, type BankProfile } from './bankProfile';

const setupsOf = (db: Firestore, uid: string) => collection(db, 'users', uid, 'bankProfiles');
const stamp = (): string => new Date().toISOString();
const latestFirst = (a: BankProfile, b: BankProfile) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);

/** The account's set-ups, the latest changed first; malformed ones left out. */
export async function listBankProfiles(db: Firestore, uid: string): Promise<BankProfile[]> {
  const snap = await getDocs(setupsOf(db, uid));
  return snap.docs.map(d => asBankProfile(d.id, d.data())).filter((p): p is BankProfile => p !== null).sort(latestFirst);
}

/** The same, kept up to date (Your data's list). */
export function listenBankProfiles(
  db: Firestore,
  uid: string,
  onProfiles: (profiles: BankProfile[]) => void,
  onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    setupsOf(db, uid),
    snap => onProfiles(snap.docs.map(d => asBankProfile(d.id, d.data())).filter((p): p is BankProfile => p !== null).sort(latestFirst)),
    e => onError?.(e),
  );
}

export type BankProfileDraft = Omit<BankProfile, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string };

/**
 * Saves a set-up: a new one without an id, else over the one with that id
 * (Change set-up). Resolves when the server has it; offline, Firestore keeps
 * the write and sends it later.
 */
export function saveBankProfile(db: Firestore, uid: string, draft: BankProfileDraft): { profile: BankProfile; done: Promise<void> } {
  const ref = draft.id ? doc(setupsOf(db, uid), draft.id) : doc(setupsOf(db, uid));
  const at = stamp();
  const { id: _id, ...rest } = draft;
  const data = profileDoc({ ...rest, createdAt: draft.createdAt ?? at, updatedAt: at });
  const profile = asBankProfile(ref.id, data);
  if (!profile) throw new Error('This set-up is missing a column or a name.');
  return { profile, done: setDoc(ref, data) };
}

/** A new name for a set-up. Its bank stays, so its statements keep going to the same accounts. */
export async function renameBankProfile(db: Firestore, uid: string, id: string, name: string): Promise<void> {
  const clean = cleanProfileName(name);
  if (!clean) throw new Error('A set-up needs a name.');
  await updateDoc(doc(setupsOf(db, uid), id), { name: clean, updatedAt: stamp() });
}

/** Forgets a set-up: the bank's next statement asks to be set up again. Entries already imported stay. */
export async function deleteBankProfile(db: Firestore, uid: string, id: string): Promise<void> {
  await deleteDoc(doc(setupsOf(db, uid), id));
}

/** Every set-up the account has (deleting the account). */
export async function deleteBankProfiles(db: Firestore, uid: string): Promise<void> {
  const snap = await getDocs(setupsOf(db, uid));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
}
