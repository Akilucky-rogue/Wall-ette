/**
 * What in Splitz needs you (3 Dec 2026 review): reminders friends sent you
 * that you haven't settled, and UPI payments to you waiting for your word
 * that they arrived. Shown on Splitz's front page and in the bell.
 *
 * Pure: scripts/check-hub-attention.mjs runs it on made-up groups.
 */
import { groupTitle, memberOf, owedBetween, type HubItem, type HubNudge } from './hub';
import type { HubGroupState } from './hubStore';

export interface Attention {
  /** Stable, for the bell's "seen". */
  id: string;
  kind: 'reminder' | 'confirm';
  groupId: string;
  /** The group's name as you see it (a pair is named after the other person). */
  group: string;
  /** Who reminded you, or who says they paid you. */
  who: string;
  /** Paise: what you owe them now, or what they say they paid. */
  amount: number;
  /** Who a payment to confirm went to: null when it's you (or a friend who hasn't joined, by name). */
  paidTo?: string | null;
  /** When it was sent or paid (ISO 8601). */
  at: string;
  nudge?: HubNudge;
  item?: HubItem;
}

/** Newest first. */
export function splitzAttention(groups: readonly HubGroupState[], uid: string | null): Attention[] {
  if (!uid) return [];
  const out: Attention[] = [];
  for (const { group, items, nudges, ready } of groups) {
    const me = memberOf(group, uid);
    if (!me || !ready) continue;
    const title = groupTitle(group, uid);
    for (const n of nudges ?? []) {
      if (n.to !== me) continue;
      // Settled since (or less now): what you owe them today, if anything.
      const owe = owedBetween(group, items, me, n.from);
      if (owe <= 0) continue;
      out.push({
        id: `nudge:${group.id}:${n.id}:${n.at}`, kind: 'reminder', groupId: group.id, group: title,
        who: group.members[n.from]?.name ?? 'Someone', amount: owe, at: n.at, nudge: n,
      });
    }
    for (const item of items) {
      if (item.kind !== 'settle' || item.deleted || item.status !== 'pending' || !item.to) continue;
      const payee = group.members[item.to];
      const yours = payee?.uid === uid || (!payee?.uid && item.createdBy === uid);
      if (!yours || item.paidBy === me) continue;
      out.push({
        id: `confirm:${group.id}:${item.id}`, kind: 'confirm', groupId: group.id, group: title,
        who: group.members[item.paidBy]?.name ?? 'Someone', amount: item.amount, at: item.createdAt ?? `${item.date}T00:00:00.000Z`, item,
        paidTo: payee?.uid === uid ? null : payee?.name ?? 'someone',
      });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
