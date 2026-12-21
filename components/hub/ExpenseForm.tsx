import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Segmented } from '../ui/Paper';
import { CATEGORIES, TransactionType, type Transaction } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { linkCandidates } from '../../services/hubLedger';
import { db } from '../../services/firebase';
import {
  LINE_LIMITS, activeMembers, memberOf, memberOrder, nextMonth, ordinalDay, repeatDate, repeatDayOf,
  splitAmount, splitItemised, toPaise, usedLines,
  type HubItem, type HubLine, type HubRepeat, type HubSplit, type MemberId, type SplitHow, type SplitResult,
} from '../../services/hub';
import {
  deleteItem, newItemId, newRepeatId, saveExpense, saveExpenseRepeating, saveRepeat, type HubGroupState,
} from '../../services/hubStore';
import { dayText, monthLabel } from '../../services/hubSummary';
import { useBackHandler } from '../../utils/backStack';
import { localDay } from '../../utils/dates';
import { done, removed, tick } from '../../utils/haptics';
import { Avatar, Label, fieldClass, money, onDay, primaryButton, useSplitGate, who, writeError, written } from './common';
import { prettyMerchant } from '../../services/analyticsService';

/** How a split is entered: the four saved ways, or line by line (saved as exact amounts). */
type FormHow = SplitHow | 'items';

const HOWS: readonly { value: FormHow; label: string }[] = [
  { value: 'equal', label: 'Equally' },
  { value: 'items', label: 'Items' },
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

/** A line of an itemised bill as it's typed. */
interface LineDraft { key: number; title: string; amount: string; members: MemberId[] }
let lineKey = 0;
const blankLine = (): LineDraft => ({ key: ++lineKey, title: '', amount: '', members: [] });

/**
 * Adding or changing an expense: what for, how much, when, who paid, and how
 * it's split (equally among some or all, item by item, exact amounts,
 * percentages or shares). The split always adds up to the paisa before it
 * can be saved. From the 3 Dec 2026 review it also adds a cost the group
 * shares every month (`asRepeat`, or "Repeat every month" on a new expense)
 * and changes one (`repeat`).
 */
const ExpenseForm: React.FC<{
  uid: string;
  state: HubGroupState;
  item?: HubItem;
  paidBy?: MemberId;
  /**
   * A payment in your wallet to split ("Split this" in the Vault): its
   * amount, day and payee, paid by you; saving links the two, so only your
   * share counts as spending.
   */
  entry?: Transaction;
  /** Changes to a cost the group shares every month. */
  repeat?: HubRepeat;
  /** A new cost the group shares every month. */
  asRepeat?: boolean;
  onClose: () => void;
  /** After saving, with the group's name (for the Vault's message). */
  onSaved?: () => void;
}> = ({ uid, state, item, paidBy: startPayer, entry, repeat, asRepeat = false, onClose, onSaved }) => {
  const { group } = state;
  const me = memberOf(group, uid);
  const { storedTransactions, editTransaction, formatEntry } = useWallet();
  // A monthly cost itself, not one month's expense.
  const template = !!repeat || asRepeat;
  const base: Pick<HubItem, 'title' | 'amount' | 'paidBy' | 'split' | 'owed' | 'category' | 'note'> | undefined = repeat ?? item;
  // The wallet entry this expense is linked to, if any.
  const linked = useMemo(
    () => (item ? storedTransactions.find(t => t.hub?.kind === 'expense' && t.hub.item === item.id && t.hub.group === group.id) ?? null : null),
    [item, storedTransactions, group.id],
  );
  // Members who can be in a new split, plus anyone already in this one.
  const members = useMemo(() => {
    const inItem = new Set<MemberId>([...(base ? [base.paidBy] : []), ...Object.keys(base?.owed ?? {})]);
    return memberOrder(group).filter(id => !group.members[id].left || inItem.has(id));
  }, [group, base]);

  const [title, setTitle] = useState(base?.title ?? (entry ? (entry.merchant ? prettyMerchant(entry.merchant) : entry.category || '').slice(0, 80) : ''));
  const [amountText, setAmountText] = useState(base ? rupees(base.amount) : entry ? rupees(Math.round(entry.amount * 100)) : '');
  const [date, setDate] = useState(item?.date ?? (entry ? entry.date.slice(0, 10) : localDay()));
  const [paidBy, setPaidBy] = useState<MemberId>(base?.paidBy ?? (entry ? me : null) ?? startPayer ?? me ?? members[0]);
  const savedLines = base?.split?.lines;
  const [how, setHow] = useState<FormHow>(savedLines?.length ? 'items' : base?.split?.how ?? 'equal');
  const [included, setIncluded] = useState<Set<MemberId>>(() =>
    new Set(base?.split?.how === 'equal' ? Object.keys(base.split.parts) : activeMembers(group)));
  const [parts, setParts] = useState<Record<MemberId, string>>(() => {
    if (!base?.split || base.split.how === 'equal' || savedLines?.length) return {};
    const p = base.split.parts;
    return Object.fromEntries(Object.entries(p).map(([id, v]) => [id, base.split!.how === 'amounts' ? rupees(v) : String(v)]));
  });
  const [lines, setLines] = useState<LineDraft[]>(() =>
    savedLines?.length ? savedLines.map(l => ({ key: ++lineKey, title: l.title, amount: rupees(l.amount), members: l.members })) : [blankLine()]);
  const fromEntry = entry && (SPEND as readonly string[]).includes(entry.category) ? entry.category : '';
  const [category, setCategory] = useState(base?.category ?? fromEntry);
  const [categoryTouched, setCategoryTouched] = useState(Boolean(base?.category || fromEntry));
  const [note, setNote] = useState(base?.note ?? '');
  // Every month: a new expense can start repeating; a monthly cost has its day.
  const [repeating, setRepeating] = useState(false);
  const [day, setDay] = useState<number>(repeat?.day ?? repeatDayOf(localDay()));
  const thisMonth = localDay().slice(0, 7);
  const [starts, setStarts] = useState<'this' | 'next'>('this');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBackHandler(true, () => { if (!busy) onClose(); });

  // A category follows the title until it's picked by hand.
  useEffect(() => {
    if (!categoryTouched) setCategory(suggestCategory(title));
  }, [title, categoryTouched]);

  // Item by item: the lines as the arithmetic reads them.
  const itemLines: HubLine[] = useMemo(() => lines.map(l => ({
    title: l.title.trim().slice(0, LINE_LIMITS.title),
    amount: toPaise(l.amount) ?? 0,
    members: memberOrder(group).filter(id => l.members.includes(id)),
  })), [lines, group]);
  const itemsSum = usedLines(itemLines).reduce((s, l) => s + (l.amount > 0 ? l.amount : 0), 0);
  // With no total typed, an itemised bill comes to its items.
  const typed = toPaise(amountText);
  const amount = how === 'items' && !amountText.trim() ? (itemsSum > 0 ? itemsSum : null) : typed;

  const split: HubSplit = useMemo(() => {
    if (how === 'items') return { how: 'amounts', parts: {} };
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

  const itemised = how === 'items' && amount ? splitItemised(amount, itemLines, memberOrder(group)) : null;
  const result: SplitResult | null = how === 'items'
    ? (itemised ? (itemised.ok ? { ok: true, owed: itemised.owed } : { ok: false, message: itemised.message }) : null)
    : (amount ? splitAmount(amount, split, memberOrder(group)) : null);
  // What's saved: an itemised bill keeps its lines, with the final shares as exact amounts.
  const savedSplit: HubSplit = how === 'items' && result?.ok
    ? { how: 'amounts', parts: result.owed, lines: usedLines(itemLines) }
    : split;
  const canSave = title.trim().length > 0 && amount !== null && amount > 0 && result?.ok === true && !busy;

  const setPart = (id: MemberId, v: string) => setParts(p => ({ ...p, [id]: v }));
  const setLine = (key: number, change: Partial<LineDraft>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...change } : l)));
  const toggleHad = (key: number, id: MemberId) => {
    tick();
    setLines(ls => ls.map(l => (l.key === key ? { ...l, members: l.members.includes(id) ? l.members.filter(x => x !== id) : [...l.members, id] } : l)));
  };

  // Itemised bills are Essential's and Plus's (Splitz's extras).
  const extras = useSplitGate(true);
  // Switching how to split starts from something sensible.
  const chooseHow = (h: FormHow) => {
    if (h === 'items' && !extras.allowed) { extras.gate(() => {})(); return; }
    tick();
    setHow(h);
    if (h === 'shares' && Object.keys(parts).length === 0) {
      setParts(Object.fromEntries(activeMembers(group).map(id => [id, '1'])));
    }
    setError(null);
  };

  const save = async () => {
    if (!canSave || !result?.ok || amount === null) return;
    // A monthly cost, or a bill by items, needs Splitz's extras (Essential).
    if ((template || how === 'items') && !extras.allowed) { extras.gate(() => {})(); return; }
    setBusy(true);
    setError(null);
    const fields = {
      title, amount, paidBy, split: savedSplit, owed: result.owed,
      category: category || undefined, note: note || undefined,
    };
    try {
      if (template) {
        // A monthly cost: changes keep its next month; a new one starts this month or next.
        const next = repeat ? repeat.next : starts === 'this' ? thisMonth : nextMonth(thisMonth);
        await written(saveRepeat(db, uid, group.id, { ...fields, day, next }, repeat));
        done();
        onSaved?.();
        onClose();
        return;
      }
      const id = item?.id ?? newItemId(db, group.id);
      if (!item && repeating) {
        // This month's expense now, and every month from the next.
        await written(saveExpenseRepeating(db, uid, group.id, { ...fields, date }, {
          ...fields, day: repeatDayOf(date), next: nextMonth(date.slice(0, 7)),
        }, id, newRepeatId(db, group.id)));
      } else {
        await written(saveExpense(db, uid, group.id, { ...fields, date }, item, id));
      }
      // Your share on the wallet entry: what counts as your spending.
      const share = me ? (result.owed[me] ?? 0) / 100 : 0;
      const wallet = entry ?? linked;
      if (wallet && paidBy === me) {
        await editTransaction(wallet.id, { hub: { group: group.id, item: id, kind: 'expense', share } });
      } else if (linked) {
        // No longer paid by you: the wallet entry counts in full again.
        await editTransaction(linked.id, { hub: undefined });
      }
      done();
      onSaved?.();
      onClose();
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  // An expense you paid, not yet linked: payments in your wallet it could be.
  const candidates = useMemo(() => {
    if (!item || linked || item.deleted || item.paidBy !== me) return [];
    return linkCandidates(storedTransactions, { amount: item.amount / 100, date: item.date, type: TransactionType.EXPENSE }).slice(0, 2);
  }, [item, linked, me, storedTransactions]);

  const link = async (t: Transaction | null) => {
    if (!item) return;
    tick();
    if (t) await editTransaction(t.id, { hub: { group: group.id, item: item.id, kind: 'expense', share: me ? (item.owed?.[me] ?? 0) / 100 : 0 } });
    else if (linked) await editTransaction(linked.id, { hub: undefined });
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
  const heading = template
    ? (repeat ? 'Monthly cost' : 'New monthly cost')
    : item ? (item.deleted ? 'Deleted expense' : 'Edit expense') : 'Add expense';

  return createPortal(
    <div className="fixed inset-0 z-[90] bg-zen-bg overflow-y-auto" data-noswipe role="dialog" aria-modal="true" aria-labelledby="hub-expense-title">
      <div className="max-w-[430px] md:max-w-xl mx-auto min-h-full flex flex-col">
        <div className="flex items-center gap-2 px-5 pt-[calc(1.5rem_+_var(--sat))] pb-3 sticky top-0 bg-zen-bg/90 backdrop-blur-md z-10">
          <button onClick={onClose} disabled={busy} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full hover:bg-white/70" aria-label="Close without saving">
            <span className="material-symbols-outlined text-[24px] text-premium-charcoal" aria-hidden="true">close</span>
          </button>
          <h2 id="hub-expense-title" className="flex-1 font-display font-bold text-[22px] text-premium-charcoal truncate">{heading}</h2>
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
          {item?.repeat && !item.deleted && (
            <p className="flex items-start gap-2 text-[13px] text-muted-taupe bg-white rounded-2xl px-4 py-3 shadow-soft">
              <span className="material-symbols-outlined text-[18px] text-rose" aria-hidden="true">event_repeat</span>
              <span>This is one month of a monthly cost: changes here are for this month only. To change every month, open it under Every month.</span>
            </p>
          )}
          {template && (
            <p className="flex items-start gap-2 text-[13px] text-muted-taupe bg-white rounded-2xl px-4 py-3 shadow-soft">
              <span className="material-symbols-outlined text-[18px] text-rose" aria-hidden="true">event_repeat</span>
              <span>Splitz adds it to the group as an expense on the {ordinalDay(day)} of every month, split the same way. {repeat ? 'Changes apply from the next month added; the months already added stay as they were.' : ''}</span>
            </p>
          )}

          <div>
            <Label htmlFor="hub-title">What for</Label>
            <input id="hub-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder={template ? 'Rent, Wi-Fi, a subscription…' : 'Dinner, cab, groceries…'} className={fieldClass} autoFocus={!item && !repeat} />
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div>
              <Label htmlFor="hub-amount">{how === 'items' ? 'Bill total' : 'Amount'}</Label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-taupe text-[15px]" aria-hidden="true">₹</span>
                <input
                  id="hub-amount" inputMode="decimal" value={amountText}
                  onChange={e => setAmountText(e.target.value.replace(/[^\d.,]/g, ''))}
                  readOnly={!!entry || !!linked}
                  aria-describedby={entry || linked ? 'hub-amount-from' : undefined}
                  placeholder={how === 'items' && itemsSum > 0 ? rupees(itemsSum) : '0'}
                  className={`${fieldClass} pl-8 font-semibold tabular-nums ${entry || linked ? 'opacity-70' : ''}`}
                />
              </div>
            </div>
            {template ? (
              <div>
                <Label htmlFor="hub-day">On the</Label>
                <select id="hub-day" value={day} onChange={e => setDay(Number(e.target.value))} className={`${fieldClass} pr-8`} aria-label="Day of the month it's added">
                  {Array.from({ length: 28 }, (_, i) => i + 1).map(d => <option key={d} value={d}>{ordinalDay(d)}</option>)}
                </select>
              </div>
            ) : (
              <div>
                <Label htmlFor="hub-date">Date</Label>
                <input id="hub-date" type="date" value={date} max={localDay()} onChange={e => e.target.value && setDate(e.target.value)} className={fieldClass} />
              </div>
            )}
          </div>

          {asRepeat && (
            <div>
              <Label>First added</Label>
              <Segmented
                options={[
                  { value: 'this' as const, label: `This month (${monthLabel(thisMonth).split(' ')[0]})` },
                  { value: 'next' as const, label: `From ${monthLabel(nextMonth(thisMonth)).split(' ')[0]}` },
                ]}
                value={starts}
                onChange={v => { tick(); setStarts(v); }}
                label="When it's first added"
              />
              <p className="mt-2 text-[12px] text-muted-taupe">
                {starts === 'this' && repeatDate(thisMonth, day) <= localDay()
                  ? `This month's is added as soon as you save (its day, the ${ordinalDay(day)}, has come).`
                  : `First added on ${dayText(repeatDate(starts === 'this' ? thisMonth : nextMonth(thisMonth), day))}.`}
              </p>
            </div>
          )}
          {repeat && (
            <p className="-mt-2 text-[12px] text-muted-taupe">Next added on {dayText(repeatDate(repeat.next, day))}.</p>
          )}

          {(entry || linked) && (
            <p id="hub-amount-from" className="-mt-2 text-[12px] text-muted-taupe flex items-start gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-sage" aria-hidden="true">account_balance_wallet</span>
              <span>
                From your wallet: {formatEntry((entry ?? linked)!)} {onDay((entry ?? linked)!.date.slice(0, 10))}.
                {' '}Your share counts as your spending; what the others owe you doesn't.
              </span>
            </p>
          )}

          <div>
            <Label>Paid by</Label>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Paid by">
              {members.map(id => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={paidBy === id}
                  onClick={() => { tick(); setPaidBy(id); }}
                  disabled={!!entry && id !== me}
                  className={`flex items-center gap-2 pl-1.5 pr-3.5 py-1.5 rounded-full border text-[14px] font-semibold transition-colors disabled:opacity-40 ${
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
            {how === 'items' ? (
              <ItemLines
                lines={lines}
                members={members}
                state={state}
                me={me}
                onChange={setLine}
                onToggle={toggleHad}
                onAdd={() => { tick(); setLines(ls => (ls.length >= LINE_LIMITS.lines ? ls : [...ls, blankLine()])); }}
                onRemove={(key) => { tick(); setLines(ls => (ls.length > 1 ? ls.filter(l => l.key !== key) : [blankLine()])); }}
              />
            ) : (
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
            )}
            {how === 'items' && itemised?.ok && (
              <div className="mt-3 bg-white rounded-3xl shadow-soft px-4 py-3">
                <p className="text-[12px] text-muted-taupe">
                  Items {money(itemised.itemsTotal)}
                  {itemised.rest > 0 && <> · tax, service and tip <b className="text-premium-charcoal">{money(itemised.rest)}</b> (the rest of the bill), shared in proportion</>}
                  {itemised.rest < 0 && <> · a discount of <b className="text-premium-charcoal">{money(itemised.rest)}</b>, taken off in proportion</>}
                  {itemised.rest === 0 && <> · the items make up the whole bill</>}
                </p>
                <ul className="mt-2 space-y-1">
                  {members.filter(id => (result?.ok ? result.owed[id] : 0)).map(id => (
                    <li key={id} className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="text-premium-charcoal truncate">{who(group, id, me)}</span>
                      <span className="font-semibold tabular-nums text-premium-charcoal">{money(result?.ok ? result.owed[id] ?? 0 : 0)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {amount !== null && amount > 0 && result && !result.ok && (
              <p className="mt-2 text-[13px] text-rose font-semibold" role="status">{result.message}</p>
            )}
            {how === 'items' && amount === null && (
              <p className="mt-2 text-[12px] text-muted-taupe">Add each item, its price and who had it. With the bill's total above, whatever the items don't cover (tax, service, tip) is shared in proportion.</p>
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

          {!item && !template && (
            <label className="flex items-center gap-3 bg-white rounded-2xl px-4 py-3.5 shadow-soft cursor-pointer">
              <span className="material-symbols-outlined text-[22px] text-rose" aria-hidden="true">event_repeat</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-semibold text-premium-charcoal">Repeat every month</span>
                <span className="block text-[12px] text-muted-taupe">
                  {repeating
                    ? `Added again on the ${ordinalDay(repeatDayOf(date))} of each month from ${monthLabel(nextMonth(date.slice(0, 7)))}, split the same way.`
                    : 'For rent, Wi-Fi or a subscription the group shares.'}
                </span>
              </span>
              <span className="relative inline-flex items-center shrink-0">
                <input type="checkbox" role="switch" className="sr-only peer" checked={repeating} onChange={() => { tick(); setRepeating(r => !r); }} aria-label="Repeat every month" />
                <span aria-hidden="true" className="block w-11 h-6 bg-gray-200 rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-sage/40 peer-checked:bg-sage after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:border-gray-300 after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white" />
              </span>
            </label>
          )}

          {item && !item.deleted && item.paidBy === me && (linked || candidates.length > 0) && (
            <div>
              <Label>In your wallet</Label>
              {linked ? (
                <div className="flex items-center gap-3 bg-white rounded-2xl px-4 py-3 shadow-soft">
                  <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">link</span>
                  <span className="flex-1 min-w-0 text-[13px] text-premium-charcoal">
                    Linked to your payment {linked.merchant ? `to ${prettyMerchant(linked.merchant)} ` : ''}of {formatEntry(linked)} {onDay(linked.date.slice(0, 10))}: only your share counts as spending.
                  </span>
                  <button onClick={() => link(null)} className="text-[13px] font-semibold text-rose shrink-0">Unlink</button>
                </div>
              ) : (
                <ul className="space-y-2">
                  {candidates.map(t => (
                    <li key={t.id} className="flex items-center gap-3 bg-white rounded-2xl px-4 py-3 shadow-soft">
                      <span className="flex-1 min-w-0 text-[13px] text-premium-charcoal">
                        Is this your payment{t.merchant ? ` to ${prettyMerchant(t.merchant)}` : ''} of {formatEntry(t)} {onDay(t.date.slice(0, 10))}?
                      </span>
                      <button onClick={() => link(t)} className="text-[13px] font-semibold text-sage shrink-0">Link it</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {error && <p className="text-[13px] text-rose font-semibold" role="alert">{error}</p>}
        </div>

        <div className="sticky bottom-0 px-5 pt-3 pb-[calc(1.25rem_+_var(--sab))] bg-gradient-to-t from-zen-bg via-zen-bg to-transparent">
          <button onClick={save} disabled={!canSave} className={primaryButton}>
            {busy ? 'Saving…' : template ? (repeat ? 'Save changes' : 'Add monthly cost') : item ? 'Save changes' : repeating ? 'Add and repeat monthly' : 'Add expense'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** An itemised bill's lines: what, its price, and who had it (tap their initials). */
const ItemLines: React.FC<{
  lines: LineDraft[];
  members: MemberId[];
  state: HubGroupState;
  me: MemberId | null;
  onChange: (key: number, change: Partial<LineDraft>) => void;
  onToggle: (key: number, id: MemberId) => void;
  onAdd: () => void;
  onRemove: (key: number) => void;
}> = ({ lines, members, state, me, onChange, onToggle, onAdd, onRemove }) => {
  const { group } = state;
  return (
    <div className="mt-3 space-y-2.5">
      {lines.map((l, i) => (
        <div key={l.key} className="bg-white rounded-3xl shadow-soft px-4 pt-3 pb-3.5">
          <div className="flex items-center gap-2">
            <input
              value={l.title}
              onChange={e => onChange(l.key, { title: e.target.value })}
              maxLength={LINE_LIMITS.title}
              placeholder={`Item ${i + 1}`}
              aria-label={`Item ${i + 1}: what`}
              className="flex-1 min-w-0 bg-transparent text-[15px] font-semibold text-premium-charcoal placeholder:text-muted-taupe/70 focus:outline-none py-1"
            />
            <div className="relative w-28 shrink-0">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-taupe text-[13px]" aria-hidden="true">₹</span>
              <input
                inputMode="decimal"
                value={l.amount}
                onChange={e => onChange(l.key, { amount: e.target.value.replace(/[^\d.,]/g, '') })}
                placeholder="0"
                aria-label={`Item ${i + 1}: price`}
                className="w-full bg-zen-bg border border-black/[0.06] rounded-xl py-2 pl-6 pr-3 text-right text-[14px] font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-sage/30"
              />
            </div>
            <button onClick={() => onRemove(l.key)} className="w-8 h-8 rounded-full flex items-center justify-center text-muted-taupe hover:bg-premium-charcoal/[0.05] shrink-0" aria-label={`Remove item ${i + 1}`}>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2" role="group" aria-label={`Who had item ${i + 1}`}>
            {members.map(id => {
              const on = l.members.includes(id);
              return (
                <button
                  key={id}
                  onClick={() => onToggle(l.key, id)}
                  aria-pressed={on}
                  className={`flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border text-[12px] font-semibold transition-colors ${
                    on ? 'bg-sage text-white border-sage' : 'bg-white border-black/[0.08] text-premium-charcoal'
                  }`}
                >
                  <Avatar name={group.members[id].name} joined={!!group.members[id].uid} size={20} />
                  {who(group, id, me)}
                </button>
              );
            })}
            <button
              onClick={() => { tick(); onChange(l.key, { members: l.members.length === members.length ? [] : [...members] }); }}
              className="px-2.5 py-1 rounded-full text-[12px] font-semibold text-sage hover:bg-sage-light/40"
            >
              {l.members.length === members.length ? 'No one' : 'Everyone'}
            </button>
          </div>
        </div>
      ))}
      <button
        onClick={onAdd}
        disabled={lines.length >= LINE_LIMITS.lines}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl py-3 text-[14px] font-semibold border border-dashed border-sage/50 text-sage hover:bg-sage-light/40 disabled:opacity-40"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
        Add an item
      </button>
    </div>
  );
};

export default ExpenseForm;
