import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tick } from '../../utils/haptics';

/**
 * A pill of choices with a white thumb that slides to the one picked: Home's
 * Personal | Family | Shared, and Vault's Flow | Review | Story | Goals
 * (from the 3 Dec 2026 review). Each choice is often a screen of its own, so
 * the pill on the new screen starts its thumb where the last one left it
 * (remembered per `group`) and slides it over, and the switch reads as one
 * control. With reduced motion it simply sits on the choice.
 */
export interface PillChoice<K extends string> {
  key: K;
  label: string;
}

const lastPicked = new Map<string, number>();

const reduceMotion = (): boolean => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

export function PillSwitch<K extends string>({
  group, choices, value, onPick, label, kind = 'tabs', className = '', itemClassName = '',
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
  className?: string;
  /** Sizes for each choice; the defaults suit a phone. */
  itemClassName?: string;
}): React.ReactElement {
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(0, choices.findIndex(c => c.key === value));
  const [thumb, setThumb] = useState<{ x: number; w: number; slide: boolean } | null>(null);

  const place = (i: number) => {
    const el = items.current[i];
    return el ? { x: el.offsetLeft, w: el.offsetWidth } : null;
  };

  useLayoutEffect(() => {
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
      className={`relative flex bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 ${className}`}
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
            className={`relative z-[1] flex-1 px-3 py-1.5 rounded-full font-semibold whitespace-nowrap transition-colors ${
              on ? 'text-premium-charcoal' : 'text-muted-taupe hover:text-premium-charcoal'
            } ${!thumb && on ? 'bg-white shadow-soft' : ''} ${itemClassName || 'text-[13px] min-h-[36px]'}`}
          >
            {c.label}
          </button>
        );
      })}
    </div>
  );
}
