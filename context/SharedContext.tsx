import React, { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db } from '../services/firebase';
import {
  listenQuestions, listenShareAccounts, listenSharesIOwn, listenSharesISee, type Share, type ShareQuestion,
} from '../services/shareStore';
import { log } from '../utils/log';
import { useAuth } from './AuthContext';

/**
 * Shared (docs: "Plan Shared, profiles and money terms" §3): the shares this
 * account made and the ones opened for it, listened to once for Home's
 * Shared mode, the bell, Vault and the device's copy writer
 * (components/app/SharedHost.tsx).
 */
interface SharedState {
  /** The shares this account made, oldest first. */
  owned: Share[];
  /** The shares other people made for this account, oldest first. */
  seen: Share[];
  /** Both lists have their first answer. */
  loaded: boolean;
  /** Each share's accounts by key, for shares of some accounts (the owner's device). */
  keys: Readonly<Record<string, string[]>>;
  keysLoaded: boolean;
  /** Each share's questions, newest first: on yours, the ones asked of you; on others', yours. */
  questions: Readonly<Record<string, ShareQuestion[]>>;
  /** The share open in the viewer (Home → Shared → one of them). */
  viewing: string | null;
  setViewing: (shareId: string | null) => void;
  /** The listener couldn't reach the shares (offline is not an error). */
  error: string | null;
}

const NONE: ShareQuestion[] = [];
const EMPTY: SharedState = {
  owned: [], seen: [], loaded: false, keys: {}, keysLoaded: false, questions: {}, viewing: null, setViewing: () => {}, error: null,
};
const SharedContext = createContext<SharedState>(EMPTY);

/** Whether the person it's for may still see a share (the rules say the same). */
export const isLive = (s: Pick<Share, 'until'>, now = Date.now()): boolean => !s.until || s.until.getTime() > now;

export const SharedProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [owned, setOwned] = useState<Share[] | null>(null);
  const [seen, setSeen] = useState<Share[] | null>(null);
  const [keys, setKeys] = useState<Record<string, string[]> | null>(null);
  const [questions, setQuestions] = useState<Record<string, ShareQuestion[]>>({});
  const [viewing, setViewing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOwned(null);
    setSeen(null);
    setKeys(null);
    setError(null);
    if (!uid) return;
    const fail = (what: string) => (e: Error) => {
      log.warn(`Shared ${what}:`, (e as { code?: string }).code || e.message);
      setError(e.message);
    };
    const stops = [
      listenSharesIOwn(db, uid, list => { setOwned(list); setError(null); }, e => { fail('owned')(e); setOwned(o => o ?? []); }),
      listenSharesISee(db, uid, list => { setSeen(list); setError(null); }, e => { fail('seen')(e); setSeen(s => s ?? []); }),
      listenShareAccounts(db, uid, setKeys, e => { fail('accounts')(e); setKeys(k => k ?? {}); }),
    ];
    return () => stops.forEach(stop => stop());
  }, [uid]);

  // Questions: on each share of yours, and on each one you still see.
  const ids = useMemo(() => [
    ...(owned ?? []).map(s => s.id),
    ...(seen ?? []).filter(s => isLive(s)).map(s => s.id),
  ].sort().join(','), [owned, seen]);
  useEffect(() => {
    setQuestions({});
    if (!ids) return;
    const stops = ids.split(',').map(id => listenQuestions(db, id,
      list => setQuestions(q => ({ ...q, [id]: list })),
      e => log.warn('Shared questions:', (e as { code?: string }).code || e.message)));
    return () => stops.forEach(stop => stop());
  }, [ids]);

  // A share that's gone (stopped, ended) can't stay open.
  useEffect(() => {
    if (viewing && seen && owned && !seen.some(s => s.id === viewing) && !owned.some(s => s.id === viewing)) setViewing(null);
  }, [viewing, seen, owned]);

  const value = useMemo<SharedState>(() => ({
    owned: owned ?? [],
    seen: seen ?? [],
    loaded: owned !== null && seen !== null,
    keys: keys ?? {},
    keysLoaded: keys !== null,
    questions,
    viewing,
    setViewing,
    error,
  }), [owned, seen, keys, questions, viewing, error]);

  return <SharedContext.Provider value={value}>{children}</SharedContext.Provider>;
};

export const useShared = (): SharedState => useContext(SharedContext);

/** A share's questions, newest first. */
export const useQuestions = (shareId: string | null): ShareQuestion[] => {
  const { questions } = useShared();
  return (shareId && questions[shareId]) || NONE;
};
