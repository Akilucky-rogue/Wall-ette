import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { tick } from '../../utils/haptics';

/**
 * Home's wallet with more than one account (from 1.9.0): a stack of cards,
 * all your accounts on top and each account and Cash behind it, their edges
 * showing at the right. Swipe the top card away for the next one, back for
 * the one before; or tap a dot. The cards share the period: a month picked
 * on one is the month on all of them.
 */

// ── Each account's colour ────────────────────────────────────────────────────

/**
 * Deep shades for accounts, kept apart from the themes' own wallet colours
 * (sage, teal, terracotta) so the card for all of them stays the theme's.
 * The wallet's ink reads on each at 6:1 or more (5.2:1 for its muted ink).
 */
const BANK_TINTS: readonly (readonly [string, string])[] = [
  ['#3E4C7C', '#2A3458'], // indigo
  ['#6B4166', '#4B2D48'], // plum
  ['#2B5A7A', '#1D3F57'], // ocean
  ['#555B6B', '#3C404C'], // slate
];
const CASH_TINT = ['#6E6240', '#4E452D'] as const; // khaki

const hash = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

/**
 * A colour for each account, following the account, never its place in the
 * row: it comes from the account's key, and a second account that would
 * share one takes the next free colour (in key order, so it's the same every
 * time). Past four bank accounts, colours repeat.
 */
export function accountTints(keys: readonly string[], cashKey = 'cash'): Record<string, readonly [string, string]> {
  const out: Record<string, readonly [string, string]> = {};
  const taken = new Set<number>();
  for (const key of [...keys].sort()) {
    if (key === cashKey) { out[key] = CASH_TINT; continue; }
    let i = hash(key) % BANK_TINTS.length;
    for (let tries = 0; taken.has(i) && tries < BANK_TINTS.length; tries++) i = (i + 1) % BANK_TINTS.length;
    if (taken.size >= BANK_TINTS.length) taken.clear();
    taken.add(i);
    out[key] = BANK_TINTS[i];
  }
  return out;
}

/** A card's style for its colour: the wallet's own variables, so the weave and stitches follow. */
export const tintStyle = (tint: readonly [string, string]): CSSProperties =>
  ({ '--wallet': tint[0], '--wallet-2': tint[1] }) as CSSProperties;

// ── What every card shares ───────────────────────────────────────────────────

/**
 * The period the cards cover: a month, the last 3, 6 or 12 months up to a
 * month (the web app, after 1.9.0), or all time.
 */
export type PeriodMode = 'MONTH' | '3M' | '6M' | '1Y' | 'ALL';

/** The Android app's choice; the web app adds 3 months, 6 months and 1 year. */
/** Up to 1.9.0 the Android app offered the month and all time only; from 1.10.0 both apps offer every period. */
export const BASIC_PERIODS: readonly PeriodMode[] = ['MONTH', 'ALL'];
export const PERIODS: readonly PeriodMode[] = ['MONTH', '3M', '6M', '1Y', 'ALL'];

/** How many months a period spans, up to and including its last month (All time: none). */
export const PERIOD_MONTHS: Record<PeriodMode, number> = { MONTH: 1, '3M': 3, '6M': 6, '1Y': 12, ALL: 0 };

const PERIOD_NAME: Record<PeriodMode, { long: string; short: string; step: string }> = {
  MONTH: { long: 'Month', short: '1M', step: 'month' },
  '3M': { long: '3 months', short: '3M', step: '3 months' },
  '6M': { long: '6 months', short: '6M', step: '6 months' },
  '1Y': { long: '1 year', short: '1Y', step: 'year' },
  ALL: { long: 'All time', short: 'All', step: '' },
};

/** The first day of the period ending with the month of `end` (a month's first day). */
export const periodStart = (end: Date, mode: PeriodMode): Date =>
  new Date(end.getFullYear(), end.getMonth() - Math.max(1, PERIOD_MONTHS[mode]) + 1, 1);

/** "Sep–Nov 2026", or "Dec 2025–Nov 2026" across a new year: a span of months ending with `end`'s. */
export function spanLabel(end: Date, mode: PeriodMode): string {
  const start = periodStart(end, mode);
  const short = (d: Date) => d.toLocaleString('en-GB', { month: 'short' });
  return start.getFullYear() === end.getFullYear()
    ? `${short(start)}–${short(end)} ${end.getFullYear()}`
    : `${short(start)} ${start.getFullYear()}–${short(end)} ${end.getFullYear()}`;
}

/** Month, more months or All time, and which: the same on every card. */
export const PeriodSwitch: React.FC<{
  mode: PeriodMode;
  onMode: (mode: PeriodMode) => void;
  label: string;
  onPrevious: () => void;
  onNext: () => void;
  atLatest: boolean;
  /** The periods to offer (PERIODS unless given). */
  modes?: readonly PeriodMode[];
}> = ({ mode, onMode, label, onPrevious, onNext, atLatest, modes = PERIODS }) => {
  // More than two choices: short names on narrow cards, so the switch fits.
  const many = modes.length > 2;
  const step = PERIOD_NAME[mode].step;
  return (
  <div className="relative flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-4 min-h-[30px]">
    <div className="flex items-center shrink-0 rounded-full bg-black/20 shadow-pressed p-0.5 text-[11px] font-semibold whitespace-nowrap" role="group" aria-label="Income and spending for">
      {modes.map(m => (
        <button
          key={m}
          onClick={() => { if (m !== mode) tick(); onMode(m); }}
          aria-pressed={mode === m}
          aria-label={many ? PERIOD_NAME[m].long : undefined}
          className={`${many ? 'px-2 min-[480px]:px-2.5' : 'px-2.5 min-[380px]:px-3'} py-1 rounded-full transition-all ${mode === m ? 'shadow-sm' : 'opacity-80 hover:opacity-100'}`}
          style={mode === m ? { background: 'var(--wallet-ink)', color: 'var(--wallet-2)' } : undefined}
        >
          {many ? (
            <>
              <span className="min-[480px]:hidden" aria-hidden="true">{PERIOD_NAME[m].short}</span>
              <span className="hidden min-[480px]:inline" aria-hidden="true">{PERIOD_NAME[m].long}</span>
            </>
          ) : PERIOD_NAME[m].long}
        </button>
      ))}
    </div>
    {mode !== 'ALL' && (
      <div className="flex items-center text-[12px] font-semibold whitespace-nowrap">
        <button className="w-6 min-[380px]:w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/10" onClick={onPrevious} aria-label={`Previous ${step}`}>
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chevron_left</span>
        </button>
        <span className="px-1 select-none tabular-nums">{label}</span>
        <button
          className="w-6 min-[380px]:w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/10 disabled:opacity-30"
          onClick={onNext}
          disabled={atLatest}
          aria-label={`Next ${step}`}
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chevron_right</span>
        </button>
      </div>
    )}
  </div>
  );
};

export interface Pocket {
  label: string;
  amount: number;
  sign: '+' | '−';
  icon: string;
  today: number;
  count: number;
  noun: string;
}

/** What came in and went out, in the wallet's two pockets. */
export const Pockets: React.FC<{ pockets: readonly Pocket[]; showToday: boolean; money: (n: number) => string }> = ({ pockets, showToday, money }) => (
  <div className="relative grid grid-cols-2 gap-2.5 mt-2.5">
    {pockets.map(p => (
      <div key={p.label} className="wallet-pocket rounded-2xl px-3.5 py-3 min-w-0">
        <p className="flex items-center gap-1 text-[11px] font-medium" style={{ color: 'var(--wallet-mut)' }}>
          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">{p.icon}</span>
          {p.label}
        </p>
        <p className="font-semibold text-[22px] leading-tight tabular-nums mt-1 truncate">{p.sign}{money(p.amount)}</p>
        <p className="text-[11px] tabular-nums truncate mt-0.5" style={{ color: 'var(--wallet-mut)' }}>
          {showToday ? `Today ${p.sign}${money(p.today)}` : `${p.count.toLocaleString('en-IN')} ${p.noun}${p.count === 1 ? '' : 's'}`}
        </p>
      </div>
    ))}
  </div>
);

// ── One account's card ───────────────────────────────────────────────────────

export const AccountCard: React.FC<{
  label: string;
  /** "HDFC Bank ••1234", under a name given to the account. */
  plain?: string;
  cash: boolean;
  tint: readonly [string, string];
  balance: string;
  /** Under the balance: how far its entries reach, or the day the balance is on. */
  note: string;
  onEntries: () => void;
  children: ReactNode;
}> = ({ label, plain, cash, tint, balance, note, onEntries, children }) => (
  <div className="wallet w-full rounded-[30px] px-6 pt-6 pb-5 shadow-raised overflow-hidden" style={tintStyle(tint)}>
    <div className="relative flex items-center justify-between gap-2 -mt-1">
      <p className="flex items-center gap-1.5 min-w-0 text-[12px] font-semibold" style={{ color: 'var(--wallet-mut)' }}>
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{cash ? 'payments' : 'account_balance'}</span>
        <span className="truncate">{label}</span>
      </p>
      <button
        onClick={onEntries}
        className="shrink-0 -mr-2 inline-flex items-center gap-0.5 rounded-full pl-2.5 pr-1.5 py-1 text-[11px] font-semibold hover:bg-black/10"
        aria-label={`${label}: its entries in Vault`}
      >
        Entries
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">chevron_right</span>
      </button>
    </div>
    <p className="relative wallet-emboss font-sans font-semibold text-[40px] leading-none tabular-nums mt-3 truncate">{balance}</p>
    <p className="relative mt-3 text-[11px] font-medium truncate" style={{ color: 'var(--wallet-mut)' }}>
      {plain ? <>{plain}<span aria-hidden="true" className="mx-1.5">·</span></> : null}{note}
    </p>
    {children}
  </div>
);

// ── The stack ────────────────────────────────────────────────────────────────

export interface Slide {
  key: string;
  /** What it is, for the dots and screen readers ("All accounts", "HDFC ••1234"). */
  label: string;
  node: ReactNode;
}

/** How far each card behind shows past the one in front of it, px. */
const PEEK = 10;
/** How much smaller each card behind is. */
const SHRINK = 0.06;
/** Cards shown behind the top one; the rest wait, unseen. */
const BEHIND = 2;

interface Pose { x: number; scale: number; opacity: number; z: number }

/**
 * Where a card rests, `r` places from the top one (`w`: a card's width):
 * on top; behind it, smaller and further right; or gone off to the left.
 */
function rest(r: number, w: number): Pose {
  if (r < 0) return { x: -(w + 40), scale: 1, opacity: 0, z: 0 };
  const k = Math.min(r, BEHIND);
  return { x: PEEK * k, scale: 1 - SHRINK * k, opacity: r > BEHIND ? 0 : 1, z: 100 - r };
}
const mix = (a: Pose, b: Pose, p: number): Pose => ({
  x: a.x + (b.x - a.x) * p, scale: a.scale + (b.scale - a.scale) * p, opacity: a.opacity + (b.opacity - a.opacity) * p, z: a.z,
});

/**
 * A way to the card before or after, on desktops: a round paper button over
 * the stack's edge, half outside it. Above the cards, hidden on phones and
 * tablets, where the cards are swiped. Its layer counts inside the stack
 * only (isolate, below), so sheets and dialogs cover it: it showed through
 * Whose wallet's close button.
 */
const StackArrow: React.FC<{ side: 'left' | 'right'; disabled: boolean; onClick: () => void; label: string }> = ({ side, disabled, onClick, label }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-label={disabled ? undefined : label}
    aria-hidden={disabled || undefined}
    tabIndex={disabled ? -1 : undefined}
    className={`hidden lg:flex absolute top-1/2 -translate-y-1/2 ${side === 'left' ? '-left-4' : '-right-4'} z-10 w-9 h-9 rounded-full bg-white text-premium-charcoal shadow-float border border-black/[0.06] items-center justify-center transition-opacity hover:text-sage disabled:opacity-0 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage`}
  >
    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">{side === 'left' ? 'chevron_left' : 'chevron_right'}</span>
  </button>
);

export const AccountStack: React.FC<{
  slides: readonly Slide[];
  className?: string;
  /** Arrows either side on desktops (the web app), where nobody swipes with a mouse. */
  arrows?: boolean;
  /** What the cards are, for screen readers ("Your accounts"). */
  label?: string;
}> = ({ slides, className = '', arrows = false, label = 'Your accounts' }) => {
  const n = slides.length;
  const [active, setActive] = useState(0);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const frame = useRef(0);
  const placed = useRef(false);
  // The finger (or mouse) on the stack: where it started, how far it went.
  const gesture = useRef<{ id: number; x: number; y: number; at: number; dx: number; dragging: boolean; w: number } | null>(null);
  const dragged = useRef(false);

  // Accounts come and go: keep a card that's still there on top.
  useEffect(() => { setActive(a => Math.min(a, n - 1)); }, [n]);

  /** Lays the cards out, `dx` px into a swipe from the top card. */
  const place = useCallback((dx: number, animate: boolean) => {
    const w = cards.current[active]?.offsetWidth || 1;
    const p = Math.min(1, Math.abs(dx) / w);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    cards.current.forEach((el, i) => {
      if (!el) return;
      const r = i - active;
      let pose = rest(r, w);
      if (dx < 0 && active < n - 1) {
        // Towards the next card: the top one follows the finger, the rest move up a place.
        if (r === 0) pose = { ...pose, x: dx };
        else if (r > 0) pose = mix(rest(r, w), rest(r - 1, w), p);
      } else if (dx > 0 && active > 0) {
        // Back: the card before slides in over the top one, the rest move back a place.
        if (r === -1) pose = { x: -(w + 40) * (1 - p), scale: 1, opacity: Math.min(1, p * 3), z: 101 };
        else if (r >= 0) pose = mix(rest(r, w), rest(r + 1, w), p);
      } else if (r === 0 && dx !== 0) {
        pose = { ...pose, x: dx * 0.25 }; // nothing further that way: it gives a little, then settles
      }
      el.style.transition = animate && !still ? 'transform 320ms cubic-bezier(.2,.8,.2,1), opacity 220ms ease' : 'none';
      el.style.transform = `translateX(${pose.x}px) scale(${pose.scale})`;
      el.style.opacity = String(pose.opacity);
      el.style.zIndex = String(pose.z);
    });
  }, [active, n]);

  useLayoutEffect(() => {
    place(0, placed.current);
    placed.current = true;
  }, [place]);
  useEffect(() => {
    const again = () => place(0, false);
    window.addEventListener('resize', again);
    return () => { window.removeEventListener('resize', again); cancelAnimationFrame(frame.current); };
  }, [place]);

  const go = (i: number) => {
    const next = Math.max(0, Math.min(n - 1, i));
    if (next === active) { place(0, true); return; }
    tick();
    setActive(next);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), dx: 0, dragging: false, w: cards.current[active]?.offsetWidth || 1 };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.dragging) {
      // A swipe once it's plainly sideways; up and down stays the page's scroll.
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { gesture.current = null; return; }
      if (Math.abs(dx) < 8) return;
      g.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    g.dx = dx;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => place(dx, false));
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (!g.dragging) return;
    cancelAnimationFrame(frame.current);
    // The swipe isn't a tap on what it started on.
    dragged.current = true;
    window.setTimeout(() => { dragged.current = false; }, 0);
    if (e.type === 'pointercancel') { place(0, true); return; }
    // Far enough, or a quick flick.
    const flick = performance.now() - g.at < 250 && Math.abs(g.dx) > 24;
    const far = Math.abs(g.dx) > Math.max(48, g.w * 0.2);
    go(far || flick ? active + (g.dx < 0 ? 1 : -1) : active);
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={label}
      // Its swipes turn cards; they never change tabs (App.tsx's swipe navigation).
      data-noswipe
      className={className}
      onKeyDown={e => {
        if (e.key === 'ArrowRight') { e.preventDefault(); go(active + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); go(active - 1); }
      }}
    >
      <div className={`px-5 lg:px-0${arrows ? ' relative isolate' : ''}`}>
        {arrows && n > 1 && (
          <>
            <StackArrow side="left" disabled={active === 0} onClick={() => go(active - 1)} label={`Previous: ${slides[active - 1]?.label ?? ''}`} />
            <StackArrow side="right" disabled={active === n - 1} onClick={() => go(active + 1)} label={`Next: ${slides[active + 1]?.label ?? ''}`} />
          </>
        )}
        {/* The cards share one cell; the padding is room for the edges of those
            behind. Their order stays inside the stack (isolate), under sheets. */}
        <div
          className="grid isolate touch-pan-y select-none"
          style={{ paddingRight: PEEK * BEHIND }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={e => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); } }}
        >
          {slides.map((s, i) => (
            <div
              key={s.key}
              ref={el => { cards.current[i] = el; }}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${n}: ${s.label}`}
              inert={i !== active}
              className="flex origin-right will-change-transform"
              style={{ gridArea: '1 / 1' }}
            >
              {s.node}
            </div>
          ))}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{`${slides[active]?.label ?? ''}, ${active + 1} of ${n}`}</p>
      <div className="flex justify-center items-center mt-1.5" role="group" aria-label="Accounts">
        {slides.map((s, i) => (
          <button
            key={s.key}
            onClick={() => go(i)}
            aria-label={`Show ${s.label}`}
            aria-current={i === active ? 'true' : undefined}
            className="p-1.5 flex items-center justify-center"
          >
            <span
              aria-hidden="true"
              className={`block h-1.5 rounded-full transition-all ${i === active ? 'w-4 bg-sage' : 'w-1.5 bg-premium-charcoal/20'}`}
            />
          </button>
        ))}
      </div>
    </section>
  );
};
