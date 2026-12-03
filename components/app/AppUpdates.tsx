import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { checkForUpdate, checkIfDue, closeBanner, getUpdateState, onAppStore, restartToUpdate, subscribe, updateNow } from '../../services/appUpdates';
import { markSeen, notesFor, notesToShow, readSeenVersion, type ReleaseNote } from '../../services/releaseNotes';
import { deployedBuild, isStale, WEB_MIN_GAP_MS, WEB_RECHECK_MS } from '../../services/webVersion';
import WhatsNewSheet from '../account/WhatsNewSheet';
import NotifyAskSheet, { askedToNotify, markAskedToNotify } from './NotifyAskSheet';
import { askPhonePermission, phonePermission } from '../../services/phoneNotifier';
import { BrandIcon } from '../ui/Brand';
import { SplashGarden } from '../ui/Decor';

/** Lets the unlocked screen settle before Google's update dialog can appear. */
const CHECK_DELAY_MS = 1500;

interface AppUpdatesProps {
  /** The user signed in during this run, rather than resuming a saved session. */
  signedInThisRun: boolean;
}

/**
 * Mounted with the main screen, so it runs at start-up and after every
 * unlock: shows "What's new" once after an update, checks Google Play (the
 * App Store on iPhone) for a newer version (services/appUpdates.ts), again
 * when the app comes back to the front after a while, and shows the blocking
 * "Time to update" screen when there is one: every update is required. Then,
 * once per Android phone, it asks to allow notifications, so the phone can
 * say when an update is out (not on the run that signed in, which has set-up
 * to go through; not on iPhone, where the App Store updates apps by itself).
 * In the web app, a tab opened before the last deploy gets the same screen
 * with a Reload button (services/webVersion.ts).
 */
const AppUpdates: React.FC<AppUpdatesProps> = ({ signedInThisRun }) => {
  const update = useSyncExternalStore(subscribe, getUpdateState);
  const [notes, setNotes] = useState<ReleaseNote[]>([]);
  const [webStale, setWebStale] = useState(false);
  const [askNotify, setAskNotify] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const pending = notesToShow(readSeenVersion(), __APP_BUILD__, signedInThisRun, notesFor(Capacitor.getPlatform()));
    if (pending.length) setNotes(pending);
    else markSeen(__APP_BUILD__);
    const timer = setTimeout(() => { void checkForUpdate(); }, CHECK_DELAY_MS);
    // With the app lock off the main screen stays mounted, so ask again on the way back.
    const resumed = App.addListener('resume', () => { void checkIfDue(); });
    return () => {
      clearTimeout(timer);
      void resumed.then(h => h.remove());
    };
    // Once per mount: signedInThisRun only matters for the first decision.
  }, []);

  // The web app: asks which build is out, at start, when the tab comes back
  // into view and every half hour.
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    let live = true;
    let last = 0;
    const ask = async () => {
      if (Date.now() - last < WEB_MIN_GAP_MS) return;
      last = Date.now();
      const deployed = await deployedBuild();
      if (live && isStale(__WEB_BUILD__, deployed)) setWebStale(true);
    };
    const onView = () => { if (document.visibilityState === 'visible') void ask(); };
    const first = setTimeout(() => { void ask(); }, CHECK_DELAY_MS);
    const every = setInterval(() => { void ask(); }, WEB_RECHECK_MS);
    document.addEventListener('visibilitychange', onView);
    window.addEventListener('focus', onView);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(every);
      document.removeEventListener('visibilitychange', onView);
      window.removeEventListener('focus', onView);
    };
  }, []);

  // After "What's new": allow notifications? Once per phone, and only while
  // Android would still ask (13+, not answered). The sheet is about update
  // and payment notifications, which iPhones don't get: there, Account →
  // Alerts → Phone notifications asks when it's switched on.
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || signedInThisRun || notes.length > 0 || askedToNotify()) return;
    let live = true;
    void phonePermission().then(p => {
      if (!live) return;
      if (p === 'prompt') setAskNotify(true);
      else markAskedToNotify();
    });
    return () => { live = false; };
  }, [notes.length, signedInThisRun]);
  const closeAsk = (allow: boolean) => {
    markAskedToNotify();
    setAskNotify(false);
    if (allow) void askPhonePermission();
  };

  const closeNotes = () => {
    markSeen(__APP_BUILD__);
    setNotes([]);
  };

  if (webStale) {
    return <UpdateRequired reload downloaded={false} busy={false} error={null} onUpdate={() => window.location.reload()} />;
  }

  if (update.phase === 'required') {
    return (
      <UpdateRequired
        appStore={onAppStore()}
        downloaded={update.requiredVia === 'restart'}
        busy={update.busy}
        error={update.error}
        onUpdate={() => { void updateNow(); }}
      />
    );
  }

  return (
    <>
      {(update.phase === 'ready' || update.phase === 'installing') && !update.bannerClosed && (
        <UpdateReadyBanner
          installing={update.phase === 'installing'}
          error={update.error}
          onRestart={() => { void restartToUpdate(); }}
          onClose={closeBanner}
        />
      )}
      {notes.length > 0 && <WhatsNewSheet notes={notes} onClose={closeNotes} />}
      {notes.length === 0 && askNotify && <NotifyAskSheet onAllow={() => closeAsk(true)} onLater={() => closeAsk(false)} />}
    </>
  );
};

interface UpdateReadyBannerProps {
  installing: boolean;
  error: string | null;
  onRestart: () => void;
  onClose: () => void;
}

/** A downloaded update waits for a restart. Sits above the bottom bar, like the install banner. */
export const UpdateReadyBanner: React.FC<UpdateReadyBannerProps> = ({ installing, error, onRestart, onClose }) => (
  <div role="status" className="fixed bottom-[calc(var(--nav-bottom)_+_4.5rem)] left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-32px)] max-w-[398px] animate-slide-up">
    <div className="bg-premium-charcoal rounded-3xl shadow-2xl p-4 flex items-center gap-3">
      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sage to-sage/80 flex items-center justify-center shrink-0">
        <span className="material-symbols-outlined text-white text-[22px]">system_update</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-white text-[13px] font-semibold leading-tight">Update ready</p>
        <p className={`text-[10px] leading-snug mt-0.5 ${error ? 'text-rose' : 'text-white/60'}`}>
          {error ?? 'Restart Wall-ette to finish installing'}
        </p>
      </div>
      <button
        onClick={onRestart}
        disabled={installing}
        className="bg-sage text-white text-[11px] font-bold uppercase tracking-wider px-3.5 py-2.5 rounded-2xl shrink-0 active:scale-95 transition-transform disabled:opacity-60"
      >
        {installing ? 'Restarting…' : 'Restart'}
      </button>
      <button
        onClick={onClose}
        disabled={installing}
        className="w-7 h-7 rounded-full bg-white/10 text-white/60 flex items-center justify-center shrink-0 hover:bg-white/20"
        aria-label="Not now"
      >
        <span className="material-symbols-outlined text-[16px]">close</span>
      </button>
    </div>
  </div>
);

interface UpdateRequiredProps {
  /** The web app: a newer version is out; the button reloads the page. */
  reload?: boolean;
  /** The iPhone app: the button opens Wall-ette's App Store page. */
  appStore?: boolean;
  /** The update has already downloaded; the button restarts to install it. */
  downloaded: boolean;
  busy: boolean;
  error: string | null;
  onUpdate: () => void;
}

/** Covers the whole app until a required update is installed. */
export const UpdateRequired: React.FC<UpdateRequiredProps> = ({ reload = false, appStore = false, downloaded, busy, error, onUpdate }) => (
  <div
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="update-required-title"
    aria-describedby="update-required-text"
    className="fixed inset-0 z-[200] bg-zen-bg flex justify-center pt-[var(--sat)] pb-[var(--sab)]"
  >
    <div className="relative w-full max-w-[430px] flex flex-col items-center justify-center overflow-hidden px-8 text-center">
      <SplashGarden />

      <div className="relative inline-flex items-center justify-center mb-6">
        <BrandIcon size={80} className="drop-shadow-md" />
        <div className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-white shadow-md flex items-center justify-center border-2 border-sage-light">
          <span className="material-symbols-outlined text-sage text-[16px]" aria-hidden="true">{reload ? 'refresh' : 'system_update'}</span>
        </div>
      </div>
      <h1 id="update-required-title" className="text-premium-charcoal font-display text-2xl font-bold mb-2">Time to update</h1>
      <p id="update-required-text" className="text-muted-taupe text-[14px] leading-relaxed max-w-[280px] mx-auto mb-8">
        {reload
          ? 'A new version of Wall-ette is out. Reload the page to keep going. Your data stays safe in your account.'
          : downloaded
            ? 'This version of Wall-ette is out of date, and the update has downloaded. Restart to finish installing it. Your data stays safe in your account.'
            : `This version of Wall-ette is out of date. Update it from ${appStore ? 'the App Store' : 'Google Play'} to keep going. Your data stays safe in your account.`}
      </p>
      {error && <p className="mb-4 text-rose text-xs font-medium">{error}</p>}
      <button
        onClick={onUpdate}
        disabled={busy}
        className="w-full bg-sage text-white py-4 rounded-2xl text-lg font-semibold shadow-soft hover:bg-sage/90 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {reload
          ? 'Reload'
          : downloaded
            ? (busy ? 'Restarting…' : 'Restart to update')
            : appStore
              ? 'Update in the App Store'
              : (busy ? 'Opening Google Play…' : 'Update now')}
      </button>
    </div>
  </div>
);

export default AppUpdates;
