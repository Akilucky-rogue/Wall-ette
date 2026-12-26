/**
 * Google's script for its and Apple's sign-in windows on the web (from 1.15.2).
 *
 * Firebase opens both windows with a script from apis.google.com. Safari and
 * phones' browsers refuse a window that opens after a wait, so there Firebase
 * loads the script as any page opens, and can't say who's signed in until it
 * has arrived. Here it loads once a Google or Apple button is on the screen
 * (useSignInWindow in the app, SignInButtons on the website). Chrome, Edge and
 * Firefox on a computer wait for the tap, as they always did.
 *
 * Firebase has no setting for this, so it goes by two names inside Firebase's
 * helper, _initialize and _shouldInitProactively. scripts/check-sign-in-window
 * .mjs runs Firebase's own code and fails if an update changes them. The
 * buttons would work even then: at worst every page loads the script again, or
 * Safari asks for a second tap.
 *
 * The website has the same file, word for word (site/src/lib/sign-in-window.ts).
 */
import type { Auth, PopupRedirectResolver } from 'firebase/auth';

/** Firebase's helper, whose public type is empty. */
interface Helper {
  _initialize(auth: Auth): Promise<unknown>;
  get _shouldInitProactively(): boolean;
}

/** The one Firebase made; none in the phone apps, which have no such window. `early`: this browser needs the script before the tap. */
let helper: { early: boolean; load: (auth: Auth) => Promise<unknown> } | null = null;
let ready = false;

/** Firebase's helper for the windows, made to wait until it's asked for. */
export function signInWindow(firebaseHelper: PopupRedirectResolver): PopupRedirectResolver {
  class Waits extends (firebaseHelper as unknown as new () => Helper) {
    constructor() {
      super();
      helper = { early: super._shouldInitProactively, load: auth => this._initialize(auth) };
    }
    override get _shouldInitProactively() { return false; }
    override _initialize(auth: Auth) {
      const loading = super._initialize(auth);
      loading.then(() => { ready = true; }, () => {});
      return loading;
    }
  }
  return Waits as unknown as PopupRedirectResolver;
}

/** A Google or Apple button is on the screen: loads the script now, in a browser that needs it before the tap. */
export async function prepareSignInWindow(auth: Auth): Promise<void> {
  if (!helper?.early) return;
  try {
    await helper.load(auth);
  } catch {
    // No connection, say. The tap tries again.
  }
}

/**
 * Opens a window. A browser may refuse it when the tap came before the script
 * did; that isn't the person blocking pop-ups, and their next tap works, so
 * the error is "sign-in/not-ready" then.
 */
export async function inSignInWindow<T>(open: () => Promise<T>): Promise<T> {
  const tooSoon = !!helper?.early && !ready;
  try {
    return await open();
  } catch (e) {
    if (tooSoon && (e as { code?: string } | null)?.code === 'auth/popup-blocked') {
      throw Object.assign(new Error('The sign-in window wasn\'t ready'), { code: 'sign-in/not-ready' });
    }
    throw e;
  }
}
