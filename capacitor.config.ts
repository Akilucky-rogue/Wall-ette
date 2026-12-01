import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // The Google Play package name: permanent once the Play app exists, and it
  // must match applicationId in android/app/build.gradle. Builds before Play
  // used com.wallet.walle; those installs stay a separate app. The iOS bundle
  // ID is the same (ios/, from 1.11; docs/IOS.md).
  appId: 'com.wallette.app',
  appName: 'Wall-ette',
  webDir: 'dist',
  plugins: {
    SystemBars: {
      // index.html asks for viewport-fit=cover; saying so up front saves a
      // layout jump while Capacitor checks the page.
      initialViewportFitValueHint: 'cover',
    },
    // Phone notifications (services/phoneNotifier.ts): the white wallet in
    // android/app/src/main/res/drawable, tinted the theme's deep sage.
    LocalNotifications: {
      smallIcon: 'ic_stat_wallette',
      iconColor: '#7D937A',
    },
    // Sign in with Google, and with Apple on the iPhone (services/socialLogin.ts).
    // No Facebook SDK (it would add the advertising-ID permission Play asks
    // about), and no X. Apple needs no SDK: the iPhone uses Apple's own
    // framework, and the plugin refuses Apple unless it's listed here. Android
    // never offers it, so android/gradle.properties leaves Apple out with the
    // others for a build without `cap sync`.
    SocialLogin: {
      providers: { google: true, facebook: false, apple: true, twitter: false },
      logLevel: 1,
    },
    // Google Play billing (services/billing.ts): only Wall-ette's server
    // acknowledges a purchase, after checking it with Google Play, so the
    // plugin never does it on its own.
    NativePurchases: {
      autoFinishTransactions: false,
    },
  },
};

export default config;
