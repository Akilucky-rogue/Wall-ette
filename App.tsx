import React, { useState, useEffect, useMemo, useRef, useSyncExternalStore, Suspense } from 'react';

import SecurityLock from './components/app/SecurityLock';
import AndroidInstallBanner from './components/app/AndroidInstallBanner';
import OwnComputer from './components/app/OwnComputer';
import AppUpdates from './components/app/AppUpdates';
import CloudSaveBanner from './components/app/CloudSaveBanner';
import WalletMoving from './components/app/WalletMoving';
import ClosedForNow from './components/app/ClosedForNow';
import PhoneNotifications from './components/app/PhoneNotifications';
import PaymentIntake from './components/data/PaymentIntake';
import PlanGate from './components/account/PlanGate';
import PlansHost from './components/account/PlansHost';
import NoticeHost from './components/account/NoticeHost';
import AfterTerms from './components/app/AfterTerms';
import SetupHost from './components/app/SetupHost';
import { FamilyProvider } from './context/FamilyContext';
import { SharedProvider } from './context/SharedContext';
import { ProfilesProvider, useProfiles } from './context/ProfilesContext';
import type { AuthType } from './components/app/Auth';
import Dashboard from './components/home/Dashboard';
import Navigation from './components/app/Navigation';
import SplashScreen, { SplashVariant } from './components/app/SplashScreen';
import { ErrorBoundary } from './components/app/ErrorBoundary';
import { Part, ScreenFailed } from './components/app/Failed';
import { lazyScreen } from './components/app/lazyScreen';
import { setSignOutHandler } from './utils/signOut';
import { AppScreen } from './types';
import { WalletProvider } from './context/WalletContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { consumeQuietStart, signOutOfDevice, startAfresh } from './services/session';
import { breadcrumb } from './services/crashReports';
import { nowShowing, screenAfterReload } from './services/screenFiles';
import { onPhoneNoteTap } from './services/phoneNotifier';
import { openAt } from './utils/screenSection';
import { lockHeld, resumed } from './utils/externalFlow';
import { LOCK_NEVER, lockAfterSeconds, lockOnReturn } from './utils/lockAfter';
import { keepLocked, wasLocked, watchIdle } from './services/webLock';
import { watchPlan } from './services/plan';
import { useClosed, watchMessage, watchNotices } from './services/notices';
import { closeNewestPanel } from './utils/backStack';
import { inviteCodeFrom, onPendingInvite, pendingInvite, setPendingInvite, takeInviteFromAddress } from './services/hubInvites';
import {
  familyCodeFrom, onPendingFamilyInvite, pendingFamilyInvite, setPendingFamilyInvite, takeFamilyInviteFromAddress,
} from './services/familyInvites';
import { onPendingShare, pendingShare, setPendingShare, sharedCodeFrom, takeShareFromAddress } from './services/shareInvites';
import { handoverCodeFrom, setPendingHandover, takeHandoverFromAddress } from './services/handover';
import { incomingStatement, onIncomingStatement, setIncomingStatement, statementFromUrl } from './services/incomingStatement';
import { onStatementFile, takeStatementFile } from './services/paymentAlertsBridge';
import { markTiming } from './utils/timing';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

// Lazy Load Non-Critical Screens
// Loaded once needed, so phones parse less at start (1.15.0): sign-in (only when signed out), and
// the hosts that keep the family's and shares' copies and take a handed-over wallet, which work in the background.
const Auth = lazyScreen(() => import('./components/app/Auth'));
const FamilyShareHost = lazyScreen(() => import('./components/app/FamilyShareHost'));
const SharedHost = lazyScreen(() => import('./components/app/SharedHost'));
const HandoverHost = lazyScreen(() => import('./components/account/HandoverSheets').then(m => ({ default: m.HandoverHost })));
const TransactionHistory = lazyScreen(() => import('./components/vault/TransactionHistory'));
const NewEntry = lazyScreen(() => import('./components/home/NewEntry'));
const SpendAnalysis = lazyScreen(() => import('./components/pulse/SpendAnalysis'));
const IncomeInsights = lazyScreen(() => import('./components/pulse/IncomeInsights'));
const AskWallette = lazyScreen(() => import('./components/home/AskWallette'));
const MoneyMoved = lazyScreen(() => import('./components/vault/MoneyMoved'));
const CashFlow = lazyScreen(() => import('./components/vault/CashFlow'));
const Budget = lazyScreen(() => import('./components/vault/Budget'));
const NetWorth = lazyScreen(() => import('./components/vault/NetWorth'));
const BankAccounts = lazyScreen(() => import('./components/home/BankAccounts'));
const PaymentsFromApps = lazyScreen(() => import('./components/data/PaymentsFromApps'));
const YourPlan = lazyScreen(() => import('./components/account/YourPlan'));
const OpenSource = lazyScreen(() => import('./components/account/OpenSource'));
const ImportStatement = lazyScreen(() => import('./components/data/ImportStatement'));
const ExportReports = lazyScreen(() => import('./components/data/ExportReports'));
const Rewind = lazyScreen(() => import('./components/home/Rewind'));
const LeftToSpend = lazyScreen(() => import('./components/home/LeftToSpend'));
const Books = lazyScreen(() => import('./components/vault/Books'));
const Profile = lazyScreen(() => import('./components/account/Profile'));
const Hub = lazyScreen(() => import('./components/hub/Hub'));
const FamilyPage = lazyScreen(() => import('./components/family/FamilyPage'));
const SharedPage = lazyScreen(() => import('./components/shared/SharedPage'));
const SharedView = lazyScreen(() => import('./components/shared/SharedView'));
const Calculators = lazyScreen(() => import('./components/home/Calculators'));
const Resources = lazyScreen(() => import('./components/account/Resources'));
// On the web the app lives at wall-ette.com/app; the website around it
// (site/) is the product page. Visitors who aren't signed in see sign-in,
// with a way back to the website. Only the Android app plays the launch splash.
const IS_WEB = !Capacitor.isNativePlatform();
// Links from before the app moved to /app ("wall-ette.com/#signin") arrive here.
const SIGN_IN_HASH = '#signin';
const WEBSITE_URL = '/';

// ── Swipe navigation ──────────────────────────────────────────────────────
// Swipe left/right on the five main tabs to move between them; swipe right
// on a sub-screen to go back (Family, Home's other mode, back to Personal).
// Swipes that start on horizontally scrollable strips, charts, text fields
// or anything marked data-noswipe (Hub's group pages and sheets, Home's
// stack of account cards) are ignored so nothing fights the content.
// The bottom bar's tabs, for swiping between them. Account is a menu in the
// top bar from the 3 Dec 2026 review, so it's no longer one of them.
const TAB_ORDER = [AppScreen.DASHBOARD, AppScreen.HISTORY, AppScreen.ANALYSIS, AppScreen.HUB];
const BACK_TARGET: Partial<Record<AppScreen, AppScreen>> = {
  [AppScreen.IMPORT]: AppScreen.DASHBOARD,
  [AppScreen.EXPORT]: AppScreen.DASHBOARD,
  [AppScreen.PULSE_TRENDS]: AppScreen.ANALYSIS,
  [AppScreen.PULSE_CATEGORIES]: AppScreen.ANALYSIS,
  [AppScreen.PULSE_RECURRING]: AppScreen.ANALYSIS,
  [AppScreen.PULSE_HEALTH]: AppScreen.ANALYSIS,
  [AppScreen.SELF_ACCOUNT]: AppScreen.SELF,
  [AppScreen.SELF_ALERTS]: AppScreen.SELF,
  [AppScreen.SELF_APPEARANCE]: AppScreen.SELF,
  [AppScreen.SELF_ABOUT]: AppScreen.SELF,
  [AppScreen.SELF_OPEN_SOURCE]: AppScreen.SELF_ABOUT,
  // Cash flow, Budget, Net worth and Review are Vault's other views; Back
  // returns to whichever screen opened them (AppContent's backOf), Vault by
  // default. Ask Wall-ette returns to the screen it was opened from too.
  // Story is one of Pulse's pages from 1.15.0.
  [AppScreen.INCOME_INSIGHTS]: AppScreen.ANALYSIS,
  // Account lists Accounts under Your data, and Import lists Payments from your apps (1.15.0).
  [AppScreen.BANK_ACCOUNTS]: AppScreen.SELF,
  [AppScreen.PAYMENT_APPS]: AppScreen.IMPORT,
  [AppScreen.SELF_PLAN]: AppScreen.SELF,
  [AppScreen.SELF_RESOURCES]: AppScreen.SELF,
  [AppScreen.SELF_RESOURCE]: AppScreen.SELF_RESOURCES,
  [AppScreen.REWIND]: AppScreen.DASHBOARD,
  [AppScreen.LEFT_TO_SPEND]: AppScreen.DASHBOARD,
  [AppScreen.BOOKS]: AppScreen.DASHBOARD,
  [AppScreen.CALCULATORS]: AppScreen.DASHBOARD,
  // Family and Shared are Home's other modes (the switch at the top of Home): back is Personal.
  // Split (Hub) is a tab from 1.13.0, so back from it is Home, as from any tab.
  [AppScreen.FAMILY]: AppScreen.DASHBOARD,
  [AppScreen.SHARED]: AppScreen.DASHBOARD,
  // One share opened for you: back to the list.
  [AppScreen.SHARED_VIEW]: AppScreen.SHARED,
};

// How a screen enters (tailwind animations, motion-safe only): deeper pages
// slide in from the right, going back slides in from the left, and tabs rise
// a little into place.
const HOME_MODES: ReadonlySet<AppScreen> = new Set([AppScreen.DASHBOARD, AppScreen.FAMILY, AppScreen.SHARED]);
// Vault's views (1.15.0): Entries, Cash flow, Budget (GOALS), Net worth and Review.
const VAULT_VIEWS: ReadonlySet<AppScreen> = new Set([AppScreen.HISTORY, AppScreen.CASH_FLOW, AppScreen.GOALS, AppScreen.NET_WORTH, AppScreen.MONEY_MOVED]);
// Vault's views other than Entries, which can be opened from elsewhere too.
const VAULT_OTHERS: ReadonlySet<AppScreen> = new Set([AppScreen.CASH_FLOW, AppScreen.GOALS, AppScreen.NET_WORTH, AppScreen.MONEY_MOVED]);

function motionFor(prev: AppScreen, next: AppScreen, backOf: (screen: AppScreen) => AppScreen | undefined): string {
  if (prev === next) return '';
  // Switching Home between Personal and Family: one place, so no slide.
  if ((HOME_MODES.has(prev) && HOME_MODES.has(next)) || (VAULT_VIEWS.has(prev) && VAULT_VIEWS.has(next))) {
    return 'motion-safe:animate-tab-in';
  }
  if (backOf(next) === prev || next === AppScreen.NEW_ENTRY || next === AppScreen.IMPORT) return 'motion-safe:animate-page-in';
  if (backOf(prev) === next) return 'motion-safe:animate-page-back';
  return 'motion-safe:animate-tab-in';
}

// Full-screen flows on phones: no dock (the rail on wide screens stays).
const DOCKLESS = new Set<AppScreen>([AppScreen.NEW_ENTRY, AppScreen.IMPORT]);

// Sign-out and account deletion clear this device's data and reload the app;
// that start-up skips the launch splash (services/session.ts). Read once per
// page load, outside React.
const QUIET_START = consumeQuietStart();
// The page reloaded itself for a new version while a screen was opening: that
// screen (services/screenFiles.ts). Home on any other start.
const FIRST_SCREEN = screenAfterReload() ?? AppScreen.DASHBOARD;

// A Hub invite link opened the web app (wall-ette.com/app/join/<CODE>): Hub
// shows it once the person is signed in (services/hubInvites.ts).
takeInviteFromAddress();
// A family link (wall-ette.com/app/family/<CODE>, from 1.9.0): the family
// page shows it once the person is signed in (services/familyInvites.ts).
takeFamilyInviteFromAddress();
// A sharing link (wall-ette.com/app/shared/<CODE>): Home's Shared mode shows
// it once the person is signed in (services/shareInvites.ts).
takeShareFromAddress();
// A hand-over link (wall-ette.com/app/handover/<CODE>, from 1.13.0): a wallet
// someone kept for this person, offered once they've signed in.
takeHandoverFromAddress();

function AppContent() {
  const { user, loading, waiting, tryAgain } = useAuth();
  // The wallet shown: the account's own, or a profile it manages (1.9.0).
  // Switching mounts the wallet again, so every screen reads the one chosen.
  const { active: activeProfile } = useProfiles();
  const walletKey = activeProfile ?? 'own';
  // Native cold start opens LOCKED: a signed-in session resumes behind the
  // biometric/password gate instead of straight onto the dashboard. This is
  // what makes "biometric login" real — open app → fingerprint → in.
  // The test build (__QA_BUILD__) opens unlocked and never locks: it holds a
  // made-up account and is driven from a computer while it's tried out.
  // The web app opens locked only if it was (services/webLock.ts).
  const [isLocked, setIsLocked] = useState(() => (IS_WEB ? wasLocked() : !__QA_BUILD__));
  const [currentScreen, setCurrentScreen] = useState<AppScreen>(FIRST_SCREEN);
  // The screen before this one, for the entrance motion.
  const shownScreenRef = useRef<AppScreen>(FIRST_SCREEN);
  // Where Money moved and Category split were opened from, for their Back
  // (Pulse's Dive deep opens both, from 1.10.0 in the Android app too).
  // Where Flow or Money moved was opened from (Vault, or a link elsewhere): Back returns there.
  const vaultFromRef = useRef<AppScreen>(AppScreen.HISTORY);
  // Where Ask Wall-ette was opened from (any tab's top bar).
  const askFromRef = useRef<AppScreen>(AppScreen.DASHBOARD);
  const backOf = (screen: AppScreen): AppScreen | undefined =>
    VAULT_OTHERS.has(screen) ? vaultFromRef.current
      : screen === AppScreen.ASK ? askFromRef.current
      : BACK_TARGET[screen];
  const screenMotion = useMemo(() => motionFor(shownScreenRef.current, currentScreen, backOf), [currentScreen]);
  useEffect(() => { shownScreenRef.current = currentScreen; }, [currentScreen]);
  const [showSplash, setShowSplash] = useState(!QUIET_START && !IS_WEB);
  const [splashVariant, setSplashVariant] = useState<SplashVariant>('launch');
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // Signed in during this run (a new install or a fresh login) rather than
  // resuming a saved session. AppUpdates uses it to tell a new install from
  // an update.
  const [signedInThisRun, setSignedInThisRun] = useState(false);

  // Signed in, the address drops "#signin" so it no longer reads as the
  // sign-in page. replaceState fires no hashchange.
  useEffect(() => {
    if (!IS_WEB || loading) return;
    if (user && window.location.hash === SIGN_IN_HASH) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, [user, loading]);

  // A Hub invite link opened the Android app (wallette://join/<CODE>), at
  // launch or while it runs. It waits for sign-in (and the lock), then Split
  // (the Hub tab) shows it. So does a statement opened in the iPhone
  // app from another app (a file:// address; services/incomingStatement.ts),
  // for the import screen.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => void } | null = null;
    let stopped = false;
    CapacitorApp.getLaunchUrl()
      .then(r => {
        const code = inviteCodeFrom(r?.url);
        if (code) setPendingInvite(code, { launch: true });
        const family = familyCodeFrom(r?.url);
        if (family) setPendingFamilyInvite(family, { launch: true });
        const shared = sharedCodeFrom(r?.url);
        if (shared) setPendingShare(shared, { launch: true });
        const handover = handoverCodeFrom(r?.url);
        if (handover) setPendingHandover(handover, { launch: true });
        const statement = statementFromUrl(r?.url);
        if (statement) setIncomingStatement(statement);
      })
      .catch(() => {});
    CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      const code = inviteCodeFrom(url);
      if (code) setPendingInvite(code);
      const family = familyCodeFrom(url);
      if (family) setPendingFamilyInvite(family);
      const shared = sharedCodeFrom(url);
      if (shared) setPendingShare(shared);
      const handover = handoverCodeFrom(url);
      if (handover) setPendingHandover(handover);
      const statement = statementFromUrl(url);
      if (statement) setIncomingStatement(statement);
    }).then(h => { if (stopped) h.remove(); else handle = h; });
    return () => { stopped = true; handle?.remove(); };
  }, []);
  // On Android a statement opened in Wall-ette comes through the app's own
  // plugin, at launch or while it runs.
  useEffect(() => {
    const take = () => { void takeStatementFile().then(s => { if (s) setIncomingStatement(s); }); };
    take();
    return onStatementFile(take);
  }, []);
  // A statement waits for sign-in and the lock too, then the import screen takes it.
  const statement = useSyncExternalStore(onIncomingStatement, incomingStatement);
  useEffect(() => {
    if (!user || !statement || isLocked) return;
    setCurrentScreen(AppScreen.IMPORT);
    window.scrollTo(0, 0);
  }, [user, statement, isLocked]);
  const invite = useSyncExternalStore(onPendingInvite, pendingInvite);
  useEffect(() => {
    if (!user || !invite || isLocked) return;
    setCurrentScreen(AppScreen.HUB);
    window.scrollTo(0, 0);
  }, [user, invite, isLocked]);
  // A family link waits the same way, then the family page shows it.
  const familyInvite = useSyncExternalStore(onPendingFamilyInvite, pendingFamilyInvite);
  useEffect(() => {
    if (!user || !familyInvite || isLocked) return;
    setCurrentScreen(AppScreen.FAMILY);
    window.scrollTo(0, 0);
  }, [user, familyInvite, isLocked]);
  // So does a sharing link, then Home's Shared mode shows it.
  const shareLink = useSyncExternalStore(onPendingShare, pendingShare);
  useEffect(() => {
    if (!user || !shareLink || isLocked) return;
    setCurrentScreen(AppScreen.SHARED);
    window.scrollTo(0, 0);
  }, [user, shareLink, isLocked]);

  // Ref mirror so long-lived native listeners read the current screen without
  // re-registering on every navigation (audit Phase 6.2).
  const currentScreenRef = useRef(currentScreen);
  currentScreenRef.current = currentScreen;
  nowShowing(currentScreen);

  // The screens leading up to a crash, in its report (Android).
  useEffect(() => { breadcrumb(`screen ${currentScreen}`); }, [currentScreen]);

  // The member's plan (services/plan.ts): Essential, Plus or none, once paid
  // plans are switched on; until then everything stays open.
  useEffect(() => { watchPlan(user?.uid ?? null); }, [user]);
  // The day paid plans start, new terms to accept, and whether this is a child's account (services/notices.ts).
  useEffect(() => { watchNotices(user?.uid ?? null); }, [user]);
  // A message from Wall·ette, or that it's closed for now: from the start, before signing in too.
  const closed = useClosed();
  useEffect(() => watchMessage(startAfresh), []);

  // Lock the app when it goes to background on native (Mobile Security):
  // straight away, or once it has been away as long as Self → Account says
  // (utils/lockAfter.ts, five minutes at most). We lock (requiring
  // re-authentication on resume) rather than sign the user out, so returning
  // from a notification or quick context switch doesn't nuke in-progress
  // work. The IMPORT screen is exempt because the native file picker briefly
  // backgrounds the app.
  useEffect(() => {
    if (!user) return;
    if (!Capacitor.isNativePlatform()) return;

    let listenerHandle: any = null;
    let leaveHandle: any = null;
    let backHandle: any = null;
    // Away with a wait before the lock: since when, and for how long.
    let away: { at: number; seconds: number } | null = null;
    let lockTimer: ReturnType<typeof setTimeout> | null = null;
    const stopLockTimer = () => { if (lockTimer) { clearTimeout(lockTimer); lockTimer = null; } };
    const back = () => {
      stopLockTimer();
      // Timers can sleep while the app is in the background, so the
      // time away decides, not the timer.
      if (away && lockOnReturn(Date.now() - away.at, away.seconds)) setIsLocked(true);
      away = null;
      resumed();
    };
    const left = () => {
      // Android's notification access screen, opened from Payments from
      // your apps, backgrounds the app the same way the file picker does;
      // so do Google Play's purchase sheet and subscriptions page
      // (utils/externalFlow.ts).
      if (lockHeld() || currentScreenRef.current === AppScreen.IMPORT || currentScreenRef.current === AppScreen.PAYMENT_APPS) return;
      const seconds = lockAfterSeconds(user.uid);
      if (seconds === LOCK_NEVER) return;
      if (seconds === 0) { setIsLocked(true); return; }
      away = { at: Date.now(), seconds };
      stopLockTimer();
      // Locked already if the wait runs out before they're back.
      lockTimer = setTimeout(() => setIsLocked(true), seconds * 1000);
    };
    (async () => {
      if (Capacitor.getPlatform() === 'ios') {
        // iOS makes the app inactive for Face ID, Control Center and
        // banners too, so it locks only when the app really goes to the
        // background (pause) and checks on the way back (resume).
        leaveHandle = await CapacitorApp.addListener('pause', left);
        listenerHandle = await CapacitorApp.addListener('resume', back);
      } else {
        listenerHandle = await CapacitorApp.addListener('appStateChange', ({ isActive }) => { if (isActive) back(); else left(); });
      }

      // System back gesture / back button: navigate WITHIN the app instead
      // of exiting. An open sheet, dialog or panel closes first
      // (utils/backStack.ts); then sub-screen → its parent; any tab → Home;
      // Home → minimize (Android convention for a "root" screen), which also
      // engages the background lock.
      backHandle = await CapacitorApp.addListener('backButton', () => {
        if (closeNewestPanel()) return;
        const cur = currentScreenRef.current;
        const back = backOf(cur);
        if (back) {
          setCurrentScreen(back);
          window.scrollTo(0, 0);
        } else if (cur === AppScreen.NEW_ENTRY) {
          setCurrentScreen(AppScreen.DASHBOARD);
          window.scrollTo(0, 0);
        } else if (cur !== AppScreen.DASHBOARD) {
          setCurrentScreen(AppScreen.DASHBOARD);
          window.scrollTo(0, 0);
        } else {
          CapacitorApp.minimizeApp();
        }
      });
    })();
    return () => {
      stopLockTimer();
      if (listenerHandle && typeof listenerHandle.remove === 'function') {
        listenerHandle.remove();
      }
      if (leaveHandle && typeof leaveHandle.remove === 'function') {
        leaveHandle.remove();
      }
      if (backHandle && typeof backHandle.remove === 'function') {
        backHandle.remove();
      }
    };
  }, [user]);

  // A tapped phone notification opens its screen, behind the lock when the
  // app was in the background (services/phoneNotifier.ts).
  useEffect(() => {
    if (!user) return;
    return onPhoneNoteTap((screen, section) => {
      if (section) openAt(section);
      setCurrentScreen(screen);
      window.scrollTo(0, 0);
    });
  }, [user]);

  // Locked after 15 minutes without a touch (services/webLock.ts).
  useEffect(() => {
    if (!user || isLocked) return;
    const idle = watchIdle({
      lock: () => setIsLocked(true),
      // Another tab, left idle, may have locked this computer meanwhile.
      inUse: () => { if (IS_WEB) keepLocked(false, user.uid); },
      byClock: IS_WEB,
    });
    const inFront = () => { if (document.visibilityState === 'visible') idle.back(); };
    const touches = ['mousemove', 'click', 'keypress', 'touchstart'];
    touches.forEach(touch => window.addEventListener(touch, idle.touched));
    document.addEventListener('visibilitychange', inFront);
    return () => {
      idle.stop();
      touches.forEach(touch => window.removeEventListener(touch, idle.touched));
      document.removeEventListener('visibilitychange', inFront);
    };
  }, [isLocked, user]);
  // On the web a refresh doesn't open it.
  useEffect(() => {
    if (IS_WEB && user) keepLocked(isLocked, user.uid);
  }, [isLocked, user]);

  const handleUnlock = () => {
    setIsLocked(false);
  };

  // Swipe gesture handling (attached to the app shell below)
  const swipeRef = useRef<{ x: number; y: number; t: number; skip: boolean } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const el = e.target as HTMLElement;
    const skip = !!el.closest('.overflow-x-auto, .no-scrollbar, svg, input, textarea, select, canvas, [data-noswipe]');
    swipeRef.current = { x: t.clientX, y: t.clientY, t: Date.now(), skip };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = swipeRef.current;
    swipeRef.current = null;
    if (!s || s.skip) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    // Fast, clearly horizontal, decisive swipes only.
    if (Date.now() - s.t > 600) return;
    if (Math.abs(dx) < 70 || Math.abs(dy) > 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const cur = currentScreenRef.current;
    const tabIdx = TAB_ORDER.indexOf(cur);
    if (tabIdx !== -1) {
      const next = dx < 0 ? tabIdx + 1 : tabIdx - 1;
      if (next >= 0 && next < TAB_ORDER.length) handleNavigate(TAB_ORDER[next]);
    } else if (dx > 0) {
      const back = backOf(cur);
      if (back) handleNavigate(back);
    }
  };

  const handleNavigate = (screen: AppScreen) => {
    const from = currentScreenRef.current;
    // Switching between Vault's views keeps where the first of them was opened from.
    if (VAULT_OTHERS.has(screen) && !VAULT_OTHERS.has(from)) vaultFromRef.current = from;
    if (screen === AppScreen.ASK && from !== AppScreen.ASK) askFromRef.current = from;
    setCurrentScreen(screen);
    window.scrollTo(0,0);
  };

  const LoadingFallback = () => (
      <div className="h-full min-h-page bg-zen-bg flex items-center justify-center">
           <div className="h-10 w-10 rounded-full border-4 border-sage/20 border-t-sage animate-spin"></div>
      </div>
  );

  // Handle auth success - trigger splash before showing app
  const handleAuthSuccess = (type: AuthType) => {
    markTiming('signin:done');
    // The user JUST authenticated with their password — don't bounce them
    // into the session lock on top of it.
    setIsLocked(false);
    setSignedInThisRun(true);
    setSplashVariant(type);
    setShowSplash(true);
  };

  const handleSplashComplete = () => {
    setShowSplash(false);
    // If logging out, actually sign out after splash completes. That can take
    // a few seconds (unsynced changes get a chance to reach the cloud first)
    // and usually ends in a reload; the spinner covers it.
    if (isLoggingOut) {
      setIsLoggingOut(false);
      setSigningOut(true);
      setCurrentScreen(AppScreen.DASHBOARD); // Reset to dashboard for next login
      void signOutOfDevice().finally(() => setSigningOut(false));
    }
  };

  // Handle logout - show splash first, then sign out
  const handleLogout = () => {
    setIsLoggingOut(true);
    setSplashVariant('logout');
    setShowSplash(true);
  };
  // The Account menu in the top bar signs out the same way (utils/signOut.ts).
  useEffect(() => {
    setSignOutHandler(handleLogout);
    return () => setSignOutHandler(null);
  });

  // Show splash screen on initial load or after auth
  if (showSplash) {
    const splash = <SplashScreen variant={splashVariant} onComplete={handleSplashComplete} />;
    // After signing in, the wallet starts on its way under the welcome
    // splash: the same WalletProvider stays mounted into the app below, so a
    // device signing in for the first time has its entries two seconds sooner.
    return user && (splashVariant === 'login' || splashVariant === 'register')
      ? <WalletProvider key={walletKey} profileId={activeProfile}>{splash}</WalletProvider>
      : splash;
  }

  // The owner has closed Wall·ette for now (docs/DATA_LEAK.md).
  if (closed && !signingOut) return <ClosedForNow closed={closed} />;

  // The first start after an update, with no connection yet (services/moveHome.ts).
  if (waiting) return <WalletMoving why={waiting} onRetry={tryAgain} />;

  if (loading || signingOut) {
      return <LoadingFallback />;
  }

  if (!user) {
      return (
        <>
          {/* At the top of the page on phones, in the space Auth leaves for it; in the corner on wide screens. */}
          {IS_WEB && (
            <a
              href={WEBSITE_URL}
              className="absolute left-4 top-[calc(var(--sat)_+_0.75rem)] z-50 md:fixed md:top-4 flex items-center gap-1 rounded-full bg-white/80 px-3.5 py-2 text-[13px] font-medium text-zen-charcoal shadow-soft backdrop-blur hover:text-premium-charcoal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span>
              About Wall·ette
            </a>
          )}
          <ErrorBoundary where="sign-in" fallback={(retry, error) => <ScreenFailed error={error} onRetry={retry} />}>
            <Suspense fallback={<div className="min-h-page bg-zen-bg" />}>
              <Auth
                onAuthSuccess={handleAuthSuccess}
                notice={invite ? "You've been invited to split costs in a group. Sign in or create an account to join it." : undefined}
              />
            </Suspense>
          </ErrorBoundary>
          <AndroidInstallBanner />
        </>
      );
  }

  if (isLocked) {
    return <SecurityLock onUnlock={handleUnlock} />;
  }

  const renderScreen = () => {
    switch (currentScreen) {
      case AppScreen.DASHBOARD:
        return <Dashboard onNavigate={handleNavigate} />;
      case AppScreen.HISTORY:
        return <TransactionHistory onNavigate={handleNavigate} />;
      case AppScreen.FAMILY:
        return <FamilyPage onNavigate={handleNavigate} />;
      case AppScreen.SHARED:
        return <SharedPage onNavigate={handleNavigate} />;
      case AppScreen.SHARED_VIEW:
        return <SharedView onNavigate={handleNavigate} />;
      case AppScreen.HUB:
        return <Hub onNavigate={handleNavigate} />;
      case AppScreen.NEW_ENTRY:
        return <AfterTerms title="New entry" onNavigate={handleNavigate}><NewEntry onNavigate={handleNavigate} /></AfterTerms>;
      case AppScreen.ANALYSIS:
        return <SpendAnalysis onNavigate={handleNavigate} />;
      case AppScreen.PULSE_TRENDS:
        return (
          <PlanGate feature="trends" title="Trends" back={AppScreen.ANALYSIS} onNavigate={handleNavigate}>
            <SpendAnalysis onNavigate={handleNavigate} page="trends" />
          </PlanGate>
        );
      case AppScreen.PULSE_CATEGORIES:
        return <SpendAnalysis onNavigate={handleNavigate} page="categories" />;
      case AppScreen.PULSE_RECURRING:
        // Free sees how many recurring charges there are and their total; the list is Essential's.
        return <SpendAnalysis onNavigate={handleNavigate} page="recurring" />;
      case AppScreen.PULSE_HEALTH:
        return <SpendAnalysis onNavigate={handleNavigate} page="health" />;
      case AppScreen.INCOME_INSIGHTS:
        return <IncomeInsights onNavigate={handleNavigate} />;
      case AppScreen.CASH_FLOW:
        return <CashFlow onNavigate={handleNavigate} />;
      case AppScreen.GOALS:
        return <Budget onNavigate={handleNavigate} />;
      case AppScreen.NET_WORTH:
        return <NetWorth onNavigate={handleNavigate} />;
      case AppScreen.ASK:
        return <AskWallette onBack={() => handleNavigate(askFromRef.current)} />;
      case AppScreen.MONEY_MOVED:
        return <MoneyMoved onNavigate={handleNavigate} />;
      case AppScreen.BANK_ACCOUNTS:
        return <BankAccounts onNavigate={handleNavigate} />;
      case AppScreen.PAYMENT_APPS:
        return <PaymentsFromApps onNavigate={handleNavigate} />;
      case AppScreen.IMPORT:
        return <AfterTerms title="Import" onNavigate={handleNavigate}><ImportStatement onNavigate={handleNavigate} /></AfterTerms>;
      case AppScreen.EXPORT:
        return <ExportReports onNavigate={handleNavigate} />;
      case AppScreen.REWIND:
        // Wrapped is on every plan; the rest of Rewind is Plus's (Rewind.tsx).
        return <Rewind onNavigate={handleNavigate} />;
      case AppScreen.LEFT_TO_SPEND:
        return <LeftToSpend onNavigate={handleNavigate} />;
      case AppScreen.BOOKS:
        return <Books onNavigate={handleNavigate} />;
      case AppScreen.CALCULATORS:
        return <Calculators onNavigate={handleNavigate} />;
      case AppScreen.SELF:
        return <Profile onNavigate={handleNavigate} onLogout={handleLogout} />;
      case AppScreen.SELF_ACCOUNT:
        return <Profile onNavigate={handleNavigate} onLogout={handleLogout} page="account" />;
      case AppScreen.SELF_ALERTS:
        return <Profile onNavigate={handleNavigate} onLogout={handleLogout} page="alerts" />;
      case AppScreen.SELF_APPEARANCE:
        return <Profile onNavigate={handleNavigate} onLogout={handleLogout} page="appearance" />;
      case AppScreen.SELF_ABOUT:
        return <Profile onNavigate={handleNavigate} onLogout={handleLogout} page="about" />;
      case AppScreen.SELF_OPEN_SOURCE:
        return <OpenSource onNavigate={handleNavigate} />;
      case AppScreen.SELF_PLAN:
        return <YourPlan onNavigate={handleNavigate} />;
      case AppScreen.SELF_RESOURCES:
        return <Resources onNavigate={handleNavigate} />;
      case AppScreen.SELF_RESOURCE:
        return <Resources onNavigate={handleNavigate} page="guide" />;
      default:
        return <Dashboard onNavigate={handleNavigate} />;
    }
  };

  return (
    <WalletProvider key={walletKey} profileId={activeProfile}>
     <FamilyProvider>
      <SharedProvider>
      <div
        className="font-sans antialiased text-premium-charcoal bg-zen-bg min-h-page"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {/* Wide screens leave room for the navigation rail on the left
            (components/app/Navigation.tsx); phones and tablets use the dock. */}
        <div className="lg:pl-[240px]">
          <Suspense fallback={<LoadingFallback />}>
            {/* Keyed by screen, so each change plays its entrance: a page slides
                in over the one it opens from, going back slides the other way,
                tabs rise into place (tailwind animations; off with reduced motion). */}
            <div key={currentScreen} className={screenMotion}>
              {/* A screen that fails leaves the bar, the rail and every other screen working. */}
              <ErrorBoundary where={`screen ${currentScreen}`} fallback={(retry, error) => {
                const atHome = currentScreen === AppScreen.DASHBOARD;
                return (
                  <ScreenFailed
                    error={error}
                    onRetry={retry}
                    to={atHome ? 'Open Vault' : 'Go to Home'}
                    onGo={() => handleNavigate(atHome ? AppScreen.HISTORY : AppScreen.DASHBOARD)}
                  />
                );
              }}>
                {renderScreen()}
              </ErrorBoundary>
            </div>
          </Suspense>
        </div>
        <Navigation currentScreen={currentScreen} onNavigate={handleNavigate} showDock={!DOCKLESS.has(currentScreen)} />
        {/* The web app: whose computer is this? Then "Get the Android app", on
            Android. Only above the bottom bar: elsewhere it would cover the keypad. */}
        {!DOCKLESS.has(currentScreen) && <Part name="own computer"><OwnComputer /></Part>}
      </div>
      {/* Outside the shell so swipes on its sheet or screen don't change tabs.
          Each is a Part: one that fails takes nothing else with it. */}
      <Part name="updates"><AppUpdates signedInThisRun={signedInThisRun} /></Part>
      <Part name="save banner"><CloudSaveBanner /></Part>
      <Part name="phone notifications"><PhoneNotifications /></Part>
      <Part name="payment intake"><PaymentIntake /></Part>
      <Part name="plans"><PlansHost /></Part>
      <Part name="notices"><NoticeHost onNavigate={handleNavigate} /></Part>
      {/* Set-up for a new member's empty wallet (from 1.8.0) */}
      <Part name="set-up"><SetupHost onNavigate={handleNavigate} /></Part>
      <Suspense fallback={null}>
        {/* What this member shares with their family (from 1.9.0) */}
        <Part name="family copies"><FamilyShareHost /></Part>
        {/* What this account shares with others: their copies, from this device */}
        <Part name="shared copies"><SharedHost /></Part>
        {/* A wallet someone kept for this person, handed over by link (from 1.13.0) */}
        <Part name="hand-over"><HandoverHost onNavigate={handleNavigate} /></Part>
      </Suspense>
      </SharedProvider>
     </FamilyProvider>
    </WalletProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ProfilesProvider>
        <AppContent />
      </ProfilesProvider>
    </AuthProvider>
  );
}