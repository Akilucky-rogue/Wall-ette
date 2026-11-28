import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Segmented } from '../ui/Paper';
import { CATEGORIES } from '../../types';
import { db } from '../../services/firebase';
import {
  activeMembers, memberOf, memberOrder, splitAmount, toPaise,
  type HubItem, type HubSplit, type MemberId, type SplitHow,
} from '../../services/hub';
import { deleteItem, saveExpense, type HubGroupState } from '../../services/hubStore';
import { useBackHandler } from '../../utils/backStack';
import { localDay } from '../../utils/dates';
import { done, removed, tick } from '../../utils/haptics';
import { Avatar, Label, fieldClass, money, primaryButton, who, writeError, written } from './common';

const HOWS: readonly { value: SplitHow; label: string }[] = [
  { value: 'equal', label: 'Equally' },
  { value: 'amounts', label: 'Amounts' },
  { value: 'percent', label: '%' },
  { value: 'shares', label: 'Shares' },
];

// Spending categories only (no income, transfers or adjustments).
const SPEND = CATEGORIES.filter(c => ![
  'Salary', 'Freelance', 'Bonus', 'Interest Income', 'Dividend', 'Investment Returns', 'Redemption proceeds',
  'Rental Income', 'Refunds', 'Investment', 'Transfer Out', 'Transfer In', 'Cash Withdrawal', 'Adjustment', 'Uncategorized',
].includes(c));

/** A category for what people usually split, from the title; none when unsure. */
export function suggestCategory(title: string): string {
  const t = title.toLowerCase();
  const rules: [RegExp, string][] = [
    [/dinner|lunch|breakfast|brunch|restaurant|meal|food|pizza|biryani|drinks|bar\b|pub\b/, 'Dining'],
    [/zomato|swiggy/, 'Food Delivery'],
    [/coffee|cafe|chai|starbucks/, 'Coffee'],
    [/grocer|vegetable|fruit|milk|blinkit|zepto|bigbasket|instamart|dmart/, 'Groceries'],
    [/\bcab\b|taxi|uber|ola\b|rapido|auto\b/, 'Taxi & Cab'],
    [/petrol|diesel|fuel/, 'Fuel'],
    [/flight|airfare|indigo|vistara|air india/, 'Flights'],
    [/train|irctc/, 'Train'],
    [/hotel|stay|airbnb|hostel|resort/, 'Hotel'],
    [/rent\b/, 'Rent'],
    [/electric|power bill/, 'Electricity'],
    [/wifi|wi-fi|internet|broadband/, 'Phone & Internet'],
    [/movie|cinema|pvr|inox/, 'Movies'],
    [/gift|present/, 'Gifts'],
    [/trip|holiday|vacation/, 'Travel'],
  ];
  for (const [rx, c] of rules) if (rx.test(t)) return c;
  return '';
}

const rupees = (paise: number) => (paise % 100 ? (paise / 100).toFixed(2) : String(paise / 100));

/**
 * Adding or changing an expense: what for, how much, when, who paid, and how
 * it's split (equally among some or all, exact amounts, percentages or
 * shares). The split always adds up to the paisa before it can be saved.
 */
const ExpenseForm: React.FC<{
  uid: string;
  state: HubGroupState;
  item?: HubItem;
  paidBy?: MemberId;
  onClose: () => void;
}> = ({ uid, state, item, paidBy: startPayer, onClose }) => {
  const { group } = state;
  const me = memberOf(group, uid);
  // Members who can be in a new split, plus anyone already in this one.
  const members = useMemo(() => {
    const inItem = new Set<MemberId>([...(item ? [item.paidBy] : []), ...Object.keys(item?.owed ?? {})]);
    return memberOrder(group).filter(id => !group.members[id].left || inItem.has(id));
  }, [group, item]);

  const [title, setTitle] = useState(item?.title ?? '');
  const [amountText, setAmountText] = useState(item ? rupees(item.amount) : '');
  const [date, setDate] = useState(item?.date ?? localDay());
  const [paidBy, setPaidBy] = useState<MemberId>(item?.paidBy ?? startPayer ?? me ?? members[0]);
  const [how, setHow] = useState<SplitHow>(item?.split?.how ?? 'equal');
  const [included, setIncluded] = useState<Set<MemberId>>(() =>
    new Set(item?.split?.how === 'equal' ? Object.keys(item.split.parts) : activeMembers(group)));
  const [parts, setParts] = useState<Record<MemberId, string>>(() => {
    if (!item?.split || item.split.how === 'equal') return {};
    const p = item.split.parts;
    return Object.fromEntries(Object.entries(p).map(([id, v]) => [id, item.split!.how === 'amounts' ? rupees(v) : String(v)]));
  });
  const [category, setCategory] = useState(item?.category ?? '');
  const [categoryTouched, setCategoryTouched] = useState(Boolean(item?.category));
  const [note, setNote] = useState(item?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBackHandler(true, () => { if (!busy) onClose(); });

  // A category follows the title until it's picked by hand.
  useEffect(() => {
    if (!categoryTouched) setCategory(suggestCategory(title));
  }, [title, categoryTouched]);

  const amount = toPaise(amountText);

  const split: HubSplit = useMemo(() => {
    if (how === 'equal') return { how, parts: Object.fromEntries([...included].map(id => [id, 1])) };
    const out: Record<MemberId, number> = {};
    for (const id of members) {
      const text = (parts[id] ?? '').trim();
      if (!text) continue;
      const v = how === 'amounts' ? toPaise(text) : Number(text.replace(/,/g, ''));
      if (v !== null && Number.isFinite(v) && v > 0) out[id] = v;
    }
    return { how, parts: out };
  }, [how, included, parts, members]);

  const result = amount ? splitAmount(amount, split, memberOrder(group)) : null;
  const canSave = title.trim().length > 0 && amount !== null && amount > 0 && result?.ok === true && !busy;

  const setPart = (id: MemberId, v: string) => setParts(p => ({ ...p, [id]: v }));

  // Switching how to split starts from something sensible.
  const chooseHow = (h: SplitHow) => {
    tick();
    setHow(h);
    if (h === 'shares' && Object.keys(parts).length === 0) {
      setParts(Object.fromEntries(activeMembers(group).map(id => [id, '1'])));
    }
    setError(null);
  };

  const save = async () => {
    if (!canSave || !result?.ok || amount === null) return;
    setBusy(true);
    setError(null);
    try {
      await written(saveExpense(db, uid, group.id, {
        title, amount, date, paidBy, split, owed: result.owed,
        category: category || undefined, note: note || undefined,
      }, item));
      done();
      onClose();
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  const remove = async (deleted: boolean) => {
    if (!item) return;
    setBusy(true);
    try {
      await written(deleteItem(db, uid, group.id, item, deleted));
      removed();
      onClose();
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  const shareOf = (id: MemberId): number | null => (result?.ok ? result.owed[id] ?? 0 : null);

  return createPortal(
    <div className="fixed inset-0 z-[90] bg-zen-bg overflow-y-auto" data-noswipe role="dialog" aria-modal="true" aria-labelledby="hub-expense-title">
      <div className="max-w-[430px] md:max-w-xl mx-auto min-h-full flex flex-col">
        <div className="flex items-center gap-2 px-5 pt-[calc(1.5rem_+_var(--sat))] pb-3 sticky top-0 bg-zen-bg/90 backdrop-blur-md z-10">
          <button onClick={onClose} disabled={busy} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full hover:bg-white/70" aria-label="Close without saving">
            <span className="material-symbols-outlined text-[24px] text-premium-charcoal" aria-hidden="true">close</span>
          </button>
          <h2 id="hub-expense-title" className="flex-1 font-display font-bold text-[22px] text-premium-charcoal truncate">
            {item ? (item.deleted ? 'Deleted expense' : 'Edit expense') : 'Add expense'}
          </h2>
          {item && (
            <button
              onClick={() => remove(!item.deleted)}
              disabled={busy}
              className={`px-3 py-2 rounded-full text-[13px] font-semibold ${item.deleted ? 'text-sage' : 'text-rose'} hover:bg-white/70`}
            >
              {item.deleted ? 'Restore' : 'Delete'}
            </button>
          )}
        </div>

        <div className="px-5 space-y-5 pb-36 flex-1">
          <div>
            <Label htmlFor="hub-title">What for</Label>
            <input id="hub-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="Dinner, cab, groceries…" className={fieldClass} autoFocus={!item} />
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div>
              <Label htmlFor="hub-amount">Amount</Label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-taupe text-[15px]" aria-hidden="true">₹</span>
                <input
                  id="hub-amount" inputMode="decimal" value={amountText}
                  onChange={e => setAmountText(e.target.value.replace(/[^\d.,]/g, ''))}
                  placeholder="0" className={`${fieldClass} pl-8 font-semibold tabular-nums`}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="hub-date">Date</Label>
              <input id="hub-date" type="date" value={date} max={localDay()} onChange={e => e.target.value && setDate(e.target.value)} className={fieldClass} />
            </div>
          </div>

          <div>
            <Label>Paid by</Label>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Paid by">
              {members.map(id => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={paidBy === id}
                  onClick={() => { tick(); setPaidBy(id); }}
                  className={`flex items-center gap-2 pl-1.5 pr-3.5 py-1.5 rounded-full border text-[14px] font-semibold transition-colors ${
                    paidBy === id ? 'bg-sage text-white border-sage' : 'bg-white border-black/[0.08] text-premium-charcoal'
                  }`}
                >
                  <Avatar name={group.members[id].name} joined={!!group.members[id].uid} size={26} />
                  {who(group, id, me)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label>Split</Label>
            <Segmented options={HOWS} value={how} onChange={chooseHow} label="How to split it" />
            <ul className="mt-3 bg-white rounded-3xl shadow-soft divide-y divide-black/[0.04]">
              {members.map(id => {
                const name = who(group, id, me);
                const share = shareOf(id);
                return (
                  <li key={id} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={group.members[id].name} joined={!!group.members[id].uid} size={32} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{name}</span>
                      {how !== 'amounts' && share !== null && share > 0 && (
                        <span className="block text-[12px] text-muted-taupe tabular-nums">{money(share)}</span>
                      )}
                    </span>
                    {how === 'equal' ? (
                      <input
                        type="checkbox"
                        checked={included.has(id)}
                        onChange={() => {
                          tick();
                          setIncluded(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
                        }}
                        className="w-6 h-6 accent-[rgb(var(--c-sage))]"
                        aria-label={`Split with ${name}`}
                      />
                    ) : (
                      <div className="relative w-28">
                        {how === 'amounts' && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-taupe text-[13px]" aria-hidden="true">₹</span>}
                        <input
                          inputMode="decimal"
                          value={parts[id] ?? ''}
                          onChange={e => setPart(id, e.target.value.replace(/[^\d.,]/g, ''))}
                          placeholder="0"
                          aria-label={`${name}: ${how === 'amounts' ? 'amount' : how === 'percent' ? 'percent' : 'shares'}`}
                          className={`w-full bg-zen-bg border border-black/[0.06] rounded-xl py-2 text-right text-[14px] font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-sage/30 ${how === 'amounts' ? 'pl-6 pr-3' : how === 'percent' ? 'pl-3 pr-7' : 'px-3'}`}
                        />
                        {how === 'percent' && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-taupe text-[13px]" aria-hidden="true">%</span>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {amount !== null && amount > 0 && result && !result.ok && (
              <p className="mt-2 text-[13px] text-rose font-semibold" role="status">{result.message}</p>
            )}
          </div>

          <div>
            <Label htmlFor="hub-category">Category</Label>
            <select
              id="hub-category"
              value={category}
              onChange={e => { setCategory(e.target.value); setCategoryTouched(true); }}
              className={fieldClass}
            >
              <option value="">None</option>
              {SPEND.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div>
            <Label htmlFor="hub-note">Note</Label>
            <textarea id="hub-note" value={note} onChange={e => setNote(e.target.value)} maxLength={300} rows={2} placeholder="Optional" className={`${fieldClass} resize-none`} />
          </div>

          {error && <p className="text-[13px] text-rose font-semibold" role="alert">{error}</p>}
        </div>

        <div className="sticky bottom-0 px-5 pt-3 pb-[calc(1.25rem_+_var(--sab))] bg-gradient-to-t from-zen-bg via-zen-bg to-transparent">
          <button onClick={save} disabled={!canSave} className={primaryButton}>
            {busy ? 'Saving…' : item ? 'Save changes' : 'Add expense'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ExpenseForm;
