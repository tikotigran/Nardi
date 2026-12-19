import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  visible: boolean;
}

const FADE_OUT_MS = 250;

export const SplashScreen: React.FC<SplashScreenProps> = ({ visible }) => {
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    const timerId = window.setTimeout(() => {
      setMounted(false);
    }, FADE_OUT_MS + 20);
    return () => window.clearTimeout(timerId);
  }, [visible]);

  if (!mounted) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={visible}
      aria-label="Загрузка игры Нарды"
      data-testid="splash-screen"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--color-bg)] wood-table-bg px-6 pt-[max(env(safe-area-inset-top,0px),var(--app-safe-top,0px))] pb-[max(env(safe-area-inset-bottom,0px),var(--app-safe-bottom,0px))] transition-opacity duration-[250ms] ease-out ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div className="flex flex-col items-center gap-4 text-center">
        {/* Compact inline club backgammon emblem */}
        <svg
          viewBox="0 0 56 56"
          className="h-16 w-16 sm:h-[72px] sm:w-[72px] shrink-0 drop-shadow-[0_10px_28px_rgba(0,0,0,0.65)]"
          aria-hidden="true"
        >
          <rect
            x="2"
            y="2"
            width="52"
            height="52"
            rx="11"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-accent)"
            strokeWidth="2"
          />
          <polygon points="12,10 22,10 17,32" fill="var(--color-accent-deep)" />
          <polygon points="34,46 44,46 39,24" fill="var(--color-accent)" />
          <circle
            cx="28"
            cy="20"
            r="6.5"
            fill="#f3ead8"
            stroke="#9e8560"
            strokeWidth="1.2"
          />
          <circle
            cx="28"
            cy="36"
            r="6.5"
            fill="#1b1411"
            stroke="#6d5648"
            strokeWidth="1.2"
          />
        </svg>

        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-[0.2em] text-[var(--color-text)] pl-[0.2em]">
          НАРДЫ
        </h1>

        <div
          className="mt-1 h-[3px] w-40 sm:w-44 overflow-hidden rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)]"
          aria-hidden="true"
        >
          <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[var(--color-accent-deep)] via-[var(--color-accent-hover)] to-[var(--color-accent-deep)] animate-splash-bar" />
        </div>

        <p className="text-xs font-medium tracking-wider text-[var(--color-text-muted)]">
          Загрузка…
        </p>
      </div>
    </div>
  );
};
