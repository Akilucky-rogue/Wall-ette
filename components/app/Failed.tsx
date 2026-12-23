import React from 'react';
import { FileNotLoaded } from '../../services/screenFiles';
import { IS_WEB } from '../../utils/platform';
import { SUPPORT_EMAIL } from '../../utils/site';
import { BrandIcon, Mascot } from '../ui/Brand';
import { ErrorBoundary } from './ErrorBoundary';

/**
 * What shows in place of something that failed (24 Dec 2026 review): what
 * happened, that nothing was lost, and the way on. Plain on purpose, with
 * nothing here that could fail for the same reason.
 */
const main = 'w-full bg-sage text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all';
const second = 'w-full bg-white border border-sage-border text-premium-charcoal py-3 rounded-2xl text-[15px] font-semibold shadow-sm active:scale-[0.98] transition-all';

const WriteToUs: React.FC = () => (
  <p className="mt-5 text-[13px] text-muted-taupe">
    Keeps happening? <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-sage underline underline-offset-2">Write to us</a>
  </p>
);

/** In place of a screen; the bottom bar or rail stays, so the rest of the app is a tap away. */
export const ScreenFailed: React.FC<{
  error: unknown;
  onRetry: () => void;
  /** Where the second button goes: Home, or Vault when it's Home that failed. Signed out, there's nowhere else to go. */
  to?: string;
  onGo?: () => void;
}> = ({ error, onRetry, to, onGo }) => {
  const file = error instanceof FileNotLoaded;
  const offline = file && IS_WEB && navigator.onLine === false;
  return (
    <div role="alert" className="min-h-page bg-zen-bg flex justify-center pt-[var(--sat)] pb-32">
      <div className="w-full max-w-[360px] flex flex-col items-center justify-center px-6 text-center">
        <Mascot pose="think" height={104} />
        <h1 className="mt-5 font-display font-bold text-[22px] text-premium-charcoal">This page didn’t open</h1>
        <p className="mt-2 mb-7 text-[14px] leading-relaxed text-muted-taupe">
          {offline
            ? 'You’re offline. It opens once you’re connected again. Your entries are safe.'
            : file
              ? 'It couldn’t be loaded. Check your connection and try again. Your entries are safe.'
              : 'Something went wrong while showing it. Your entries are safe.'}
        </p>
        <button type="button" onClick={onRetry} className={main}>Try again</button>
        {onGo && <button type="button" onClick={onGo} className={`${second} mt-3`}>{to}</button>}
        <WriteToUs />
      </div>
    </div>
  );
};

/** In place of the whole app, when what failed is around every screen. */
export const AppFailed: React.FC = () => (
  <div role="alert" className="min-h-page bg-zen-bg flex justify-center pt-[var(--sat)] pb-[var(--sab)]">
    <div className="w-full max-w-[360px] flex flex-col items-center justify-center px-6 text-center">
      <BrandIcon size={72} className="drop-shadow-md" />
      <h1 className="mt-6 font-display font-bold text-[22px] text-premium-charcoal">Wall·ette stopped</h1>
      <p className="mt-2 mb-7 text-[14px] leading-relaxed text-muted-taupe">
        Something went wrong. Your entries are safe in your account. Reload to carry on.
      </p>
      <button type="button" onClick={() => window.location.reload()} className={main}>Reload</button>
      <WriteToUs />
    </div>
  </div>
);

/** In place of a sheet the person opened. */
export const SheetFailed: React.FC<{ title: string; onRetry: () => void; onClose: () => void }> = ({ title, onRetry, onClose }) => (
  <div role="alert" className="fixed inset-x-0 bottom-0 z-[120] flex justify-center px-4 pb-[calc(1rem_+_var(--sab))]">
    <div className="w-full max-w-[400px] rounded-3xl bg-white border border-black/[0.06] shadow-xl p-5">
      <p className="font-display font-bold text-[17px] text-premium-charcoal">{title}</p>
      <p className="mt-1 mb-4 text-[13px] text-muted-taupe">Check your connection and try again.</p>
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className={second}>Close</button>
        <button type="button" onClick={onRetry} className={main}>Try again</button>
      </div>
    </div>
  </div>
);

/** A part above the screens (a banner, a sheet, work in the background): when it fails, the rest carries on without it. */
export const Part: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => (
  <ErrorBoundary where={name} fallback={() => null}>{children}</ErrorBoundary>
);
