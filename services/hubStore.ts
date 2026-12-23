/**
 * Hub in Firestore (docs/PLAN_1.7.0_HUB.md): your groups, their members and
 * their items, kept live, and every write the app makes. Who may do what is
 * in firestore.rules (HUB). Adding an account to a group, or tying a member
 * to an account, happens only on the server (functions/src/hub.ts) when a
 * friend opens an invite.
 *
 * hubGroups/{groupId}                 name, kind, createdBy, memberUids, simplify
 * hubGroups/{groupId}/members/{id}    name, uid?, upi?, left?, addedBy, addedAt
 * hubGroups/{groupId}/items/{id}      an expense or a settlement, in paise
 * hubGroups/{groupId}/repeats/{id}    a cost shared every month (rent, Wi-Fi)
 * hubGroups/{groupId}/nudges/{a_b}    a reminder to settle up, from a to b
 */
import {
  arrayRemove, collection, deleteDoc, deleteField, doc, getDocs, onSnapshot, query, runTransaction, setDoc, where, writeBatch,
  type DocumentData, type DocumentReference, type Firestore, type QuerySnapshot, type Unsubscribe,
} from 'firebase/firestore';
import {
  counts, memberOf, nextMonth, nudgeId, orderByAdded, repeatDate, repeatItemId,
  type HubGroup, type HubItem, type HubMember, type HubNudge, type HubRepeat, type HubSplit, type MemberId,
} from './hub';

export interface HubGroupState {
  group: HubGroup;
  items: HubItem[];
  /** Costs it shares every month, by title. */
  repeats: HubRepeat[];
  /** Reminders to settle up, newest first. */
  nudges: HubNudge[];
  /**
   * Its members and items are in: from the server, or from this device's
   * copy of a group it has shown before (so balances show offline). A group
   * this device has never had waits for the server.
   */
  ready: boolean;
}

export interface HubState {
  /** Your groups, the most recently active first. */
  groups: HubGroupState[];
  /** Still waiting for the server's first answer: an empty list may not be the last word. */
  loading: boolean;
  error: string | null;
}

/** Names, titles and notes, as the rules allow them. */
export const LIMITS = { groupName: 60, memberName: 40, title: 80, note: 300, members: 50 } as const;

const now = () => new Date().toISOString();

// Firestore refuses fields set to undefined; leave them out.
const defined = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const groupsOf = (db: Firestore, uid: string) =>
  query(collection(db, 'hubGroups'), where('memberUids', 'array-contains', uid));

function lastActive(s: HubGroupState): string {
  let latest = s.group.updatedAt ?? s.group.createdAt ?? '';
  for (const item of s.items) {
    const t = item.updatedAt ?? item.createdAt ?? '';
    if (t > latest) latest = t;
  }
  return latest;
}

/** Items newest first: by date, then by when they were added. */
export const byNewest = (a: HubItem, b: HubItem): number =>
  b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id);

/** What's kept live inside each group. */
type Part = 'members' | 'items' | 'repeats' | 'nudges';
/** The waits (ms) before asking again for what the server refused; after the last, it's left alone. */
const ASK_AGAIN_AFTER = [0, 1000, 5000, 20000] as const;

/**
 * Keeps your groups, their members and their items live. `onChange` gets the
 * whole picture each time any of it changes. Returns the unsubscribe.
 */
export function listenHub(db: Firestore, uid: string, onChange: (state: HubState) => void): Unsubscribe {
  interface Live {
    data: DocumentData;
    members: Record<MemberId, HubMember>;
    items: HubItem[];
    repeats: HubRepeat[];
    nudges: HubNudge[];
    /** The server has answered for them. */
    membersIn: boolean;
    itemsIn: boolean;
    /** A first answer has come, from the server or the cache. */
    membersSeen: boolean;
    itemsSeen: boolean;
    /** The first answer for its members came from the cache: this device has had the group. */
    hadIt: boolean;
    /** The server has the group itself; until then it refuses what's in it. */
    saved: boolean;
    /** What the server refused, to be asked for again. */
    refused: Set<Part>;
    asks: number;
    again: ReturnType<typeof setTimeout> | null;
    stop: Unsubscribe[];
  }
  const live = new Map<string, Live>();
  let groupsIn = false;
  let error: string | null = null;
  let stopped = false;

  const emit = () => {
    if (stopped) return;
    const groups: HubGroupState[] = [];
    for (const [id, g] of live) {
      const group: HubGroup = {
        id,
        name: g.data.name ?? '',
        kind: g.data.kind === 'pair' ? 'pair' : 'group',
        createdBy: g.data.createdBy ?? '',
        memberUids: Array.isArray(g.data.memberUids) ? g.data.memberUids : [],
        simplify: g.data.simplify !== false,
        members: g.members,
        order: orderByAdded(g.members),
        createdAt: g.data.createdAt,
        updatedAt: g.data.updatedAt,
      };
      const ready = (g.membersIn && g.itemsIn) || (g.hadIt && g.itemsSeen);
      groups.push({ group, items: g.items, repeats: g.repeats, nudges: g.nudges, ready });
    }
    groups.sort((a, b) => lastActive(b).localeCompare(lastActive(a)) || a.group.name.localeCompare(b.group.name));
    onChange({ groups, loading: !groupsIn, error });
  };

  const fail = (e: unknown) => {
    error = e instanceof Error ? e.message : String(e);
    emit();
  };
  // The server refuses what's in a group in two cases, neither an error. A
  // group made on this phone is asked for at once, so it shows offline too,
  // and the question can reach the server before the group does: once the
  // group is saved it's asked again. And leaving a group (or its deletion)
  // can end its listeners before the group list catches up: that one is on
  // its way out, so it's asked a few times at most.
  const failIn = (id: string, g: Live, part: Part) => (e: unknown) => {
    if ((e as { code?: string })?.code !== 'permission-denied') { fail(e); return; }
    g.refused.add(part);
    askAgain(id, g);
  };
  const askAgain = (id: string, g: Live) => {
    if (!g.saved || g.again || g.refused.size === 0 || g.asks >= ASK_AGAIN_AFTER.length) return;
    g.again = setTimeout(() => {
      g.again = null;
      const parts = [...g.refused];
      g.refused.clear();
      parts.forEach(part => watch[part](id, g));
    }, ASK_AGAIN_AFTER[g.asks++]);
  };
  const unwatch = (g: Live) => {
    if (g.again) clearTimeout(g.again);
    g.again = null;
    g.refused.clear();
    g.stop.forEach(u => u());
  };

  // Metadata changes are on so the server's answer counts as arrived even
  // when the cache already held all of it (no data change, so no snapshot
  // otherwise, and a group that never says it's ready). Snapshots that
  // change nothing here are skipped.
  const watch: Record<Part, (id: string, g: Live) => void> = {
    members: (id, g) => {
      g.stop.push(onSnapshot(collection(db, `hubGroups/${id}/members`), { includeMetadataChanges: true }, (snap) => {
        const arrived = g.membersIn || !snap.metadata.fromCache;
        if (g.membersSeen && arrived === g.membersIn && snap.docChanges().length === 0) return;
        if (!g.membersSeen) g.hadIt = snap.metadata.fromCache && !snap.empty;
        g.membersSeen = true;
        const members: Record<MemberId, HubMember> = {};
        snap.forEach(d => { members[d.id] = d.data() as HubMember; });
        g.members = members;
        g.membersIn = arrived;
        emit();
      }, failIn(id, g, 'members')));
    },
    items: (id, g) => {
      g.stop.push(onSnapshot(collection(db, `hubGroups/${id}/items`), { includeMetadataChanges: true }, (snap) => {
        const arrived = g.itemsIn || !snap.metadata.fromCache;
        if (g.itemsSeen && arrived === g.itemsIn && snap.docChanges().length === 0) return;
        g.itemsSeen = true;
        const items: HubItem[] = [];
        snap.forEach(d => { items.push({ ...(d.data() as Omit<HubItem, 'id'>), id: d.id }); });
        g.items = items.sort(byNewest);
        g.itemsIn = arrived;
        emit();
      }, failIn(id, g, 'items')));
    },
    // From the 3 Dec 2026 review, with their rules: where those aren't
    // deployed, refused each time it's asked, and empty.
    repeats: (id, g) => {
      g.stop.push(onSnapshot(collection(db, `hubGroups/${id}/repeats`), (snap) => {
        const repeats: HubRepeat[] = [];
        snap.forEach(d => { repeats.push({ ...(d.data() as Omit<HubRepeat, 'id'>), id: d.id }); });
        g.repeats = repeats.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
        emit();
      }, failIn(id, g, 'repeats')));
    },
    nudges: (id, g) => {
      g.stop.push(onSnapshot(collection(db, `hubGroups/${id}/nudges`), (snap) => {
        const nudges: HubNudge[] = [];
        snap.forEach(d => { nudges.push({ ...(d.data() as Omit<HubNudge, 'id'>), id: d.id }); });
        g.nudges = nudges.sort((a, b) => b.at.localeCompare(a.at));
        emit();
      }, failIn(id, g, 'nudges')));
    },
  };
  const PARTS = Object.keys(watch) as Part[];

  const stopGroups = onSnapshot(groupsOf(db, uid), { includeMetadataChanges: true }, (snap: QuerySnapshot) => {
    // An empty answer from the cache isn't the server's word yet (1.6.1's lesson).
    if (!snap.metadata.fromCache) groupsIn = true;
    const seen = new Set<string>();
    snap.forEach(d => {
      seen.add(d.id);
      const saved = !d.metadata.hasPendingWrites;
      const g = live.get(d.id);
      if (g) {
        g.data = d.data();
        if (saved && !g.saved) { g.saved = true; askAgain(d.id, g); }
      } else {
        const fresh: Live = {
          data: d.data(), members: {}, items: [], repeats: [], nudges: [],
          membersIn: false, itemsIn: false, membersSeen: false, itemsSeen: false, hadIt: false,
          saved, refused: new Set(), asks: 0, again: null, stop: [],
        };
        live.set(d.id, fresh);
        PARTS.forEach(part => watch[part](d.id, fresh));
      }
    });
    // Groups you left (or that were deleted) stop being watched.
    for (const [id, g] of live) {
      if (!seen.has(id)) {
        unwatch(g);
        live.delete(id);
      }
    }
    error = null;
    emit();
  }, fail);

  return () => {
    stopped = true;
    stopGroups();
    for (const g of live.values()) unwatch(g);
    live.clear();
  };
}

// ── Groups ───────────────────────────────────────────────────────────────────

export interface NewGroup {
  name: string;
  kind: 'group' | 'pair';
  /** Your name in the group, as the others will see it. */
  yourName: string;
  /** Your UPI ID, if you've added one in another group. */
  yourUpi?: string;
  /** Friends, by name only (placeholders until they join). */
  friends: string[];
}

/**
 * Makes a group with you and your friends (as placeholders) in one write.
 * The id comes back at once; `saved` settles when the server has it (offline,
 * Firestore keeps the write and the group shows straight away).
 */
export function createGroup(db: Firestore, uid: string, g: NewGroup): { id: string; saved: Promise<void> } {
  const ref = doc(collection(db, 'hubGroups'));
  const at = now();
  const batch = writeBatch(db);
  batch.set(ref, {
    name: g.name.trim().slice(0, LIMITS.groupName),
    kind: g.kind,
    createdBy: uid,
    memberUids: [uid],
    simplify: true,
    createdAt: at,
    updatedAt: at,
  });
  batch.set(doc(collection(db, `hubGroups/${ref.id}/members`)), defined({
    name: g.yourName.trim().slice(0, LIMITS.memberName),
    uid,
    upi: g.yourUpi || undefined,
    addedBy: uid,
    addedAt: at,
  }));
  g.friends.forEach((name, i) => {
    // A millisecond apart, so the friends keep the order they were typed in.
    batch.set(doc(collection(db, `hubGroups/${ref.id}/members`)), {
      name: name.trim().slice(0, LIMITS.memberName),
      addedBy: uid,
      addedAt: new Date(Date.parse(at) + i + 1).toISOString(),
    });
  });
  return { id: ref.id, saved: batch.commit() };
}

/** Adds friends to a group, by name. */
export async function addPeople(db: Firestore, uid: string, groupId: string, names: string[]): Promise<void> {
  const at = Date.now();
  const batch = writeBatch(db);
  names.forEach((name, i) => {
    batch.set(doc(collection(db, `hubGroups/${groupId}/members`)), {
      name: name.trim().slice(0, LIMITS.memberName),
      addedBy: uid,
      addedAt: new Date(at + i).toISOString(),
    });
  });
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: new Date(at).toISOString() });
  await batch.commit();
}

export async function renameGroup(db: Firestore, groupId: string, name: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, `hubGroups/${groupId}`), { name: name.trim().slice(0, LIMITS.groupName), updatedAt: now() });
  await batch.commit();
}

export async function setSimplify(db: Firestore, groupId: string, simplify: boolean): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, `hubGroups/${groupId}`), { simplify, updatedAt: now() });
  await batch.commit();
}

/** A placeholder's name, or your own. */
export async function renameMember(db: Firestore, groupId: string, memberId: MemberId, name: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, `hubGroups/${groupId}/members/${memberId}`), { name: name.trim().slice(0, LIMITS.memberName) });
  await batch.commit();
}

/**
 * Takes a friend who hasn't joined out of the group (or puts them back). They
 * stay in its history; the screens offer it only once they're settled up.
 */
export async function setMemberLeft(db: Firestore, groupId: string, memberId: MemberId, left: boolean): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, `hubGroups/${groupId}/members/${memberId}`), { left: left ? true : deleteField() });
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: now() });
  await batch.commit();
}

/**
 * Your UPI ID (or none) on your member in every group you're in, so friends
 * can pay you back by UPI. Nobody else's can be set.
 */
export async function setYourUpi(db: Firestore, uid: string, groups: readonly HubGroup[], upi: string | null): Promise<void> {
  const batch = writeBatch(db);
  let any = false;
  for (const g of groups) {
    const me = memberOf(g, uid);
    if (!me) continue;
    batch.update(doc(db, `hubGroups/${g.id}/members/${me}`), { upi: upi ?? deleteField() });
    any = true;
  }
  if (any) await batch.commit();
}

/** Your UPI ID as you last added it, from any group. */
export function yourUpi(groups: readonly HubGroup[], uid: string): string | null {
  for (const g of groups) {
    const me = memberOf(g, uid);
    const upi = me ? g.members[me].upi : undefined;
    if (upi) return upi;
  }
  return null;
}

/**
 * Leaves a group: your member stays (its history with it) marked as left,
 * without your UPI ID, and your account comes off the group, so it no longer
 * shows. Settle up first: the screens only offer this at a zero balance.
 */
export async function leaveGroup(db: Firestore, uid: string, group: HubGroup): Promise<void> {
  const me = memberOf(group, uid);
  const batch = writeBatch(db);
  if (me) batch.update(doc(db, `hubGroups/${group.id}/members/${me}`), { left: true, upi: deleteField() });
  batch.update(doc(db, `hubGroups/${group.id}`), { memberUids: arrayRemove(uid), updatedAt: now() });
  await batch.commit();
}

/**
 * Deletes a group nobody else has joined: its items, its members and the
 * group, in one write when it fits (500 at most), so it can't stop halfway;
 * a bigger group goes in parts, the group itself last. Only while you're its
 * one account (the rules say the same).
 */
export async function deleteGroup(db: Firestore, uid: string, group: HubGroup): Promise<void> {
  if (group.memberUids.length !== 1 || group.memberUids[0] !== uid) throw new Error('Others have joined this group: leave it instead.');
  const refs: DocumentReference[] = [];
  for (const sub of ['items', 'repeats', 'nudges', 'members']) {
    let snap;
    try {
      snap = await getDocs(collection(db, `hubGroups/${group.id}/${sub}`));
    } catch (e) {
      // Rules from before monthly costs and reminders refuse reading them: there are none.
      if ((sub === 'repeats' || sub === 'nudges') && (e as { code?: string })?.code === 'permission-denied') continue;
      throw e;
    }
    refs.push(...snap.docs.map(d => d.ref));
  }
  refs.push(doc(db, `hubGroups/${group.id}`));
  for (let i = 0; i < refs.length; i += 500) {
    const batch = writeBatch(db);
    refs.slice(i, i + 500).forEach(r => batch.delete(r));
    await batch.commit();
  }
}

// ── Expenses and settlements ─────────────────────────────────────────────────

export interface ExpenseInput {
  title: string;
  /** Paise. */
  amount: number;
  date: string;
  paidBy: MemberId;
  split: HubSplit;
  /** From hub.splitAmount: adds up to `amount`. */
  owed: Record<MemberId, number>;
  category?: string;
  note?: string;
  /** A month's copy of a monthly cost keeps its id (HubItem.repeat). */
  repeat?: string;
}

export interface SettleInput {
  /** Paise. */
  amount: number;
  date: string;
  paidBy: MemberId;
  to: MemberId;
  method: 'upi' | 'cash' | 'other';
  /** A UPI payment waits for the person paid to confirm it; the rest count at once. */
  status: 'pending' | 'confirmed';
  note?: string;
}

export const SETTLE_TITLE = 'Settled up';

/** A new item's id, known before it's saved (to link a wallet entry to it at once). */
export const newItemId = (db: Firestore, groupId: string): string => doc(collection(db, `hubGroups/${groupId}/items`)).id;

/**
 * Adds an expense (under `id`, if given), or saves changes to `existing`.
 * Returns the item's id.
 */
export async function saveExpense(db: Firestore, uid: string, groupId: string, e: ExpenseInput, existing?: HubItem, id?: string): Promise<string> {
  const ref = doc(db, `hubGroups/${groupId}/items/${existing?.id ?? id ?? newItemId(db, groupId)}`);
  const at = now();
  const body = defined({
    kind: 'expense',
    title: e.title.trim().slice(0, LIMITS.title),
    amount: e.amount,
    date: e.date,
    paidBy: e.paidBy,
    split: e.split,
    owed: e.owed,
    category: e.category || undefined,
    note: e.note?.trim() ? e.note.trim().slice(0, LIMITS.note) : undefined,
    repeat: e.repeat ?? existing?.repeat,
    createdBy: existing ? existing.createdBy : uid,
    createdAt: existing ? existing.createdAt : at,
    updatedAt: at,
    updatedBy: existing ? uid : undefined,
  });
  const batch = writeBatch(db);
  batch.set(ref, body);
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: at });
  await batch.commit();
  return ref.id;
}

/** Records a settlement between two members. Returns its id. */
export async function recordSettlement(db: Firestore, uid: string, groupId: string, s: SettleInput): Promise<string> {
  const ref = doc(collection(db, `hubGroups/${groupId}/items`));
  const at = now();
  const batch = writeBatch(db);
  batch.set(ref, defined({
    kind: 'settle',
    title: SETTLE_TITLE,
    amount: s.amount,
    date: s.date,
    paidBy: s.paidBy,
    to: s.to,
    method: s.method,
    status: s.status,
    note: s.note?.trim() ? s.note.trim().slice(0, LIMITS.note) : undefined,
    createdBy: uid,
    createdAt: at,
    updatedAt: at,
  }));
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: at });
  await batch.commit();
  return ref.id;
}

/** The person paid says the UPI payment arrived. */
export async function confirmSettlement(db: Firestore, uid: string, groupId: string, item: HubItem): Promise<void> {
  const at = now();
  const batch = writeBatch(db);
  batch.update(doc(db, `hubGroups/${groupId}/items/${item.id}`), { status: 'confirmed', updatedAt: at, updatedBy: uid });
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: at });
  await batch.commit();
}

/** Deletes an expense or settlement: it stays in the activity, struck out, and stops counting. */
export async function deleteItem(db: Firestore, uid: string, groupId: string, item: HubItem, deleted = true): Promise<void> {
  const at = now();
  const batch = writeBatch(db);
  batch.update(doc(db, `hubGroups/${groupId}/items/${item.id}`), { deleted, updatedAt: at, updatedBy: uid });
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: at });
  await batch.commit();
}

/** Items that still change balances (for "nothing to settle" and the like). */
export const counting = (items: readonly HubItem[]): HubItem[] => items.filter(counts);

// ── Every month (from the 3 Dec 2026 review) ─────────────────────────────────

export interface RepeatInput {
  title: string;
  /** Paise. */
  amount: number;
  paidBy: MemberId;
  split: HubSplit;
  owed: Record<MemberId, number>;
  category?: string;
  note?: string;
  /** 1 to 28. */
  day: number;
  /** The next month to add, 'YYYY-MM'. */
  next: string;
}

/** A new id for a monthly cost, known before it's saved (its first copy carries it). */
export const newRepeatId = (db: Firestore, groupId: string): string => doc(collection(db, `hubGroups/${groupId}/repeats`)).id;

/**
 * Saves a cost the group shares every month (a new one under `id`, or
 * changes to `existing`). The months already added keep what they were.
 */
export async function saveRepeat(db: Firestore, uid: string, groupId: string, r: RepeatInput, existing?: HubRepeat, id?: string): Promise<string> {
  const ref = doc(db, `hubGroups/${groupId}/repeats/${existing?.id ?? id ?? newRepeatId(db, groupId)}`);
  const at = now();
  const batch = writeBatch(db);
  batch.set(ref, defined({
    title: r.title.trim().slice(0, LIMITS.title),
    amount: r.amount,
    paidBy: r.paidBy,
    split: r.split,
    owed: r.owed,
    category: r.category || undefined,
    note: r.note?.trim() ? r.note.trim().slice(0, LIMITS.note) : undefined,
    day: r.day,
    next: r.next,
    createdBy: existing ? existing.createdBy : uid,
    createdAt: existing ? existing.createdAt : at,
    updatedAt: at,
    updatedBy: existing ? uid : undefined,
  }));
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: at });
  await batch.commit();
  return ref.id;
}

/**
 * An expense and, with it, the cost it starts repeating every month: one
 * write, so neither is saved without the other.
 */
export async function saveExpenseRepeating(db: Firestore, uid: string, groupId: string, e: ExpenseInput, r: RepeatInput, itemId: string, repeatId: string): Promise<void> {
  const at = now();
  const batch = writeBatch(db);
  batch.set(doc(db, `hubGroups/${groupId}/items/${itemId}`), defined({
    kind: 'expense',
    title: e.title.trim().slice(0, LIMITS.title),
    amount: e.amount,
    date: e.date,
    paidBy: e.paidBy,
    split: e.split,
    owed: e.owed,
    category: e.category || undefined,
    note: e.note?.trim() ? e.note.trim().slice(0, LIMITS.note) : undefined,
    repeat: repeatId,
    createdBy: uid,
    createdAt: at,
    updatedAt: at,
  }));
  batch.set(doc(db, `hubGroups/${groupId}/repeats/${repeatId}`), defined({
    title: r.title.trim().slice(0, LIMITS.title),
    amount: r.amount,
    paidBy: r.paidBy,
    split: r.split,
    owed: r.owed,
    category: r.category || undefined,
    note: r.note?.trim() ? r.note.trim().slice(0, LIMITS.note) : undefined,
    day: r.day,
    next: r.next,
    createdBy: uid,
    createdAt: at,
    updatedAt: at,
  }));
  batch.update(doc(db, `hubGroups/${groupId}`), { updatedAt: at });
  await batch.commit();
}

/** Stops a monthly cost: no more months are added; the ones added stay. */
export async function stopRepeat(db: Firestore, groupId: string, repeat: HubRepeat): Promise<void> {
  await deleteDoc(doc(db, `hubGroups/${groupId}/repeats/${repeat.id}`));
}

/**
 * Adds one month's copy of a monthly cost, if it's still due: in a
 * transaction that also moves the cost on to the following month, under an
 * id every phone gives that month, so when several members' apps add it at
 * the same moment it's added once. Needs the server (a transaction doesn't
 * run offline). True when this call added it.
 */
export async function addRepeatMonth(db: Firestore, uid: string, groupId: string, repeatId: string, month: string): Promise<boolean> {
  const repeatRef = doc(db, `hubGroups/${groupId}/repeats/${repeatId}`);
  const itemRef = doc(db, `hubGroups/${groupId}/items/${repeatItemId(repeatId, month)}`);
  return runTransaction(db, async tx => {
    const snap = await tx.get(repeatRef);
    const r = snap.data() as Omit<HubRepeat, 'id'> | undefined;
    if (!r || r.next !== month) return false;
    const copy = await tx.get(itemRef);
    const at = now();
    if (!copy.exists()) {
      tx.set(itemRef, defined({
        kind: 'expense',
        title: r.title,
        amount: r.amount,
        date: repeatDate(month, r.day),
        paidBy: r.paidBy,
        split: r.split,
        owed: r.owed,
        category: r.category || undefined,
        note: r.note || undefined,
        repeat: repeatId,
        createdBy: uid,
        createdAt: at,
        updatedAt: at,
      }));
    }
    tx.update(repeatRef, { next: nextMonth(month), updatedAt: at });
    tx.update(doc(db, `hubGroups/${groupId}`), { updatedAt: at });
    return !copy.exists();
  });
}

// ── Reminders (from the 3 Dec 2026 review) ───────────────────────────────────

/**
 * Reminds `to` that they owe `from` (your own member) `amount`: they see it
 * in Splitz and the bell. One per pair, the latest; sending again replaces it.
 */
export async function sendNudge(db: Firestore, groupId: string, from: MemberId, to: MemberId, amount: number): Promise<void> {
  await setDoc(doc(db, `hubGroups/${groupId}/nudges/${nudgeId(from, to)}`), { from, to, amount, at: now() });
}

/** Clears a reminder: the person reminded dismisses it, or it's settled. */
export async function clearNudge(db: Firestore, groupId: string, nudge: HubNudge): Promise<void> {
  await deleteDoc(doc(db, `hubGroups/${groupId}/nudges/${nudge.id}`));
}
