import React, { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, type MultiFactorResolver } from 'firebase/auth';
import { collection, doc, deleteDoc, getDocs, writeBatch } from 'firebase/firestore';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { useAuth } from '../../context/AuthContext';
import { useProfiles } from '../../context/ProfilesContext';
import { deleteProfile } from '../../services/profileStore';
import { deleteBankProfiles } from '../../services/bankProfileStore';
import AccountLinks, { accountSections } from './AccountLinks';
import ClearHistory from './ClearHistory';
import { deletingSays } from './planWords';
import { ProfilesSheet, walletLabel } from './ProfilesSheet';
import { db } from '../../services/firebase';
import {
  isTotpEnrolled, isMfaRequiredError, mfaResolverFromError, resolveTotpSignIn, mfaErrorMessage,
} from '../../services/mfa';
import TwoFactorSheet from './TwoFactorSheet';
import { SharingHistorySheet } from '../shared/SharingHistory';
import { isBiometricAvailable, isBiometricEnabled, setBiometricEnabled, authenticateBiometric, isNative } from '../../utils/biometric';
import { LOCK_NEVER, lockAfterChip, lockAfterChoices, lockAfterSeconds, lockAfterWords, setLockAfterSeconds } from '../../utils/lockAfter';
import { log } from '../../utils/log';
import { BACKER_ROLE, MAKER, OFFICE_ADDRESS, PRIVACY_URL, SUPPORT_EMAIL, SUPPORT_HOURS, SUPPORT_PHONE, SUPPORT_PHONE_URL, TERMS_URL } from '../../utils/site';
import { BrandIcon, TAGLINE, Wordmark } from '../ui/Brand';
import CurrencySelector from './CurrencySelector';
import WhatsNewSheet from './WhatsNewSheet';
import { useSignInWindow } from '../app/useSignInWindow';
import { latestNotes, notesFor } from '../../services/releaseNotes';
import {
  checkForUpdate, getUpdateState, installUpdate, onAppStore, restartToUpdate, subscribe as subscribeUpdates, updatesSupported,
} from '../../services/appUpdates';
import type { UpdateFinding } from '../../services/appUpdatePolicy';
import { forgetDeletedAccount, signOutOfDevice } from '../../services/session';
import { getUnsaved, retryUnsaved, subscribeUnsaved } from '../../services/cloudSaves';
import { googleErrorMessage, hasPassword, isGoogleCancel, reauthenticateWithGoogle, signsInWithGoogle } from '../../services/googleSignIn';
import {
  appleErrorMessage, appleGrantOf, appleSignInAvailable, forgetAppleSession, isAppleCancel,
  reauthenticateWithApple, revokeAppleAccess, signsInWithApple, type AppleGrant,
} from '../../services/appleSignIn';
import { signInMethodsText } from '../../services/signInText';
import { crashReportsOn, crashReportsSupported, setCrashReports } from '../../services/crashReports';
import { setThemeMode, getThemeMode, getCustomTheme, themeSwatches, type ThemeMode, type CustomTheme } from '../../utils/theme';
import { takeSection } from '../../utils/screenSection';
import { membershipLine, PREVIEWS, setPreview, usePlan, type Preview } from '../../services/plan';
import { useNotices } from '../../services/notices';
import { billsOf, opens } from '../../services/planRules';
import { openPlans } from '../../services/planSheet';
import { billingStore, manageSubscription } from '../../services/billing';
import { useBackHandler } from '../../utils/backStack';
import {
  currentAlerts, loadShown, markShown, phoneNotificationsOn, saveShown, setPhoneNotificationsOn, subscribePhoneSwitch,
} from '../../services/phoneNotifications';
import { askPhonePermission, clearPhoneNotes, phonePermission, type PhonePermission } from '../../services/phoneNotifier';
import { hapticsOn, setHapticsOn, tick } from '../../utils/haptics';
import Garden from '../ui/Garden';
import { IS_IOS, IS_WEB, PLATFORM, SELF_NAME } from '../../utils/platform';
import { useBudgetLines } from '../vault/useReports';
import { useReviewSummary } from '../review/useReviewSummary';

/**
 * Self is a hub (who you are, and links grouped as Your data, Settings, Help
 * and Danger zone, from 1.15.0) and a page for each group of settings. Your
 * data's rows open their screens straight from the hub: Accounts, Import,
 * Export and reports, and Restore from a backup.
 */
export type SelfPage = 'hub' | 'account' | 'alerts' | 'appearance' | 'about';

const PAGE_TITLE: Record<SelfPage, string> = {
  hub: SELF_NAME,
  account: 'Account and security',
  alerts: 'Alerts',
  appearance: 'Appearance',
  about: 'About',
};

/**
 * A page's body. Account is centred on desktops, at settings' width, in the
 * web app too (it lined up with the other tabs' left edge until 1.13.0).
 */
const SECTION = IS_WEB ? 'px-6 pt-2 space-y-4 lg:px-8' : 'px-6 pt-2 space-y-4';

interface ProfileProps {
  onNavigate: (screen: AppScreen) => void;
  onLogout?: () => void;
  page?: SelfPage;
}

/** A setting: icon, name, what it does, and its control. Tappable when it opens something, here or (`href`) in the phone's mail or phone app. */
const Row: React.FC<{ icon: string; iconCls: string; title: string; sub: string; children?: React.ReactNode; onClick?: () => void; href?: string }> =
  ({ icon, iconCls, title, sub, children, onClick, href }) => {
  const inner = (
    <>
      <span className="flex items-center gap-3 min-w-0">
        <span className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${iconCls}`}>
          <span className="material-symbols-outlined icon-fill text-[20px]" aria-hidden="true">{icon}</span>
        </span>
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold text-premium-charcoal">{title}</span>
          <span className="block text-[12px] text-muted-taupe leading-snug">{sub}</span>
        </span>
      </span>
      <span className="shrink-0">{children}</span>
    </>
  );
  if (href) return <a href={href} className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-zen-cream transition-colors">{inner}</a>;
  return onClick
    ? <button onClick={onClick} className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-zen-cream transition-colors">{inner}</button>
    : <div className="flex items-center justify-between gap-3 px-4 py-3.5">{inner}</div>;
};

/** Rows on one card, with hairlines between them. */
const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden divide-y divide-premium-charcoal/[0.06]">
    {children}
  </div>
);

const Toggle: React.FC<{ checked: boolean; onChange: () => void; label: string }> = ({ checked, onChange, label }) => (
  <label className="relative inline-flex items-center cursor-pointer">
    <input type="checkbox" className="sr-only peer" checked={checked} onChange={() => { tick(); onChange(); }} aria-label={label} />
    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-sage"></div>
  </label>
);

/** Who answers the notification question, and where to change the answer. */
const PHONE_OS = IS_IOS ? 'iOS' : 'Android';
const ALLOW_IN_SETTINGS = IS_IOS
  ? 'Allow them in Settings → Notifications → Wall-ette.'
  : "Allow them for Wall-ette in your phone's settings.";

/**
 * What Account → About says after a check (services/appUpdates.ts), naming
 * the phone's store: Google Play, or the App Store on iPhone.
 */
const UPDATE_LINES: Record<UpdateFinding, (store: string, needsIos: string) => string> = {
  latest: () => 'You have the latest version.',
  available: store => `A newer version is on ${store}.`,
  downloading: () => "The update is downloading. You'll be asked to restart when it's ready.",
  ready: () => 'The update has downloaded. Restart to install it.',
  'not-from-play': () => "This copy wasn't installed from Google Play, so it can't update itself. Install Wall-ette from Google Play to get updates.",
  'not-allowed': () => "Google Play can't update apps on this phone right now. Check you're signed in to Google Play and have some free space and battery, then try again.",
  'not-on-store': () => "Wall-ette isn't on the App Store yet. Test builds update through TestFlight.",
  'needs-newer-ios': (_, needsIos) => `A newer version is on the App Store, but it needs iOS ${needsIos} or later. Update your iPhone's software, then check again.`,
  unavailable: store => `Couldn't reach ${store}. Check your connection and try again.`,
};

/** Asks the store again; an update it finds is required, so the blocking screen follows. */
const UpdateCheckButton: React.FC = () => {
  const { checking } = useSyncExternalStore(subscribeUpdates, getUpdateState);
  return (
    <button
      onClick={() => { void checkForUpdate(); }}
      disabled={checking}
      className="px-4 py-2 rounded-full bg-sage-light text-sage text-[13px] font-semibold shadow-soft disabled:opacity-60"
    >
      {checking ? 'Checking…' : 'Check for updates'}
    </button>
  );
};

/** The store's answer to the last check, and what can be done about it. */
const UpdateCheckResult: React.FC = () => {
  const { finding, checking, phase, needsIos } = useSyncExternalStore(subscribeUpdates, getUpdateState);
  if (!finding || checking) return null;
  return (
    <div className="mt-3 flex flex-col items-center gap-2.5">
      <p role="status" className="text-[12px] text-muted-taupe leading-relaxed max-w-[280px]">
        {UPDATE_LINES[finding](onAppStore() ? 'the App Store' : 'Google Play', needsIos)}
      </p>
      {finding === 'available' && phase === 'idle' && (
        <button onClick={() => { void installUpdate(); }} className="px-5 py-2 rounded-full bg-sage text-white text-[13px] font-semibold shadow-soft">
          Update
        </button>
      )}
      {finding === 'ready' && phase === 'ready' && (
        <button onClick={() => { void restartToUpdate(); }} className="px-5 py-2 rounded-full bg-sage text-white text-[13px] font-semibold shadow-soft">
          Restart to update
        </button>
      )}
    </div>
  );
};

// Same strength rules as sign-up (Auth.tsx) — keep in sync.
const PW_RULES: { label: string; test: (s: string) => boolean }[] = [
  { label: '8+ characters', test: s => s.length >= 8 },
  { label: 'Uppercase letter', test: s => /[A-Z]/.test(s) },
  { label: 'Lowercase letter', test: s => /[a-z]/.test(s) },
  { label: 'Number', test: s => /\d/.test(s) },
  { label: 'Special (@$!%*?&)', test: s => /[@$!%*?&]/.test(s) },
];

const Profile: React.FC<ProfileProps> = ({ onNavigate, onLogout, page = 'hub' }) => {
  const { user } = useAuth();
  const {
    dailyLimit, formatWhole, lastLoginTime, transactions, getMonthlyIncome, getMonthlyExpense,
    clearAllTransactions, currency, counted, accounts, cashMoves, profileName, setProfileName,
  } = useWallet();
  // This month's budget lines and Review's questions, for the alerts already due when phone notifications are switched on.
  const budgetLines = useBudgetLines();
  const review = useReviewSummary();
  // Profiles you manage (1.9.0): deleting the account deletes them, from your own wallet.
  const { profiles, active: profileOpen, activeProfile, switchTo } = useProfiles();
  // The name you go by (set-up, from 1.8.0), edited in Account and security.
  const [nameDraft, setNameDraft] = useState(profileName);
  useEffect(() => { setNameDraft(profileName); }, [profileName]);
  const shownName = profileName || user?.email?.split('@')[0] || '';

  const [notesOpen, setNotesOpen] = useState(false);

  // Whose wallet, from the You card (1.15.1).
  const [whoseOpen, setWhoseOpen] = useState(false);

  // ── Danger zone: Clear all history (1.15.0, from Vault's entries) ──
  const [clearOpen, setClearOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const historyCleared = () => {
    setClearOpen(false);
    setNotice('History cleared');
    setTimeout(() => setNotice(''), 3000);
  };

  // ── Phone notifications (Android and iPhone, this device; services/phoneNotifications.ts) ──
  const uid = user?.uid ?? null;
  const phoneOn = useSyncExternalStore(subscribePhoneSwitch, () => (uid ? phoneNotificationsOn(uid) : false));
  const [phoneMsg, setPhoneMsg] = useState('');
  useEffect(() => {
    // Switched on here, but the phone's permission was taken away since.
    if (!phoneOn) return;
    let live = true;
    phonePermission().then(p => {
      if (live) setPhoneMsg(p === 'granted' || p === 'unavailable' ? '' : `${PHONE_OS} isn't letting Wall-ette show notifications. ${ALLOW_IN_SETTINGS}`);
    });
    return () => { live = false; };
  }, [phoneOn]);
  const togglePhone = async () => {
    if (!uid) return;
    if (phoneOn) {
      setPhoneNotificationsOn(uid, false);
      setPhoneMsg('');
      // What the store will charge isn't one of these: its reminder stays.
      void clearPhoneNotes({ keepPlan: true });
      return;
    }
    if (!(await askPhonePermission())) {
      setPhoneMsg(`${PHONE_OS} didn't allow notifications. ${ALLOW_IN_SETTINGS} Then switch this on.`);
      return;
    }
    // Budgets and limits already past count as shown, so switching on
    // doesn't bring a burst of old news; new ones come from now on.
    const now = new Date();
    const money = formatWhole;
    const already = currentAlerts({ counted, budgetLines, dailyLimit, now, money, transactions, accounts, cashMoves, review }).map(a => a.key);
    saveShown(uid, markShown(loadShown(uid), already, now.getTime()));
    setPhoneMsg('');
    setPhoneNotificationsOn(uid, true);
  };

  // ── App updates (Android, from 1.10.0): the phone says when one is out.
  // Not on iPhone: the App Store updates apps by itself, and the app checks
  // the App Store each time it opens (services/appUpdates.ts). ──
  const [updatePermission, setUpdatePermission] = useState<PhonePermission | null>(null);
  const [updateMsg, setUpdateMsg] = useState('');
  useEffect(() => {
    let live = true;
    void phonePermission().then(p => { if (live) setUpdatePermission(p); });
    return () => { live = false; };
  }, [phoneOn]);
  const allowUpdateNotes = async () => {
    const allowed = await askPhonePermission();
    setUpdatePermission(allowed ? 'granted' : await phonePermission());
    setUpdateMsg(allowed ? '' : `${PHONE_OS} didn't allow notifications. ${ALLOW_IN_SETTINGS}`);
  };

  // ── Change password (reauthenticate, then update) ──
  const [pwModal, setPwModal] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwDone, setPwDone] = useState(false);
  const pwRulesOk = PW_RULES.every(r => r.test(pwNew));
  const pwValid = pwRulesOk && pwNew === pwConfirm && pwCurrent.length > 0;

  const openPwModal = () => {
    setPwCurrent(''); setPwNew(''); setPwConfirm('');
    setPwError(''); setPwDone(false); setPwModal(true);
  };

  const changePassword = async () => {
    if (!user?.email || pwBusy || !pwValid) return;
    if (pwNew === pwCurrent) { setPwError('New password must be different from the current one.'); return; }
    setPwBusy(true);
    setPwError('');
    try {
      // Fresh credential proof is required by Firebase before a password change.
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pwCurrent));
      await updatePassword(user, pwNew);
      setPwDone(true);
      setTimeout(() => setPwModal(false), 1800);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setPwError('Current password is incorrect.');
      } else if (code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements') {
        setPwError('New password is too weak. It needs everything in the list above.');
      } else if (code === 'auth/network-request-failed') {
        setPwError("You're offline. Connect to the internet and try again.");
      } else if (code === 'auth/too-many-requests') {
        setPwError('Too many attempts — please try again in a few minutes.');
      } else {
        log.warn('Password change failed');
        setPwError('Could not change the password. Please try again.');
      }
    } finally {
      setPwBusy(false);
    }
  };

  // ── Appearance (device-local preference) ──
  const accentOpen = opens(usePlan().access, 'accent');
  const [themeMode, setThemeModeState] = useState<ThemeMode>(getThemeMode());
  const [customTheme, setCustomTheme] = useState<CustomTheme>(getCustomTheme());
  const pickTheme = (mode: ThemeMode) => {
    setThemeModeState(mode);
    setThemeMode(mode, mode === 'custom' ? customTheme : undefined);
  };
  const updateCustom = (patch: Partial<CustomTheme>) => {
    const next = { ...customTheme, ...patch };
    setCustomTheme(next);
    setThemeModeState('custom');
    setThemeMode('custom', next);
  };

  // ── Biometric unlock (device-local) ──
  const [bioSupported, setBioSupported] = useState(false);
  const [bioOn, setBioOn] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ok = await isBiometricAvailable();
      if (cancelled) return;
      setBioSupported(ok);
      if (user) setBioOn(isBiometricEnabled(user.uid));
    })();
    return () => { cancelled = true; };
  }, [user]);

  const toggleBiometric = async () => {
    if (!user) return;
    if (bioOn) {
      setBiometricEnabled(user.uid, false);
      setBioOn(false);
    } else {
      // Confirm the sensor works before trusting it as an unlock method
      const ok = await authenticateBiometric('Confirm to enable biometric unlock');
      if (ok) { setBiometricEnabled(user.uid, true); setBioOn(true); }
    }
  };

  // ── How long away before the app locks (this device, utils/lockAfter.ts) ──
  const [lockAfter, setLockAfter] = useState(() => (user ? lockAfterSeconds(user.uid) : 0));
  useEffect(() => { if (user) setLockAfter(lockAfterSeconds(user.uid)); }, [user]);
  const chooseLockAfter = (seconds: number) => {
    if (!user || seconds === lockAfter) return;
    tick();
    setLockAfterSeconds(user.uid, seconds);
    setLockAfter(lockAfterSeconds(user.uid));
  };

  // ── Vibration on taps (Android, this device) ──
  const [buzz, setBuzz] = useState(hapticsOn);
  const toggleBuzz = () => { setHapticsOn(!buzz); setBuzz(!buzz); };

  // ── Crash reports (the phone apps, on this device; off until turned on) ──
  const [crashOn, setCrashOn] = useState(crashReportsOn);
  const toggleCrashReports = () => {
    const next = !crashOn;
    setCrashOn(next);
    void setCrashReports(next);
  };

  // ── Two-factor sign-in (TwoFactorSheet) ──
  const [mfaOn, setMfaOn] = useState(false);
  useEffect(() => { if (user) setMfaOn(isTotpEnrolled(user)); }, [user]);
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  // Sharing history: what was shared, with whom, and each change (Home → Shared).
  const [historyOpen, setHistoryOpen] = useState(false);
  // Home's Getting started opens two-factor sign-in's sheet.
  useLayoutEffect(() => { if (page === 'account' && takeSection('twoFactor')) setTwoFactorOpen(true); }, [page]);

  // ── Delete account ──
  // Sign out: changes the cloud refused live only in this session, so signing
  // out would lose them. Warn first, with Try again (services/cloudSaves.ts).
  const unsaved = useSyncExternalStore(subscribeUnsaved, getUnsaved);
  const [outWarn, setOutWarn] = useState(false);
  const signOutNow = () => { setOutWarn(false); if (onLogout) onLogout(); else void signOutOfDevice(); };
  const askSignOut = () => { if (getUnsaved().count > 0) setOutWarn(true); else signOutNow(); };
  const [delOpen, setDelOpen] = useState(false);
  const [delConfirm, setDelConfirm] = useState('');
  const [delPassword, setDelPassword] = useState('');
  const [delTotp, setDelTotp] = useState('');
  const [delResolver, setDelResolver] = useState<MultiFactorResolver | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState('');

  const wipeCloudData = async (uid: string) => {
    // waitForCloud: deletes must finish BEFORE the auth user is removed,
    // otherwise security rules orphan the remaining docs.
    await clearAllTransactions(true);
    // The wallet's settings: its preferences, and from 1.15.0 the ledger's (values, counts, holdings, TDS, the budget plan).
    for (const name of ['preferences', 'ledger']) {
      try { await deleteDoc(doc(db, `users/${uid}/settings/${name}`)); } catch { /* may not exist; forgetProfiles catches any left */ }
    }
    // The wallets you keep for others go with it (1.9.0). Your own wallet is
    // the open one: deleting waits until you switch back to it.
    for (const p of profiles) await deleteProfile(db, uid, p.id);
    // Bank set-ups (1.10.0): layouts only, but the account's.
    try { await deleteBankProfiles(db, uid); } catch { /* best-effort; forgetProfiles catches any left */ }
    try {
      const logs = await getDocs(collection(db, `users/${uid}/security_logs`));
      for (let i = 0; i < logs.docs.length; i += 400) {
        const batch = writeBatch(db);
        logs.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    } catch { /* best-effort */ }
    try { await deleteDoc(doc(db, 'users', uid)); } catch { /* best-effort */ }
  };

  // How deleting is confirmed. An account made with Google or Apple has no
  // password, so with Google or Apple. Apple comes first wherever it's offered,
  // even beside a password: that sign-in also lets Firebase end Wall·ette's
  // access at Apple (App Review Guideline 5.1.1(v)).
  const withApple = signsInWithApple(user);
  const delVia: 'password' | 'apple' | 'google' =
    withApple && appleSignInAvailable() ? 'apple'
    : hasPassword(user) || !signsInWithGoogle(user) ? 'password'
    : 'google';
  useSignInWindow(delOpen && delVia !== 'password');
  // Apple's grant when the two-factor code interrupted the Apple sign-in.
  const delGrant = useRef<AppleGrant>(null);

  const handleDeleteAccount = async () => {
    if (!user || !user.email || delConfirm.toUpperCase() !== 'DELETE' || profileOpen) return;
    setDelBusy(true); setDelError('');
    let grant: AppleGrant = null;
    try {
      if (delResolver) {
        await resolveTotpSignIn(delResolver, delTotp);
        grant = delGrant.current;
      } else {
        try {
          if (delVia === 'password') await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, delPassword));
          else if (delVia === 'apple') grant = await reauthenticateWithApple(user);
          else await reauthenticateWithGoogle(user);
        } catch (e: any) {
          if (isMfaRequiredError(e)) {
            delGrant.current = appleGrantOf(e);
            setDelResolver(mfaResolverFromError(e)); setDelBusy(false); return;
          }
          if (delVia === 'apple') {
            if (!isAppleCancel(e)) setDelError(appleErrorMessage(e));
            setDelBusy(false);
            return;
          }
          if (delVia === 'google') {
            if (!isGoogleCancel(e)) setDelError(googleErrorMessage(e));
            setDelBusy(false);
            return;
          }
          throw e;
        }
      }
      const uid = user.uid;
      try {
        await wipeCloudData(uid);
      } catch {
        throw new Error("Couldn't erase your data from the cloud, so the account wasn't deleted. Check your connection and try again.");
      }
      // Apple's code lasts five minutes, and revoking needs the account: now,
      // just before it goes. Best effort; the modal says where else to stop it.
      if (withApple) await revokeAppleAccess(user, grant);
      await user.delete();
      // Then this device's copy (audit M2); the app reloads to the Auth screen.
      if (withApple) await forgetAppleSession(true);
      await forgetDeletedAccount(uid);
    } catch (e: any) {
      log.warn('Account deletion failed:', e?.code);
      setDelError(e?.code === 'auth/wrong-password' || e?.code === 'auth/invalid-credential'
        ? 'Incorrect password.' : mfaErrorMessage(e));
    } finally {
      setDelBusy(false);
    }
  };

  // ── Derived account info ──
  const memberSince = user?.metadata?.creationTime
    ? new Date(user.metadata.creationTime).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
    : '—';
  const monthlyNet = getMonthlyIncome() - getMonthlyExpense();
  const money = formatWhole;
  const lastSignIn = lastLoginTime
    ? `${lastLoginTime.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${lastLoginTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'just now';
  const themeName = themeMode === 'auto'
    ? 'Matches your phone'
    : `${themeSwatches().find(s => s.id === themeMode)?.name ?? 'Sage'} theme`;
  const plan = usePlan();
  const { startsOn } = useNotices();
  const deleting = deletingSays(plan.entitlement);
  const billedHere = billsOf(plan.entitlement).some(b => b.source === billingStore());
  const chevron = <span className="material-symbols-outlined text-muted-taupe/60 text-[20px]" aria-hidden="true">chevron_right</span>;
  const external = <span className="material-symbols-outlined text-muted-taupe/60 text-[18px]" aria-hidden="true">open_in_new</span>;

  const openDelete = () => {
    setDelOpen(true); setDelConfirm(''); setDelPassword(''); setDelTotp(''); setDelResolver(null); setDelError(''); delGrant.current = null;
  };
  // The Account menu's Danger zone (1.15.1) opens these here, where they live.
  useLayoutEffect(() => {
    if (page !== 'hub') return;
    if (takeSection('deleteAccount')) openDelete();
    else if (takeSection('clearHistory')) setClearOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  // Your data, Settings and Help, as the menu from the top bar has them, then the Danger zone.
  const sections = [
    ...accountSections(onNavigate, {
      account: isNative() && bioOn ? 'Biometric unlock is on' : 'Password, unlock, sign-in',
      appearance: `${themeName}, amounts in ${currency}`,
      // On the web and in the app, plans on or not (1.6.1): everything open until they start.
      plan: membershipLine(plan, startsOn),
    }),
    {
      title: 'Danger zone',
      links: [
        { id: 'clear', title: 'Clear all history', sub: 'Deletes every entry. Asks you to type DELETE first.', icon: 'delete_sweep', tint: 'bg-rose-light text-rose', danger: true, onClick: () => setClearOpen(true) },
        { id: 'delete', title: 'Delete account', sub: 'Removes your account and data', icon: 'no_accounts', tint: 'bg-rose-light text-rose', danger: true, onClick: openDelete },
      ],
    },
  ];

  // Back closes these dialogs first, unless they're busy (utils/backStack.ts).
  useBackHandler(pwModal, () => { if (!pwBusy) setPwModal(false); });
  useBackHandler(delOpen, () => { if (!delBusy) setDelOpen(false); });
  useBackHandler(outWarn, () => setOutWarn(false));

  return (
    <div className="relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl lg:max-w-3xl mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg">
      <Garden />
      {/* Header: Account, or the page's title with a way back */}
      <div className={`flex items-center gap-2 bg-zen-bg/85 backdrop-blur-md px-5 pt-6 pb-3 page-head sticky top-0 z-30${IS_WEB ? ' lg:px-8' : ''}`}>
        {page !== 'hub' && (
          <button
            onClick={() => onNavigate(AppScreen.SELF)}
            className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full text-premium-charcoal hover:bg-white/70 transition-colors"
            aria-label={`Back to ${SELF_NAME}`}
          >
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">arrow_back</span>
          </button>
        )}
        <h2 className={`text-premium-charcoal text-[22px] font-display font-bold tracking-tight leading-tight truncate${IS_WEB ? ' lg:text-[26px]' : ''}`}>{PAGE_TITLE[page]}</h2>
        {/* The web app: the row as tall as the other tabs' top bars, so titles line up */}
        {IS_WEB && <span className="hidden lg:block h-10 w-0 shrink-0" aria-hidden="true" />}
      </div>

      {page === 'hub' && (
        <div className={SECTION}>
          {/* You: a tap opens Whose wallet, to switch or add a profile (the owner, 6 Dec) */}
          <div className="bg-white rounded-[28px] p-5 shadow-raised border border-black/[0.02]">
            <button
              type="button"
              onClick={() => { tick(); setWhoseOpen(true); }}
              aria-haspopup="dialog"
              aria-label={`${shownName}: switch wallet or add a profile`}
              className="w-full flex items-center gap-4 text-left"
            >
              <span className="w-16 h-16 rounded-full bg-sage-light text-sage flex items-center justify-center shadow-soft shrink-0" aria-hidden="true">
                <span className="font-display text-[26px] font-bold uppercase">{(shownName || '?').charAt(0)}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[20px] font-bold text-premium-charcoal truncate">{shownName}</span>
                <span className="block text-[12px] text-muted-taupe truncate">{user?.email}</span>
                {activeProfile && <span className="block text-[12px] font-semibold text-sand-ink truncate">{walletLabel(activeProfile)} is open</span>}
              </span>
              <span className="material-symbols-outlined text-muted-taupe/60 text-[22px]" aria-hidden="true">switch_account</span>
            </button>
            <dl className="mt-5 grid grid-cols-3 divide-x divide-premium-charcoal/[0.08] rounded-2xl bg-zen-bg/70 shadow-pressed py-3">
              <div className="text-center px-2 min-w-0">
                <dt className="text-[11px] text-muted-taupe">Entries</dt>
                <dd className="text-[17px] font-semibold text-premium-charcoal tabular-nums">{transactions.length.toLocaleString('en-IN')}</dd>
              </div>
              <div className="text-center px-2 min-w-0">
                <dt className="text-[11px] text-muted-taupe">This month</dt>
                <dd className={`text-[17px] font-semibold tabular-nums truncate ${monthlyNet >= 0 ? 'text-sage' : 'text-rose'}`}>
                  {monthlyNet >= 0 ? '+' : '−'}{money(Math.abs(monthlyNet))}
                </dd>
              </div>
              <div className="text-center px-2 min-w-0">
                <dt className="text-[11px] text-muted-taupe">Member since</dt>
                <dd className="text-[17px] font-semibold text-premium-charcoal">{memberSince}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-muted-taupe text-center">Last signed in {lastSignIn}</p>
          </div>

          <AccountLinks sections={sections} label="Account" />

          <button
            onClick={askSignOut}
            className="w-full bg-white text-rose py-3.5 rounded-3xl font-semibold text-[14px] shadow-soft border border-rose/15 flex items-center justify-center gap-2"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">logout</span>
            Sign out
          </button>
        </div>
      )}

      {page === 'account' && (
        <div className={SECTION}>
          <Card>
            <div className="px-4 py-3.5">
              <label htmlFor="your-name" className="block text-[14px] font-semibold text-premium-charcoal">Your name</label>
              <span className="block text-[12px] text-muted-taupe leading-snug mb-2">Shown to friends when you split costs, and used to spot transfers between your own accounts.</span>
              <input
                id="your-name"
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                onBlur={() => { if (nameDraft.trim() !== profileName) setProfileName(nameDraft); }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                maxLength={40}
                autoComplete="name"
                placeholder={user?.email?.split('@')[0] ?? 'Your name'}
                enterKeyHint="done"
                className="w-full bg-zen-bg border border-black/[0.06] rounded-2xl px-4 py-2.5 text-[15px] text-premium-charcoal placeholder:text-muted-taupe/70 focus:outline-none focus:ring-2 focus:ring-sage/30"
              />
            </div>
          </Card>
          <Card>
            {isNative() && (
              <Row icon="fingerprint" iconCls="bg-sage-light text-sage" title="Biometric unlock"
                   sub={bioSupported ? 'Use your fingerprint or face to unlock Wall-ette' : 'No fingerprint or face is set up on this phone'}>
                {bioSupported && <Toggle checked={bioOn} onChange={toggleBiometric} label="Biometric unlock" />}
              </Row>
            )}
            {isNative() && (
              <div className="px-4 py-3.5">
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 bg-sand-light text-sand-ink">
                    <span className="material-symbols-outlined icon-fill text-[20px]" aria-hidden="true">timer</span>
                  </span>
                  <span className="min-w-0">
                    <span id="lock-after-title" className="block text-[14px] font-semibold text-premium-charcoal">Lock after you leave</span>
                    <span className="block text-[12px] text-muted-taupe leading-snug">
                      {lockAfter === LOCK_NEVER
                        ? "This test build doesn't lock when you leave it. Pick a time to try the lock."
                        : lockAfter === 0
                          ? 'Wall-ette locks as soon as you leave it.'
                          : `Back within ${lockAfterWords(lockAfter)}, you carry on without unlocking.`}
                    </span>
                  </span>
                </span>
                <div role="radiogroup" aria-labelledby="lock-after-title" className="mt-3 flex flex-wrap gap-2">
                  {lockAfterChoices().map(sec => {
                    const on = sec === lockAfter;
                    return (
                      <button
                        key={sec}
                        role="radio"
                        aria-checked={on}
                        aria-label={lockAfterWords(sec)}
                        onClick={() => chooseLockAfter(sec)}
                        className={`px-3.5 py-2 rounded-full text-[12px] font-semibold transition-all min-h-[36px] ${
                          on ? 'bg-sage text-white shadow-soft' : 'bg-zen-bg text-muted-taupe shadow-pressed hover:text-premium-charcoal'
                        }`}
                      >
                        {lockAfterChip(sec)}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-muted-taupe">
                  Five minutes at most.{__QA_BUILD__ ? '' : ' Once Wall-ette has been closed, opening it always asks to unlock.'}
                </p>
              </div>
            )}
            {hasPassword(user) && (
              <Row icon="password" iconCls="bg-lavender-light text-lavender" title="Change password"
                   sub="Enter your current password, then a new one" onClick={openPwModal}>
                {chevron}
              </Row>
            )}
            <Row icon="shield_lock" iconCls="bg-blue-zen-light text-blue-zen" title="Two-factor sign-in"
                 sub="A code from an authenticator app"
                 onClick={() => setTwoFactorOpen(true)}>
              <span className={`text-[11px] font-semibold px-3 py-1.5 rounded-full ${mfaOn ? 'bg-sage-light text-sage' : 'bg-zen-bg text-muted-taupe shadow-pressed'}`}>{mfaOn ? 'On' : 'Off'}</span>
              {chevron}
            </Row>
            <Row icon="history" iconCls="bg-sand-light text-sand-ink" title="Sharing history"
                 sub="What you shared, with whom, and every change"
                 onClick={() => setHistoryOpen(true)}>
              {chevron}
            </Row>
            {crashReportsSupported() && (
              <Row icon="bug_report" iconCls="bg-sand-light text-sand-ink" title="Crash reports"
                   sub="Off unless you turn them on. Errors then go to Firebase Crashlytics, never your transactions">
                <Toggle checked={crashOn} onChange={toggleCrashReports} label="Send crash reports" />
              </Row>
            )}
          </Card>
          <p className="text-[12px] text-muted-taupe px-1">
            Signed in as {user?.email}{signInMethodsText(user?.providerData?.map(p => p.providerId) ?? [])}. Last signed in {lastSignIn}.
          </p>

        </div>
      )}

      {page === 'alerts' && (
        <div className={SECTION}>
          {isNative() && (
            <Card>
              <Row icon="notifications_active" iconCls="bg-ocean-light text-ocean" title="Phone notifications"
                   sub={`${opens(plan.access, 'recurring') ? 'Bills due tomorrow, budgets' : 'Budgets'}, your daily limit and reminders: counting your cash, Review's questions. Made on this phone; nothing is sent.`}>
                <Toggle checked={phoneOn} onChange={() => { void togglePhone(); }} label="Phone notifications" />
              </Row>
              {phoneMsg && <p className="px-4 py-3 text-[12px] text-rose leading-snug" role="status">{phoneMsg}</p>}
              {!IS_IOS && (
                <Row icon="system_update" iconCls="bg-sage-light text-sage" title="App updates"
                     sub="Your phone says when a new version is out. You need each one to keep going.">
                  {updatePermission === 'granted'
                    ? <span className="text-[12px] font-semibold text-sage">On</span>
                    : (
                      <button onClick={() => { void allowUpdateNotes(); }} className="px-4 py-2 rounded-full bg-sage-light text-sage text-[13px] font-semibold">
                        Allow
                      </button>
                    )}
                </Row>
              )}
              {!IS_IOS && updateMsg && <p className="px-4 py-3 text-[12px] text-rose leading-snug" role="status">{updateMsg}</p>}
            </Card>
          )}
          {!isNative() && (
            <Card>
              <Row icon="notifications" iconCls="bg-rose-light text-rose" title="In the bell"
                   sub="Budget alerts, reminders and Review's questions show in the bell at the top. Phone notifications come with the Android and iPhone apps." />
            </Card>
          )}
          <p className="text-[12px] text-muted-taupe px-1 leading-relaxed">
            Budget alerts come from your budgets and daily spend limit, set in{' '}
            <button onClick={() => onNavigate(AppScreen.GOALS)} className="font-semibold text-sage underline underline-offset-2">Vault › Budget</button>.
          </p>
        </div>
      )}

      {page === 'appearance' && (
        <div className={SECTION}>
          <Card>
            <Row icon="brightness_auto" iconCls="bg-ocean-light text-ocean" title="Match your phone" sub="Light or dark, as your phone is set">
              <Toggle checked={themeMode === 'auto'} onChange={() => pickTheme(themeMode === 'auto' ? 'sage' : 'auto')} label="Match system theme" />
            </Row>
            <div className={`px-4 py-4 ${themeMode === 'auto' ? 'opacity-40 pointer-events-none' : ''}`}>
              <div className="grid grid-cols-3 gap-2.5">
                {themeSwatches().map(s => (
                  <button
                    key={s.id}
                    // Your own accent colour is Essential's; the presets are on every plan.
                    onClick={() => (s.id === 'custom' && !accentOpen ? openPlans('accent') : pickTheme(s.id))}
                    aria-pressed={themeMode === s.id}
                    aria-label={s.id === 'custom' && !accentOpen ? `${s.name}: your own accent colour is in Essential` : undefined}
                    className={`rounded-2xl p-2.5 border text-left transition-all shadow-soft ${themeMode === s.id ? 'border-sage ring-2 ring-sage/40' : 'border-black/[0.08]'}`}
                    style={{ background: s.bg }}
                  >
                    <span className="flex items-center gap-1 mb-1.5">
                      <span className="w-4 h-4 rounded-full border border-premium-charcoal/[0.12]" style={{ background: s.accent }} />
                      <span className="w-2.5 h-2.5 rounded-full opacity-60" style={{ background: s.ink }} />
                    </span>
                    <span className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: s.ink }}>
                      {s.name}
                      {s.id === 'custom' && !accentOpen && <span className="material-symbols-outlined text-[13px]" aria-hidden="true">lock</span>}
                    </span>
                  </button>
                ))}
              </div>
              {themeMode === 'custom' && accentOpen && (
                <div className="mt-4 flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="color"
                      value={customTheme.accent}
                      onChange={e => updateCustom({ accent: e.target.value })}
                      className="w-9 h-9 rounded-xl border border-premium-charcoal/[0.12] bg-transparent cursor-pointer p-0.5"
                      aria-label="Custom accent color"
                    />
                    <span className="text-[12px] text-muted-taupe">Accent color</span>
                  </label>
                  <div className="flex rounded-xl overflow-hidden border border-black/[0.08] text-[11px] font-semibold">
                    <button onClick={() => updateCustom({ dark: false })} className={`px-3 py-1.5 transition-colors ${!customTheme.dark ? 'bg-sage text-white' : 'text-muted-taupe'}`}>Light</button>
                    <button onClick={() => updateCustom({ dark: true })} className={`px-3 py-1.5 transition-colors ${customTheme.dark ? 'bg-sage text-white' : 'text-muted-taupe'}`}>Dark</button>
                  </div>
                </div>
              )}
            </div>
          </Card>
          <Card>
            <Row icon="currency_exchange" iconCls="bg-sand-light text-sand-ink" title="Show amounts in" sub="Converted at live exchange rates; saved in INR">
              <CurrencySelector />
            </Row>
            {isNative() && (
              <Row icon="vibration" iconCls="bg-lavender-light text-lavender" title="Vibration" sub="A light tap when you switch tabs, save or remove">
                <Toggle checked={buzz} onChange={toggleBuzz} label="Vibration" />
              </Row>
            )}
          </Card>
          {/* The free rates' terms ask for this credit, where the rates are used. */}
          <p className="text-[11px] text-muted-taupe px-1">
            <button type="button" onClick={() => window.open('https://www.exchangerate-api.com', '_blank', 'noopener,noreferrer')} className="underline underline-offset-2">
              Rates By Exchange Rate API
            </button>
          </p>
        </div>
      )}

      {page === 'about' && (
        <div className={SECTION}>
          <div className="bg-white rounded-[28px] p-6 shadow-raised border border-black/[0.02] flex flex-col items-center text-center">
            <BrandIcon size={64} className="drop-shadow-sm" />
            <h3 className="mt-4"><Wordmark height={26} /></h3>
            <p className="mt-1.5 text-[13px] font-medium text-muted-taupe">{TAGLINE}</p>
            <p className="mt-1 text-[12px] text-muted-taupe tabular-nums">Version {__APP_VERSION__} ({__APP_BUILD__})</p>
            {isNative() && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button onClick={() => setNotesOpen(true)} className="px-4 py-2 rounded-full bg-sage-light text-sage text-[13px] font-semibold shadow-soft">
                  What's new
                </button>
                {updatesSupported() && <UpdateCheckButton />}
              </div>
            )}
            {isNative() && updatesSupported() && <UpdateCheckResult />}
          </div>
          {__QA_BUILD__ && (
            <Card>
              <div className="px-4 py-3.5">
                <p className="text-[14px] font-semibold text-premium-charcoal">Preview a plan</p>
                <p className="text-[12px] text-muted-taupe leading-snug">Test build only: pretend paid plans are on, without the server or Google Play.</p>
                <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Preview a plan">
                  {([null, ...PREVIEWS] as (Preview | null)[]).map(p => (
                    <button
                      key={p ?? 'off'}
                      role="radio"
                      aria-checked={plan.preview === p}
                      onClick={() => setPreview(p)}
                      className={`px-3 py-1.5 rounded-full text-[12px] font-semibold border transition-colors ${plan.preview === p ? 'bg-sage text-white border-sage' : 'border-black/[0.1] text-muted-taupe'}`}
                    >
                      {p === null ? 'Off' : p === 'free' ? 'Free' : p === 'essential-after-plus' ? 'Essential after Plus' : p === 'plus' ? 'Plus' : p === 'free-month' ? 'Trial month ending' : 'Essential'}
                    </button>
                  ))}
                </div>
              </div>
            </Card>
          )}
          <Card>
            <Row icon="policy" iconCls="bg-sand-light text-sand-ink" title="Privacy policy" sub="How your data is handled"
                 onClick={() => window.open(PRIVACY_URL, '_blank')}>
              {external}
            </Row>
            <Row icon="gavel" iconCls="bg-sage-light text-sage" title="Terms and conditions" sub="The agreement you accepted"
                 onClick={() => window.open(TERMS_URL, '_blank')}>
              {external}
            </Row>
            <Row icon="code" iconCls="bg-lavender-light text-lavender" title="Open-source software" sub="What the app is built with"
                 onClick={() => onNavigate(AppScreen.SELF_OPEN_SOURCE)}>
              {chevron}
            </Row>
          </Card>
          <Card>
            <Row icon="mail" iconCls="bg-ocean-light text-ocean" title="Email" sub={SUPPORT_EMAIL} href={`mailto:${SUPPORT_EMAIL}`}>
              {external}
            </Row>
            <Row icon="call" iconCls="bg-sage-light text-sage" title="Phone" sub={`${SUPPORT_PHONE} · ${SUPPORT_HOURS}`} href={SUPPORT_PHONE_URL}>
              {external}
            </Row>
            <Row icon="business" iconCls="bg-sand-light text-sand-ink" title="Office" sub={OFFICE_ADDRESS} />
          </Card>
          <p className="text-[12px] text-muted-taupe px-1 leading-relaxed">
            Made by {MAKER} in Mumbai. Backed by SERNET. {BACKER_ROLE}
          </p>
        </div>
      )}

      {notesOpen && <WhatsNewSheet notes={latestNotes(__APP_BUILD__, notesFor(PLATFORM))} onClose={() => setNotesOpen(false)} />}

      {clearOpen && <ClearHistory onClose={() => setClearOpen(false)} onCleared={historyCleared} />}
      {whoseOpen && <ProfilesSheet onClose={() => setWhoseOpen(false)} />}
      {notice && (
        <div role="status" className="fixed bottom-[calc(var(--nav-bottom)_+_5.5rem)] left-1/2 -translate-x-1/2 bg-premium-charcoal text-white text-xs font-medium px-5 py-3 rounded-full shadow-float z-[100] animate-slide-up max-w-[90%] text-center">
          {notice}
        </div>
      )}

      {twoFactorOpen && <TwoFactorSheet onClose={() => setTwoFactorOpen(false)} onChange={setMfaOn} />}
      {historyOpen && <SharingHistorySheet onClose={() => setHistoryOpen(false)} />}

      {/* ── Change password modal ── */}
      {pwModal && (
        <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[100]" onClick={() => !pwBusy && setPwModal(false)}>
          <div className="bg-white w-full max-w-[430px] rounded-t-[32px] md:rounded-[32px] px-6 pt-6 pb-[calc(1.5rem_+_var(--sab))] animate-slide-up max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-display font-bold text-premium-charcoal">Change password</h3>
              <button onClick={() => setPwModal(false)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center" disabled={pwBusy} aria-label="Close">
                <span className="material-symbols-outlined text-muted-taupe">close</span>
              </button>
            </div>

            {pwDone ? (
              <div className="p-5 bg-sage-light/40 border border-sage/20 rounded-2xl text-center">
                <span className="material-symbols-outlined text-sage text-[36px] mb-1">check_circle</span>
                <p className="text-[14px] font-semibold text-premium-charcoal">Password changed</p>
                <p className="text-[12px] text-muted-taupe mt-1">Use the new password from your next sign-in.</p>
              </div>
            ) : (
              <>
                {pwError && <div className="mb-4 p-3 bg-rose-light/40 border border-rose/20 rounded-xl text-rose text-xs font-medium leading-relaxed">{pwError}</div>}

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-muted-taupe uppercase tracking-wider mb-1.5 ml-2">Current password</label>
                    <input type="password" value={pwCurrent} onChange={e => setPwCurrent(e.target.value)}
                           autoComplete="current-password" autoFocus
                           className="w-full bg-zen-bg rounded-2xl px-5 py-3.5 text-premium-charcoal text-sm outline-none focus:ring-1 focus:ring-sage border border-transparent focus:border-sage/30 transition-all"
                           placeholder="••••••••" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-muted-taupe uppercase tracking-wider mb-1.5 ml-2">New password</label>
                    <input type="password" value={pwNew} onChange={e => setPwNew(e.target.value)}
                           autoComplete="new-password"
                           className="w-full bg-zen-bg rounded-2xl px-5 py-3.5 text-premium-charcoal text-sm outline-none focus:ring-1 focus:ring-sage border border-transparent focus:border-sage/30 transition-all"
                           placeholder="••••••••" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-muted-taupe uppercase tracking-wider mb-1.5 ml-2">Confirm new password</label>
                    <input type="password" value={pwConfirm} onChange={e => setPwConfirm(e.target.value)}
                           autoComplete="new-password"
                           className="w-full bg-zen-bg rounded-2xl px-5 py-3.5 text-premium-charcoal text-sm outline-none focus:ring-1 focus:ring-sage border border-transparent focus:border-sage/30 transition-all"
                           placeholder="••••••••" />
                    {pwConfirm.length > 0 && pwNew !== pwConfirm && (
                      <p className="text-[11px] text-rose mt-1.5 ml-2">Passwords don't match yet.</p>
                    )}
                  </div>
                </div>

                {/* Live strength checklist (same rules as sign-up) */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 mt-4 mb-5 px-1">
                  {PW_RULES.map(r => {
                    const ok = r.test(pwNew);
                    return (
                      <div key={r.label} className="flex items-center gap-1.5">
                        <span className={`material-symbols-outlined text-[14px] ${ok ? 'text-sage' : 'text-muted-taupe/50'}`}>
                          {ok ? 'check_circle' : 'radio_button_unchecked'}
                        </span>
                        <span className={`text-[11px] ${ok ? 'text-premium-charcoal' : 'text-muted-taupe'}`}>{r.label}</span>
                      </div>
                    );
                  })}
                </div>

                <button
                  onClick={changePassword}
                  disabled={pwBusy || !pwValid}
                  className="w-full bg-sage text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  {pwBusy ? 'Updating…' : 'Update Password'}
                </button>
                <p className="text-[10px] text-muted-taupe text-center mt-3 leading-relaxed">
                  Forgot the current one? Sign out and use "Forgot Password?" on the login screen.
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Sign out with changes that didn't save ── */}
      {outWarn && (
        <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[100]" onClick={() => setOutWarn(false)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="sign-out-unsaved-title"
            aria-describedby="sign-out-unsaved-text"
            className="bg-white w-full max-w-[430px] rounded-t-[32px] md:rounded-[32px] px-6 pt-6 pb-[calc(1.5rem_+_var(--sab))] animate-slide-up"
            onClick={e => e.stopPropagation()}
          >
            <h3 id="sign-out-unsaved-title" className="text-lg font-display font-bold text-premium-charcoal mb-2">
              {unsaved.count === 0 ? 'Everything saved' : `${unsaved.count} change${unsaved.count === 1 ? '' : 's'} didn't save`}
            </h3>
            <p id="sign-out-unsaved-text" className="text-[13px] text-muted-taupe leading-relaxed mb-5">
              {unsaved.count === 0
                ? 'Your account has all your changes now. You can sign out.'
                : `Your account hasn't accepted ${unsaved.count === 1 ? 'it' : 'them'}. If you sign out now, ${unsaved.count === 1 ? "it's" : "they're"} lost. Try sending ${unsaved.count === 1 ? 'it' : 'them'} again first.`}
            </p>
            {unsaved.count > 0 && (
              <button
                onClick={retryUnsaved}
                disabled={unsaved.retrying}
                className="w-full bg-sage text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-60 mb-2"
              >
                {unsaved.retrying ? 'Sending…' : 'Try again'}
              </button>
            )}
            <button
              onClick={signOutNow}
              className={`w-full py-3.5 rounded-2xl font-semibold active:scale-[0.98] transition-all mb-2 ${unsaved.count === 0 ? 'bg-sage text-white shadow-soft' : 'bg-white text-rose border border-rose/20'}`}
            >
              {unsaved.count === 0 ? 'Sign out' : 'Sign out anyway'}
            </button>
            <button onClick={() => setOutWarn(false)} className="w-full text-muted-taupe py-2 text-xs font-medium uppercase tracking-wider hover:text-premium-charcoal">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Delete account modal ── */}
      {delOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[100]" onClick={() => !delBusy && setDelOpen(false)}>
          <div className="bg-white w-full max-w-[430px] rounded-t-[32px] md:rounded-[32px] px-6 pt-6 pb-[calc(1.5rem_+_var(--sab))] animate-slide-up" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-display font-bold text-rose mb-2">Delete account</h3>
            <p className="text-[12px] text-muted-taupe leading-relaxed mb-4">
              This permanently erases your account and every transaction from the cloud
              {profiles.length > 0 && <>, with the profiles you manage ({profiles.map(p => p.name).join(', ')}) and their wallets</>}.
              There is no undo. Consider exporting a backup first.
            </p>
            {profileOpen && (
              <div className="mb-4 p-3 bg-sand-light/70 rounded-xl text-[12px] text-premium-charcoal leading-relaxed">
                You're in {activeProfile ? `${activeProfile.name}'s wallet` : 'a profile'}. Switch to your own to delete your account.
                <button onClick={() => { setDelOpen(false); switchTo(null); }} className="block mt-1.5 font-semibold text-sage">
                  Switch to your wallet
                </button>
              </div>
            )}
            {deleting.billed && (
              <div className="mb-4 p-3 bg-sand-light/70 rounded-xl text-[12px] text-premium-charcoal leading-relaxed">
                {deleting.billed}
                {billedHere && (
                  <button onClick={() => { void manageSubscription(); }} className="block mt-1.5 font-semibold text-sage">
                    {billingStore() === 'apple' ? 'Open your subscriptions' : 'Open Google Play subscriptions'}
                  </button>
                )}
              </div>
            )}
            {deleting.given && (
              <div className="mb-4 p-3 bg-sand-light/70 rounded-xl text-[12px] text-premium-charcoal leading-relaxed">{deleting.given}</div>
            )}
            {delError && <div className="mb-4 p-3 bg-rose-light/40 border border-rose/20 rounded-xl text-rose text-xs font-medium leading-relaxed">{delError}</div>}

            {delResolver ? (
              <>
                <p className="text-[12px] text-muted-taupe mb-2">Enter your authenticator code to confirm:</p>
                <input type="text" inputMode="numeric" maxLength={6} value={delTotp}
                       onChange={e => setDelTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                       className="w-full text-center bg-zen-bg rounded-2xl px-5 py-3.5 text-xl tracking-[0.5em] font-mono outline-none focus:ring-1 focus:ring-rose mb-4"
                       placeholder="000000" />
              </>
            ) : (
              <>
                <input type="text" value={delConfirm} onChange={e => setDelConfirm(e.target.value)}
                       className="w-full bg-zen-bg rounded-2xl px-5 py-3.5 text-sm outline-none focus:ring-1 focus:ring-rose mb-3"
                       placeholder='Type "DELETE" to confirm' />
                {delVia === 'password' ? (
                  <input type="password" value={delPassword} onChange={e => setDelPassword(e.target.value)}
                         className="w-full bg-zen-bg rounded-2xl px-5 py-3.5 text-sm outline-none focus:ring-1 focus:ring-rose mb-4"
                         placeholder="Your password" />
                ) : (
                  <p className="text-[12px] text-muted-taupe mb-4">{delVia === 'apple' ? 'Apple' : 'Google'} will ask you to confirm it's you.</p>
                )}
                {withApple && delVia !== 'apple' && (
                  <p className="text-[12px] text-muted-taupe leading-relaxed mb-4">
                    Your Apple Account keeps Wall·ette on its list until you remove it there: on an iPhone, Settings → your name → Sign in with Apple.
                  </p>
                )}
              </>
            )}

            <button
              onClick={handleDeleteAccount}
              disabled={delBusy || !!profileOpen || (delResolver ? delTotp.length < 6 : (delConfirm.toUpperCase() !== 'DELETE' || (delVia === 'password' && delPassword.length === 0)))}
              className="w-full bg-rose text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50 mb-2"
            >
              {delBusy ? 'Deleting…' : 'Permanently Delete Everything'}
            </button>
            <button onClick={() => setDelOpen(false)} disabled={delBusy}
                    className="w-full text-muted-taupe py-2 text-xs font-medium uppercase tracking-wider hover:text-premium-charcoal">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Profile;
