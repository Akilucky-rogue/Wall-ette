/**
 * What the first start after the move to Mumbai does, and in what order
 * (services/moveHome.ts does it). Pure, so scripts/check-move-home.mjs can run
 * it in Node.
 */
import { DATABASE } from './firebaseConfig';

/** One write as Firestore keeps it in its cache, and as its REST API takes it. */
export interface RestWrite {
  update?: { name: string; fields?: Record<string, unknown> };
  delete?: string;
  verify?: string;
  [more: string]: unknown;
}

/** One change the cloud never got: everything saved in one go. */
export interface Change {
  batchId: number;
  userId: string;
  mutations: RestWrite[];
}

/** This device's copy from before 1.15.2. */
export interface OldCopy {
  /** The changes in it the cloud never got; null when there's no old copy. Throws when it can't be read. */
  changes: () => Promise<Change[] | null>;
  /** That change is done with. */
  sent: (batchId: number) => Promise<void>;
  drop: () => Promise<void>;
}

/** The database in Mumbai, as the signed-in person. Each throws when it can't be reached. */
export interface Cloud {
  /** Whether this account has been copied there. */
  here: (uid: string) => Promise<boolean>;
  /** Saves one change, whole. Throws with the cloud's `code` when it's refused. */
  send: (writes: RestWrite[]) => Promise<void>;
  /** Reads what the app opens with, so this device's new copy holds it. */
  fill: (uid: string) => Promise<void>;
}

/**
 * - `nothing`: no old copy.
 * - `moved`: all done, and the old copy is gone.
 * - `kept`: done for this person; the old copy stays for someone else's changes.
 * - `offline`: the cloud couldn't be reached; the next try carries on.
 * - `on its way`: the wallet hasn't been copied to Mumbai yet.
 * - `unread`: the browser didn't let the old copy be read; the next start looks again.
 */
export type Brought = 'nothing' | 'moved' | 'kept' | 'offline' | 'on its way' | 'unread';

const FROM = '/databases/(default)/documents/';
const TO = `/databases/${DATABASE}/documents/`;
const there = (name: string): string => name.replace(FROM, TO);

/** The same write, to the database in Mumbai. */
export const inMumbai = (w: RestWrite): RestWrite => ({
  ...w,
  ...(w.update && { update: { ...w.update, name: there(w.update.name) } }),
  ...(w.delete && { delete: there(w.delete) }),
  ...(w.verify && { verify: there(w.verify) }),
});

/** The refusals Firestore's own queue gives up on; after any other, it tries again. */
const FOR_GOOD = new Set([
  'INVALID_ARGUMENT', 'NOT_FOUND', 'ALREADY_EXISTS', 'PERMISSION_DENIED', 'FAILED_PRECONDITION', 'OUT_OF_RANGE', 'UNIMPLEMENTED', 'DATA_LOSS',
]);

/**
 * Brings this person's wallet home. A phone waits until the wallet has arrived
 * (`phone`): its new copy starts empty, and offline the app would take that
 * for an empty wallet.
 */
export async function bring(uid: string, old: OldCopy, cloud: Cloud, phone: boolean): Promise<Brought> {
  let changes: Change[] | null;
  try { changes = await old.changes(); } catch { return 'unread'; }
  if (!changes) return 'nothing';
  try {
    if (!(await cloud.here(uid))) return 'on its way';
    for (const c of changes.filter(c => c.userId === uid).sort((a, b) => a.batchId - b.batchId)) {
      try {
        await cloud.send(c.mutations.map(inMumbai));
      } catch (e) {
        if (!FOR_GOOD.has((e as { code?: string }).code ?? '')) throw e;
      }
      await old.sent(c.batchId);
    }
    if (phone) await cloud.fill(uid);
  } catch { return 'offline'; }
  if (changes.some(c => c.userId !== uid)) return 'kept';
  await old.drop();
  return 'moved';
}

/** Whether this start has to look for an old copy: a phone until it has moved, a browser while it holds one. */
export const stillToMove = ({ phone, moved, keeping }: { phone: boolean; moved: string | null; keeping: string }): boolean =>
  (phone ? moved !== DATABASE : keeping === 'waiting');
