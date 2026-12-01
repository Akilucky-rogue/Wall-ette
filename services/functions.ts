/**
 * Calling Wall-ette's server (functions/src/index.ts): plans, Spread and Hub
 * invites. firebase/functions loads with the first call.
 */
import { getApp } from 'firebase/app';

/**
 * Where the functions run (functions/src/index.ts setGlobalOptions): next to
 * the Firestore database (nam5), as Firebase advises.
 */
const REGION = 'us-central1';

export async function callFunction<T>(name: string, data?: unknown): Promise<T> {
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  const fn = httpsCallable<unknown, T>(getFunctions(getApp(), REGION), name);
  return (await fn(data)).data;
}

/**
 * A failed call in words: offline (or the function isn't there yet) says so;
 * anything else is the server's own message, written for people.
 */
export function callError(e: unknown): string {
  const code = typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : '';
  const m = e instanceof Error ? e.message : String(e);
  const bare = /^(internal|unavailable|not-found|not_found|deadline-exceeded)$/i.test(m.trim());
  if (bare || /failed to fetch|network/i.test(m) || code === 'functions/unavailable' || code === 'functions/deadline-exceeded') {
    return "Couldn't reach Wall-ette just now. Check your connection and try again.";
  }
  return m;
}
