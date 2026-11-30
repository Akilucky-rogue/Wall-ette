import React, { useMemo, useState } from 'react';
import { SPLIT_NAME } from '../../utils/platform';
import PageHeader from '../ui/PageHeader';
import { Card, IconChip, SectionTitle } from '../ui/Paper';
import { Mascot } from '../ui/Brand';
import Garden from '../ui/Garden';
import {
  activeMembers, groupDebts, groupTitle, memberOf, yourNet,
  type HubItem, type MemberId, type Transfer,
} from '../../services/hub';
import type { HubGroupState } from '../../services/hubStore';
import { tick } from '../../utils/haptics';
import { dayLabel, money, useSplitGate, who, whoLower } from './common';
import SettleSheet, { type SettleStart } from './SettleSheet';
import GroupSettingsSheet from './GroupSettingsSheet';
import { useInvite } from './useInvite';
import SettlementSheet from './SettlementSheet';

/** A category's icon in the activity list. */
const ICONS: Record<string, string> = {
  Dining: 'restaurant', 'Food Delivery': 'takeout_dining', Coffee: 'local_cafe', Groceries: 'shopping_cart',
  'Taxi & Cab': 'local_taxi', Transport: 'commute', Fuel: 'local_gas_station', Flights: 'flight', Train: 'train',
  Hotel: 'hotel', Travel: 'luggage', Vacation: 'beach_access', Rent: 'home', Electricity: 'bolt', Utilities: 'bolt',
  'Phone & Internet': 'wifi', Movies: 'movie', Entertainment: 'celebration', Shopping: 'shopping_bag', Gifts: 'redeem',
};

/**
 * A group: your balance in it, who owes whom (simplified, or pair by pair),
 * and its activity, newest first.
 */
const GroupPage: React.FC<{
  uid: string;
  state: HubGroupState;
  allGroups: HubGroupState[];
  onBack: () => void;
  onAddExpense: (paidBy?: MemberId) => void;
  onEditExpense: (item: HubItem) => void;
}> = ({ uid, state, allGroups, onBack, onAddExpense, onEditExpense }) => {
  const { group, items, ready } = state;
  const me = memberOf(group, uid);
  const net = yourNet(group, items, uid);
  const debts = useMemo(() => groupDebts(group, items), [group, items]);
  const [settle, setSettle] = useState<SettleStart | null>(null);
  // Members and settings, opened at the top or straight at "Add someone".
  const [settings, setSettings] = useState<null | 'all' | 'add'>(null);
  const [settlement, setSettlement] = useState<HubItem | null>(null);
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

  // Yours first, then the rest.
  const shown = [...debts].sort((a, b) => Number(b.from === me || b.to === me) - Number(a.from === me || a.to === me));

  const openSettle = (t?: Transfer) => {
    tick();
    if (t) setSettle({ from: t.from, to: t.to, amount: t.amount });
    else {
      const mine = debts.find(d => d.from === me) ?? debts.find(d => d.to === me);
      setSettle(mine ? { from: mine.from, to: mine.to, amount: mine.amount } : { from: me ?? undefined });
    }
  };

  return (
    <div className="relative min-h-page pb-36 lg:pb-12" data-noswipe>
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

      <div className="px-5 lg:px-8 space-y-5 max-w-3xl">
        <Card>
          <p className="text-[12px] text-muted-taupe">{net > 0 ? "You're owed" : net < 0 ? 'You owe' : 'Your balance'}</p>
          <p className={`font-display font-bold text-[30px] tabular-nums leading-tight ${net > 0 ? 'text-sage' : net < 0 ? 'text-rose' : 'text-premium-charcoal'}`}>
            {!ready ? '…' : net === 0 ? 'Settled up' : money(net)}
          </p>
          <div className="grid grid-cols-2 gap-3 mt-4">
            <button onClick={() => { tick(); gate(() => onAddExpense(me ?? undefined))(); }} className="bg-sage text-white py-3 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all flex items-center justify-center gap-1.5">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>
              Add expense
            </button>
            <button onClick={() => openSettle()} className="bg-white border border-sage-border text-premium-charcoal py-3 rounded-2xl font-semibold shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-1.5">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">handshake</span>
              Settle up
            </button>
          </div>
        </Card>

        {group.kind === 'group' && (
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
        )}

        {waiting.length > 0 && (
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
        )}

        {items.some(i => !i.deleted) && (
          <section>
            <SectionTitle as="h2" aside={group.simplify ? 'Fewest payments' : undefined}>Who owes whom</SectionTitle>
            <Card flush>
              {shown.length === 0 ? (
                <p className="px-5 py-4 text-[14px] text-muted-taupe">Everyone's settled up.</p>
              ) : (
                <ul className="divide-y divide-black/[0.04]">
                  {shown.map(t => {
                    const yours = t.from === me || t.to === me;
                    return (
                      <li key={`${t.from}>${t.to}`}>
                        <button
                          onClick={() => openSettle(t)}
                          className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors"
                          aria-label={`${who(group, t.from, me)} ${t.from === me ? 'owe' : 'owes'} ${whoLower(group, t.to, me)} ${money(t.amount)}. Settle up`}
                        >
                          <span className="min-w-0 flex-1 text-[14px] text-premium-charcoal">
                            <span className={yours && t.from === me ? 'font-semibold' : ''}>{who(group, t.from, me)}</span>
                            <span className="text-muted-taupe"> {t.from === me ? 'owe' : 'owes'} </span>
                            <span className={yours && t.to === me ? 'font-semibold' : ''}>{whoLower(group, t.to, me)}</span>
                          </span>
                          <span className={`font-semibold tabular-nums text-[14px] ${t.from === me ? 'text-rose' : t.to === me ? 'text-sage' : 'text-premium-charcoal'}`}>{money(t.amount)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </section>
        )}

        <section>
          <SectionTitle as="h2">Activity</SectionTitle>
          {items.length === 0 ? (
            <Card className="text-center">
              <Mascot pose="think" height={96} className="mx-auto" />
              <p className="text-[15px] font-semibold text-premium-charcoal mt-2">Nothing here yet</p>
              <p className="text-[13px] text-muted-taupe">Add the first expense, and {SPLIT_NAME} shares it out.</p>
            </Card>
          ) : (
            <Card flush>
              <ul className="divide-y divide-black/[0.04]">
                {items.map(item => (
                  <li key={item.id}>
                    {item.kind === 'expense'
                      ? <ExpenseRow item={item} state={state} me={me} onOpen={() => { tick(); onEditExpense(item); }} />
                      : <SettleRow item={item} state={state} me={me} uid={uid} onOpen={() => { tick(); setSettlement(item); }} />}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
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
    </div>
  );
};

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
  return (
    <button onClick={onOpen} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors">
      <IconChip icon={ICONS[item.category ?? ''] ?? 'receipt_long'} tint={item.deleted ? 'bg-gray-100 text-muted-taupe' : 'bg-sage-light text-sage'} size="sm" />
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] font-semibold truncate ${item.deleted ? 'line-through text-muted-taupe' : 'text-premium-charcoal'}`}>{item.title}</span>
        <span className="block text-[12px] text-muted-taupe truncate">
          {dayLabel(item.date)} · {who(group, item.paidBy, me)} paid {money(item.amount)}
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
