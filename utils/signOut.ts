/**
 * Signing out from outside Account's page (the Account menu in the top bar,
 * from the 3 Dec 2026 review). App registers its sign-out, which shows the
 * goodbye splash; without it, this device signs out directly.
 */
import { signOutOfDevice } from '../services/session';

let handler: (() => void) | null = null;

export function setSignOutHandler(fn: (() => void) | null): void {
  handler = fn;
}

export function requestSignOut(): void {
  if (handler) handler();
  else void signOutOfDevice();
}
