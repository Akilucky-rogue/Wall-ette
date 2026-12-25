/**
 * Closing Wall·ette while a possible data leak is looked into
 * (docs/DATA_LEAK.md). The owner closes it with scripts/emergency.mjs: the
 * Firestore rules then refuse everyone (firestore.closed.rules), and
 * config/message has `closed: true`, which the app shows.
 *
 * The rules don't reach this server, so it looks at that switch itself. While
 * it's on, every function the app calls refuses, and the nightly jobs leave
 * everything as it was. What Google Play and the App Store send about
 * purchases is still recorded: it shows nobody anything, and Play's isn't sent
 * twice.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableOptions, type CallableRequest } from 'firebase-functions/https';

/** How long an answer holds: each instance reads the switch at most this often. */
const LOOK_EVERY_MS = 10_000;

type Handler<R> = (request: CallableRequest) => Promise<R>;

export function closable(db: Firestore) {
  let looked = 0;
  let closed = false;
  async function isClosed(): Promise<boolean> {
    if (Date.now() - looked >= LOOK_EVERY_MS) {
      closed = (await db.doc('config/message').get()).get('closed') === true;
      looked = Date.now();
    }
    return closed;
  }

  /** Firebase's onCall, refusing while Wall·ette is closed. Every function the app calls is made with it. */
  function whileOpen<R>(options: CallableOptions | Handler<R>, handler?: Handler<R>) {
    const [settings, act] = typeof options === 'function' ? [{}, options] : [options, handler as Handler<R>];
    return onCall(settings, async (request: CallableRequest) => {
      if (await isClosed()) throw new HttpsError('unavailable', 'Wall·ette is closed for now. Try again later.');
      return act(request);
    });
  }

  return { onCall: whileOpen, isClosed };
}
