/**
 * The 15-minute lock (App.tsx). On the web it lived in the page's memory, so a
 * refresh opened it again, and a laptop that had slept all night started its
 * 15 minutes over at the first touch (24 Dec 2026). Now it's kept with the
 * person's other things (services/thisComputer.ts): in the tab, or on a
 * computer they said is their own, where new tabs and the next start are
 * locked too. Unlocking, signing in or signing out takes it off, on the
 * website as well.
 *
 * Opening the app again on their own computer doesn't lock it by itself:
 * "Yes" keeps them signed in. The phone apps always start locked, and have
 * their own rules for time away (utils/lockAfter.ts).
 */
import { forgetLock, lockKey, locksIn, type Store } from './browserCopies';
import { isOwn, personal } from './thisComputer';

const IDLE_MS = 15 * 60_000;

/** Whether the app opens locked: it was, or its 15 minutes ran out while the page was gone. */
export function wasLocked(storage?: Store, now: number = Date.now()): boolean {
  try {
    const kept = storage ?? personal();
    return locksIn(kept).some(key => Number(kept.getItem(key)) <= now);
  } catch { return false; }
}

/**
 * Keeps the lock past this page, or takes it off. What's kept is the time it
 * locks. Browsers drop pages that are out of sight, on phones within minutes,
 * and then nothing is left to lock them: so on a computer that isn't theirs
 * the tab keeps the time its 15 minutes run out.
 */
export function keepLocked(locked: boolean, uid: string, { storage, own = isOwn(), now = Date.now() }: { storage?: Store; own?: boolean; now?: number } = {}): void {
  try {
    const kept = storage ?? personal();
    if (locked) { kept.setItem(lockKey(uid), '0'); return; }
    forgetLock(kept);
    if (!own) kept.setItem(lockKey(uid), String(now + IDLE_MS));
  } catch { /* storage unavailable: it lasts as long as the page */ }
}

interface Clock {
  now: () => number;
  after: (run: () => void, ms: number) => number;
  cancel: (id: number) => void;
}
const browserClock: Clock = {
  now: () => Date.now(),
  after: (run, ms) => window.setTimeout(run, ms),
  cancel: id => window.clearTimeout(id),
};

/**
 * Locks after 15 minutes without a touch. Timers wait while a computer sleeps,
 * so on the web (`byClock`) the clock decides too. `inUse` runs as touches
 * start the 15 minutes again.
 */
export function watchIdle({ lock, inUse, byClock, clock = browserClock }: { lock: () => void; inUse: () => void; byClock: boolean; clock?: Clock }) {
  let last = clock.now();
  let timer = clock.after(lock, IDLE_MS);
  const overdue = () => byClock && clock.now() - last >= IDLE_MS;
  return {
    /** A touch, or the mouse, which moves all the time: once a second is enough. */
    touched: () => {
      const now = clock.now();
      if (Math.abs(now - last) < 1000) return;
      if (overdue()) { lock(); return; }
      last = now;
      clock.cancel(timer);
      timer = clock.after(lock, IDLE_MS);
      inUse();
    },
    /** The page is in front again. */
    back: () => { if (overdue()) lock(); },
    stop: () => clock.cancel(timer),
  };
}
