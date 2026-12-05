import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tick } from '../../utils/haptics';

/**
 * A pill of choices with a white thumb that slides to the one picked: Home's
 * Personal | Family | Shared, and Vault's Entries | Cash flow | Budget | Net
 * worth | Review (1.15.0). Each choice is often a screen of its own, so the
 * pill on the new screen starts its thumb where the last one left it
 * (remembered per `group`) and slides it over, and the switch reads as one
 * control. With reduced motion it simply sits on the choice. A pill with
 * more choices than a phone's width holds (`scroll`) scrolls sideways, kept
 * where it was and with the choice in view, its edges fading where there's
 * more to scroll to (1.15.1), so a cut-off choice reads as more, not broken.
 */
export interface PillChoice<K extends string> {
  key: K;
  label: string;
  /** A count beside the label (Vault's Review: questions waiting); none at zero. */
  badge?: number;
}

const lastPicked = new Map<string, number>();
const lastScroll = new Map<string, number>();

const reduceMotion = (): boolean => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/** The fade on a scrolling pill's edges where there's more (WebKit needs its prefix). */
function fade(more: { left: boolean; right: boolean }): React.CSSProperties {
  const img = `linear-gradient(to right, ${more.left ? 'transparent, #000 28px' : '#000'}, ${more.right ? '#000 calc(100% - 28px), transparent' : '#000'})`;
  return { maskImage: img, WebkitMaskImage: img };
}

export function PillSwitch<K extends string>({
  group, choices, value, onPick, label, kind = 'tabs', scroll = false, className = '', itemClassName = '',
}: {
  /** Pills of the same group share where the thumb was. */
  group: string;
  choices: readonly PillChoice<K>[];
  value: K;
  onPick: (key: K) => void;
  /** What the pill chooses, for screen readers. */
  label: string;
  /** Tabs (views of one place) or a radio group (whose money). */
  kind?: 'tabs' | 'radio';
  /** Scrolls sideways when the choices are wider than the pill; each keeps its natural width. */
  scroll?: boolean;
  className?: string;
  /** Padding and sizes for each choice; the defaults suit a phone. */
  itemClassName?: string;
}): React.ReactElement {
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(0, choices.findIndex(c => c.key === value));
  const [thumb, setThumb] = useState<{ x: number; w: number; slide: boolean } | null>(null);
  // A scrolling pill: whether there's more to the left or right, for the fade.
  const [more, setMore] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  const measure = () => {
    const el = wrap.current;
    if (!scroll || !el) return;
    const left = el.scrollLeft > 2, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setMore(m => (m.left === left && m.right === right ? m : { left, right }));
  };

  const place = (i: number) => {
    const el = items.current[i];
    return el ? { x: el.offsetLeft, w: el.offsetWidth } : null;
  };

  useLayoutEffect(() => {
    // A scrolling pill opens where the last one was, then brings the choice into view.
    const el = wrap.current, item = items.current[index];
    if (scroll && el && item) {
      el.scrollLeft = lastScroll.get(group) ?? 0;
      const left = item.offsetLeft - 4, right = item.offsetLeft + item.offsetWidth + 4;
      if (left < el.scrollLeft) el.scrollLeft = left;
      else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth;
      lastScroll.set(group, el.scrollLeft);
    }
    measure();
    const to = place(index);
    if (!to) return;
    const was = lastPicked.get(group);
    const from = was !== undefined && was !== index && !reduceMotion() ? place(was) : null;
    if (from) {
      setThumb({ ...from, slide: false });
      // Two frames: the browser paints the thumb where it was, then slides it.
      const raf = requestAnimationFrame(() => requestAnimationFrame(() => setThumb({ ...to, slide: true })));
      lastPicked.set(group, index);
      return () => cancelAnimationFrame(raf);
    }
    setThumb({ ...to, slide: false });
    lastPicked.set(group, index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, group]);

  // The choices' widths follow the screen's: keep the thumb on its choice.
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measure();
      const to = place(index);
      if (to) setThumb(t => (t && t.x === to.x && t.w === to.w ? t : { ...to, slide: false }));
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const tabs = kind === 'tabs';
  return (
    <div
      ref={wrap}
      role={tabs ? 'tablist' : 'radiogroup'}
      aria-label={label}
      onScroll={scroll ? e => { lastScroll.set(group, e.currentTarget.scrollLeft); measure(); } : undefined}
      className={`relative flex bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 ${scroll ? 'overflow-x-auto no-scrollbar' : ''} ${className}`}
      style={scroll && (more.left || more.right) ? fade(more) : undefined}
    >
      {thumb && (
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 left-0 rounded-full bg-white shadow-soft"
          style={{
            width: thumb.w,
            transform: `translateX(${thumb.x}px)`,
            transition: thumb.slide ? 'transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1), width 280ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none',
          }}
        />
      )}
      {choices.map((c, i) => {
        const on = i === index;
        return (
          <button
            key={c.key}
            ref={el => { items.current[i] = el; }}
            type="button"
            role={tabs ? 'tab' : 'radio'}
            {...(tabs ? { 'aria-selected': on } : { 'aria-checked': on })}
            onClick={() => { if (!on) { tick(); onPick(c.key); } }}
            style={scroll ? { flex: '1 0 auto' } : undefined}
            className={`relative z-[1] ${scroll ? '' : 'flex-1 '}py-1.5 rounded-full font-semibold whitespace-nowrap transition-colors ${
              on ? 'text-premium-charcoal' : 'text-muted-taupe hover:text-premium-charcoal'
            } ${!thumb && on ? 'bg-white shadow-soft' : ''} ${itemClassName || 'px-3 text-[13px] min-h-[36px]'}`}
          >
            {c.label}
            {!!c.badge && (
              <span className="ml-1.5 inline-block align-[1px] min-w-[18px] h-[18px] px-1 rounded-full bg-rose text-white text-[10px] font-bold leading-[18px] text-center tabular-nums">
                <span aria-hidden="true">{c.badge > 99 ? '99+' : c.badge}</span>
                <span className="sr-only">, {c.badge} waiting</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
