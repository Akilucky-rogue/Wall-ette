import { useCallback, useSyncExternalStore } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../../services/firebase';
import { listenHub, type HubState } from '../../services/hubStore';

/**
 * One live view of your Hub groups for the whole app (services/hubStore.ts),
 * shared by every screen that shows them: it starts with the first screen
 * that asks and stops a minute after the last one goes, so moving between
 * tabs doesn't start it over.
 */
const EMPTY: HubState = { groups: [], loading: true, error: null };
let state: HubState = EMPTY;
let liveFor: string | null = null;
let stop: (() => void) | null = null;
let idle: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach(l => l());

function start(uid: string) {
  if (idle) { clearTimeout(idle); idle = null; }
  if (liveFor === uid && stop) return;
  stop?.();
  liveFor = uid;
  state = EMPTY;
  stop = listenHub(db, uid, (s) => { state = s; notify(); });
}

/** Stops listening and forgets the groups (signing out). */
export function stopHub(): void {
  if (idle) { clearTimeout(idle); idle = null; }
  stop?.();
  stop = null;
  liveFor = null;
  state = EMPTY;
  notify();
}

// Signing out (or in as someone else) drops the groups at once.
onAuthStateChanged(auth, (u) => { if (liveFor && u?.uid !== liveFor) stopHub(); });

export function useHub(uid: string | null | undefined): HubState {
  const subscribe = useCallback((onChange: () => void) => {
    listeners.add(onChange);
    if (uid) start(uid);
    return () => {
      listeners.delete(onChange);
      if (listeners.size === 0 && !idle) idle = setTimeout(stopHub, 60_000);
    };
  }, [uid]);
  return useSyncExternalStore(subscribe, () => (uid && liveFor === uid ? state : EMPTY));
}
