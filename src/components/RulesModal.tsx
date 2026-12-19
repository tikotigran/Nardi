import React, { useState } from 'react';
import { X } from 'lucide-react';
import { GameMode } from '../game/types';
import { useI18n } from '../i18n/I18nContext';

interface RulesModalProps {
  open: boolean;
  initialMode: GameMode;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  open,
  initialMode,
  onClose,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<GameMode>(initialMode);

  React.useEffect(() => {
    setTab(initialMode);
  }, [initialMode, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--color-border-subtle)]">
          <h2 id="rules-modal-title" className="font-display text-2xl font-bold tracking-tight text-[var(--color-text)]">
            {t('rulesTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-2 rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="inline-flex p-1 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]">
            <button
              type="button"
              onClick={() => setTab('short')}
              className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'short'
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              {t('backgammonShort')}
            </button>
            <button
              type="button"
              onClick={() => setTab('long')}
              className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'long'
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              {t('backgammonLong')}
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto overscroll-contain touch-pan-y theme-scrollbar space-y-5 text-sm leading-relaxed text-[var(--color-text-secondary)]">
          {tab === 'short' ? (
            <>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesShort1Title')}
                </h3>
                <p>{t('rulesShort1Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesShort2Title')}
                </h3>
                <p>{t('rulesShort2Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesShort3Title')}
                </h3>
                <p>{t('rulesShort3Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesShort4Title')}
                </h3>
                <p>{t('rulesShort4Body')}</p>
              </div>
            </>
          ) : (
            <>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesLong1Title')}
                </h3>
                <p>{t('rulesLong1Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesLong2Title')}
                </h3>
                <p>{t('rulesLong2Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesLong3Title')}
                </h3>
                <p>{t('rulesLong3Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text)] mb-1.5">
                  {t('rulesLong4Title')}
                </h3>
                <p>{t('rulesLong4Body')}</p>
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[var(--color-border-subtle)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--color-accent-text)] font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('rulesUnderstand')}
          </button>
        </div>
      </div>
    </div>
  );
};
