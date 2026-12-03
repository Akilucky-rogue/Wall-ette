import { useCallback, useSyncExternalStore } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../../services/firebase';
import { monthsDue } from '../../services/hub';
import { addRepeatMonth, listenHub, type HubState } from '../../services/hubStore';
import { localDay } from '../../utils/dates';
import { log } from '../../utils/log';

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

/**
 * Costs shared every month (3 Dec 2026 review): each month whose day has
 * come is added by whichever member's app sees it first (services/hubStore.ts
 * addRepeatMonth adds it once, however many try). A month that couldn't be
 * added (offline, say) is tried again a minute later.
 */
const tried = new Map<string, number>();
async function addDueMonths(uid: string, s: HubState): Promise<void> {
  const today = localDay();
  for (const g of s.groups) {
    if (!g.ready) continue;
    for (const r of g.repeats) {
      for (const month of monthsDue(r, today)) {
        const key = `${g.group.id}/${r.id}/${month}`;
        const last = tried.get(key);
        if (last && Date.now() - last < 60_000) break;
        tried.set(key, Date.now());
        try {
          await addRepeatMonth(db, uid, g.group.id, r.id, month);
        } catch (e) {
          log.debug('Monthly cost not added yet:', (e as { code?: string })?.code ?? e);
          break;
        }
      }
    }
  }
}

function start(uid: string) {
  if (idle) { clearTimeout(idle); idle = null; }
  if (liveFor === uid && stop) return;
  stop?.();
  liveFor = uid;
  state = EMPTY;
  stop = listenHub(db, uid, (s) => {
    state = s;
    notify();
    if (!s.loading && navigator.onLine !== false) void addDueMonths(uid, s);
  });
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
