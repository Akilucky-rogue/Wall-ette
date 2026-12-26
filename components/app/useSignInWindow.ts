import { useEffect } from 'react';
import { auth } from '../../services/firebase';
import { prepareSignInWindow } from '../../services/signInWindow';

/**
 * Gets Google's or Apple's window ready while a button that opens it is on the
 * screen (services/signInWindow.ts). Nothing to do in the phone apps, which
 * use the phone's own sheets.
 */
export function useSignInWindow(shown: boolean): void {
  useEffect(() => { if (shown) void prepareSignInWindow(auth); }, [shown]);
}
