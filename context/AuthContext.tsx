import React, { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { auth } from '../services/firebase';
import { bringHome, mustMove, type Waiting } from '../services/moveHome';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  /** Signed in, but the wallet can't open yet on this phone (services/moveHome.ts): why, else null. `loading` stays true. */
  waiting: Waiting | null;
  /** Asks again whether it can. */
  tryAgain: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  /** Which answer is the latest: someone can sign out while the last one is on its way. */
  const turn = useRef(0);

  // The app opens for whoever signed in once their wallet is here. Only the
  // first start after an update has anything to wait for.
  const open = useCallback((person: User | null) => {
    const mine = ++turn.current;
    const ready = () => { setUser(person); setLoading(false); };
    setWaiting(null);
    if (!person || !mustMove(person.uid)) { ready(); return; }
    setLoading(true);
    void bringHome(person.uid).then(why => {
      if (mine !== turn.current) return;
      if (why) setWaiting(why); else ready();
    });
  }, []);

  useEffect(() => onAuthStateChanged(auth, open), [open]);
  const tryAgain = useCallback(() => open(auth.currentUser), [open]);

  // Children render unconditionally — App.tsx already gates on `loading`,
  // so the old `!loading &&` double-gate only caused an extra mount cycle
  // (audit Phase 5.6).
  return (
    <AuthContext.Provider value={{ user, loading, waiting, tryAgain }}>
      {children}
    </AuthContext.Provider>
  );
};
