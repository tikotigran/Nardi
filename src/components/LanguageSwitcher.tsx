import React from 'react';
import { Globe } from 'lucide-react';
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

  const handleSelect = (code: AppLanguage) => {
    setLanguage(code);
    onLanguageChange?.(code);
  };

  return (
    <div
      className="inline-flex items-center gap-1 rounded-xl border border-[#4b3320] bg-[#160f0a] p-1 shrink-0"
      role="group"
      aria-label="Language switcher"
      data-testid={testId}
    >
      {!compact && (
        <Globe
          className="w-3.5 h-3.5 text-[#d4a359] ml-1.5 mr-0.5 shrink-0"
          aria-hidden="true"
        />
      )}
      {SUPPORTED_LANGUAGES.map((opt) => {
        const active = language === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => handleSelect(opt.code)}
            data-lang-option={opt.code}
            aria-pressed={active}
            title={opt.nativeLabel}
            className={`px-2 py-1 rounded-lg text-[11px] font-bold tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? 'bg-[#d4a359] text-[#1a1008] shadow-sm'
                : 'text-[#bca587] hover:text-[#faf2e4] hover:bg-[#2a1c12]'
            }`}
          >
            {opt.shortLabel}
          </button>
        );
      })}
    </div>
  );
};
