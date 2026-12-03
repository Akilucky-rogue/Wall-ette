import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useBackHandler } from '../../utils/backStack';
import type { HubItem, HubRepeat, MemberId } from '../../services/hub';
import type { AppScreen } from '../../types';
import { clearPendingInvite, onPendingInvite, pendingInvite } from '../../services/hubInvites';
import { useHub } from './useHub';
import HubHome, { type OpenGroup } from './HubHome';
import GroupPage from './GroupPage';
import ExpenseForm from './ExpenseForm';
import JoinSheet from './JoinSheet';

/**
 * Hub (1.7.0), the Splitz tab from 1.13.0: your groups and the people you
 * share them with, a group's balances and activity, and the expense form.
 * Moving inside Splitz keeps the screen: the back button (and back gesture)
 * steps out one level, and from Splitz's front page to Home, as from any tab.
 */
type View =
  | { at: 'home' }
  | { at: 'group'; groupId: string; open?: OpenGroup };

export interface ExpenseTarget {
  groupId: string;
  item?: HubItem;
  paidBy?: MemberId;
  /** A cost every month: changes to this one, or (with `asRepeat`) a new one. */
  repeat?: HubRepeat;
  asRepeat?: boolean;
}

/** The Splitz tab (App.tsx: AppScreen.HUB); `onNavigate` goes to the other tabs. */
const Hub: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const hub = useHub(uid);
  const [view, setView] = useState<View>({ at: 'home' });
  const [expense, setExpense] = useState<ExpenseTarget | null>(null);
  // An invite link someone opened (App.tsx keeps it until they're signed in).
  const invite = useSyncExternalStore(onPendingInvite, pendingInvite);

  const group = useMemo(
    () => (view.at === 'group' ? hub.groups.find(g => g.group.id === view.groupId) ?? null : null),
    [hub.groups, view],
  );

  // A group you were looking at that's gone (you left it, deleted it, or the
  // server refused it) returns to the list. One you just made may take a
  // moment to arrive, so only a group seen here and then gone counts.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (view.at !== 'group') { seen.current = null; return; }
    if (group) seen.current = view.groupId;
    else if (seen.current === view.groupId && !hub.loading) setView({ at: 'home' });
  }, [view, group, hub.loading]);

  // Back from a group returns to the list (the expense form handles its own back).
  useBackHandler(view.at === 'group' && !expense, () => setView({ at: 'home' }));

  // A group opens at its top; back on the front page, it's where you left it.
  const homeScroll = useRef(0);
  const shownAt = useRef<View['at']>('home');
  useEffect(() => {
    if (shownAt.current === view.at) return;
    shownAt.current = view.at;
    window.scrollTo(0, view.at === 'group' ? 0 : homeScroll.current);
  }, [view.at]);
  const openGroup = (groupId: string, open?: OpenGroup) => {
    homeScroll.current = window.scrollY;
    setView({ at: 'group', groupId, open });
  };

  if (!uid) return null;

  return (
    <>
      {view.at === 'group' && group ? (
        <GroupPage
          key={group.group.id}
          uid={uid}
          state={group}
          allGroups={hub.groups}
          open={view.open}
          onBack={() => setView({ at: 'home' })}
          onAddExpense={(paidBy) => setExpense({ groupId: group.group.id, paidBy })}
          onEditExpense={(item) => setExpense({ groupId: group.group.id, item })}
          onAddRepeat={() => setExpense({ groupId: group.group.id, asRepeat: true })}
          onEditRepeat={(repeat) => setExpense({ groupId: group.group.id, repeat })}
        />
      ) : (
        <HubHome
          uid={uid}
          hub={hub}
          onOpenGroup={openGroup}
          onAddExpense={(groupId) => setExpense({ groupId })}
          onNavigate={onNavigate}
        />
      )}
      {invite && (
        <JoinSheet
          code={invite}
          uid={uid}
          groups={hub.groups.map(g => g.group)}
          onClose={clearPendingInvite}
          onJoined={(groupId) => { clearPendingInvite(); setExpense(null); setView({ at: 'group', groupId }); }}
        />
      )}
      {expense && (() => {
        const target = hub.groups.find(g => g.group.id === expense.groupId);
        return target ? (
          <ExpenseForm
            uid={uid}
            state={target}
            item={expense.item}
            paidBy={expense.paidBy}
            repeat={expense.repeat}
            asRepeat={expense.asRepeat}
            onClose={() => setExpense(null)}
          />
        ) : null;
      })()}
    </>
  );
};

export default Hub;
