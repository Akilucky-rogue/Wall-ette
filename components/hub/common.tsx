import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useBackHandler } from '../../utils/backStack';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';
import { openPlans } from '../../services/planSheet';
import { getCurrencyFormatter } from '../../utils/currencyUtils';
import { parseDay, localDay } from '../../utils/dates';
import type { HubGroup, MemberId } from '../../services/hub';
import { onItsWay } from '../../services/cloudSaves';

/**
 * Groups, splitting, invites and settling up are on every plan (Free too).
 * `useSplitGate(true)`: Splitz's extras (itemised bills, monthly costs,
 * settle-up reminders, a group's summary and export), Essential's and Plus's
 * (services/planRules.ts 'split-extras'). `gate(fn)`: fn, or the plans sheet
 * when the plan doesn't have it.
 */
export function useSplitGate(extras = false): { allowed: boolean; gate: (fn: () => void) => () => void } {
  const { access } = usePlan();
  const allowed = !extras || opens(access, 'split-extras');
  return { allowed, gate: fn => () => { if (allowed) fn(); else openPlans('split-extras'); } };
}

/**
 * Hub keeps every amount in rupees (paise inside), whatever the wallet's
 * currency: exact, without ".00" on whole rupees (3 Dec 2026 review).
 */
const inr = getCurrencyFormatter('INR');
const inrWhole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0, minimumFractionDigits: 0 });
export const money = (paise: number): string => (paise % 100 ? inr.format(Math.abs(paise) / 100) : inrWhole.format(Math.abs(paise) / 100));

/** To the rupee, for totals in small places (the wallet's pockets, a group's tile). */
export const moneyWhole = (paise: number): string => inrWhole.format(Math.round(Math.abs(paise) / 100));

/** A day as Hub lists it: Today, Yesterday, or 28 Nov (with the year if not this one). */
export function dayLabel(day: string): string {
  const today = localDay();
  if (day === today) return 'Today';
  const y = new Date(parseDay(today));
  y.setDate(y.getDate() - 1);
  if (day === localDay(y)) return 'Yesterday';
  const d = parseDay(day);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) });
}

/** A day inside a sentence: "today", "yesterday" or "on 28 Nov". */
export function onDay(day: string): string {
  const label = dayLabel(day);
  return label === 'Today' || label === 'Yesterday' ? label.toLowerCase() : `on ${label}`;
}

/** A member as you see them: "You" for yourself. */
export const who = (group: HubGroup, id: MemberId, me: MemberId | null): string =>
  id === me ? 'You' : group.members[id]?.name ?? 'Someone';

/** "you" inside a sentence. */
export const whoLower = (group: HubGroup, id: MemberId, me: MemberId | null): string =>
  id === me ? 'you' : group.members[id]?.name ?? 'someone';

/** A balance in words, with its tone. */
export function balanceWords(net: number): { text: string; tone: string } {
  if (net > 0) return { text: `owed ${money(net)}`, tone: 'text-sage' };
  if (net < 0) return { text: `owe ${money(net)}`, tone: 'text-rose' };
  return { text: 'settled up', tone: 'text-muted-taupe' };
}

/**
 * A bottom sheet (a centred card on wide screens). Back and Escape close it;
 * so does tapping outside, unless `busy`.
 */
export const Sheet: React.FC<{
  title: string;
  onClose: () => void;
  busy?: boolean;
  children: React.ReactNode;
  icon?: string;
}> = ({ title, onClose, busy = false, children, icon }) => {
  const id = useId();
  const close = () => { if (!busy) onClose(); };
  // A tap outside while typing only puts the keyboard away: what you typed
  // stays, and the next tap outside closes.
  const panel = useRef<HTMLDivElement>(null);
  const typing = useRef(false);
  const onScrimDown = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget) return;
    const a = document.activeElement;
    typing.current = !!a && !!panel.current?.contains(a) && (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement);
  };
  const onScrimClick = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    if (typing.current) {
      typing.current = false;
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    close();
  };
  useBackHandler(true, close);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[100]" onPointerDown={onScrimDown} onClick={onScrimClick} data-noswipe>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className="bg-white w-full max-w-[430px] rounded-t-[32px] md:rounded-[32px] px-6 pt-6 pb-[calc(1.5rem_+_var(--sab))] animate-slide-up max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-between items-center gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            {icon && (
              <span className="w-10 h-10 rounded-2xl bg-sage-light flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">{icon}</span>
              </span>
            )}
            <h3 id={id} className="text-lg font-display font-bold text-premium-charcoal truncate">{title}</h3>
          </div>
          <button onClick={close} disabled={busy} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0 disabled:opacity-40" aria-label="Close">
            <span className="material-symbols-outlined text-muted-taupe" aria-hidden="true">close</span>
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
};

export const fieldClass =
  'w-full bg-zen-bg border border-black/[0.06] rounded-2xl px-4 py-3 text-[15px] text-premium-charcoal placeholder:text-muted-taupe/70 focus:outline-none focus:ring-2 focus:ring-sage/30';

/** A field on the page itself (set-up), not in a sheet: white, so it stands out from the page. */
export const pageFieldClass =
  'w-full bg-white border border-black/[0.08] shadow-soft rounded-2xl px-4 py-3 text-[15px] text-premium-charcoal placeholder:text-muted-taupe/70 focus:outline-none focus:ring-2 focus:ring-sage/30';

export const primaryButton =
  'w-full bg-sage text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2';

export const secondaryButton =
  'w-full bg-white border border-sage-border text-premium-charcoal py-3 rounded-2xl text-[15px] font-semibold shadow-sm hover:bg-sage-light/30 active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2';

export const Label: React.FC<{ htmlFor?: string; children: React.ReactNode }> = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor} className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">{children}</label>
);

/** A small round initial for a member. */
export const Avatar: React.FC<{ name: string; joined?: boolean; size?: number }> = ({ name, joined = true, size = 36 }) => (
  <span
    className={`rounded-full flex items-center justify-center shrink-0 font-display font-bold ${joined ? 'bg-sage-light text-sage' : 'bg-sand-light text-sand-ink border border-dashed border-sand-ink/30'}`}
    style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
    aria-hidden="true"
  >
    {(name.trim()[0] ?? '?').toUpperCase()}
  </span>
);

/** A group's people as overlapping initials: the first few, then "+3". */
export const AvatarStack: React.FC<{ group: HubGroup; ids: MemberId[]; max?: number; size?: number }> = ({ group, ids, max = 4, size = 26 }) => {
  const shown = ids.slice(0, max);
  const more = ids.length - shown.length;
  return (
    <span className="flex items-center" aria-hidden="true">
      {shown.map((id, i) => (
        <span key={id} className="rounded-full ring-2 ring-white" style={{ marginLeft: i ? -size * 0.3 : 0 }}>
          <Avatar name={group.members[id]?.name ?? '?'} joined={!!group.members[id]?.uid} size={size} />
        </span>
      ))}
      {more > 0 && (
        <span
          className="rounded-full ring-2 ring-white bg-premium-charcoal/[0.06] text-muted-taupe font-semibold flex items-center justify-center"
          style={{ width: size, height: size, marginLeft: -size * 0.3, fontSize: Math.round(size * 0.38) }}
        >
          +{more}
        </span>
      )}
    </span>
  );
};

/** Where you stand, as a small tinted pill: owed (sage), owing (rose) or settled. */
export const BalancePill: React.FC<{ net: number; ready?: boolean; className?: string }> = ({ net, ready = true, className = '' }) => (
  <span
    className={`inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums whitespace-nowrap ${
      !ready ? 'bg-premium-charcoal/[0.05] text-muted-taupe'
        : net > 0 ? 'bg-sage-light text-sage' : net < 0 ? 'bg-rose-light text-rose' : 'bg-premium-charcoal/[0.05] text-muted-taupe'
    } ${className}`}
  >
    {!ready ? '…' : net > 0 ? `You're owed ${money(net)}` : net < 0 ? `You owe ${money(net)}` : 'Settled up'}
  </span>
);

/** A square action on paper, as Home's quick services: a tinted icon over a short label. */
export const ActionTile: React.FC<{ icon: string; label: string; tint: string; onClick: () => void; badge?: number; disabled?: boolean }> = ({ icon, label, tint, onClick, badge, disabled }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="relative flex flex-col items-center gap-2.5 bg-white px-2 py-3.5 rounded-3xl border border-black/[0.02] shadow-soft active:scale-95 transition-transform disabled:opacity-50 min-w-0"
  >
    <span className={`${tint} p-2.5 rounded-2xl`}>
      <span className="material-symbols-outlined icon-fill text-[22px]" aria-hidden="true">{icon}</span>
    </span>
    <span className="text-[11px] font-semibold text-muted-taupe leading-tight text-center">{label}</span>
    {!!badge && (
      <span className="absolute top-2 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-rose text-white text-[10px] font-bold flex items-center justify-center" aria-label={`${badge} waiting`}>
        {badge}
      </span>
    )}
  </button>
);

/** What a failed write says. */
export function writeError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  if (code === 'permission-denied') return "That isn't allowed in this group.";
  if (code === 'unavailable') return "You're offline. It will save when you're back online.";
  return 'That didn\'t save. Try again.';
}

/**
 * Waits for a write to reach the server, but only a moment: offline, Firestore
 * keeps it and the screen already shows it. Throws if the server refused it.
 */
export function written(p: Promise<unknown>): Promise<'saved' | 'queued'> {
  void onItsWay(p);
  p.catch(() => { /* a refusal after the moment has passed shows as the item reverting */ });
  return Promise.race([
    p.then(() => 'saved' as const),
    new Promise<'queued'>(r => setTimeout(() => r('queued'), 1500)),
  ]);
}
