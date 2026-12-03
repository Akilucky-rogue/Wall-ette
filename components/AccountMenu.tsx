import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AppScreen } from '../types';
import { auth } from '../services/firebase';
import { useWallet } from '../context/WalletContext';
import { usePlan } from '../services/plan';
import { getUnsaved, subscribeUnsaved } from '../services/cloudSaves';
import { useBackHandler } from '../utils/backStack';
import { tick } from '../utils/haptics';
import { requestSignOut } from '../utils/signOut';

/**
 * Account, from the top bar (3 Dec 2026 review). On phones and tablets the
 * bottom bar is Home, Vault, Pulse and Splitz, and Account is a menu that
 * slides in from the right of the bell: who's signed in, Account's pages and
 * Sign out. Desktops keep Account in the rail.
 */
const ROWS: readonly { screen: AppScreen; title: string; icon: string; tint: string; sub: string }[] = [
  { screen: AppScreen.SELF_ACCOUNT, title: 'Account and security', icon: 'shield_person', tint: 'bg-sage-light text-sage', sub: 'Password, unlock and sign-in' },
  { screen: AppScreen.SELF_PLAN, title: 'Membership', icon: 'workspace_premium', tint: 'bg-sand-light text-sand-ink', sub: '' },
  { screen: AppScreen.SELF_ALERTS, title: 'Alerts and limits', icon: 'notifications', tint: 'bg-rose-light text-rose', sub: 'Notifications and the daily limit' },
  { screen: AppScreen.SELF_DATA, title: 'Your data', icon: 'folder_open', tint: 'bg-lavender-light text-lavender', sub: 'Import, export and accounts' },
  { screen: AppScreen.SELF_APPEARANCE, title: 'Appearance', icon: 'palette', tint: 'bg-ocean-light text-ocean', sub: 'Theme and currency' },
  { screen: AppScreen.SELF_RESOURCES, title: 'Resources', icon: 'menu_book', tint: 'bg-blue-zen-light text-blue-zen', sub: 'Statement guides and money terms' },
  { screen: AppScreen.SELF_ABOUT, title: 'About', icon: 'info', tint: 'bg-sand-light text-sand-ink', sub: `Version ${__APP_VERSION__}` },
];

const AccountMenu: React.FC<{ onNavigate: (screen: AppScreen) => void; className?: string }> = ({ onNavigate, className = '' }) => {
  const { profileName } = useWallet();
  const plan = usePlan();
  const unsaved = useSyncExternalStore(subscribeUnsaved, getUnsaved);
  const [open, setOpen] = useState(false);
  const [outWarned, setOutWarned] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const email = auth.currentUser?.email ?? '';
  const name = profileName || email.split('@')[0] || '';

  const close = () => {
    setOpen(false);
    setOutWarned(false);
    buttonRef.current?.focus();
  };
  // Android's back closes the menu first (utils/backStack.ts).
  useBackHandler(open, close);
  useEffect(() => {
    if (!open) return;
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const go = (screen: AppScreen) => {
    tick();
    setOpen(false);
    setOutWarned(false);
    onNavigate(screen);
  };
  const signOut = () => {
    // Changes the cloud refused are lost on sign-out: the first tap warns.
    if (unsaved.count > 0 && !outWarned) { setOutWarned(true); return; }
    setOpen(false);
    requestSignOut();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => { tick(); setOpen(true); }}
        aria-label="Account menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`relative flex items-center justify-center rounded-full h-10 w-10 border border-premium-charcoal/[0.08] bg-sage-light text-sage hover:brightness-95 transition shrink-0 ${className}`}
      >
        {name
          ? <span className="font-display text-[16px] font-bold uppercase leading-none" aria-hidden="true">{name.charAt(0)}</span>
          : <span className="material-symbols-outlined text-[22px]" aria-hidden="true">account_circle</span>}
      </button>

      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[59] bg-black/25" onClick={close} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-menu-title"
            className="fixed z-[60] top-0 right-0 bottom-0 w-[min(360px,88vw)] flex flex-col bg-zen-bg rounded-l-[28px] shadow-2xl border-l border-premium-charcoal/[0.06] motion-safe:animate-drawer-in"
            style={{ paddingTop: 'calc(var(--sat, 0px) + 1rem)', paddingBottom: 'calc(var(--sab, 0px) + 1rem)' }}
          >
            <div className="flex items-center justify-between px-5 pb-3">
              <h2 id="account-menu-title" ref={titleRef} tabIndex={-1} className="font-display text-[20px] font-bold text-premium-charcoal outline-none">
                Account
              </h2>
              <button type="button" onClick={close} className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center text-muted-taupe" aria-label="Close">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 space-y-3">
              {/* You: opens Account's page, with its figures */}
              <button
                type="button"
                onClick={() => go(AppScreen.SELF)}
                className="w-full flex items-center gap-3 bg-white rounded-3xl p-4 shadow-soft border border-black/[0.02] text-left"
              >
                <span className="w-12 h-12 rounded-full bg-sage-light text-sage flex items-center justify-center shrink-0" aria-hidden="true">
                  <span className="font-display text-[20px] font-bold uppercase">{(name || '?').charAt(0)}</span>
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[16px] font-semibold text-premium-charcoal truncate">{name}</span>
                  <span className="block text-[12px] text-muted-taupe truncate">{email}</span>
                </span>
                <span className="material-symbols-outlined text-muted-taupe/60 text-[20px]" aria-hidden="true">chevron_right</span>
              </button>

              <nav aria-label="Account">
                <ul className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden divide-y divide-premium-charcoal/[0.06]">
                  {ROWS.map(row => (
                    <li key={row.screen}>
                      <button
                        type="button"
                        onClick={() => go(row.screen)}
                        className="w-full flex items-center gap-3 px-4 py-3 text-left active:bg-zen-cream hover:bg-zen-cream/60 transition-colors"
                      >
                        <span className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${row.tint}`}>
                          <span className="material-symbols-outlined icon-fill text-[18px]" aria-hidden="true">{row.icon}</span>
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[14px] font-semibold text-premium-charcoal">{row.title}</span>
                          <span className="block text-[12px] text-muted-taupe truncate">
                            {row.screen === AppScreen.SELF_PLAN ? (plan.live ? 'Your plan, invites and codes' : 'Free while paid plans are set up') : row.sub}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>

            <div className="px-4 pt-3">
              {outWarned && unsaved.count > 0 && (
                <p role="alert" className="text-[12px] text-rose leading-snug mb-2 px-1">
                  {unsaved.count} change{unsaved.count === 1 ? '' : 's'} didn't save to your account. Signing out loses {unsaved.count === 1 ? 'it' : 'them'}.
                </p>
              )}
              <button
                type="button"
                onClick={signOut}
                className="w-full bg-white text-rose py-3 rounded-3xl font-semibold text-[14px] shadow-soft border border-rose/15 flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">logout</span>
                {outWarned && unsaved.count > 0 ? 'Sign out anyway' : 'Sign out'}
              </button>
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
};

export default AccountMenu;
