/**
 * The files screens are loaded from as they're first opened (24 Dec 2026
 * review). One can fail to load: the connection dropped, or, on the web, a
 * deploy replaced the files while this tab was open, so the one it asks for
 * is gone. It's asked for once more after a moment. If a new version turns
 * out to be the reason, the page reloads itself, once for that version, and
 * comes back to the screen that was opened. Otherwise the screen's boundary
 * says so (components/app/ErrorBoundary.tsx). No React:
 * scripts/check-screen-failures.mjs runs it in Node.
 */
import { AppScreen } from '../types';
import { IS_WEB } from '../utils/platform';
import { deployedBuild, isStale } from './webVersion';

/** A file that still wouldn't load, as against a screen that failed while it was drawn. */
export class FileNotLoaded extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'FileNotLoaded';
  }
}

/** What loading a file needs from the app, so a check can stand in for it. */
export interface FileHelp {
  wait: (ms: number) => Promise<void>;
  /** The newer build that's out; null when this is the newest, or it can't be told (offline, a phone app). */
  newer: () => Promise<string | null>;
  reload: () => void;
  session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

/** A dropped connection is often back this soon. */
const TRY_AGAIN_MS = 600;
/** The version this tab last reloaded for: never twice, or a broken deploy would reload for ever. */
const RELOADED_FOR = 'walletReloadedFor';
const SCREEN_KEY = 'walletScreenAfterReload';

const tabStorage = (): Storage | null => {
  try { return window.sessionStorage; } catch { return null; }
};
const inApp = (): FileHelp => ({
  wait: ms => new Promise(done => { setTimeout(done, ms); }),
  newer: async () => {
    if (!IS_WEB) return null;
    const out = await deployedBuild();
    return isStale(__WEB_BUILD__, out) ? out : null;
  },
  reload: () => window.location.reload(),
  session: tabStorage(),
});

let showing: AppScreen = AppScreen.DASHBOARD;
/** The screen on show, or on its way: where a reload comes back to. */
export const nowShowing = (screen: AppScreen): void => { showing = screen; };

// Screens that need more than their name (which share, which guide) come
// back to their list.
const LIST_OF: Partial<Record<AppScreen, AppScreen>> = {
  [AppScreen.SHARED_VIEW]: AppScreen.SHARED,
  [AppScreen.SELF_RESOURCE]: AppScreen.SELF_RESOURCES,
};

/** The screen to open after a reload for a new version; null on any other start. */
export function screenAfterReload(session: FileHelp['session'] = tabStorage()): AppScreen | null {
  let kept: string | null = null;
  try {
    kept = session?.getItem(SCREEN_KEY) ?? null;
    session?.removeItem(SCREEN_KEY);
  } catch { /* storage unavailable: Home, as on any start */ }
  const screen = Object.values(AppScreen).find(s => s === kept && s !== AppScreen.LOCK);
  return screen ? LIST_OF[screen] ?? screen : null;
}

/** Loads a screen's file; see the top of the file. */
export async function loadFile<T>(load: () => Promise<T>, help: FileHelp = inApp()): Promise<T> {
  try {
    return await load();
  } catch { /* once more, below */ }
  await help.wait(TRY_AGAIN_MS);
  try {
    return await load();
  } catch (e) {
    const build = await help.newer();
    if (build && help.session && help.session.getItem(RELOADED_FOR) !== build) {
      help.session.setItem(RELOADED_FOR, build);
      help.session.setItem(SCREEN_KEY, showing);
      help.reload();
      return new Promise<T>(() => { /* the page is on its way out */ });
    }
    throw new FileNotLoaded(e);
  }
}
