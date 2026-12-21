import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SPLIT_NAME } from '../../utils/platform';
import PageHeader from '../ui/PageHeader';
import { Card, IconChip, SectionTitle } from '../ui/Paper';
import { Denim, DenimFigure, DenimLabel, Pocket } from '../ui/Denim';
import { Mascot } from '../ui/Brand';
import Garden from '../ui/Garden';
import { db } from '../../services/firebase';
import {
  activeMembers, groupDebts, groupTitle, memberOf, ordinalDay, owedBetween, repeatDate, yourNet,
  type HubItem, type HubRepeat, type MemberId, type Transfer,
} from '../../services/hub';
import { clearNudge, type HubGroupState } from '../../services/hubStore';
import { tick } from '../../utils/haptics';
import { useMedia, WIDE } from '../../utils/useMedia';
import { ActionTile, Avatar, dayLabel, money, moneyWhole, onDay, useSplitGate, who, whoLower } from './common';
import { localDay } from '../../utils/dates';
import SettleSheet, { type SettleStart } from './SettleSheet';
import GroupSettingsSheet from './GroupSettingsSheet';
import { useInvite } from './useInvite';
import SettlementSheet from './SettlementSheet';
import RemindSheet from './RemindSheet';
import RepeatSheet from './RepeatSheet';
import GroupSummary from './GroupSummary';
import type { OpenGroup } from './HubHome';
import { categoryIcon } from './icons';

/**
 * A group (a fresh look from the 3 Dec 2026 review): where you stand on the
 * wallet, what you do here (add, settle up, its summary, a monthly cost),
 * reminders and payments waiting for you, who owes whom (with a reminder for
 * whoever owes you), its costs every month, and its activity by month. On a
 * computer, activity sits beside the rest.
 */
const GroupPage: React.FC<{
  uid: string;
  state: HubGroupState;
  allGroups: HubGroupState[];
  onBack: () => void;
  onAddExpense: (paidBy?: MemberId) => void;
  onEditExpense: (item: HubItem) => void;
  /** A new cost every month, or changes to one. */
  onAddRepeat: () => void;
  onEditRepeat: (repeat: HubRepeat) => void;
  /** Opened from the front page to settle up with someone, or to confirm a payment. */
  open?: OpenGroup;
}> = ({ uid, state, allGroups, onBack, onAddExpense, onEditExpense, onAddRepeat, onEditRepeat, open }) => {
  const { group, items, repeats, nudges, ready } = state;
  const me = memberOf(group, uid);
  const net = yourNet(group, items, uid);
  const debts = useMemo(() => groupDebts(group, items), [group, items]);
  const [settle, setSettle] = useState<SettleStart | null>(null);
  // Members and settings, opened at the top or straight at "Add someone".
  const [settings, setSettings] = useState<null | 'all' | 'add'>(null);
  const [settlement, setSettlement] = useState<HubItem | null>(null);
  const [remind, setRemind] = useState<{ friend: MemberId; amount: number } | null>(null);
  const [repeatOpen, setRepeatOpen] = useState<HubRepeat | null>(null);
  const [summary, setSummary] = useState(false);
  const wide = useMedia(WIDE);
  const active = activeMembers(group);
  const people = active.length;
  // "You, Ravi and Meera", "You, Ravi, Meera and 3 more".
  const names = useMemo(() => {
    const list = [...active].sort((a, b) => Number(b === me) - Number(a === me)).map(id => who(group, id, me));
    if (list.length <= 3) return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list.join('');
    return `${list.slice(0, 3).join(', ')} and ${list.length - 3} more`;
  }, [active, group, me]);
  // Friends who haven't joined yet: an invite brings them in.
  const waiting = active.filter(id => !group.members[id].uid);
  const invites = useInvite(group);
  const { gate } = useSplitGate();
  // Monthly costs, reminders and the summary: Splitz's extras (Essential).
  const extras = useSplitGate(true).gate;

  const live = items.filter(i => !i.deleted);
  const spent = live.reduce((s, i) => s + (i.kind === 'expense' ? i.amount : 0), 0);
  const count = live.filter(i => i.kind === 'expense').length;
  const myShare = me ? live.reduce((s, i) => s + (i.kind === 'expense' ? i.owed?.[me] ?? 0 : 0), 0) : 0;
  const myPaid = me ? live.reduce((s, i) => s + (i.kind === 'expense' && i.paidBy === me ? i.amount : 0), 0) : 0;

  // Yours first, then the rest.
  const shown = [...debts].sort((a, b) => Number(b.from === me || b.to === me) - Number(a.from === me || a.to === me));

  // Reminders to you that still stand, and UPI payments to you to confirm.
  const reminders = nudges.filter(n => n.to === me && me && owedBetween(group, items, me, n.from) > 0);
  const toConfirm = items.filter(i => i.kind === 'settle' && !i.deleted && i.status === 'pending' && i.to && i.paidBy !== me
    && (group.members[i.to]?.uid === uid || (!group.members[i.to]?.uid && i.createdBy === uid)));

  const openSettle = (t?: Transfer) => {
    tick();
    if (t) setSettle({ from: t.from, to: t.to, amount: t.amount });
    else {
      const mine = debts.find(d => d.from === me) ?? debts.find(d => d.to === me);
      setSettle(mine ? { from: mine.from, to: mine.to, amount: mine.amount } : { from: me ?? undefined });
    }
  };

  // Opened from the front page: straight into settling up, or the payment to confirm.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !open || !ready) return;
    opened.current = true;
    if (open.confirm) setSettlement(open.confirm);
    else if (open.settleWith && me) {
      const theyOwe = owedBetween(group, items, open.settleWith, me);
      const youOwe = owedBetween(group, items, me, open.settleWith);
      setSettle(youOwe > 0 ? { from: me, to: open.settleWith, amount: youOwe }
        : theyOwe > 0 ? { from: open.settleWith, to: me, amount: theyOwe }
          : { from: me, to: open.settleWith });
    }
  }, [open, ready, group, items, me]);

  // Reminders that no longer stand (settled since) are cleared, by whoever sees them first.
  useEffect(() => {
    if (!ready) return;
    for (const n of nudges) {
      if (owedBetween(group, items, n.to, n.from) <= 0) void clearNudge(db, group.id, n).catch(() => { /* someone else did */ });
    }
  }, [ready, nudges, group, items]);

  // ── Sections ───────────────────────────────────────────────────────────────

  const hero = (
    <Denim aria-label={`Your balance in ${groupTitle(group, uid)}`}>
      <DenimLabel className="tracking-wide">{net > 0 ? "You're owed" : net < 0 ? 'You owe' : 'Your balance'}</DenimLabel>
      <DenimFigure className="mt-4" size={!ready || net === 0 ? 'md' : 'lg'}>{!ready ? '…' : net === 0 ? 'Settled up' : money(net)}</DenimFigure>
      <p className="mt-2 text-[12px] font-medium text-denim-mut truncate">{group.kind === 'pair' ? 'Just the two of you' : names}</p>
      <div className="grid grid-cols-2 gap-2.5 mt-4">
        <Pocket label="Group spending" icon="receipt_long" value={moneyWhole(spent)} note={`${count} ${count === 1 ? 'expense' : 'expenses'}`} />
        <Pocket label="Your share" icon="person" value={moneyWhole(myShare)} note={`You paid ${moneyWhole(myPaid)}`} />
      </div>
    </Denim>
  );

  const actions = (
    <nav aria-label="In this group">
      <div className="grid grid-cols-4 gap-2.5 lg:gap-3">
        <ActionTile icon="add_card" label="Add expense" tint="bg-sage-light text-sage" onClick={() => { tick(); gate(() => onAddExpense(me ?? undefined))(); }} />
        <ActionTile icon="handshake" label="Settle up" tint="bg-blue-zen-light text-blue-zen" onClick={() => openSettle()} badge={toConfirm.length} />
        <ActionTile icon="analytics" label="Summary" tint="bg-sand-light text-sand-ink" onClick={() => { tick(); extras(() => setSummary(true))(); }} />
        <ActionTile icon="event_repeat" label="Monthly cost" tint="bg-rose-light text-rose" onClick={() => { tick(); extras(onAddRepeat)(); }} />
      </div>
    </nav>
  );

  const attention = (reminders.length > 0 || toConfirm.length > 0) && (
    <Card flush className="caution" aria-label="Waiting for you">
      <ul className="divide-y divide-black/[0.04]">
        {reminders.map(n => {
          const owe = me ? owedBetween(group, items, me, n.from) : 0;
          return (
            <li key={n.id} className="flex items-center gap-3 px-5 py-3.5">
              <IconChip icon="notifications_active" tint="bg-white/70 text-sand-ink" size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold caution-ink truncate">{group.members[n.from]?.name ?? 'Someone'} reminded you</span>
                <span className="block text-[12px] caution-ink opacity-80 truncate">You owe them {money(owe)} · {dayLabel(localDay(new Date(n.at)))}</span>
              </span>
              <button onClick={() => { tick(); setSettle({ from: me ?? undefined, to: n.from, amount: owe }); }} className="shrink-0 text-[12px] font-bold caution-ink px-2 py-1">Settle up</button>
              <button onClick={() => { tick(); void clearNudge(db, group.id, n).catch(() => {}); }} className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center caution-ink hover:bg-white/50" aria-label="Dismiss the reminder">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
              </button>
            </li>
          );
        })}
        {toConfirm.map(i => (
          <li key={i.id}>
            <button onClick={() => { tick(); setSettlement(i); }} className="w-full flex items-center gap-3 px-5 py-3.5 text-left">
              <IconChip icon="qr_code_2" tint="bg-white/70 text-sand-ink" size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold caution-ink truncate">{who(group, i.paidBy, me)} says they paid {whoLower(group, i.to ?? '', me)}</span>
                <span className="block text-[12px] caution-ink opacity-80 truncate">{money(i.amount)} by UPI · did it arrive?</span>
              </span>
              <span className="shrink-0 text-[12px] font-bold caution-ink">Check</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );

  const joinBanner = waiting.length > 0 && (
    <div className="flex items-center gap-3 bg-white/70 border border-sage-border rounded-2xl px-4 py-3">
      <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">mail</span>
      <p className="flex-1 min-w-0 text-[13px] text-premium-charcoal">
        {waiting.length === 1
          ? <>{group.members[waiting[0]].name} hasn't joined yet.</>
          : <>{waiting.length} friends haven't joined yet.</>}
        {invites.note && <span className={`block ${invites.note.tone === 'error' ? 'text-rose' : 'text-muted-taupe'} break-words`}>{invites.note.text}</span>}
      </p>
      <button
        onClick={() => { tick(); if (waiting.length === 1) invites.send(waiting[0]); else setSettings('all'); }}
        disabled={invites.busy !== null}
        className="shrink-0 px-3.5 py-2 rounded-xl bg-sage text-white text-[13px] font-semibold disabled:opacity-50"
      >
        {invites.busy ? 'Opening…' : waiting.length === 1 ? 'Invite' : 'Invite them'}
      </button>
    </div>
  );

  const members = group.kind === 'group' && (
    <Card flush>
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          onClick={() => { tick(); setSettings('all'); }}
          className="min-w-0 flex-1 text-left"
          aria-label={`${names}. Members and settings`}
        >
          <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{names}</span>
          <span className="block text-[12px] text-muted-taupe">{people} {people === 1 ? 'person' : 'people'} in the group</span>
        </button>
        <button
          onClick={() => { tick(); gate(() => setSettings('add'))(); }}
          className="shrink-0 px-3.5 py-2 rounded-xl bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal flex items-center gap-1.5 shadow-sm"
        >
          <span className="material-symbols-outlined text-[18px] text-sage" aria-hidden="true">person_add</span>
          Add people
        </button>
      </div>
    </Card>
  );

  const owes = live.length > 0 && (
    <section aria-labelledby="group-owes">
      <SectionTitle as="h2" aside={group.simplify ? 'Fewest payments' : undefined}><span id="group-owes">Who owes whom</span></SectionTitle>
      <Card flush>
        {shown.length === 0 ? (
          <p className="px-5 py-4 text-[14px] text-muted-taupe">Everyone's settled up.</p>
        ) : (
          <ul className="divide-y divide-black/[0.04]">
            {shown.map(t => {
              const yours = t.from === me || t.to === me;
              const sentAt = nudges.find(n => n.from === t.to && n.to === t.from)?.at;
              return (
                <li key={`${t.from}>${t.to}`} className="flex items-center">
                  <button
                    onClick={() => openSettle(t)}
                    className="min-w-0 flex-1 flex items-center gap-3 pl-5 pr-3 py-3.5 text-left hover:bg-sage-light/20 transition-colors"
                    aria-label={`${who(group, t.from, me)} ${t.from === me ? 'owe' : 'owes'} ${whoLower(group, t.to, me)} ${money(t.amount)}. Settle up`}
                  >
                    <Avatar name={group.members[t.from]?.name ?? '?'} joined={!!group.members[t.from]?.uid} size={30} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] text-premium-charcoal truncate">
                        <span className={yours && t.from === me ? 'font-semibold' : ''}>{who(group, t.from, me)}</span>
                        <span className="text-muted-taupe"> {t.from === me ? 'owe' : 'owes'} </span>
                        <span className={yours && t.to === me ? 'font-semibold' : ''}>{whoLower(group, t.to, me)}</span>
                      </span>
                      <span className="block text-[12px] truncate">
                        <span className={`font-semibold tabular-nums text-[14px] ${t.from === me ? 'text-rose' : t.to === me ? 'text-sage' : 'text-premium-charcoal'}`}>{money(t.amount)}</span>
                        {t.to === me && sentAt && <span className="text-muted-taupe"> · reminded {onDay(localDay(new Date(sentAt)))}</span>}
                      </span>
                    </span>
                  </button>
                  {t.to === me && (
                    <button
                      onClick={() => { tick(); extras(() => setRemind({ friend: t.from, amount: t.amount }))(); }}
                      className="shrink-0 mr-4 px-3 py-1.5 rounded-full bg-sage-light text-sage text-[12px] font-bold hover:bg-sage hover:text-white transition-colors"
                      aria-label={`Remind ${group.members[t.from]?.name ?? 'them'}`}
                    >
                      Remind
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );

  const monthly = (repeats.length > 0 || live.length > 0) && (
    <section aria-labelledby="group-monthly">
      <SectionTitle as="h2" action={{ label: 'Add', onClick: () => { tick(); extras(onAddRepeat)(); } }}><span id="group-monthly">Every month</span></SectionTitle>
      <Card flush>
        {repeats.length === 0 ? (
          <button onClick={() => { tick(); extras(onAddRepeat)(); }} className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-sage-light/20 transition-colors">
            <IconChip icon="event_repeat" tint="bg-rose-light text-rose" size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-premium-charcoal">Rent, Wi-Fi, a subscription?</span>
              <span className="block text-[12px] text-muted-taupe">Add it once: {SPLIT_NAME} adds it every month on its day, split the same way.</span>
            </span>
            <span className="material-symbols-outlined text-muted-taupe" aria-hidden="true">add</span>
          </button>
        ) : (
          <ul className="divide-y divide-black/[0.04]">
            {repeats.map(r => (
              <li key={r.id}>
                <button onClick={() => { tick(); setRepeatOpen(r); }} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors">
                  <IconChip icon={r.category ? categoryIcon(r.category) : 'event_repeat'} tint="bg-rose-light text-rose" size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{r.title}</span>
                    <span className="block text-[12px] text-muted-taupe truncate">
                      On the {ordinalDay(r.day)} · next {dayLabel(repeatDate(r.next, r.day))}
                    </span>
                  </span>
                  <span className="text-[14px] font-semibold tabular-nums text-premium-charcoal shrink-0">{money(r.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );

  // Activity by month, newest first.
  const months = useMemo(() => {
    const by = new Map<string, HubItem[]>();
    for (const i of items) {
      const m = i.date.slice(0, 7);
      by.set(m, [...(by.get(m) ?? []), i]);
    }
    return [...by.entries()];
  }, [items]);

  const activity = (
    <section aria-labelledby="group-activity">
      <SectionTitle as="h2"><span id="group-activity">Activity</span></SectionTitle>
      {items.length === 0 ? (
        <Card className="text-center">
          <Mascot pose="think" height={96} className="mx-auto" />
          <p className="text-[15px] font-semibold text-premium-charcoal mt-2">Nothing here yet</p>
          <p className="text-[13px] text-muted-taupe">Add the first expense, and {SPLIT_NAME} shares it out.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {months.map(([m, list]) => (
            <div key={m}>
              <p className="text-[12px] font-semibold text-muted-taupe px-1 mb-2">{monthTitle(m)}</p>
              <Card flush>
                <ul className="divide-y divide-black/[0.04]">
                  {list.map(item => (
                    <li key={item.id}>
                      {item.kind === 'expense'
                        ? <ExpenseRow item={item} state={state} me={me} onOpen={() => { tick(); onEditExpense(item); }} />
                        : <SettleRow item={item} state={state} me={me} uid={uid} onOpen={() => { tick(); setSettlement(item); }} />}
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="relative min-h-page pb-36 lg:pb-12 w-full max-w-[430px] md:max-w-3xl lg:max-w-6xl mx-auto" data-noswipe>
      <Garden />
      <PageHeader
        title={groupTitle(group, uid)}
        subtitle={group.kind === 'pair' ? 'Just the two of you' : `${people} people${group.simplify ? ' · Simplified' : ''}`}
        onBack={onBack}
        backLabel={`Back to ${SPLIT_NAME}`}
        right={
          <button
            onClick={() => { tick(); setSettings('all'); }}
            className="w-10 h-10 flex items-center justify-center rounded-full text-premium-charcoal hover:bg-white/70 transition-colors"
            aria-label={group.kind === 'pair' ? 'People and settings' : 'Members and settings'}
          >
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">group</span>
          </button>
        }
      />

      <div className="px-5 lg:px-8 pt-1">
        {wide ? (
          <div className="grid grid-cols-12 gap-6 items-start">
            <div className="col-span-7 space-y-6 min-w-0">{hero}{activity}</div>
            <div className="col-span-5 space-y-5 min-w-0">{actions}{attention}{joinBanner}{owes}{monthly}{members}</div>
          </div>
        ) : (
          <div className="space-y-5">{hero}{actions}{attention}{joinBanner}{members}{owes}{monthly}{activity}</div>
        )}
      </div>

      {settle && <SettleSheet uid={uid} state={state} start={settle} onClose={() => setSettle(null)} />}
      {settings && (
        <GroupSettingsSheet
          uid={uid}
          state={state}
          allGroups={allGroups}
          startAt={settings === 'add' ? 'add' : undefined}
          onClose={() => setSettings(null)}
          onGone={() => { setSettings(null); onBack(); }}
        />
      )}
      {settlement && <SettlementSheet uid={uid} state={state} item={settlement} onClose={() => setSettlement(null)} />}
      {remind && me && (
        <RemindSheet
          uid={uid}
          state={state}
          me={me}
          friend={remind.friend}
          amount={remind.amount}
          last={nudges.find(n => n.from === me && n.to === remind.friend)}
          onClose={() => setRemind(null)}
        />
      )}
      {repeatOpen && (
        <RepeatSheet
          uid={uid}
          state={state}
          repeat={repeatOpen}
          onEdit={() => { const r = repeatOpen; setRepeatOpen(null); onEditRepeat(r); }}
          onClose={() => setRepeatOpen(null)}
        />
      )}
      {summary && <GroupSummary uid={uid} state={state} onClose={() => setSummary(false)} />}
    </div>
  );
};

/** "December 2026". */
function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

const ExpenseRow: React.FC<{ item: HubItem; state: HubGroupState; me: MemberId | null; onOpen: () => void }> = ({ item, state, me, onOpen }) => {
  const { group } = state;
  const yourShare = me ? item.owed?.[me] ?? 0 : 0;
  const youPaid = item.paidBy === me;
  const lent = youPaid ? item.amount - yourShare : 0;
  // What it means for you, in two short lines on the right.
  let label: string;
  let amount: number | null = null;
  let tone = 'text-muted-taupe';
  if (item.deleted) label = 'deleted';
  else if (youPaid && lent > 0) { label = 'you lent'; amount = lent; tone = 'text-sage'; }
  else if (youPaid) label = 'just you';
  else if (yourShare > 0) { label = 'your share'; amount = yourShare; tone = 'text-rose'; }
  else label = 'not in it';
  const lines = item.split?.lines?.length ?? 0;
  return (
    <button onClick={onOpen} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors">
      <IconChip icon={categoryIcon(item.category)} tint={item.deleted ? 'bg-gray-100 text-muted-taupe' : 'bg-sage-light text-sage'} size="sm" />
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] font-semibold truncate ${item.deleted ? 'line-through text-muted-taupe' : 'text-premium-charcoal'}`}>{item.title}</span>
        <span className="block text-[12px] text-muted-taupe truncate">
          {dayLabel(item.date)} · {who(group, item.paidBy, me)} paid {money(item.amount)}
          {item.repeat ? ' · monthly' : ''}{lines ? ` · ${lines} ${lines === 1 ? 'item' : 'items'}` : ''}
        </span>
      </span>
      <span className={`shrink-0 text-right ${tone}`}>
        <span className="block text-[11px] leading-tight">{label}</span>
        {amount !== null && <span className="block text-[14px] font-semibold tabular-nums">{money(amount)}</span>}
      </span>
    </button>
  );
};

const SettleRow: React.FC<{ item: HubItem; state: HubGroupState; me: MemberId | null; uid: string; onOpen: () => void }> = ({ item, state, me, uid, onOpen }) => {
  const { group } = state;
  const pending = item.status === 'pending' && !item.deleted;
  const to = item.to ?? '';
  // Who confirms a UPI payment: the person paid, or for a friend who hasn't
  // joined, whoever recorded it (as the rules have it).
  const payee = group.members[to];
  const yoursToConfirm = pending && (payee?.uid === uid || (!payee?.uid && item.createdBy === uid));
  return (
    <button onClick={onOpen} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors">
      <IconChip icon={item.method === 'upi' ? 'qr_code_2' : 'payments'} tint={item.deleted ? 'bg-gray-100 text-muted-taupe' : pending ? 'bg-sand-light text-sand-ink' : 'bg-blue-zen-light text-blue-zen'} size="sm" />
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] font-semibold truncate ${item.deleted ? 'line-through text-muted-taupe' : 'text-premium-charcoal'}`}>
          {who(group, item.paidBy, me)} paid {whoLower(group, to, me)}
        </span>
        <span className="block text-[12px] text-muted-taupe truncate">
          {dayLabel(item.date)} · {pending
            // Only UPI payments wait, so "UPI" goes without saying here.
            ? (yoursToConfirm ? <span className="text-sand-ink font-semibold">tap to confirm</span> : 'not confirmed yet')
            : item.method === 'upi' ? 'UPI' : item.method === 'cash' ? 'Cash' : 'Paid'}
        </span>
      </span>
      <span className={`shrink-0 text-right ${item.deleted ? 'text-muted-taupe' : pending ? 'text-sand-ink' : 'text-premium-charcoal'}`}>
        {(pending || item.deleted) && <span className="block text-[11px] leading-tight">{item.deleted ? 'deleted' : 'pending'}</span>}
        <span className={`block text-[14px] font-semibold tabular-nums ${item.deleted ? 'line-through' : ''}`}>{money(item.amount)}</span>
      </span>
    </button>
  );
};

export default GroupPage;
