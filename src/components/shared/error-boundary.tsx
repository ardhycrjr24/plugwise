import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

import { Button } from './button';
import { PageHeading } from './page-heading';

/*
 * Error boundaries are class components because React has no hook equivalent for
 * `getDerivedStateFromError` / `componentDidCatch`. This is the one documented exception to the
 * "function components only" rule (design §15.6, §10.7). PlugWise has exactly these two.
 */

/**
 * Receives a fixed developer-written context label and the caught value. The application wires
 * this to `logError` (src/services/log-error.ts), which writes only the context and the error
 * name (28.3). It is a prop because src/components must not import src/services (design §2.1).
 */
export type ErrorBoundaryLogger = (context: string, error: unknown) => void;

const ROOT_CONTEXT = 'RootErrorBoundary';
const PAGE_CONTEXT = 'PageErrorBoundary';

function reloadPlugWise(): void {
  window.location.reload();
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export interface RootErrorBoundaryProps {
  children: ReactNode;
  onError: ErrorBoundaryLogger;
}

/** Catches render errors outside any page, such as the shell or navigation (28.5). */
export class RootErrorBoundary extends Component<RootErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  // Only the fixed context and the error go to the logger; the component stack is never used.
  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    this.props.onError(ROOT_CONTEXT, error);
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="bg-surface-0 text-ink flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <PageHeading title="Something went wrong" />
        <p role="alert">An unexpected error occurred.</p>
        <Button variant="primary" onClick={reloadPlugWise}>
          Reload PlugWise
        </Button>
      </main>
    );
  }
}

export interface PageErrorBoundaryProps {
  children: ReactNode;
  /** Identity of the displayed route; when it changes the boundary clears its error (28.4). */
  resetKey: string;
  onError: ErrorBoundaryLogger;
}

interface PageErrorBoundaryState extends ErrorBoundaryState {
  resetKey: string;
}

/**
 * Replaces only the page content with a fallback (28.1). It wraps the page outlet, so the
 * navigation stays rendered and operable.
 */
export class PageErrorBoundary extends Component<PageErrorBoundaryProps, PageErrorBoundaryState> {
  state: PageErrorBoundaryState = { hasError: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<PageErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: PageErrorBoundaryProps,
    state: PageErrorBoundaryState
  ): PageErrorBoundaryState | null {
    return props.resetKey === state.resetKey ? null : { hasError: false, resetKey: props.resetKey };
  }

  // The context is a constant, never the route or hash, so no URL text can reach the log.
  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    this.props.onError(PAGE_CONTEXT, error);
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <section className="flex flex-col items-start gap-4">
        <PageHeading title="Something went wrong on this page." />
        <p role="alert">An unexpected error occurred on this page.</p>
        <Button variant="primary" onClick={reloadPlugWise}>
          Reload PlugWise
        </Button>
      </section>
    );
  }
}
