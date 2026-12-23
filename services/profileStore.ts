/**
 * Profiles you manage (from 1.9.0, docs/PLAN_1.9.0.md): wallets inside your
 * account for someone who doesn't sign in, and from 1.13.0 for a business or
 * an HUF too (services/profileTypes.ts). Each has the account's wallet layout
 * under it (WalletProvider `profileId`):
 *
 *   users/{uid}/profiles/{pid}: name, createdAt, updatedAt, type and its details
 *   users/{uid}/profiles/{pid}/settings/preferences, /months/{YYYY-MM}
 *   users/{uid}/profiles/{pid}/invoices/{id} (a business's, services/invoices.ts)
 *
 * firestore.rules keeps them the account's own; scripts/check-profile-rules.mjs
 * checks this store against them.
 */
import {
  collection, deleteDoc, deleteField, doc, getDocs, onSnapshot, query, setDoc, updateDoc, writeBatch, type Firestore,
} from 'firebase/firestore';
import { personal } from './thisComputer';
import { asProfile, cutName, detailsToStore, PROFILE_LIMITS, type Profile, type ProfileDetails } from './profileTypes';

export { PROFILE_LIMITS, type Profile } from './profileTypes';

/** Every detail a type may have: a change of type takes the old type's away. */
const DETAIL_FIELDS = ['relation', 'allowance', 'does', 'form', 'gstin', 'invoices', 'karta'] as const;

const profilesOf = (db: Firestore, uid: string) => collection(db, 'users', uid, 'profiles');
const cut = (s: string): string => cutName(s, PROFILE_LIMITS.name);
const stamp = (): string => new Date().toISOString();

/** The account's profiles, oldest first. */
export function listenProfiles(
  db: Firestore,
  uid: string,
  onProfiles: (profiles: Profile[]) => void,
  onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    profilesOf(db, uid),
    snap => onProfiles(
      snap.docs
        .map(d => asProfile(d.id, d.data()))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    ),
    e => onError?.(e),
  );
}

/**
 * Adds a profile with an empty wallet that keeps entries by month, in the
 * account's currency: a family member's (just a name, as before 1.13.0), or
 * one with its type and details. Set-up and Home's list don't open for it:
 * it's set up by the person who manages it. Returns its id.
 */
export async function addProfile(db: Firestore, uid: string, details: string | ProfileDetails, currency: string): Promise<string> {
  const stored = detailsToStore(typeof details === 'string' ? { name: details, type: 'family' } : details);
  const clean = String(stored.name);
  const ref = doc(profilesOf(db, uid));
  const at = stamp();
  const batch = writeBatch(db);
  batch.set(ref, { ...stored, createdAt: at, updatedAt: at });
  batch.set(doc(ref, 'settings', 'preferences'), {
    entriesIn: 'months',
    currency,
    profileName: clean,
    onboarding: { version: 1, done: true, at, listDismissed: true },
  });
  await batch.commit();
  return ref.id;
}

/** A profile's name, type and details, all at once; a new type's details replace the old one's. */
export async function updateProfile(db: Firestore, uid: string, profileId: string, details: ProfileDetails): Promise<void> {
  const stored = detailsToStore(details);
  const gone = Object.fromEntries(DETAIL_FIELDS.filter(f => !(f in stored)).map(f => [f, deleteField()]));
  await updateDoc(doc(profilesOf(db, uid), profileId), { ...stored, ...gone, updatedAt: stamp() });
}

export async function renameProfile(db: Firestore, uid: string, profileId: string, name: string): Promise<void> {
  const clean = cut(name);
  if (!clean) throw new Error('A profile needs a name.');
  await setDoc(doc(profilesOf(db, uid), profileId), { name: clean, updatedAt: stamp() }, { merge: true });
}

/**
 * Deletes a profile and its wallet: its months, its settings, a business's
 * invoices, then the profile. Can't be undone.
 */
export async function deleteProfile(db: Firestore, uid: string, profileId: string): Promise<void> {
  const ref = doc(profilesOf(db, uid), profileId);
  for (const sub of ['months', 'settings', 'invoices']) {
    const snap = await getDocs(query(collection(ref, sub)));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
  }
  await deleteDoc(ref);
}

// ── Which wallet this device shows ───────────────────────────────────────────

const activeKey = (uid: string): string => `activeProfile_${uid}`;

/** The profile this device last showed for the account, or null for its own wallet. */
export function savedActiveProfile(uid: string): string | null {
  try {
    const v = personal().getItem(activeKey(uid));
    return v && /^[A-Za-z0-9]{1,40}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveActiveProfile(uid: string, profileId: string | null): void {
  try {
    if (profileId) personal().setItem(activeKey(uid), profileId);
    else personal().removeItem(activeKey(uid));
  } catch { /* storage unavailable */ }
}
