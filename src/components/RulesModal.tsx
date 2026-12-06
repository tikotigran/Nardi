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
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-[#5c3c24] bg-[#1e140e] text-[#f3ead8] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#3f2919]">
          <h2 id="rules-modal-title" className="font-display text-2xl font-bold tracking-tight text-[#f7eedc]">
            {t('rulesTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-2 rounded-lg text-[#bfa98a] hover:text-[#f7eedc] hover:bg-[#2d1e15] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5b869] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="inline-flex p-1 rounded-lg bg-[#140d09] border border-[#3a2617]">
            <button
              type="button"
              onClick={() => setTab('short')}
              className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'short'
                  ? 'bg-[#d4a359] text-[#1a1008]'
                  : 'text-[#c9b496] hover:text-[#f3ead8]'
              }`}
            >
              {t('backgammonShort')}
            </button>
            <button
              type="button"
              onClick={() => setTab('long')}
              className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'long'
                  ? 'bg-[#d4a359] text-[#1a1008]'
                  : 'text-[#c9b496] hover:text-[#f3ead8]'
              }`}
            >
              {t('backgammonLong')}
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto overscroll-contain touch-pan-y space-y-5 text-sm leading-relaxed text-[#dfd1bc]">
          {tab === 'short' ? (
            <>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesShort1Title')}
                </h3>
                <p>{t('rulesShort1Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesShort2Title')}
                </h3>
                <p>{t('rulesShort2Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesShort3Title')}
                </h3>
                <p>{t('rulesShort3Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesShort4Title')}
                </h3>
                <p>{t('rulesShort4Body')}</p>
              </div>
            </>
          ) : (
            <>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesLong1Title')}
                </h3>
                <p>{t('rulesLong1Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesLong2Title')}
                </h3>
                <p>{t('rulesLong2Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesLong3Title')}
                </h3>
                <p>{t('rulesLong3Body')}</p>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#f3ead8] mb-1.5">
                  {t('rulesLong4Title')}
                </h3>
                <p>{t('rulesLong4Body')}</p>
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#3f2919] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('rulesUnderstand')}
          </button>
        </div>
      </div>
    </div>
  );
};
