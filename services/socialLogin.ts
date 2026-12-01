/**
 * The phone's own sign-in sheets, through @capgo/capacitor-social-login:
 * Google's account picker on Android and iPhone, Apple's sheet on iPhone. The
 * web uses Firebase's popups instead (services/googleSignIn.ts,
 * services/appleSignIn.ts). Also where each way of signing in is offered.
 */
import { Capacitor } from '@capacitor/core';

/**
 * The Firebase project's Web OAuth client ("Web client (auto created by Google
 * Service)"): the audience Google issues the ID token for. Public, not a secret.
 */
export const GOOGLE_WEB_CLIENT_ID = '881370415293-3n8j6fo1j38ch0mq1m2588osgpp2ddub.apps.googleusercontent.com';

/**
 * The iOS OAuth client for the iPhone app (com.wallette.app), made with the
 * iOS app in the Firebase project (docs/IOS.md, 1 Dec 2026). Empty, Google
 * sign-in would be hidden on iOS. Public, not a secret. Its reversed form is
 * a URL scheme in ios/App/App/Info.plist: they change together, or Google's
 * SDK stops the app when the button is tapped; scripts/check-sign-in.mjs
 * checks them, in the iOS build too.
 */
export const GOOGLE_IOS_CLIENT_ID: string = '881370415293-pvp80cigbdt1ddr0jc679p04lmi5qmgb.apps.googleusercontent.com';

/**
 * Sign in with Apple is set up: the key, the Services ID and the Apple
 * provider in Firebase Authentication (docs/IOS.md, "Sign in with Apple and
 * Google"; done 1 Dec 2026). False hides every Apple button, and Google's on
 * the iPhone with it. The website's switch is site/src/lib/provider-sign-in.ts.
 */
export const APPLE_SIGN_IN_ON: boolean = true;

export const native = (): boolean => Capacitor.isNativePlatform();
export const platform = (): string => Capacitor.getPlatform();

/** Where Sign in with Apple is offered: the iPhone and the web. Not Android. */
export const appleSignInAvailable = (): boolean => APPLE_SIGN_IN_ON && platform() !== 'android';

/**
 * Where Google sign-in is offered: Android and the web, and the iPhone once
 * its client exists. On the iPhone only beside Sign in with Apple: an app that
 * offers another company's sign-in must offer one that keeps the email private
 * too (App Review Guideline 4.8).
 */
export const googleSignInAvailable = (): boolean =>
  platform() !== 'ios' || (GOOGLE_IOS_CLIENT_ID !== '' && appleSignInAvailable());

type SocialLoginPlugin = typeof import('@capgo/capacitor-social-login')['SocialLogin'];
let ready: Promise<SocialLoginPlugin> | null = null;

/** The plugin, set up once with the sheets this phone offers. */
export function socialLogin(): Promise<SocialLoginPlugin> {
  ready ??= import('@capgo/capacitor-social-login')
    .then(async ({ SocialLogin }) => {
      const ios = platform() === 'ios';
      await SocialLogin.initialize({
        ...(googleSignInAvailable() && {
          google: ios
            // iOS: the app's own client; the token is still issued for the web client, as Firebase expects.
            ? { iOSClientId: GOOGLE_IOS_CLIENT_ID, iOSServerClientId: GOOGLE_WEB_CLIENT_ID }
            // Android: only the ID token is needed, so the extra authorization
            // step that can stall on Capacitor's stock activity is skipped.
            : { webClientId: GOOGLE_WEB_CLIENT_ID, skipAuthOnlyAuthorizationAfterSignIn: true },
        }),
        ...(ios && appleSignInAvailable() && {
          // Apple's sheet alone: with no redirect URL nothing goes to a server,
          // and the one-time code comes back as `authorizationCode`, unused,
          // for Firebase to revoke if the account is deleted.
          apple: { redirectUrl: '', useProperTokenExchange: true },
        }),
      });
      return SocialLogin;
    })
    .catch((e) => { ready = null; throw e; });
  return ready;
}
