import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CATEGORY_HEADS, categoriesByHead, type CategoryHead } from '../types';
import { useBackHandler } from '../utils/backStack';
import { categoryIcon } from '../utils/categoryIcon';
import { tick } from '../utils/haptics';

/**
 * Choosing a category (3 Dec 2026 review): Income, Expense and Transfer, each
 * A to Z, with a search box over all three. New entry, the edit sheets and
 * Review use it. It opens on the group that fits (an outflow on Expense);
 * the chips at the top jump to the others.
 *
 * `items` replaces a group's categories with other answers: Review's
 * Transfer group is what a payee was (your own account, family, investments,
 * a loan or card), which isn't a category but a payee rule.
 */
export interface PickItem {
  id: string;
  label: string;
  icon: string;
}

const fine = (): boolean => {
  try { return window.matchMedia('(pointer: fine)').matches; } catch { return false; }
};

const CategoryPicker: React.FC<{
  title?: string;
  /** The category chosen now, marked. */
  value?: string;
  business?: boolean;
  /** The group it opens on. */
  start?: CategoryHead;
  /** The groups offered, in this order of the three. */
  heads?: readonly CategoryHead[];
  items?: Partial<Record<CategoryHead, readonly PickItem[]>>;
  onPick: (id: string) => void;
  onClose: () => void;
}> = ({ title = 'Choose a category', value, business = false, start, heads, items, onPick, onClose }) => {
  const titleId = useId();
  const [query, setQuery] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const sections = useRef<Partial<Record<CategoryHead, HTMLElement | null>>>({});
  const shown = CATEGORY_HEADS.filter(h => !heads || heads.includes(h.head));
  const [current, setCurrent] = useState<CategoryHead>(start && shown.some(h => h.head === start) ? start : shown[0].head);

  const groups = useMemo(() => {
    const byHead = categoriesByHead(business, value);
    const q = query.trim().toLowerCase();
    return shown.map(h => {
      const list: PickItem[] = items?.[h.head]
        ? [...items[h.head]!]
        : byHead[h.head].map(c => ({ id: c, label: c, icon: categoryIcon(c) }));
      return { ...h, list: q ? list.filter(i => i.label.toLowerCase().includes(q)) : list };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business, value, query, items, heads]);

  useBackHandler(true, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const jump = (head: CategoryHead, smooth: boolean) => {
    const el = sections.current[head];
    const box = body.current;
    if (!el || !box) return;
    box.scrollTo({ top: el.offsetTop - box.offsetTop - 4, behavior: smooth ? 'smooth' : 'auto' });
  };
  // Open on the group that fits, without a visible scroll.
  useLayoutEffect(() => { if (current !== shown[0].head) jump(current, false); /* once */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (id: string) => { tick(); onPick(id); };
  const none = groups.every(g => g.list.length === 0);

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[110]" onClick={onClose} data-noswipe>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white w-full max-w-[430px] md:max-w-[560px] h-[85vh] md:h-[min(640px,85vh)] rounded-t-[32px] md:rounded-[32px] flex flex-col animate-slide-up overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 pt-6 pb-3 shrink-0">
          <div className="flex justify-between items-start gap-3 mb-4">
            <h3 id={titleId} className="text-lg font-display font-bold text-premium-charcoal leading-snug break-words min-w-0">{title}</h3>
            <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0" aria-label="Close">
              <span className="material-symbols-outlined text-muted-taupe" aria-hidden="true">close</span>
            </button>
          </div>
          <div className="relative">
            <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-[18px] text-muted-taupe pointer-events-none" aria-hidden="true">search</span>
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search categories"
              aria-label="Search categories"
              autoFocus={fine()}
              className="w-full pl-11 pr-4 py-2.5 bg-zen-bg border border-black/[0.06] rounded-2xl text-[16px] text-premium-charcoal placeholder:text-muted-taupe focus:outline-none focus:ring-2 focus:ring-sage/30 [&::-webkit-search-cancel-button]:appearance-none"
            />
          </div>
          {!query && shown.length > 1 && (
            <div className="flex gap-2 mt-3" role="tablist" aria-label="Groups">
              {shown.map(h => (
                <button
                  key={h.head}
                  type="button"
                  role="tab"
                  aria-selected={current === h.head}
                  onClick={() => { setCurrent(h.head); jump(h.head, true); }}
                  className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                    current === h.head ? 'bg-premium-charcoal text-white' : 'bg-zen-bg text-muted-taupe hover:text-premium-charcoal'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div ref={body} className="flex-1 min-h-0 overflow-y-auto px-6 pb-[calc(1.5rem_+_var(--sab))]">
          {none && (
            <p className="py-10 text-center text-[13px] text-muted-taupe">No category called “{query.trim()}”.</p>
          )}
          {groups.map(g => g.list.length > 0 && (
            <section key={g.head} ref={el => { sections.current[g.head] = el; }} className="pt-3 pb-2" aria-label={g.label}>
              <h4 className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-taupe mb-2">{g.label}</h4>
              <div className="flex flex-wrap gap-1.5">
                {g.list.map(item => {
                  const on = item.id === value;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => pick(item.id)}
                      aria-pressed={on}
                      className={`px-2.5 py-1.5 rounded-xl text-[13px] font-medium border whitespace-nowrap transition-all flex items-center gap-1.5 ${
                        on ? 'bg-sage text-white border-sage shadow-sm' : 'bg-zen-bg text-premium-charcoal border-transparent hover:border-premium-charcoal/[0.12]'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">{item.icon}</span>
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default CategoryPicker;
