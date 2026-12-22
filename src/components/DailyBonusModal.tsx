import React from 'react';
import {
  Banknote,
  Check,
  Clock,
  Gift,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { formatCreditsAmount } from '../game/skinShop';
import {
  DAILY_BONUS_REWARDS,
  DailyBonusStatus,
  formatCountdownMs,
} from '../services/walletLogic';

interface DailyBonusModalProps {
  isOpen: boolean;
  status: DailyBonusStatus;
  busy: boolean;
  error: string | null;
  successMessage: string | null;
  onClaim: () => void;
  onClose: () => void;
}

export const DailyBonusModal: React.FC<DailyBonusModalProps> = ({
  isOpen,
  status,
  busy,
  error,
  successMessage,
  onClaim,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-bonus-modal-title"
      onClick={onClose}
    >
      <div
        className="emerald-modal-frameless relative w-full max-w-lg rounded-3xl p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно ежедневного бонуса"
          className="absolute right-3.5 top-3.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1.5 text-[var(--color-text-secondary)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--color-accent-border)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
            <Gift className="h-5 w-5" />
          </div>
          <div>
            <h2
              id="daily-bonus-modal-title"
              className="font-serif text-2xl font-bold tracking-wide text-[var(--color-text)]"
            >
              Ежедневный бонус
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Заходите 7 дней подряд — получайте до +200 купюр для ставок (не монеты магазина).
            </p>
          </div>
        </div>

        {status.streakResetDueToMissedDay && status.canClaim && (
          <div className="mt-4 rounded-xl border border-amber-500/35 bg-amber-950/35 px-3.5 py-2 text-xs text-amber-200">
            Прошло более 48 часов с прошлого получения — серия началась заново с Дня 1.
          </div>
        )}

        <div className="mt-5 grid grid-cols-4 gap-2 sm:grid-cols-7 sm:gap-2">
          {DAILY_BONUS_REWARDS.map((reward, index) => {
            const day = index + 1;
            const isGrandPrize = day === 7;
            const isClaimed = status.canClaim
              ? day < status.nextStreakDay
              : day <= status.currentStreak;
            const isToday = status.canClaim && day === status.nextStreakDay;
            const isNext = !status.canClaim && day === status.nextStreakDay;

            return (
              <div
                key={day}
                className={[
                  'relative flex flex-col items-center justify-between rounded-xl border px-1.5 py-2.5 text-center transition',
                  isGrandPrize ? 'col-span-2 sm:col-span-1' : '',
                  isToday
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] shadow-md'
                    : isClaimed
                    ? 'border-emerald-500/40 bg-emerald-950/30'
                    : isNext
                    ? 'border-[var(--color-border-strong)] bg-[var(--color-surface-active)]/80'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)]/80 opacity-85',
                ].join(' ')}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
                  День {day}
                </span>

                <div className="my-2 flex h-7 w-7 items-center justify-center rounded-full border border-current/20 bg-black/20">
                  {isClaimed ? (
                    <Check className="h-4 w-4 text-emerald-300" />
                  ) : isGrandPrize ? (
                    <Trophy
                      className={`h-4 w-4 ${
                        isToday ? 'text-[var(--color-accent-hover)]' : 'text-[var(--color-accent)]'
                      }`}
                    />
                  ) : (
                    <Sparkles
                      className={`h-3.5 w-3.5 ${
                        isToday ? 'text-[var(--color-accent-hover)]' : 'text-[var(--color-accent)]'
                      }`}
                    />
                  )}
                </div>

                <span
                  className={`font-mono text-xs font-semibold ${
                    isClaimed
                      ? 'text-emerald-200'
                      : isToday
                      ? 'text-[var(--color-accent)]'
                      : 'text-[var(--color-text)]'
                  }`}
                >
                  +{reward}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/80 px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)]">
          <span>
            {status.canClaim
              ? `Текущая награда: День ${status.nextStreakDay} из 7`
              : `Серия активна: День ${status.currentStreak} из 7`}
          </span>
          <span className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-300">
            <span>+{formatCreditsAmount(status.nextReward)}</span>
            <Banknote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </span>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200 break-words [overflow-wrap:anywhere]">
            {error}
          </div>
        )}

        {successMessage && (
          <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3.5 py-2 text-xs text-emerald-200">
            {successMessage}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {status.canClaim ? (
            <button
              type="button"
              disabled={busy}
              onClick={onClaim}
              className="gold-cta-btn flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              <Gift className="h-4 w-4 shrink-0" />
              {busy ? (
                <span>Начисляем...</span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span>Забрать +{status.nextReward}</span>
                  <Banknote className="h-4 w-4 shrink-0" aria-hidden="true" />
                </span>
              )}
            </button>
          ) : (
            <div className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-3 text-xs font-medium text-[var(--color-text-secondary)]">
              <Clock className="h-4 w-4 text-[var(--color-accent)]" />
              <span>Следующий бонус через:</span>
              <span className="font-mono text-sm font-semibold text-[var(--color-accent)]">
                {formatCountdownMs(status.remainingMs)}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-5 py-3 text-sm font-semibold text-[var(--color-text)] transition hover:bg-[var(--color-surface-hover)] cursor-pointer"
          >
            Закрыть
          </button>
        </div>

        <p className="mt-3 text-center text-[11px] text-[var(--color-text-dim)]">
          После 7-го дня цикл начинается заново с Дня 1. При пропуске более 48 часов серия сбрасывается.
        </p>
      </div>
    </div>
  );
};
