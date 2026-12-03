import { useSyncExternalStore } from 'react';

/**
 * Whether a CSS media query matches now, following it as the window changes
 * (3 Dec 2026 review: screens that change their layout, not only their
 * width, on a computer, such as New entry).
 */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    notify => {
      const mq = window.matchMedia?.(query);
      if (!mq) return () => {};
      mq.addEventListener?.('change', notify);
      return () => mq.removeEventListener?.('change', notify);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

/** A computer's width (Tailwind's lg, 1024px and up), where the side rail shows. */
export const WIDE = '(min-width: 1024px)';
