import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../i18n/i18nLogic';
import { useI18n } from '../i18n/I18nContext';
import { AppLanguage } from '../game/types';

interface LanguageSwitcherProps {
  compact?: boolean;
  onLanguageChange?: (lang: AppLanguage) => void;
  testId?: string;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  compact = false,
  onLanguageChange,
  testId = 'language-switcher',
}) => {
  const { language, setLanguage } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentOption =
    SUPPORTED_LANGUAGES.find((opt) => opt.code === language) ??
    SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleSelect = (code: AppLanguage) => {
    setLanguage(code);
    onLanguageChange?.(code);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative inline-flex shrink-0" data-testid={testId}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Language: ${currentOption.nativeLabel}`}
        title={currentOption.nativeLabel}
        data-testid={`${testId}-trigger`}
        className={`inline-flex items-center gap-1.5 rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          open
            ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)] hover:border-[var(--color-accent-border)] hover:bg-[var(--color-surface-hover)]'
        } ${compact ? 'h-8 px-2.5 text-[11px]' : 'h-9 sm:h-10 px-2.5 sm:px-3 text-xs'} font-bold tracking-wide`}
      >
        <Globe
          className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0"
          aria-hidden="true"
        />
        <span>{currentOption.shortLabel}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--color-accent)]' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Select language"
          data-testid={`${testId}-menu`}
          className="absolute right-0 top-[calc(100%+6px)] z-50 w-40 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] py-1 shadow-[0_14px_36px_rgba(0,0,0,0.72)]"
        >
          {SUPPORTED_LANGUAGES.map((opt) => {
            const active = language === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => handleSelect(opt.code)}
                data-lang-option={opt.code}
                className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--color-surface-active)] text-[var(--color-accent-hover)] font-bold'
                    : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] font-medium'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[11px] font-bold tracking-wide text-[var(--color-accent)] w-5 shrink-0">
                    {opt.shortLabel}
                  </span>
                  <span className="truncate">{opt.nativeLabel}</span>
                </span>
                {active && (
                  <Check className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
