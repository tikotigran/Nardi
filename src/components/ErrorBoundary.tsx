import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Произошла непредвиденная ошибка',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('App ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full wood-table-bg text-[var(--color-text)] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#6e3b2d] bg-[var(--color-surface)] p-6 text-center shadow-2xl space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-[#361c17] border border-[#f87171]/60 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-[#f87171]" />
            </div>
            <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
              Произошёл сбой
            </h1>
            <p className="text-xs text-[var(--color-text-secondary)] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--color-accent-text)] font-bold text-sm cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Перезагрузить</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
