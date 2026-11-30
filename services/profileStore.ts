/**
 * Profiles you manage (from 1.9.0, docs/PLAN_1.9.0.md): wallets inside your
 * account for family who don't sign in, a child or a parent. Each has the
 * account's wallet layout under it (WalletProvider `profileId`):
 *
 *   users/{uid}/profiles/{pid}: name, createdAt, updatedAt
 *   users/{uid}/profiles/{pid}/settings/preferences, /months/{YYYY-MM}
 *
 * firestore.rules keeps them the account's own; scripts/check-profile-rules.mjs
 * checks this store against them.
 */
import {
  collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, writeBatch, type Firestore,
} from 'firebase/firestore';

export const PROFILE_LIMITS = { profiles: 5, name: 40 } as const;

export interface Profile {
  id: string;
  name: string;
  createdAt: string;
}

const profilesOf = (db: Firestore, uid: string) => collection(db, 'users', uid, 'profiles');
const cut = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, PROFILE_LIMITS.name).trim();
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
        .map(d => ({ id: d.id, name: String(d.get('name') ?? ''), createdAt: String(d.get('createdAt') ?? '') }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    ),
    e => onError?.(e),
  );
}

/**
 * Adds a profile with an empty wallet that keeps entries by month, in the
 * account's currency. Set-up and Home's list don't open for it: it's set up
 * by the person who manages it. Returns its id.
 */
export async function addProfile(db: Firestore, uid: string, name: string, currency: string): Promise<string> {
  const clean = cut(name);
  if (!clean) throw new Error('A profile needs a name.');
  const ref = doc(profilesOf(db, uid));
  const at = stamp();
  const batch = writeBatch(db);
  batch.set(ref, { name: clean, createdAt: at, updatedAt: at });
  batch.set(doc(ref, 'settings', 'preferences'), {
    entriesIn: 'months',
    currency,
    profileName: clean,
    onboarding: { version: 1, done: true, at, listDismissed: true },
  });
  await batch.commit();
  return ref.id;
}

export async function renameProfile(db: Firestore, uid: string, profileId: string, name: string): Promise<void> {
  const clean = cut(name);
  if (!clean) throw new Error('A profile needs a name.');
  await setDoc(doc(profilesOf(db, uid), profileId), { name: clean, updatedAt: stamp() }, { merge: true });
}

/**
 * Deletes a profile and its wallet: its months, its settings, then the
 * profile. Can't be undone.
 */
export async function deleteProfile(db: Firestore, uid: string, profileId: string): Promise<void> {
  const ref = doc(profilesOf(db, uid), profileId);
  for (const sub of ['months', 'settings']) {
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
    const v = localStorage.getItem(activeKey(uid));
    return v && /^[A-Za-z0-9]{1,40}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveActiveProfile(uid: string, profileId: string | null): void {
  try {
    if (profileId) localStorage.setItem(activeKey(uid), profileId);
    else localStorage.removeItem(activeKey(uid));
  } catch { /* storage unavailable */ }
}
