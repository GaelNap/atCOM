/**
 * Last line of defence against a blank page: an error thrown while rendering
 * or in an effect anywhere in the app shows its message and stack in place of
 * the UI, with a Reload button, instead of leaving the root empty. (Errors
 * before React mounts — a module that fails to load — are shown by the inline
 * script of index.html.)
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, componentStack: '' };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ componentStack: info.componentStack ?? '' });
    console.error('[atCOM] render error', error, info.componentStack);
  }

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="h-screen w-screen overflow-auto bg-[#0b0e17] text-[#e4e6ed] p-8" data-testid="startup-error">
        <h1 className="text-lg font-bold text-[#f87171]">atCOM could not start</h1>
        <p className="text-sm text-[#c0c4d4] mt-2">{error.message || String(error)}</p>
        <p className="text-xs text-[#6b7290] mt-1">
          The browser console has the details. Reload the page once the cause is fixed.
        </p>
        <button
          onClick={() => location.reload()}
          className="mt-4 text-xs px-3 py-1.5 rounded-lg border bg-[#161a26] border-[#252a3a] text-[#c0c4d4] hover:text-white transition-colors"
        >
          Reload
        </button>
        <pre className="mt-6 text-[11px] leading-relaxed text-[#6b7290] whitespace-pre-wrap font-mono">
          {error.stack}
          {componentStack}
        </pre>
      </div>
    );
  }
}
