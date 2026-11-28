/**
 * Hub: splitting with friends (docs/PLAN_1.7.0_HUB.md). The arithmetic,
 * with no Firestore in it, so scripts/check-hub.mjs can run it in Node.
 *
 * Every amount is whole paise. A split always adds up to its expense
 * exactly: shares are rounded down and the paise left over go one each to
 * the members with the largest remainders (in member order on a tie), so an
 * equal ₹100 among three is 33.34, 33.33, 33.33.
 *
 * A member's net in a group is what they're owed (positive) or owe
 * (negative): what they paid for others minus what others paid for them,
 * moved by confirmed settlements. The nets of a group always sum to zero.
 */

export type MemberId = string;
export type SplitHow = 'equal' | 'amounts' | 'percent' | 'shares';

export interface HubMember {
  name: string;
  /** The Wall·ette account that claimed this member; none for a placeholder. */
  uid?: string;
  /** The UPI ID this member added for themselves, to be paid back by UPI. */
  upi?: string;
  /** Left the group: kept for its history, no longer in new splits. */
  left?: boolean;
  /** Who added this member, and when (ISO 8601): members are listed in that order. */
  addedBy?: string;
  addedAt?: string;
}

export interface HubGroup {
  id: string;
  name: string;
  /** 'pair': just you and one friend, listed under People. */
  kind: 'group' | 'pair';
  createdBy: string;
  memberUids: string[];
  members: Record<MemberId, HubMember>;
  /** Show the fewest payments that settle the group (on by default). */
  simplify: boolean;
  /** Members in the order they were added (Firestore maps keep no order). */
  order?: MemberId[];
  createdAt?: string;
  updatedAt?: string;
}

export interface HubSplit {
  how: SplitHow;
  /** equal: 1 for each member in it; amounts: paise; percent: percent; shares: shares. */
  parts: Record<MemberId, number>;
}

export interface HubItem {
  id: string;
  kind: 'expense' | 'settle';
  title: string;
  /** Paise. */
  amount: number;
  /** 'YYYY-MM-DD'. */
  date: string;
  /** Who paid: the expense's payer, or the settlement's payer. */
  paidBy: MemberId;
  /** A settlement's payee. */
  to?: MemberId;
  split?: HubSplit;
  /** An expense's shares, in paise, adding up to `amount`. */
  owed?: Record<MemberId, number>;
  category?: string;
  note?: string;
  /** A settlement paid by UPI stays pending until the person paid confirms it. */
  status?: 'pending' | 'confirmed';
  /** How a settlement was paid. */
  method?: 'upi' | 'cash' | 'other';
  deleted?: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Transfer { from: MemberId; to: MemberId; amount: number }

// ── Money ────────────────────────────────────────────────────────────────────

/** Rupees as typed ("1,250.5") to paise, or null when it isn't an amount. */
export function toPaise(text: string | number): number | null {
  const s = typeof text === 'number' ? String(text) : text.replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return Number.isSafeInteger(paise) ? paise : null;
}

/** Paise as rupees (a number, for the wallet's formatters). */
export const rupeesOf = (paise: number): number => paise / 100;

// ── Members ──────────────────────────────────────────────────────────────────

/** Members in the order they joined the group, then any not in `order`. */
export function memberOrder(group: Pick<HubGroup, 'members' | 'order'>): MemberId[] {
  const ids = Object.keys(group.members);
  const ordered = (group.order ?? []).filter(id => group.members[id]);
  return [...ordered, ...ids.filter(id => !ordered.includes(id)).sort()];
}

/** Members still in the group (not left), in order. */
export const activeMembers = (group: Pick<HubGroup, 'members' | 'order'>): MemberId[] =>
  memberOrder(group).filter(id => !group.members[id].left);

/** Member ids in the order they were added (then by id), for `HubGroup.order`. */
export function orderByAdded(members: Record<MemberId, HubMember>): MemberId[] {
  return Object.keys(members).sort((a, b) =>
    (members[a].addedAt ?? '').localeCompare(members[b].addedAt ?? '') || a.localeCompare(b));
}

/** The name a group goes by for this account: a pair is named after the other person. */
export function groupTitle(group: Pick<HubGroup, 'kind' | 'name' | 'members'>, uid: string | null | undefined): string {
  if (group.kind !== 'pair') return group.name;
  const other = Object.values(group.members).find(m => m.uid !== uid && !m.left);
  return other?.name ?? group.name;
}

/** This account's member in the group, if it's in it. */
export function memberOf(group: Pick<HubGroup, 'members'>, uid: string | null | undefined): MemberId | null {
  if (!uid) return null;
  for (const [id, m] of Object.entries(group.members)) if (m.uid === uid) return id;
  return null;
}

// ── Splits ───────────────────────────────────────────────────────────────────

export type SplitResult = { ok: true; owed: Record<MemberId, number> } | { ok: false; message: string };

const rupeeText = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * Shares of `amount` in proportion to `weights` (largest remainder): whole
 * paise, adding up exactly.
 */
function proportional(amount: number, weights: [MemberId, number][]): Record<MemberId, number> {
  const total = weights.reduce((s, [, w]) => s + w, 0);
  const rows = weights.map(([id, w], i) => {
    const exact = (amount * w) / total;
    const floor = Math.floor(exact + 1e-9);
    return { id, i, floor, rest: exact - floor };
  });
  let left = amount - rows.reduce((s, r) => s + r.floor, 0);
  const byRest = [...rows].sort((a, b) => b.rest - a.rest || a.i - b.i);
  const owed: Record<MemberId, number> = {};
  for (const r of rows) owed[r.id] = r.floor;
  for (const r of byRest) {
    if (left <= 0) break;
    owed[r.id]++;
    left--;
  }
  return owed;
}

/**
 * An expense's shares. `order` is the group's member order (for who gets an
 * odd paisa). Members with nothing to pay are left out of the result.
 */
export function splitAmount(amount: number, split: HubSplit, order: MemberId[]): SplitResult {
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false, message: 'Enter an amount above zero.' };
  const inOrder = order.filter(id => split.parts[id] !== undefined && split.parts[id] > 0);
  if (inOrder.length === 0) return { ok: false, message: 'Choose who this is split between.' };
  if (inOrder.some(id => !Number.isFinite(split.parts[id]))) return { ok: false, message: 'Check the numbers.' };

  let owed: Record<MemberId, number>;
  switch (split.how) {
    case 'equal':
      owed = proportional(amount, inOrder.map(id => [id, 1]));
      break;
    case 'amounts': {
      if (inOrder.some(id => !Number.isSafeInteger(split.parts[id]))) return { ok: false, message: 'Amounts go to the paisa.' };
      const sum = inOrder.reduce((s, id) => s + split.parts[id], 0);
      if (sum !== amount) {
        return { ok: false, message: sum < amount ? `${rupeeText(amount - sum)} still to share out.` : `That's ${rupeeText(sum - amount)} too much.` };
      }
      owed = Object.fromEntries(inOrder.map(id => [id, split.parts[id]]));
      break;
    }
    case 'percent': {
      const sum = inOrder.reduce((s, id) => s + split.parts[id], 0);
      if (Math.abs(sum - 100) > 0.001) {
        const off = Math.round(Math.abs(100 - sum) * 100) / 100;
        return { ok: false, message: sum < 100 ? `${off}% still to share out.` : `That's ${off}% too much.` };
      }
      owed = proportional(amount, inOrder.map(id => [id, split.parts[id]]));
      break;
    }
    case 'shares':
      owed = proportional(amount, inOrder.map(id => [id, split.parts[id]]));
      break;
    default:
      return { ok: false, message: 'Choose how to split it.' };
  }
  for (const id of Object.keys(owed)) if (owed[id] === 0) delete owed[id];
  return { ok: true, owed };
}

// ── Balances ─────────────────────────────────────────────────────────────────

/** Items that count: not deleted, and settlements only once confirmed. */
export const counts = (item: HubItem): boolean =>
  !item.deleted && (item.kind === 'expense' || item.status !== 'pending');

/** Each member's net in the group, in paise (positive: owed to them). */
export function groupNets(group: Pick<HubGroup, 'members' | 'order'>, items: readonly HubItem[]): Record<MemberId, number> {
  const net: Record<MemberId, number> = {};
  for (const id of memberOrder(group)) net[id] = 0;
  const add = (id: MemberId, v: number) => { net[id] = (net[id] ?? 0) + v; };
  for (const item of items) {
    if (!counts(item)) continue;
    if (item.kind === 'expense') {
      add(item.paidBy, item.amount);
      for (const [id, share] of Object.entries(item.owed ?? {})) add(id, -share);
    } else if (item.to) {
      add(item.paidBy, item.amount);
      add(item.to, -item.amount);
    }
  }
  return net;
}

/**
 * The fewest payments that settle the nets: the biggest debtor pays the
 * biggest creditor, again and again (at most members − 1 payments).
 */
export function simplifiedDebts(net: Record<MemberId, number>, order: MemberId[] = Object.keys(net)): Transfer[] {
  const rank = (id: MemberId) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  const creditors = Object.entries(net).filter(([, v]) => v > 0).map(([id, v]) => ({ id, v }));
  const debtors = Object.entries(net).filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v }));
  const out: Transfer[] = [];
  const pick = (list: { id: MemberId; v: number }[]) =>
    list.reduce((best, x) => (x.v > best.v || (x.v === best.v && rank(x.id) < rank(best.id)) ? x : best));
  while (creditors.some(c => c.v > 0) && debtors.some(d => d.v > 0)) {
    const c = pick(creditors.filter(x => x.v > 0));
    const d = pick(debtors.filter(x => x.v > 0));
    const amount = Math.min(c.v, d.v);
    out.push({ from: d.id, to: c.id, amount });
    c.v -= amount;
    d.v -= amount;
  }
  return out;
}

/**
 * Debts pair by pair, without simplifying: for each two members, what one
 * owes the other once their expenses and settlements together are netted.
 */
export function pairDebts(group: Pick<HubGroup, 'members' | 'order'>, items: readonly HubItem[]): Transfer[] {
  const order = memberOrder(group);
  const owe = new Map<string, number>(); // "a|b": a owes b (a ranked before b), negative when b owes a
  const key = (a: MemberId, b: MemberId) => (order.indexOf(a) <= order.indexOf(b) ? [a, b, 1] : [b, a, -1]) as [MemberId, MemberId, number];
  const add = (debtor: MemberId, creditor: MemberId, v: number) => {
    if (debtor === creditor || v === 0) return;
    const [a, b, sign] = key(debtor, creditor);
    owe.set(`${a}|${b}`, (owe.get(`${a}|${b}`) ?? 0) + sign * v);
  };
  for (const item of items) {
    if (!counts(item)) continue;
    if (item.kind === 'expense') {
      for (const [id, share] of Object.entries(item.owed ?? {})) add(id, item.paidBy, share);
    } else if (item.to) {
      // Paying someone back lowers what you owe them.
      add(item.to, item.paidBy, item.amount);
    }
  }
  const out: Transfer[] = [];
  for (const [k, v] of owe) {
    if (v === 0) continue;
    const [a, b] = k.split('|');
    out.push(v > 0 ? { from: a, to: b, amount: v } : { from: b, to: a, amount: -v });
  }
  return out.sort((x, y) => order.indexOf(x.from) - order.indexOf(y.from) || order.indexOf(x.to) - order.indexOf(y.to));
}

/** The payments the group shows: simplified, or pair by pair. */
export const groupDebts = (group: Pick<HubGroup, 'members' | 'order' | 'simplify'>, items: readonly HubItem[]): Transfer[] =>
  group.simplify ? simplifiedDebts(groupNets(group, items), memberOrder(group)) : pairDebts(group, items);

// ── You ──────────────────────────────────────────────────────────────────────

/** What you're owed (positive) or owe (negative) in a group. */
export function yourNet(group: HubGroup, items: readonly HubItem[], uid: string): number {
  const me = memberOf(group, uid);
  return me ? groupNets(group, items)[me] ?? 0 : 0;
}

/** Someone you share groups with: a member with an account, or a placeholder in one group. */
export interface Counterpart {
  /** "u:<uid>" for an account, "g:<groupId>:<memberId>" for a placeholder. */
  key: string;
  name: string;
  /** Positive: they owe you. Negative: you owe them. */
  net: number;
  /** The groups the balance comes from. */
  groups: { groupId: string; net: number }[];
}

/**
 * Your balance with each person across every group: the payments each group
 * shows (simplified or pair by pair) between you and them, added up. A
 * person with an account is one person across groups; a placeholder is its
 * own person in its group.
 */
export function counterparts(groups: readonly { group: HubGroup; items: readonly HubItem[] }[], uid: string): Counterpart[] {
  const people = new Map<string, Counterpart>();
  for (const { group, items } of groups) {
    const me = memberOf(group, uid);
    if (!me) continue;
    for (const t of groupDebts(group, items)) {
      if (t.from !== me && t.to !== me) continue;
      const other = t.from === me ? t.to : t.from;
      const m = group.members[other];
      if (!m) continue;
      const key = m.uid ? `u:${m.uid}` : `g:${group.id}:${other}`;
      const signed = t.to === me ? t.amount : -t.amount;
      const p = people.get(key) ?? { key, name: m.name, net: 0, groups: [] };
      p.net += signed;
      const g = p.groups.find(x => x.groupId === group.id);
      if (g) g.net += signed; else p.groups.push({ groupId: group.id, net: signed });
      people.set(key, p);
    }
  }
  return [...people.values()].filter(p => p.net !== 0).sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || a.name.localeCompare(b.name));
}

/** Your total across groups: what you're owed and what you owe. */
export function yourTotals(groups: readonly { group: HubGroup; items: readonly HubItem[] }[], uid: string): { owedToYou: number; youOwe: number } {
  let owedToYou = 0, youOwe = 0;
  for (const { group, items } of groups) {
    const net = yourNet(group, items, uid);
    if (net > 0) owedToYou += net; else youOwe -= net;
  }
  return { owedToYou, youOwe };
}

// ── UPI ──────────────────────────────────────────────────────────────────────

/** A UPI ID as people write it ("name@bank"), or null. */
export function cleanUpi(text: string): string | null {
  const s = text.trim().toLowerCase();
  return /^[a-z0-9.\-_]{2,256}@[a-z][a-z0-9.\-]{1,63}$/.test(s) ? s : null;
}

/**
 * A `upi://pay` link to pay a member: their UPI ID, name, the amount in
 * rupees and a note. Only for a member who added a UPI ID themselves.
 */
export function upiPayLink(to: { name: string; upi: string }, paise: number, note: string): string {
  const q = new URLSearchParams({
    pa: to.upi,
    pn: to.name.slice(0, 50),
    am: (paise / 100).toFixed(2),
    cu: 'INR',
    tn: note.slice(0, 50),
  });
  return `upi://pay?${q.toString()}`;
}
