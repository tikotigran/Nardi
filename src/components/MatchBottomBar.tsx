import React from 'react';
import { Dices } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';

interface MatchBottomBarProps {
  noMovesNoticeVisible: boolean;
  isWaitingForOpponent: boolean;
  isOpeningRoll: boolean;
  canRollNow: boolean;
  isLocalDiceRolling: boolean;
  isBoardAnimating: boolean;
  onRollDice: () => void;
}

const MatchBottomBarComponent: React.FC<MatchBottomBarProps> = ({
  noMovesNoticeVisible,
  isWaitingForOpponent,
  isOpeningRoll,
  canRollNow,
  isLocalDiceRolling,
  isBoardAnimating,
  onRollDice,
}) => {
  const { t } = useI18n();
  const rollDisabled = !canRollNow || isLocalDiceRolling || isBoardAnimating;

  return (
    <>
      {/* Desktop Action Bar */}
      <div className="hidden lg:flex w-full max-w-[820px] shrink-0 flex-col">
        <div className="w-full flex items-center justify-between gap-2 px-3 py-1 rounded-lg bg-[var(--color-surface)]/95 border border-[var(--color-border)] shadow-md">
          <div className="min-w-0 flex-1 text-left">
            {noMovesNoticeVisible ? (
              <span
                role="status"
                aria-live="polite"
                data-testid="desktop-no-moves-hint"
                className="text-xs font-semibold text-amber-300"
              >
                {t('boardNoMovesBanner')}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onRollDice}
            disabled={rollDisabled}
            data-testid="roll-dice-btn"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[var(--color-accent)] hover:brightness-110 disabled:bg-[var(--color-surface-elevated)] disabled:text-[var(--color-text-dim)] text-[var(--color-accent-text)] font-bold text-sm transition-[background-color,color,filter] duration-150 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            <Dices className="w-4 h-4" />
            <span>
              {isWaitingForOpponent
                ? `${t('waitSlotTitle')}…`
                : isOpeningRoll
                ? t('boardRollBtnOpening')
                : t('boardRollBtnNormal')}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile / Telegram Mini App Subtle Bottom Tap-to-Roll Hint */}
      <div
        className="mobile-bottom-hint lg:hidden w-full max-w-[820px] shrink-0 flex items-center justify-center pb-0.5"
        data-testid="mobile-bottom-hint"
      >
        {noMovesNoticeVisible ? (
          <span
            role="status"
            aria-live="polite"
            data-testid="no-moves-bottom-hint"
            className="w-full py-1 text-[12px] font-semibold text-amber-300 tracking-[0.01em] text-center"
          >
            {t('boardNoMovesBanner')}
          </span>
        ) : isWaitingForOpponent ? (
          <span className="text-[12px] text-white/45 tracking-[0.01em] text-center">
            {t('turnWaitOpp')}
          </span>
        ) : !rollDisabled ? (
          <button
            type="button"
            onClick={onRollDice}
            data-testid="mobile-tap-roll-hint"
            className="w-full py-1 text-[12px] font-medium text-white/60 hover:text-white/85 active:scale-[0.99] transition-[color,transform] duration-150 text-center cursor-pointer"
          >
            {t('boardTapScreenToRoll')}
          </button>
        ) : (
          <span className="text-[12px] text-white/30 select-none">&nbsp;</span>
        )}
      </div>
    </>
  );
};

export const MatchBottomBar = React.memo(MatchBottomBarComponent);
MatchBottomBar.displayName = 'MatchBottomBar';
