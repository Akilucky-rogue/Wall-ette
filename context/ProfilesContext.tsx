import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db } from '../services/firebase';
import { listenProfiles, saveActiveProfile, savedActiveProfile, type Profile } from '../services/profileStore';
import { log } from '../utils/log';
import { useAuth } from './AuthContext';

/**
 * Profiles you manage (from 1.9.0): the account's profiles, and which wallet
 * this device shows, the account's own (null) or one of them. Above the
 * wallet: App mounts WalletProvider again (a new key) when it changes.
 */
interface ProfilesState {
  profiles: Profile[];
  /** The profile shown, or null for the account's own wallet. */
  active: string | null;
  activeProfile: Profile | null;
  switchTo: (profileId: string | null) => void;
}

const ProfilesContext = createContext<ProfilesState>({ profiles: [], active: null, activeProfile: null, switchTo: () => {} });

export const ProfilesProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    setProfiles([]);
    setLoaded(false);
    setActive(uid ? savedActiveProfile(uid) : null);
    if (!uid) return;
    return listenProfiles(db, uid, p => { setProfiles(p); setLoaded(true); }, e => {
      log.warn('Profiles listener:', (e as { code?: string }).code || e.message);
      setLoaded(true);
    });
  }, [uid]);

  // A profile deleted (here or on another device) goes back to your own wallet.
  useEffect(() => {
    if (!uid || !loaded || !active) return;
    if (!profiles.some(p => p.id === active)) { setActive(null); saveActiveProfile(uid, null); }
  }, [uid, loaded, active, profiles]);

  const switchTo = useCallback((profileId: string | null) => {
    if (!uid) return;
    saveActiveProfile(uid, profileId);
    setActive(profileId);
  }, [uid]);

  const value = useMemo<ProfilesState>(() => ({
    profiles,
    active,
    activeProfile: profiles.find(p => p.id === active) ?? null,
    switchTo,
  }), [profiles, active, switchTo]);

  return <ProfilesContext.Provider value={value}>{children}</ProfilesContext.Provider>;
};

export const useProfiles = (): ProfilesState => useContext(ProfilesContext);
