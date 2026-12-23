import React from 'react';
import { reportError } from '../../services/crashReports';
import { askAgain } from './lazyScreen';

interface Props {
  /** Named in the crash report: a screen, or a part of the app. */
  where: string;
  /** What shows instead of what failed; `retry` shows the children again. */
  fallback: (retry: () => void, error: unknown) => React.ReactNode;
  children: React.ReactNode;
}

/**
 * Keeps a failure where it happened (24 Dec 2026 review). React takes the
 * whole app down when something fails while it's drawn and nothing catches
 * it: one bad value in one entry, or a screen's file that wouldn't load, left
 * a blank page. Each screen has one of these, each part above the screens has
 * one, and the app has one around everything (index.tsx).
 */
export class ErrorBoundary extends React.Component<Props, { failed: boolean; error: unknown }> {
  state = { failed: false, error: undefined as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }

  componentDidCatch(error: unknown) {
    reportError(error, this.props.where);
    askAgain();
  }

  retry = () => this.setState({ failed: false, error: undefined });

  render() {
    return this.state.failed ? this.props.fallback(this.retry, this.state.error) : this.props.children;
  }
}
