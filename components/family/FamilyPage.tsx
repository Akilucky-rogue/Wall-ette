import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import HomeBar from '../home/HomeBar';
import type { AppScreen } from '../../types';
import { Card, IconChip, SectionTitle } from '../ui/Paper';
import { Mascot } from '../ui/Brand';
import Garden from '../ui/Garden';
import { Avatar } from '../hub/common';
import { ProfilesSheet } from '../account/ProfilesSheet';
import { useProfiles } from '../../context/ProfilesContext';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { useWallet } from '../../context/WalletContext';
import { db } from '../../services/firebase';
import { listenMonth, type Family, type FamilyEntry, type FamilyMember, type FamilyMonth } from '../../services/familyStore';
import { isHousehold } from '../../services/familyShare';
import { householdByCategory } from '../../services/familyBudgets';
import { FamilyBudgetsSheet, HouseholdBudgets } from './FamilyBudgets';
import { onPendingFamilyInvite, pendingFamilyInvite } from '../../services/familyInvites';
import { tick } from '../../utils/haptics';
import { log } from '../../utils/log';
import PlanLock from '../account/PlanLock';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';
import { useNotices } from '../../services/notices';
import { openPlans } from '../../services/planSheet';
import {
  FamilySettingsSheet, InviteFamilySheet, JoinFamilySheet, longMonth, monthsBack, shareTitle, StartFamilySheet,
} from './FamilySheets';

/** Entries shown before "Show all". */
const FIRST_ENTRIES = 30;
const KIND: Record<FamilyEntry['k'], { label: string; tone: string; sign: string }> = {
  s: { label: 'Spent', tone: 'text-premium-charcoal', sign: '' },
  i: { label: 'In', tone: 'text-sage', sign: '+' },
  f: { label: 'Sent to family', tone: 'text-muted-taupe', sign: '' },
  h: { label: 'Moved between you', tone: 'text-muted-taupe', sign: '' },
};

/**
 * Home's Family mode (from 1.9.0, docs/PLAN_1.9.0.md): the household's money
 * together, as each member chose to share it. Without a family: what it is
 * and how to start one. A family link opened on this device shows here.
 */
const FamilyPage: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { family, members, me, loaded, ready, isOwner, error } = useFamily();
  const pending = useSyncExternalStore(onPendingFamilyInvite, pendingFamilyInvite);
  const [sheet, setSheet] = useState<'start' | 'invite' | 'settings' | 'profiles' | 'budgets' | null>(null);
  // The month's spending by category, for the budgets sheet's hints.
  const [spentBy, setSpentBy] = useState<ReadonlyMap<string, number>>(new Map());
  const { profiles } = useProfiles();
  // The household's are family members' wallets (a business or an HUF keeps its own books).
  const familyProfiles = profiles.filter(p => p.type === 'family');
  // Starting a household and its budgets are Plus's; joining one, and a
  // household started before, stay open on every plan.
  const householdOpen = opens(usePlan().access, 'household');
  // A child's account (under 18) is only in a family its parent or guardian is in; the server checks it.
  const { child } = useNotices();
  const budgets = () => (householdOpen ? setSheet('budgets') : openPlans('household'));

  return (
    // Home's width, so the bar (and its switch) stays put between modes.
    <div className="relative w-full min-h-page max-w-[430px] md:max-w-3xl lg:max-w-6xl mx-auto pb-36 lg:pb-12">
      <Garden />
      <HomeBar mode="family" onNavigate={onNavigate} />

      <div className="px-5 lg:px-8 pt-3 space-y-5 max-w-3xl mx-auto">
        {!loaded && (
          <Card className="flex items-center gap-3" aria-live="polite">
            <span className="material-symbols-outlined text-sage animate-spin" aria-hidden="true">progress_activity</span>
            <p className="text-[14px] text-muted-taupe">Getting your family…</p>
          </Card>
        )}

        {error && (
          <Card className="flex items-start gap-3" role="alert">
            <IconChip icon="cloud_off" tint="bg-rose-light text-rose" />
            <div>
              <p className="text-[14px] font-semibold text-premium-charcoal">Can't reach your family</p>
              <p className="text-[13px] text-muted-taupe">Check your connection. Your own wallet works as usual.</p>
            </div>
          </Card>
        )}

        {loaded && !family && !error && (
          <Card className="text-center pt-6">
            <Mascot pose="welcome" height={120} className="mx-auto" />
            <h3 className="font-display font-bold text-[20px] text-premium-charcoal mt-3">Your household's money, together</h3>
            <p className="text-[14px] text-muted-taupe mt-1.5 max-w-[320px] mx-auto">
              What the family spent, earned and kept this month, by person and by category. Each of you chooses what to share; nobody sees a wallet.
            </p>
            {child ? (
              <p className="mt-5 text-[14px] font-semibold text-premium-charcoal max-w-[320px] mx-auto">Your parent or guardian can send you a link to their family.</p>
            ) : householdOpen ? (
              <button onClick={() => { tick(); setSheet('start'); }} className="mt-5 w-full bg-sage text-white py-3 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all">
                Start a family
              </button>
            ) : <PlanLock reason="household" compact className="mt-5 text-left" />}
            <p className="text-[12px] text-muted-taupe mt-3">Joining one? Open the link you were sent on this phone.</p>
          </Card>
        )}

        {family && (
          <FamilyHome
            family={family}
            ready={ready}
            members={members}
            me={me}
            isOwner={isOwner}
            onInvite={() => { tick(); setSheet('invite'); }}
            onSettings={() => { tick(); setSheet('settings'); }}
            onBudgets={budgets}
            onSpentBy={setSpentBy}
          />
        )}

        {loaded && (
          <Card className="flex items-start gap-3">
            <IconChip icon="switch_account" tint="bg-sand-light text-sand-ink" />
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold text-premium-charcoal">Profiles you manage</p>
              <p className="text-[13px] text-muted-taupe mt-0.5">
                {familyProfiles.length
                  ? `${familyProfiles.map(p => p.name).join(', ')}. Switch to one at the top of Home.${family ? ' To share one with the family, add it in settings.' : ''}`
                  : "For family who don't use Wall·ette, a child or a parent: a wallet you keep for them."}
              </p>
              <button onClick={() => { tick(); setSheet('profiles'); }} className="mt-3 px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">
                {familyProfiles.length ? 'Manage profiles' : 'Add a profile'}
              </button>
            </div>
          </Card>
        )}
      </div>

      {pending && <JoinFamilySheet code={pending} onDone={() => setSheet(null)} />}
      {!pending && sheet === 'start' && householdOpen && <StartFamilySheet onClose={() => setSheet(null)} />}
      {!pending && sheet === 'profiles' && <ProfilesSheet onClose={() => setSheet(null)} startAdding={familyProfiles.length === 0 ? 'family' : false} />}
      {!pending && sheet === 'invite' && family && <InviteFamilySheet family={family} onClose={() => setSheet(null)} />}
      {!pending && sheet === 'settings' && family && me && (
        <FamilySettingsSheet family={family} me={me} members={members} isOwner={isOwner} onClose={() => setSheet(null)} onBudgets={budgets} />
      )}
      {!pending && sheet === 'budgets' && family && isOwner && householdOpen && (
        <FamilyBudgetsSheet family={family} spentBy={spentBy} onClose={() => setSheet(null)} />
      )}
    </div>
  );
};

const zero = { spent: 0, in: 0, family: 0, household: 0 };

const FamilyHome: React.FC<{
  family: Family;
  ready: boolean;
  members: FamilyMember[];
  me: FamilyMember | null;
  isOwner: boolean;
  onInvite: () => void;
  onSettings: () => void;
  onBudgets: () => void;
  onSpentBy: (by: ReadonlyMap<string, number>) => void;
}> = ({ family, ready, members, me, isOwner, onInvite, onSettings, onBudgets, onSpentBy }) => {
  const { user } = useAuth();
  const { formatWhole, ledger, payeeRules, savePayeeRule } = useWallet();
  const [month, setMonth] = useState(() => monthsBack(0));
  const [months, setMonths] = useState<FamilyMonth[]>([]);
  const [allEntries, setAllEntries] = useState(false);
  const money = (paise: number) => formatWhole(paise / 100);

  useEffect(() => {
    setMonths([]);
    if (!ready) return; // a family started here, not on the server yet
    return listenMonth(db, family.id, month, setMonths, e => log.warn('Family month:', (e as { code?: string }).code || e.message));
  }, [family.id, month, ready]);

  const nameOf = useMemo(() => new Map(members.map(m => [m.uid, m.uid === user?.uid ? 'You' : m.name])), [members, user]);
  // Only what members still in the family share: accounts and profiles.
  const memberKeys = useMemo(() => new Set(members.map(m => m.uid)), [members]);
  const shared = useMemo(() => months.filter(m => memberKeys.has(m.member)), [months, memberKeys]);
  const totals = useMemo(() => shared.reduce((a, m) => ({
    spent: a.spent + m.spent, in: a.in + m.in, family: a.family + m.family, household: a.household + m.household,
  }), zero), [shared]);
  const kept = totals.in - totals.spent - totals.family;
  const byMember = useMemo(() => new Map(shared.map(m => [m.member, m])), [shared]);
  // The household's spending by category, for the list and the budgets.
  const spentBy = useMemo(() => householdByCategory(shared), [shared]);
  useEffect(() => { onSpentBy(spentBy); }, [spentBy, onSpentBy]);
  const categories = useMemo(() => [...spentBy.entries()].sort((a, b) => b[1] - a[1]), [spentBy]);
  const entries = useMemo(() => shared
    .flatMap(m => (m.entries ?? []).map(e => ({ ...e, who: nameOf.get(m.member) ?? 'Someone' })))
    .sort((a, b) => b.d.localeCompare(a.d) || b.a - a.a), [shared, nameOf]);
  const sharing = members.filter(m => m.share !== 'none').length;

  // Members whose payments in this wallet still count as spending or income.
  const toMark = useMemo(() => {
    const others = members.filter(m => m.uid !== user?.uid);
    return others.filter(m =>
      !payeeRules.some(r => r.kind === 'family' && isHousehold(r.match, [m.name])) &&
      ledger.some(t => isHousehold(t.merchant ?? '', [m.name])));
  }, [members, user, payeeRules, ledger]);

  const monthIndex = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(b => monthsBack(b));
  const at = monthIndex.indexOf(month);
  const biggest = categories[0]?.[1] ?? 0;

  return (
    <>
      <Card>
        <div className="flex items-start gap-3">
          <IconChip icon="family_restroom" tint="bg-sage-light text-sage" />
          <div className="min-w-0 flex-1">
            <h2 className="font-display font-bold text-[20px] text-premium-charcoal truncate">{family.name}</h2>
            <p className="text-[12px] text-muted-taupe">
              {members.length === 1 ? 'Just you so far' : `${members.length} people`}
              {members.length > 1 && ` · ${sharing === members.length ? 'all share' : `${sharing} of ${members.length} share`}`}
            </p>
          </div>
          <button onClick={onSettings} aria-label="Family settings" className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-sage-light/40 text-muted-taupe">
            <span className="material-symbols-outlined" aria-hidden="true">settings</span>
          </button>
        </div>
        {isOwner && (
          <button onClick={onInvite} className="mt-4 w-full bg-white border border-sage-border text-premium-charcoal py-3 rounded-2xl font-semibold shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-1.5">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">person_add</span>
            Invite to the family
          </button>
        )}
        {me?.share === 'none' && (
          <p className="text-[13px] text-muted-taupe mt-3">You share nothing yet. Choose what to share in settings.</p>
        )}
      </Card>

      <div className="flex items-center justify-between">
        <button
          onClick={() => { tick(); setMonth(monthIndex[at + 1]); }}
          disabled={at < 0 || at >= monthIndex.length - 1}
          aria-label="The month before"
          className="w-10 h-10 rounded-full flex items-center justify-center text-premium-charcoal disabled:opacity-30 hover:bg-sage-light/40"
        >
          <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
        </button>
        <p className="font-display font-bold text-[16px] text-premium-charcoal" aria-live="polite">{longMonth(month)}</p>
        <button
          onClick={() => { tick(); setMonth(monthIndex[at - 1]); }}
          disabled={at <= 0}
          aria-label="The month after"
          className="w-10 h-10 rounded-full flex items-center justify-center text-premium-charcoal disabled:opacity-30 hover:bg-sage-light/40"
        >
          <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
        </button>
      </div>

      <Card>
        <SectionTitle as="h2">The household</SectionTitle>
        {shared.length === 0 ? (
          <p className="text-[14px] text-muted-taupe">
            {sharing === 0 ? 'Nobody shares their numbers yet.' : `Nothing shared for ${longMonth(month)} yet.`}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Figure label="Spent" value={money(totals.spent)} />
              <Figure label="In" value={money(totals.in)} tone="text-sage" />
              <Figure label="Kept" value={money(kept)} tone={kept < 0 ? 'text-rose' : 'text-premium-charcoal'} />
              <Figure label="Sent to family" value={money(totals.family)} />
            </div>
            {totals.household > 0 && (
              <p className="text-[12px] text-muted-taupe mt-3">{money(totals.household)} moved between you, counted once.</p>
            )}
            {shared.length < members.length && (
              <p className="text-[12px] text-muted-taupe mt-1">From the {shared.length} of {members.length} who shared {longMonth(month)}.</p>
            )}
          </>
        )}
      </Card>

      <HouseholdBudgets
        family={family}
        month={month}
        monthName={longMonth(month)}
        spentBy={spentBy}
        sharedCount={shared.length}
        memberCount={members.length}
        isOwner={isOwner}
        ownerName={members.find(m => m.uid === family.ownerUid)?.name ?? 'its owner'}
        onEdit={onBudgets}
      />

      <section>
        <SectionTitle as="h2">Members</SectionTitle>
        <Card flush>
          <ul className="divide-y divide-black/[0.04]">
            {members.map(m => {
              const mine = byMember.get(m.uid);
              return (
                <li key={m.uid} className="flex items-center gap-3 px-5 py-3.5">
                  <Avatar name={m.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-[15px] text-premium-charcoal truncate">
                      {nameOf.get(m.uid)}{m.role === 'owner' && <span className="text-[12px] font-normal text-muted-taupe"> · owner</span>}
                    </span>
                    <span className="block text-[12px] text-muted-taupe">
                      {m.role === 'profile'
                        ? `Managed by ${m.managedBy === user?.uid ? 'you' : nameOf.get(m.managedBy ?? '') ?? 'someone'} · ${shareTitle(m.share)}`
                        : shareTitle(m.share)}
                    </span>
                  </span>
                  <span className="text-right shrink-0">
                    {mine ? (
                      <>
                        <span className="block text-[14px] font-semibold text-premium-charcoal tabular-nums">{money(mine.spent)}</span>
                        <span className="block text-[11px] text-muted-taupe">spent</span>
                      </>
                    ) : (
                      <span className="text-[12px] text-muted-taupe">{m.share === 'none' ? '—' : 'Nothing yet'}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </section>

      {toMark.length > 0 && (
        <Card className="flex items-start gap-3">
          <IconChip icon="swap_horiz" tint="bg-sand-light text-sand-ink" />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-premium-charcoal">Money between you, counted once</p>
            <p className="text-[13px] text-muted-taupe mt-0.5">
              Payments with {toMark.map(m => m.name).join(', ')} count as spending or income in your wallet. Mark them as Family, and they're money moved instead.
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              {toMark.map(m => (
                <button key={m.uid} onClick={() => { tick(); savePayeeRule(m.name, 'family'); }} className="px-3.5 py-2 rounded-full bg-sage text-white text-[13px] font-semibold">
                  Mark {m.name} as Family
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {categories.length > 0 && (
        <section>
          <SectionTitle as="h2">Spending by category</SectionTitle>
          <Card>
            <ul className="space-y-3">
              {categories.slice(0, 8).map(([c, v]) => (
                <li key={c}>
                  <div className="flex justify-between text-[14px]">
                    <span className="text-premium-charcoal truncate">{c}</span>
                    <span className="font-semibold text-premium-charcoal tabular-nums">{money(v)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-black/[0.05] mt-1.5 overflow-hidden" aria-hidden="true">
                    <div className="h-full rounded-full bg-sage" style={{ width: `${biggest ? Math.max(2, (v / biggest) * 100) : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            {categories.length > 8 && (
              <p className="text-[12px] text-muted-taupe mt-3">
                And {categories.length - 8} more, {money(categories.slice(8).reduce((s, [, v]) => s + v, 0))} in all.
              </p>
            )}
          </Card>
        </section>
      )}

      {entries.length > 0 && (
        <section>
          <SectionTitle as="h2">Entries</SectionTitle>
          <Card flush>
            <ul className="divide-y divide-black/[0.04]">
              {(allEntries ? entries : entries.slice(0, FIRST_ENTRIES)).map((e, i) => (
                <li key={`${e.who}-${e.d}-${i}`} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{e.p}</span>
                    <span className="block text-[12px] text-muted-taupe truncate">
                      {e.who} · {Number(e.d.slice(8))} {longMonth(e.d.slice(0, 7)).split(' ')[0].slice(0, 3)} · {e.k === 's' || e.k === 'i' ? e.c : KIND[e.k].label}
                    </span>
                  </span>
                  <span className={`text-[14px] font-semibold tabular-nums shrink-0 ${KIND[e.k].tone}`}>{KIND[e.k].sign}{money(e.a)}</span>
                </li>
              ))}
            </ul>
            {!allEntries && entries.length > FIRST_ENTRIES && (
              <button onClick={() => setAllEntries(true)} className="w-full py-3 text-[14px] font-semibold text-sage border-t border-black/[0.04]">
                Show all {entries.length}
              </button>
            )}
          </Card>
          <p className="text-[12px] text-muted-taupe mt-2 px-1">From those who share every entry.</p>
        </section>
      )}
    </>
  );
};

const Figure: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone = 'text-premium-charcoal' }) => (
  <div>
    <p className="text-[12px] text-muted-taupe">{label}</p>
    <p className={`font-display font-bold text-[22px] tabular-nums ${tone}`}>{value}</p>
  </div>
);

export default FamilyPage;
