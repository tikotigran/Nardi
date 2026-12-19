import React from 'react';
import {
  Check,
  Clock,
  Gift,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import {
  DAILY_BONUS_REWARDS,
  DailyBonusStatus,
  formatCoins,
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
        className="relative w-full max-w-lg rounded-2xl border border-[#8e6334]/60 bg-gradient-to-b from-[#2b1a10] via-[#1f130c] to-[#160d08] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно ежедневного бонуса"
          className="absolute right-3.5 top-3.5 rounded-lg border border-[#4a311e] bg-[#2a1b12]/90 p-1.5 text-[#c8b291] transition hover:border-[#b98948] hover:text-[#f4e7d3]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#d4a359]/50 bg-[#d4a359]/15 text-[#f0c879]">
            <Gift className="h-5 w-5" />
          </div>
          <div>
            <h2
              id="daily-bonus-modal-title"
              className="font-serif text-2xl font-bold tracking-wide text-[#f6e8d2]"
            >
              Ежедневный бонус
            </h2>
            <p className="mt-0.5 text-xs text-[#c7b08e]">
              Заходите каждый день 7 дней подряд — награды растут до +200 очков!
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
                    ? 'border-[#f0c879] bg-gradient-to-b from-[#d4a359]/30 to-[#7a4f22]/25 shadow-[0_0_16px_rgba(212,163,89,0.28)]'
                    : isClaimed
                    ? 'border-emerald-500/40 bg-emerald-950/30'
                    : isNext
                    ? 'border-[#9c7241]/60 bg-[#2d1d12]/80'
                    : 'border-[#4a311e] bg-[#1b110b]/80 opacity-85',
                ].join(' ')}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#c8b291]">
                  День {day}
                </span>

                <div className="my-2 flex h-7 w-7 items-center justify-center rounded-full border border-current/20 bg-black/20">
                  {isClaimed ? (
                    <Check className="h-4 w-4 text-emerald-300" />
                  ) : isGrandPrize ? (
                    <Trophy
                      className={`h-4 w-4 ${
                        isToday ? 'text-[#ffe099]' : 'text-[#d4a359]'
                      }`}
                    />
                  ) : (
                    <Sparkles
                      className={`h-3.5 w-3.5 ${
                        isToday ? 'text-[#ffe099]' : 'text-[#c99850]'
                      }`}
                    />
                  )}
                </div>

                <span
                  className={`font-mono text-xs font-semibold ${
                    isClaimed
                      ? 'text-emerald-200'
                      : isToday
                      ? 'text-[#ffebb5]'
                      : 'text-[#f2e2ca]'
                  }`}
                >
                  +{reward}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between rounded-xl border border-[#4a311e] bg-[#150d08]/80 px-3.5 py-2.5 text-xs text-[#c7b08e]">
          <span>
            {status.canClaim
              ? `Текущая награда: День ${status.nextStreakDay} из 7`
              : `Серия активна: День ${status.currentStreak} из 7`}
          </span>
          <span className="font-mono font-semibold text-[#f0c879]">
            +{formatCoins(status.nextReward)}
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
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#f0c879]/70 bg-gradient-to-b from-[#e0b263] to-[#b87f35] px-4 py-3 text-sm font-bold text-[#1c1008] shadow-lg transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Gift className="h-4 w-4" />
              {busy
                ? 'Начисляем...'
                : `Забрать +${status.nextReward} 🪙`}
            </button>
          ) : (
            <div className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#4a311e] bg-[#24160e] px-4 py-3 text-xs font-medium text-[#d8c4a5]">
              <Clock className="h-4 w-4 text-[#d4a359]" />
              <span>Следующий бонус через:</span>
              <span className="font-mono text-sm font-semibold text-[#f3ce83]">
                {formatCountdownMs(status.remainingMs)}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#5a3b24] bg-[#26180f] px-5 py-3 text-sm font-semibold text-[#e6d5bc] transition hover:border-[#b98948] hover:text-white"
          >
            Закрыть
          </button>
        </div>

        <p className="mt-3 text-center text-[11px] text-[#9e8769]">
          После 7-го дня цикл начинается заново с Дня 1. При пропуске более 48 часов серия сбрасывается.
        </p>
      </div>
    </div>
  );
};
