import React, { useMemo, useState } from 'react';
import { TopBarRow } from '../HomeBar';
import { SPLIT_NAME } from '../../utils/platform';
import type { AppScreen } from '../../types';
import { Card, IconChip, SectionTitle } from '../ui/Paper';
import { Mascot } from '../ui/Brand';
import Garden from '../ui/Garden';
import {
  counterparts, groupTitle, memberOf, activeMembers, yourNet, yourTotals, type Counterpart,
} from '../../services/hub';
import { yourUpi, type HubState } from '../../services/hubStore';
import { tick } from '../../utils/haptics';
import { useWallet } from '../../context/WalletContext';
import { Avatar, balanceWords, money, useSplitGate } from './common';
import NewGroupSheet from './NewGroupSheet';
import UpiSheet from './UpiSheet';
import PersonSheet from './PersonSheet';

/**
 * Hub's front page: what you're owed and owe across every group, your groups,
 * the people you share them with, and your UPI ID.
 */
const HubHome: React.FC<{
  uid: string;
  hub: HubState;
  onOpenGroup: (groupId: string) => void;
  /** The bar's bell, and Split's links to the rest of the app. */
  onNavigate: (screen: AppScreen) => void;
}> = ({ uid, hub, onOpenGroup, onNavigate }) => {
  const [sheet, setSheet] = useState<null | 'group' | 'pair' | 'upi'>(null);
  const { hubSharesOn, setHubSharesOn } = useWallet();
  // Without a plan: groups stay readable, nothing new is split.
  const { gate } = useSplitGate();
  const [person, setPerson] = useState<Counterpart | null>(null);

  const totals = useMemo(() => yourTotals(hub.groups, uid), [hub.groups, uid]);
  const people = useMemo(() => counterparts(hub.groups, uid), [hub.groups, uid]);
  const groups = hub.groups.filter(g => g.group.kind === 'group');
  const pairs = hub.groups.filter(g => g.group.kind === 'pair');
  const upi = yourUpi(hub.groups.map(g => g.group), uid);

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

  const empty = !hub.loading && hub.groups.length === 0;

  return (
    // A tab of its own from 1.13.0 (Home's third mode until then): its title
    // and the bell, without Home's Personal and Family switch.
    <div className="relative w-full min-h-page max-w-[430px] md:max-w-3xl lg:max-w-6xl mx-auto pb-36 lg:pb-12">
      <Garden />
      <div className="bg-zen-bg/80 backdrop-blur-md px-6 pt-5 md:pt-6 pb-2 lg:px-8 page-head sticky top-0 z-30">
        <TopBarRow
          onNavigate={onNavigate}
          lead={<h1 className="text-premium-charcoal text-[22px] lg:text-[26px] font-display font-bold tracking-tight leading-tight">{SPLIT_NAME}</h1>}
        />
      </div>

      <div className="px-5 lg:px-8 pt-3 space-y-5 max-w-3xl">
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
              <p className="text-[14px] font-semibold text-premium-charcoal">Split can't reach your groups</p>
              <p className="text-[13px] text-muted-taupe">Check your connection. What you add now saves when you're back online.</p>
            </div>
          </Card>
        )}

        {empty && (
          <Card className="text-center pt-6">
            <Mascot pose="welcome" height={120} className="mx-auto" />
            <h3 className="font-display font-bold text-[20px] text-premium-charcoal mt-3">Split a trip, a flat or a dinner</h3>
            <p className="text-[14px] text-muted-taupe mt-1.5 max-w-[300px] mx-auto">
              Add what each of you paid. Split works out who owes whom, and you settle up in cash or by UPI.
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

        {hub.groups.length > 0 && (
          <Card>
            <SectionTitle as="h2">Overall</SectionTitle>
            {totals.owedToYou === 0 && totals.youOwe === 0 ? (
              <p className="font-display font-bold text-[22px] text-premium-charcoal">You're all settled up</p>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[12px] text-muted-taupe">You're owed</p>
                  <p className="font-display font-bold text-[24px] text-sage tabular-nums">{money(totals.owedToYou)}</p>
                </div>
                <div>
                  <p className="text-[12px] text-muted-taupe">You owe</p>
                  <p className={`font-display font-bold text-[24px] tabular-nums ${totals.youOwe ? 'text-rose' : 'text-premium-charcoal'}`}>{money(totals.youOwe)}</p>
                </div>
              </div>
            )}
            {/* Always here, whatever you have so far: a group, or one person. */}
            <div className="grid grid-cols-2 gap-3 mt-4">
              <button onClick={() => { tick(); gate(() => setSheet('group'))(); }} className="bg-sage text-white py-3 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all flex items-center justify-center gap-1.5">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">group_add</span>
                New group
              </button>
              <button onClick={() => { tick(); gate(() => setSheet('pair'))(); }} className="bg-white border border-sage-border text-premium-charcoal py-3 rounded-2xl font-semibold shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-1.5">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">person_add</span>
                Add a person
              </button>
            </div>
          </Card>
        )}

        {groups.length > 0 && (
          <section>
            <SectionTitle as="h2">Groups</SectionTitle>
            <Card flush>
              <ul className="divide-y divide-black/[0.04]">
                {groups.map(({ group, items, ready }) => {
                  const net = yourNet(group, items, uid);
                  const b = balanceWords(net);
                  return (
                    <li key={group.id}>
                      <button onClick={() => { tick(); onOpenGroup(group.id); }} className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-sage-light/20 transition-colors">
                        <IconChip icon="groups" tint="bg-sage-light text-sage" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-[15px] text-premium-charcoal truncate">{group.name}</span>
                          <span className="block text-[12px] text-muted-taupe">{activeMembers(group).length} people</span>
                        </span>
                        <span className={`text-[13px] font-semibold text-right shrink-0 ${ready ? b.tone : 'text-muted-taupe'}`}>
                          {!ready ? '…' : net > 0 ? <>You're {b.text}</> : net < 0 ? <>You {b.text}</> : 'Settled up'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </section>
        )}

        {(people.length > 0 || pairs.length > 0) && (
          <section>
            <SectionTitle as="h2">People</SectionTitle>
            <Card flush>
              <ul className="divide-y divide-black/[0.04]">
                {people.map(c => (
                  <li key={c.key}>
                    <button onClick={() => openPerson(c)} className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-sage-light/20 transition-colors">
                      <Avatar name={c.name} joined={c.key.startsWith('u:')} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-[15px] text-premium-charcoal truncate">{c.name}</span>
                        <span className="block text-[12px] text-muted-taupe">
                          {c.groups.length === 1 ? groupLine(hub, c.groups[0].groupId, uid) : `In ${c.groups.length} groups`}
                        </span>
                      </span>
                      <span className={`text-[13px] font-semibold text-right shrink-0 ${c.net > 0 ? 'text-sage' : 'text-rose'}`}>
                        {c.net > 0 ? `Owes you ${money(c.net)}` : `You owe ${money(c.net)}`}
                      </span>
                    </button>
                  </li>
                ))}
                {settledPairs.map(({ group }) => (
                  <li key={group.id}>
                    <button onClick={() => { tick(); onOpenGroup(group.id); }} className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-sage-light/20 transition-colors">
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
        )}

        {hub.groups.length > 0 && (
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

/** "In Goa trip", or "Just the two of you" for a pair. */
function groupLine(hub: HubState, groupId: string, uid: string): string {
  const g = hub.groups.find(x => x.group.id === groupId)?.group;
  if (!g) return '';
  return g.kind === 'pair' && memberOf(g, uid) ? 'Just the two of you' : `In ${g.name}`;
}

export default HubHome;
