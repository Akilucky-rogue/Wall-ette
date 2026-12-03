/**
 * Hub and the wallet (docs/PLAN_1.7.0_HUB.md, "Linked to the wallet"):
 * how entries linked to Hub count, with no Firestore or React in them, so
 * scripts/check-hub-ledger.mjs can run them in Node.
 *
 * - A payment you split in Hub ("Split this" in the Vault) counts your
 *   share as spending; the rest is lent to your friends: money moved. The
 *   entry is shown as two for counting (same id for your share, `<id>~lent`
 *   for the rest), and the two always add up to the payment, so the balance
 *   doesn't change.
 * - Money paid back between friends (an entry linked to a Hub settlement)
 *   is money moved: neither spending nor income (services/spend.ts).
 * - Your share of an expense a friend paid is your spending too: it counts
 *   in Pulse, Home and Rewind as an entry of its own (`hub:<group>:<item>`),
 *   though no money has left your account for it, so it's never in the
 *   balance or the Vault. People can turn this off: then what you pay
 *   friends back counts as your spending instead (money paid back to you
 *   still isn't income).
 *
 * Shares come from Hub as it is now when the group has loaded (someone may
 * have changed the split), else from the share saved on the entry. A link to
 * an expense that has been deleted in Hub no longer splits anything.
 */
import { TransactionType, type Transaction } from '../types';
import { counts, groupTitle, memberOf, rupeesOf, type HubGroup, type HubItem } from './hub';

export interface HubView {
  group: HubGroup;
  items: readonly HubItem[];
  /** Its members and items are in (hubStore HubGroupState.ready). */
  ready: boolean;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Your share of an expense, in rupees; null if you're not in the group. */
export function shareOf(group: HubGroup, item: HubItem, uid: string): number | null {
  const me = memberOf(group, uid);
  if (!me) return null;
  return rupeesOf(item.owed?.[me] ?? 0);
}

/**
 * What a link points at now: 'live' with the item, 'gone' when the group
 * has loaded and the item is deleted or missing, 'unknown' when it hasn't
 * loaded (or you're no longer in it): the saved share stands.
 */
export function linkState(t: Pick<Transaction, 'hub'>, hub: ReadonlyMap<string, HubView>): { state: 'live'; group: HubGroup; item: HubItem } | { state: 'gone' | 'unknown' } {
  if (!t.hub) return { state: 'unknown' };
  const view = hub.get(t.hub.group);
  if (!view || !view.ready) return { state: 'unknown' };
  const item = view.items.find(i => i.id === t.hub!.item);
  if (!item || item.deleted || item.kind !== (t.hub.kind === 'expense' ? 'expense' : 'settle')) return { state: 'gone' };
  return { state: 'live', group: view.group, item };
}

/**
 * The entries as they count: each split payment as your share and the part
 * lent, and links to deleted Hub items dropped. Entries with no link come
 * through as they are (the same objects). `sharesOn`: your shares of what
 * friends paid count as spending (hubShares); off, what you pay them back
 * counts instead.
 */
export function withHub(entries: readonly Transaction[], hub: ReadonlyMap<string, HubView>, uid: string | null, sharesOn = true): Transaction[] {
  // Nothing linked (most wallets): the same list, so nothing downstream redoes its sums.
  if (!entries.some(t => t.hub)) return entries as Transaction[];
  const out: Transaction[] = [];
  for (const t of entries) {
    if (!t.hub) { out.push(t); continue; }
    const link = linkState(t, hub);
    const paidBack = t.hub.kind === 'settle' && t.type === TransactionType.EXPENSE && !sharesOn;
    if (link.state === 'gone' || paidBack) {
      const { hub: _gone, ...plain } = t;
      out.push(plain);
      continue;
    }
    if (t.hub.kind !== 'expense' || t.type !== TransactionType.EXPENSE) { out.push(t); continue; }
    const live = link.state === 'live' && uid ? shareOf(link.group, link.item, uid) : null;
    const share = live ?? t.hub.share;
    if (share === undefined || !Number.isFinite(share) || share < 0 || share >= t.amount) { out.push(t); continue; }
    // Shares are in rupees: the parts drop the amount as typed in another currency.
    const { typedAmount: _a, typedCurrency: _c, ...base } = t;
    if (share > 0) out.push({ ...base, amount: round2(share) });
    out.push({
      ...base,
      id: `${t.id}~lent`,
      amount: round2(t.amount - share),
      note: t.note ? `${t.note} · lent to friends in Split` : 'Lent to friends in Split',
      hubPart: 'lent',
    });
  }
  return out;
}

/**
 * For the ledger (1.15.0, services/ledger/wallet.ts): the entries with
 * links to deleted Hub items taken off, and your share of each payment split
 * with friends (rupees, by entry id), worked out as withHub does. Entries
 * with no link come through as they are (the same objects).
 */
export function liveLinks(entries: readonly Transaction[], hub: ReadonlyMap<string, HubView>, uid: string | null): { entries: Transaction[]; shares: Map<string, number> } {
  const shares = new Map<string, number>();
  if (!entries.some(t => t.hub)) return { entries: entries as Transaction[], shares };
  const out: Transaction[] = [];
  for (const t of entries) {
    if (!t.hub) { out.push(t); continue; }
    const link = linkState(t, hub);
    if (link.state === 'gone') {
      const { hub: _gone, ...plain } = t;
      out.push(plain);
      continue;
    }
    out.push(t);
    if (t.hub.kind !== 'expense' || t.type !== TransactionType.EXPENSE) continue;
    const live = link.state === 'live' && uid ? shareOf(link.group, link.item, uid) : null;
    const share = live ?? t.hub.share;
    if (share !== undefined && Number.isFinite(share) && share >= 0 && share < t.amount) shares.set(t.id, round2(share));
  }
  return { entries: out, shares };
}

/**
 * Your shares of the expenses friends paid, as entries that count as
 * spending (never saved, never in the balance). Only groups you're in, and
 * expenses that still count.
 */
export function hubShares(groups: Iterable<HubView>, uid: string): Transaction[] {
  const out: Transaction[] = [];
  for (const { group, items } of groups) {
    const me = memberOf(group, uid);
    if (!me) continue;
    const where = groupTitle(group, uid);
    for (const item of items) {
      if (item.kind !== 'expense' || !counts(item) || item.paidBy === me) continue;
      const share = item.owed?.[me] ?? 0;
      if (share <= 0) continue;
      const paidBy = group.members[item.paidBy]?.name;
      out.push({
        id: `hub:${group.id}:${item.id}`,
        amount: rupeesOf(share),
        type: TransactionType.EXPENSE,
        category: item.category || 'Other',
        date: item.date,
        merchant: item.title,
        note: group.kind === 'pair'
          ? `Your share: ${paidBy ?? where} paid`
          : `Your share in ${where}${paidBy ? `: ${paidBy} paid` : ''}`,
        hub: { group: group.id, item: item.id, kind: 'expense' },
        hubPart: 'owed',
      });
    }
  }
  return out;
}

/** The groups by id, for withHub. */
export const hubById = (groups: Iterable<HubView>): Map<string, HubView> =>
  new Map([...groups].map(g => [g.group.id, g]));

/**
 * Wallet entries that could be a Hub item: the same amount (to the paisa),
 * the right way round (money out for a payment you made, in for one you
 * got), within a few days of it, and not linked to anything else. Closest
 * day first.
 */
export function linkCandidates(
  entries: readonly Transaction[],
  o: { amount: number; date: string; type: TransactionType; days?: number },
): Transaction[] {
  const days = o.days ?? 5;
  const day = Date.parse(o.date.slice(0, 10));
  const within = (t: Transaction) => Math.abs(Date.parse(t.date.slice(0, 10)) - day) / 86_400_000;
  return entries
    .filter(t => !t.hub && !t.hubPart && t.type === o.type && Math.round(t.amount * 100) === Math.round(o.amount * 100) && within(t) <= days)
    .sort((a, b) => within(a) - within(b) || b.date.localeCompare(a.date));
}
