import React, { useMemo, useState } from 'react';
import { TopBarRow } from '../home/HomeBar';
import { SPLIT_NAME } from '../../utils/platform';
import { AppScreen } from '../../types';
import { Card, IconChip, SectionTitle } from '../ui/Paper';
import { Denim, DenimFigure, DenimLabel, Pocket } from '../ui/Denim';
import { Mascot } from '../ui/Brand';
import Garden from '../ui/Garden';
import {
  activeMembers, counterparts, groupTitle, memberOf, yourNet, yourTotals, type Counterpart, type HubItem,
} from '../../services/hub';
import { yourUpi, type HubGroupState, type HubState } from '../../services/hubStore';
import { splitzAttention, type Attention } from '../../services/hubAttention';
import { tick } from '../../utils/haptics';
import { useMedia, WIDE } from '../../utils/useMedia';
import { useWallet } from '../../context/WalletContext';
import { ActionTile, Avatar, AvatarStack, BalancePill, Sheet, dayLabel, money, moneyWhole, useSplitGate, who } from './common';
import NewGroupSheet from './NewGroupSheet';
import UpiSheet from './UpiSheet';
import PersonSheet from './PersonSheet';
import { categoryIcon } from './icons';

/** What a tap on Splitz's front page can open in a group. */
export interface OpenGroup {
  /** Straight into settling up with this person (their member id in the group). */
  settleWith?: string;
  /** A UPI payment to confirm. */
  confirm?: HubItem;
}

/**
 * Splitz's front page (a fresh look from the 3 Dec 2026 review): where you
 * stand across every group on the wallet, the four things you do most, what
 * needs you (reminders and payments to confirm), your groups and the people
 * in them, recent activity, and your settings. On a computer the page fills
 * the width in two columns.
 */
const HubHome: React.FC<{
  uid: string;
  hub: HubState;
  onOpenGroup: (groupId: string, open?: OpenGroup) => void;
  /** Add an expense to a group (the form opens over the page). */
  onAddExpense: (groupId: string) => void;
  /** The bar's bell, and Splitz's links to the rest of the app. */
  onNavigate: (screen: AppScreen) => void;
}> = ({ uid, hub, onOpenGroup, onAddExpense, onNavigate }) => {
  const [sheet, setSheet] = useState<null | 'group' | 'pair' | 'upi' | 'pick-expense' | 'pick-settle'>(null);
  const { hubSharesOn, setHubSharesOn } = useWallet();
  // Without a plan: groups stay readable, nothing new is split.
  const { gate } = useSplitGate();
  const [person, setPerson] = useState<Counterpart | null>(null);
  const wide = useMedia(WIDE);

  const totals = useMemo(() => yourTotals(hub.groups, uid), [hub.groups, uid]);
  const people = useMemo(() => counterparts(hub.groups, uid), [hub.groups, uid]);
  const attention = useMemo(() => splitzAttention(hub.groups, uid), [hub.groups, uid]);
  const groups = hub.groups.filter(g => g.group.kind === 'group');
  const pairs = hub.groups.filter(g => g.group.kind === 'pair');
  const upi = yourUpi(hub.groups.map(g => g.group), uid);
  const owedBy = people.filter(p => p.net > 0).length;
  const owing = people.filter(p => p.net < 0).length;
  const net = totals.owedToYou - totals.youOwe;

  // People: everyone you have a balance with, then pairs that are settled.
  const settledPairs = pairs.filter(p => {
    const other = Object.values(p.group.members).find(m => m.uid !== uid);
    const key = other?.uid ? `u:${other.uid}` : null;
    return !people.some(c => c.key === key || c.groups.some(x => x.groupId === p.group.id));
  });

  const openPerson = (c: Counterpart) => {
    tick();
    // One group behind the balance: go straight to it.
    if (c.groups.length === 1) onOpenGroup(c.groups[0].groupId);
    else setPerson(c);
  };

  // Add an expense: straight into the one group, or pick which.
  const addExpense = gate(() => {
    if (hub.groups.length === 1) onAddExpense(hub.groups[0].group.id);
    else setSheet('pick-expense');
  });

  const empty = !hub.loading && hub.groups.length === 0;

  // ── Sections ───────────────────────────────────────────────────────────────

  const balance = hub.groups.length > 0 && (
    <Denim aria-label={`Your ${SPLIT_NAME} balance`}>
      <div className="flex items-center justify-between gap-3">
        <DenimLabel className="tracking-wide">
          {totals.owedToYou === 0 && totals.youOwe === 0 ? 'Across your groups' : net > 0 ? "Overall, you're owed" : net < 0 ? 'Overall, you owe' : "Overall, you're even"}
        </DenimLabel>
        <DenimLabel className="text-[11px]">
          {hub.groups.length} {hub.groups.length === 1 ? 'group' : 'groups'}
        </DenimLabel>
      </div>
      <DenimFigure className="mt-4" size={totals.owedToYou === 0 && totals.youOwe === 0 ? 'md' : 'lg'}>
        {totals.owedToYou === 0 && totals.youOwe === 0 ? "You're all settled up" : money(net)}
      </DenimFigure>
      <div className="grid grid-cols-2 gap-2.5 mt-5">
        <Pocket
          label="You're owed" icon="south_west"
          value={moneyWhole(totals.owedToYou)}
          note={owedBy ? `by ${owedBy} ${owedBy === 1 ? 'person' : 'people'}` : 'Nobody owes you'}
        />
        <Pocket
          label="You owe" icon="north_east"
          value={moneyWhole(totals.youOwe)}
          note={owing ? `to ${owing} ${owing === 1 ? 'person' : 'people'}` : 'You owe nobody'}
        />
      </div>
    </Denim>
  );

  const actions = hub.groups.length > 0 && (
    <nav aria-label={`${SPLIT_NAME} actions`}>
      <div className="grid grid-cols-4 gap-2.5 lg:gap-3">
        <ActionTile icon="receipt_long" label="Add expense" tint="bg-sage-light text-sage" onClick={() => { tick(); addExpense(); }} />
        <ActionTile icon="handshake" label="Settle up" tint="bg-blue-zen-light text-blue-zen" onClick={() => { tick(); setSheet('pick-settle'); }} />
        <ActionTile icon="group_add" label="New group" tint="bg-sand-light text-sand-ink" onClick={() => { tick(); gate(() => setSheet('group'))(); }} />
        <ActionTile icon="person_add" label="Add a person" tint="bg-rose-light text-rose" onClick={() => { tick(); gate(() => setSheet('pair'))(); }} />
      </div>
    </nav>
  );

  const waiting = attention.length > 0 && (
    <section aria-label="Waiting for you">
      <SectionTitle as="h2" aside={`${attention.length}`}>Waiting for you</SectionTitle>
      <Card flush className="caution">
        <ul className="divide-y divide-black/[0.04]">
          {attention.slice(0, 5).map(a => <AttentionRow key={a.id} a={a} onOpen={() => {
            tick();
            if (a.kind === 'confirm') onOpenGroup(a.groupId, { confirm: a.item });
            else onOpenGroup(a.groupId, { settleWith: a.nudge?.from });
          }} />)}
        </ul>
      </Card>
    </section>
  );

  const groupTiles = groups.length > 0 && (
    <section aria-labelledby="splitz-groups">
      <SectionTitle as="h2" action={{ label: 'New group', onClick: () => { tick(); gate(() => setSheet('group'))(); } }}>
        <span id="splitz-groups">Groups</span>
      </SectionTitle>
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {groups.map(g => <li key={g.group.id}><GroupTile state={g} uid={uid} onOpen={() => { tick(); onOpenGroup(g.group.id); }} /></li>)}
      </ul>
    </section>
  );

  const peopleList = (people.length > 0 || pairs.length > 0) && (
    <section aria-labelledby="splitz-people">
      <SectionTitle as="h2" action={{ label: 'Add a person', onClick: () => { tick(); gate(() => setSheet('pair'))(); } }}>
        <span id="splitz-people">People</span>
      </SectionTitle>
      <Card flush>
        <ul className="divide-y divide-black/[0.04]">
          {people.map(c => (
            <li key={c.key}>
              <button onClick={() => openPerson(c)} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors">
                <Avatar name={c.name} joined={c.key.startsWith('u:')} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-[15px] text-premium-charcoal truncate">{c.name}</span>
                  <span className="block text-[12px] text-muted-taupe truncate">
                    {c.groups.length === 1 ? groupLine(hub, c.groups[0].groupId, uid) : `In ${c.groups.length} groups`}
                  </span>
                </span>
                <span className={`text-[13px] font-semibold text-right shrink-0 tabular-nums ${c.net > 0 ? 'text-sage' : 'text-rose'}`}>
                  {c.net > 0 ? <>Owes you<span className="block text-[15px]">{money(c.net)}</span></> : <>You owe<span className="block text-[15px]">{money(c.net)}</span></>}
                </span>
              </button>
            </li>
          ))}
          {settledPairs.map(({ group }) => (
            <li key={group.id}>
              <button onClick={() => { tick(); onOpenGroup(group.id); }} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors">
                <Avatar name={groupTitle(group, uid)} joined={Object.values(group.members).every(m => !!m.uid)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-[15px] text-premium-charcoal truncate">{groupTitle(group, uid)}</span>
                  <span className="block text-[12px] text-muted-taupe">Just the two of you</span>
                </span>
                <span className="text-[13px] font-semibold text-muted-taupe shrink-0">Settled up</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );

  const recent = useMemo(() => {
    const all: { state: HubGroupState; item: HubItem }[] = [];
    for (const state of hub.groups) for (const item of state.items) if (!item.deleted) all.push({ state, item });
    return all.sort((a, b) => b.item.date.localeCompare(a.item.date) || (b.item.createdAt ?? '').localeCompare(a.item.createdAt ?? '')).slice(0, 6);
  }, [hub.groups]);

  const activity = recent.length > 0 && (
    <section aria-labelledby="splitz-recent">
      <SectionTitle as="h2"><span id="splitz-recent">Recent activity</span></SectionTitle>
      <Card flush>
        <ul className="divide-y divide-black/[0.04]">
          {recent.map(({ state, item }) => <RecentRow key={`${state.group.id}/${item.id}`} state={state} item={item} uid={uid} onOpen={() => { tick(); onOpenGroup(state.group.id); }} />)}
        </ul>
      </Card>
    </section>
  );

  const settings = hub.groups.length > 0 && (
    <section aria-labelledby="splitz-settings">
      <SectionTitle as="h2"><span id="splitz-settings">Settings</span></SectionTitle>
      <Card flush>
        <button onClick={() => { tick(); setSheet('upi'); }} className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-sage-light/20 transition-colors">
          <IconChip icon="qr_code_2" tint="bg-sand-light text-sand-ink" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-[15px] text-premium-charcoal">Your UPI ID</span>
            <span className="block text-[12px] text-muted-taupe truncate">{upi ?? 'Add it so friends can pay you back by UPI'}</span>
          </span>
          <span className="material-symbols-outlined text-muted-taupe" aria-hidden="true">chevron_right</span>
        </button>
        <label className="flex items-center gap-3 px-5 py-4 border-t border-black/[0.04] cursor-pointer">
          <IconChip icon="query_stats" tint="bg-sage-light text-sage" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-[15px] text-premium-charcoal">Your shares in Pulse</span>
            <span className="block text-[12px] text-muted-taupe">
              {hubSharesOn
                ? 'Your share of what friends paid counts as your spending, under its category.'
                : "Off: what you pay friends back counts as your spending instead."}
            </span>
          </span>
          <span className="relative inline-flex items-center shrink-0">
            <input
              type="checkbox"
              role="switch"
              className="sr-only peer"
              checked={hubSharesOn}
              onChange={() => { tick(); setHubSharesOn(!hubSharesOn); }}
              aria-label="Count your shares of what friends paid as your spending"
            />
            <span aria-hidden="true" className="block w-11 h-6 bg-gray-200 rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-sage/40 peer-checked:bg-sage after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:border-gray-300 after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white" />
          </span>
        </label>
      </Card>
    </section>
  );

  const status = (
    <>
      {hub.loading && hub.groups.length === 0 && (
        <Card className="flex items-center gap-3" aria-live="polite">
          <span className="material-symbols-outlined text-sage animate-spin" aria-hidden="true">progress_activity</span>
          <p className="text-[14px] text-muted-taupe">Getting your groups…</p>
        </Card>
      )}
      {hub.error && (
        <Card className="flex items-start gap-3" role="alert">
          <IconChip icon="cloud_off" tint="bg-rose-light text-rose" />
          <div>
            <p className="text-[14px] font-semibold text-premium-charcoal">{SPLIT_NAME} can't reach your groups</p>
            <p className="text-[13px] text-muted-taupe">Check your connection. What you add now saves when you're back online.</p>
          </div>
        </Card>
      )}
      {empty && (
        <Card className="text-center pt-6 max-w-xl mx-auto w-full">
          <Mascot pose="welcome" height={120} className="mx-auto" />
          <h3 className="font-display font-bold text-[20px] text-premium-charcoal mt-3">Split a trip, a flat or a dinner</h3>
          <p className="text-[14px] text-muted-taupe mt-1.5 max-w-[320px] mx-auto">
            Add what each of you paid. {SPLIT_NAME} works out who owes whom, reminds them, and you settle up in cash or by UPI.
          </p>
          <div className="grid grid-cols-2 gap-3 mt-5">
            <button onClick={() => { tick(); gate(() => setSheet('group'))(); }} className="bg-sage text-white py-3 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all">
              New group
            </button>
            <button onClick={() => { tick(); gate(() => setSheet('pair'))(); }} className="bg-white border border-sage-border text-premium-charcoal py-3 rounded-2xl font-semibold shadow-sm active:scale-[0.98] transition-all">
              Add a person
            </button>
          </div>
        </Card>
      )}
    </>
  );

  return (
    // A tab of its own from 1.13.0: its title and the bar, centred on wide
    // screens with the page filling the width (3 Dec 2026 review).
    <div className="relative w-full min-h-page max-w-[430px] md:max-w-3xl lg:max-w-6xl mx-auto pb-36 lg:pb-12">
      <Garden />
      <div className="bg-zen-bg/80 backdrop-blur-md px-6 pt-5 md:pt-6 pb-2 lg:px-8 page-head sticky top-0 z-30">
        <TopBarRow
          onNavigate={onNavigate}
          lead={<h1 className="text-premium-charcoal text-[22px] lg:text-[26px] font-display font-bold tracking-tight leading-tight">{SPLIT_NAME}</h1>}
        />
      </div>

      <div className="px-5 lg:px-8 pt-3">
        {status}
        {wide ? (
          <div className="grid grid-cols-12 gap-6 items-start">
            <div className="col-span-7 space-y-6 min-w-0">{balance}{groupTiles}{activity}</div>
            <div className="col-span-5 space-y-6 min-w-0">{actions}{waiting}{peopleList}{settings}</div>
          </div>
        ) : (
          <div className="space-y-5">{balance}{actions}{waiting}{groupTiles}{peopleList}{activity}{settings}</div>
        )}
      </div>

      {(sheet === 'group' || sheet === 'pair') && (
        <NewGroupSheet
          uid={uid}
          kind={sheet}
          groups={hub.groups.map(g => g.group)}
          onClose={() => setSheet(null)}
          onCreated={(id) => { setSheet(null); onOpenGroup(id); }}
        />
      )}
      {sheet === 'upi' && <UpiSheet uid={uid} groups={hub.groups.map(g => g.group)} onClose={() => setSheet(null)} />}
      {sheet === 'pick-expense' && (
        <PickGroupSheet
          title="Add an expense to…"
          icon="receipt_long"
          hub={hub}
          uid={uid}
          onClose={() => setSheet(null)}
          onPick={(id) => { setSheet(null); onAddExpense(id); }}
        />
      )}
      {sheet === 'pick-settle' && (
        <SettleWhoSheet
          people={people}
          hub={hub}
          uid={uid}
          onClose={() => setSheet(null)}
          onPick={(groupId, settleWith) => { setSheet(null); onOpenGroup(groupId, { settleWith }); }}
        />
      )}
      {person && (
        <PersonSheet
          person={person}
          hub={hub}
          uid={uid}
          onClose={() => setPerson(null)}
          onOpenGroup={(id) => { setPerson(null); onOpenGroup(id); }}
        />
      )}
    </div>
  );
};

/** A group as a tile: its name and people, where you stand, and when it last moved. */
const GroupTile: React.FC<{ state: HubGroupState; uid: string; onOpen: () => void }> = ({ state, uid, onOpen }) => {
  const { group, items, repeats, ready } = state;
  const net = yourNet(group, items, uid);
  const active = activeMembers(group);
  const spent = items.reduce((s, i) => s + (i.kind === 'expense' && !i.deleted ? i.amount : 0), 0);
  const last = items.find(i => !i.deleted)?.date;
  // The icon of what it spends most on.
  const top = useMemo(() => {
    const by = new Map<string, number>();
    for (const i of items) if (i.kind === 'expense' && !i.deleted && i.category) by.set(i.category, (by.get(i.category) ?? 0) + i.amount);
    return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [items]);
  return (
    <button onClick={onOpen} className="w-full h-full text-left bg-white rounded-3xl border border-black/[0.02] shadow-soft p-4 hover:shadow-raised active:scale-[0.99] transition-all">
      <span className="flex items-start gap-3">
        <IconChip icon={top ? categoryIcon(top) : 'groups'} tint="bg-sage-light text-sage" />
        <span className="min-w-0 flex-1">
          <span className="block font-display font-bold text-[16px] text-premium-charcoal truncate">{group.name}</span>
          <span className="block text-[12px] text-muted-taupe truncate">
            {active.length} people{spent > 0 ? ` · ${moneyWhole(spent)} spent` : ''}{repeats.length > 0 ? ` · ${repeats.length} monthly` : ''}
          </span>
        </span>
      </span>
      <span className="flex items-center justify-between gap-2 mt-3.5">
        <AvatarStack group={group} ids={active} />
        <BalancePill net={net} ready={ready} />
      </span>
      {last && <span className="block text-[11px] text-muted-taupe mt-2.5">Last added {dayLabel(last).replace(/^(Today|Yesterday)$/, s => s.toLowerCase())}</span>}
    </button>
  );
};

/** A recent expense or settlement, from any group. */
const RecentRow: React.FC<{ state: HubGroupState; item: HubItem; uid: string; onOpen: () => void }> = ({ state, item, uid, onOpen }) => {
  const { group } = state;
  const me = memberOf(group, uid);
  let right: React.ReactNode = null;
  if (item.kind === 'expense') {
    const yours = me ? item.owed?.[me] ?? 0 : 0;
    if (item.paidBy === me && item.amount - yours > 0) right = <span className="text-sage">you lent<span className="block text-[14px] font-semibold">{money(item.amount - yours)}</span></span>;
    else if (yours > 0 && item.paidBy !== me) right = <span className="text-rose">your share<span className="block text-[14px] font-semibold">{money(yours)}</span></span>;
    else right = <span className="text-muted-taupe">{item.paidBy === me ? 'just you' : 'not in it'}</span>;
  } else {
    right = <span className={item.status === 'pending' ? 'text-sand-ink' : 'text-premium-charcoal'}>{item.status === 'pending' ? 'pending' : 'paid'}<span className="block text-[14px] font-semibold">{money(item.amount)}</span></span>;
  }
  return (
    <li>
      <button onClick={onOpen} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-sage-light/20 transition-colors">
        <IconChip icon={item.kind === 'settle' ? 'handshake' : categoryIcon(item.category)} tint={item.kind === 'settle' ? 'bg-blue-zen-light text-blue-zen' : 'bg-sage-light text-sage'} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-premium-charcoal truncate">
            {item.kind === 'settle' ? `${who(group, item.paidBy, me)} paid ${item.to ? (item.to === me ? 'you' : group.members[item.to]?.name ?? 'someone') : 'someone'}` : item.title}
          </span>
          <span className="block text-[12px] text-muted-taupe truncate">
            {groupTitle(group, uid)} · {dayLabel(item.date)}{item.kind === 'expense' ? ` · ${who(group, item.paidBy, me)} paid ${money(item.amount)}` : ''}
          </span>
        </span>
        <span className="shrink-0 text-right text-[11px] leading-tight tabular-nums">{right}</span>
      </button>
    </li>
  );
};

/** A reminder you got, or a UPI payment to confirm. */
const AttentionRow: React.FC<{ a: Attention; onOpen: () => void }> = ({ a, onOpen }) => (
  <li>
    <button onClick={onOpen} className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-white/40 transition-colors">
      <IconChip icon={a.kind === 'reminder' ? 'notifications_active' : 'qr_code_2'} tint="bg-white/70 text-sand-ink" size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold caution-ink truncate">
          {a.kind === 'reminder' ? `${a.who} reminded you` : `${a.who} says they paid ${a.paidTo ?? 'you'}`}
        </span>
        <span className="block text-[12px] caution-ink opacity-80 truncate">
          {a.kind === 'reminder' ? `You owe ${money(a.amount)}` : `${money(a.amount)} by UPI`}{a.group !== a.who ? ` · ${a.group}` : ''}
        </span>
      </span>
      <span className="shrink-0 text-[12px] font-bold caution-ink">{a.kind === 'reminder' ? 'Settle up' : 'Check'}</span>
    </button>
  </li>
);

/** Which group an expense goes in. */
const PickGroupSheet: React.FC<{ title: string; icon: string; hub: HubState; uid: string; onClose: () => void; onPick: (groupId: string) => void }> = ({ title, icon, hub, uid, onClose, onPick }) => (
  <Sheet title={title} icon={icon} onClose={onClose}>
    <ul className="divide-y divide-black/[0.04] bg-zen-bg rounded-2xl">
      {hub.groups.map(({ group, items, ready }) => (
        <li key={group.id}>
          <button onClick={() => { tick(); onPick(group.id); }} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
            {group.kind === 'pair'
              ? <Avatar name={groupTitle(group, uid)} joined={Object.values(group.members).every(m => !!m.uid)} size={32} />
              : <IconChip icon="groups" tint="bg-sage-light text-sage" size="sm" />}
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-[14px] text-premium-charcoal truncate">{groupTitle(group, uid)}</span>
              <span className="block text-[12px] text-muted-taupe">{group.kind === 'pair' ? 'Just the two of you' : `${activeMembers(group).length} people`}</span>
            </span>
            <BalancePill net={yourNet(group, items, uid)} ready={ready} />
          </button>
        </li>
      ))}
    </ul>
  </Sheet>
);

/** Who to settle up with: the people you owe first, then those who owe you. */
const SettleWhoSheet: React.FC<{
  people: Counterpart[];
  hub: HubState;
  uid: string;
  onClose: () => void;
  onPick: (groupId: string, settleWith: string) => void;
}> = ({ people, hub, uid, onClose, onPick }) => {
  // One row per person and group: settling happens in a group.
  const rows = people
    .flatMap(p => p.groups.map(g => ({ p, g })))
    .sort((a, b) => Number(a.g.net > 0) - Number(b.g.net > 0) || Math.abs(b.g.net) - Math.abs(a.g.net));
  return (
    <Sheet title="Settle up with…" icon="handshake" onClose={onClose}>
      {rows.length === 0 ? (
        <p className="text-[14px] text-muted-taupe">You're all settled up: nobody owes you, and you owe nobody.</p>
      ) : (
        <ul className="divide-y divide-black/[0.04] bg-zen-bg rounded-2xl">
          {rows.map(({ p, g }) => {
            const state = hub.groups.find(x => x.group.id === g.groupId);
            if (!state) return null;
            // Their member id in that group.
            const memberId = p.key.startsWith('u:')
              ? Object.entries(state.group.members).find(([, m]) => m.uid === p.key.slice(2))?.[0]
              : p.key.split(':')[2];
            if (!memberId) return null;
            return (
              <li key={`${p.key}/${g.groupId}`}>
                <button onClick={() => { tick(); onPick(g.groupId, memberId); }} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
                  <Avatar name={p.name} joined={p.key.startsWith('u:')} size={32} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-[14px] text-premium-charcoal truncate">{p.name}</span>
                    <span className="block text-[12px] text-muted-taupe truncate">{groupTitle(state.group, uid)}</span>
                  </span>
                  <span className={`text-[13px] font-semibold tabular-nums ${g.net > 0 ? 'text-sage' : 'text-rose'}`}>
                    {g.net > 0 ? `owes you ${money(g.net)}` : `you owe ${money(g.net)}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
};

/** "In Goa trip", or "Just the two of you" for a pair. */
function groupLine(hub: HubState, groupId: string, uid: string): string {
  const g = hub.groups.find(x => x.group.id === groupId)?.group;
  if (!g) return '';
  return g.kind === 'pair' && memberOf(g, uid) ? 'Just the two of you' : `In ${g.name}`;
}

export default HubHome;
