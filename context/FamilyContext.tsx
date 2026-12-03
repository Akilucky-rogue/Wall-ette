import React, { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db } from '../services/firebase';
import { listenFamily, listenMembers, type Family, type FamilyMember } from '../services/familyStore';
import { log } from '../utils/log';
import { useAuth } from './AuthContext';

/**
 * This account's family (from 1.9.0, docs/PLAN_1.9.0.md): the family, its
 * members and yours among them, listened to once for the family page, Home's
 * switch and the device's share writer (components/app/FamilyShareHost.tsx).
 */
interface FamilyState {
  family: Family | null;
  members: FamilyMember[];
  /** Your own member, once the members have arrived. */
  me: FamilyMember | null;
  /** The family question has its first answer (yes or no). */
  loaded: boolean;
  /** The server has the family: its members and months can be listened to. */
  ready: boolean;
  isOwner: boolean;
  /** The listener couldn't reach the family (offline is not an error). */
  error: string | null;
}

const EMPTY: FamilyState = { family: null, members: [], me: null, loaded: false, ready: false, isOwner: false, error: null };
const FamilyContext = createContext<FamilyState>(EMPTY);

export const FamilyProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [family, setFamily] = useState<Family | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The family the server has confirmed (once confirmed, a later change made
  // here, such as a rename, doesn't stop its listeners).
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    setFamily(null);
    setLoaded(false);
    setError(null);
    setSavedId(null);
    if (!uid) return;
    return listenFamily(db, uid, (f, saved) => {
      setFamily(f);
      setLoaded(true);
      setError(null);
      if (f && saved) setSavedId(f.id);
    }, e => {
      log.warn('Family listener:', (e as { code?: string }).code || e.message);
      setError(e.message);
      setLoaded(true);
    });
  }, [uid]);

  const familyId = family?.id ?? null;
  const ready = !!familyId && savedId === familyId;
  useEffect(() => {
    setMembers([]);
    if (!familyId || !ready) return;
    // Taken out of the family: the family listener says so; this one is refused meanwhile.
    return listenMembers(db, familyId, setMembers, e => log.warn('Family members listener:', (e as { code?: string }).code || e.message));
  }, [familyId, ready]);

  const value = useMemo<FamilyState>(() => {
    const me = uid ? members.find(m => m.uid === uid) ?? null : null;
    return { family, members, me, loaded, ready, isOwner: !!family && family.ownerUid === uid, error };
  }, [family, members, loaded, ready, uid, error]);

  return <FamilyContext.Provider value={value}>{children}</FamilyContext.Provider>;
};

export const useFamily = (): FamilyState => useContext(FamilyContext);
