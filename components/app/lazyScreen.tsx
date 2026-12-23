import React from 'react';
import { loadFile } from '../../services/screenFiles';

/** Files that wouldn't load, each with what lets it be asked for again. */
const failed = new Set<() => void>();

/**
 * Lets failed files be asked for again: the boundary calls it once the failure
 * is on screen (ErrorBoundary.tsx). Not before: React draws a failed screen
 * again by itself, and with a fresh file to load it would never show why.
 */
export function askAgain(): void {
  failed.forEach(again => again());
  failed.clear();
}

/**
 * React.lazy for the app's screens and sheets: loaded when they're first
 * shown, through services/screenFiles.ts, which knows what to do when the
 * file won't load. React keeps a failed file failed for good, so once its
 * failure has been shown, the next try gets a fresh one: the boundary's Try
 * again, or opening the screen again.
 */
export function lazyScreen<T extends React.ComponentType<any>>(load: () => Promise<{ default: T }>): React.FC<React.ComponentProps<T>> {
  const fresh = (): React.LazyExoticComponent<T> =>
    React.lazy(() => loadFile(load).catch(e => { failed.add(again); throw e; }));
  let File = fresh();
  const again = () => { File = fresh(); };
  return function LazyScreen(props: React.ComponentProps<T>) {
    return React.createElement(File as React.ElementType, props);
  };
}
