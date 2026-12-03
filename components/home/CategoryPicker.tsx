import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FIELD_BY_CODE } from '../../services/ledger/fields';
import { pickSections, startHead, type PickHead } from '../../services/ledger/pick';
import { ownFieldDef, type OwnField } from '../../services/ledger/ownFields';
import { fieldLabel } from '../../services/ledger/fields';
import { useBackHandler } from '../../utils/backStack';
import { fieldIcon } from '../../utils/categoryIcon';
import { tick } from '../../utils/haptics';

/**
 * Choosing a category (from 1.15.0, a field of the booking framework): money
 * out offers Spending and Moved, money in offers Money in, Refunds and
 * Moved, each in the sheet's groups, with a search box over all of them. New
 * entry, the edit sheets and Review use it. It opens on the head the entry's
 * field is under; the chips at the top jump to the others. Under a spending
 * or income group, people can add their own.
 *
 * `extra` puts answers that aren't fields first: Review's types of payee
 * (your own account, family, a loan or card), which save a payee rule.
 */
export interface PickItem {
  id: string;
  label: string;
  icon: string;
}

const EXTRA = 'extra';

const fine = (): boolean => {
  try { return window.matchMedia('(pointer: fine)').matches; } catch { return false; }
};

const CategoryPicker: React.FC<{
  title?: string;
  /** The field chosen now (its code), marked. */
  value?: string;
  /** Money out (or in): what's offered, and where it opens. */
  out: boolean;
  business?: boolean;
  own?: readonly OwnField[];
  /** Adds a field of the person's own under a group; its code, or null when it couldn't be added. */
  onAddOwn?: (group: string, name: string) => string | null;
  /** Answers that aren't fields, shown first under their own heading. */
  extra?: { label: string; items: readonly PickItem[] };
  /** The heads offered; all for the direction when left out. */
  heads?: readonly PickHead[];
  onPick: (id: string) => void;
  onClose: () => void;
}> = ({ title = 'Choose a category', value, out, business = false, own = [], onAddOwn, extra, heads, onPick, onClose }) => {
  const titleId = useId();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const sections = useRef<Record<string, HTMLElement | null>>({});

  const all = useMemo(() => pickSections(out, business, own).filter(s => !heads || heads.includes(s.head)), [out, business, own, heads]);
  const chips = useMemo(() => [
    ...(extra ? [{ head: EXTRA, label: extra.label }] : []),
    ...all.map(s => ({ head: s.head as string, label: s.label })),
  ], [all, extra]);
  const current0 = value ? FIELD_BY_CODE.get(value) ?? (own.find(o => o.code === value) ? ownFieldDef(own.find(o => o.code === value)!) ?? undefined : undefined) : undefined;
  const [current, setCurrent] = useState<string>(() => {
    if (extra && !value) return EXTRA;
    const h = startHead(current0, out);
    return all.some(s => s.head === h) ? h : chips[0]?.head ?? 'spend';
  });

  const q = query.trim().toLowerCase();
  const shownSections = useMemo(() => all.map(s => ({
    ...s,
    groups: s.groups
      .map(g => ({ ...g, fields: q ? g.fields.filter(f => fieldLabel(f).toLowerCase().includes(q) || g.group.toLowerCase().includes(q)) : g.fields }))
      .filter(g => g.fields.length > 0 || (!q && g.canAdd)),
  })), [all, q]);
  const extraItems = extra ? (q ? extra.items.filter(i => i.label.toLowerCase().includes(q)) : extra.items) : [];

  useBackHandler(true, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const jump = (head: string, smooth: boolean) => {
    const el = sections.current[head];
    const box = body.current;
    if (!el || !box) return;
    box.scrollTo({ top: el.offsetTop - box.offsetTop - 4, behavior: smooth ? 'smooth' : 'auto' });
  };
  // Open on the head that fits, without a visible scroll.
  useLayoutEffect(() => { if (current !== chips[0]?.head) jump(current, false); /* once */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (id: string) => { tick(); onPick(id); };
  const addOwn = (group: string) => {
    const name = newName.replace(/\s+/g, ' ').trim();
    if (!name || !onAddOwn) return;
    const code = onAddOwn(group, name);
    if (code) { setAdding(null); setNewName(''); pick(code); }
  };
  const none = extraItems.length === 0 && shownSections.every(s => s.groups.every(g => g.fields.length === 0));

  const chip = (id: string, label: string, icon: string) => {
    const on = id === value;
    return (
      <button
        key={id}
        type="button"
        onClick={() => pick(id)}
        aria-pressed={on}
        className={`px-2.5 py-1.5 rounded-xl text-[13px] font-medium border whitespace-nowrap transition-all flex items-center gap-1.5 ${
          on ? 'bg-sage text-white border-sage shadow-sm' : 'bg-zen-bg text-premium-charcoal border-transparent hover:border-premium-charcoal/[0.12]'
        }`}
      >
        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">{icon}</span>
        {label}
      </button>
    );
  };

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
          {!query && chips.length > 1 && (
            <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar" role="tablist" aria-label="Groups">
              {chips.map(h => (
                <button
                  key={h.head}
                  type="button"
                  role="tab"
                  aria-selected={current === h.head}
                  onClick={() => { setCurrent(h.head); jump(h.head, true); }}
                  className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors whitespace-nowrap ${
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
          {extra && extraItems.length > 0 && (
            <section ref={el => { sections.current[EXTRA] = el; }} className="pt-3 pb-2" aria-label={extra.label}>
              <h4 className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-taupe mb-2">{extra.label}</h4>
              <div className="flex flex-wrap gap-1.5">{extraItems.map(i => chip(i.id, i.label, i.icon))}</div>
            </section>
          )}
          {shownSections.map(s => s.groups.length > 0 && (
            <section key={s.head} ref={el => { sections.current[s.head] = el; }} className="pt-3 pb-2" aria-label={s.label}>
              <h4 className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-taupe mb-2">{s.label}</h4>
              {s.groups.map(g => (
                <div key={g.group} className="mb-3">
                  <p className="text-[12px] font-semibold text-premium-charcoal/70 mb-1.5">{g.group}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {g.fields.map(f => chip(f.code, fieldLabel(f), fieldIcon(f)))}
                    {g.canAdd && onAddOwn && !q && (adding === g.group ? (
                      <form
                        className="flex items-center gap-1.5"
                        onSubmit={e => { e.preventDefault(); addOwn(g.group); }}
                      >
                        <input
                          value={newName}
                          onChange={e => setNewName(e.target.value)}
                          maxLength={40}
                          autoFocus
                          placeholder="Name"
                          aria-label={`A category of your own under ${g.group}`}
                          className="w-36 px-2.5 py-1.5 rounded-xl text-[16px] md:text-[13px] border border-premium-charcoal/[0.12] bg-white text-premium-charcoal focus:outline-none focus:ring-2 focus:ring-sage/30"
                        />
                        <button type="submit" disabled={!newName.trim()} className="px-2.5 py-1.5 rounded-xl text-[13px] font-semibold bg-sage text-white disabled:opacity-40">Add</button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setAdding(g.group); setNewName(''); }}
                        className="px-2.5 py-1.5 rounded-xl text-[13px] font-medium border border-dashed border-premium-charcoal/[0.18] text-muted-taupe whitespace-nowrap flex items-center gap-1.5 hover:text-premium-charcoal"
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">add</span>
                        Your own
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default CategoryPicker;
