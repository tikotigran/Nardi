import React from 'react';
import { ArrowRight, Banknote, Home, RotateCcw, Trophy } from 'lucide-react';
import { RoomState } from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import {
  DEFAULT_RAKE_PERCENT,
  PLATFORM_FEE_ENABLED,
  calculateMatchSettlement,
  formatCoins,
} from '../services/walletLogic';
import { isBotMatchRoom } from '../services/playerStatsLogic';
import { AvatarDisplay } from './AvatarDisplay';

export interface MatchRatingFeedback {
  matchKey: string;
  status: 'saving' | 'saved' | 'already_recorded' | 'error';
  ratingDelta?: number;
  ratingAfter?: number;
  marsWinsDelta?: number;
  marsLossesDelta?: number;
  roundsPlayedDelta?: number;
  errorCode?: string;
  message?: string;
}

interface GameOverModalProps {
  room: RoomState;
  ratingFeedback?: MatchRatingFeedback | null;
  syncError?: string | null;
  syncBusy?: boolean;
  onRetrySync?: () => void;
  onRetryRating?: () => void;
  rematchSecondsLeft?: number | null;
  rematchBusy?: boolean;
  onRematchYes?: () => void;
  onRematchNo?: () => void;
  onNextRound: () => void;
  onRematch: () => void;
  onBackToMenu: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  room,
  ratingFeedback = null,
  syncError = null,
  syncBusy = false,
  onRetrySync,
  onRetryRating,
  rematchSecondsLeft = null,
  rematchBusy = false,
  onRematchYes,
  onRematchNo,
  onNextRound,
  onRematch,
  onBackToMenu,
}) => {
  const { t } = useI18n();
  const { status, lastRoundResult, players, scores, targetScore, mode, boardState } =
    room;

  const isAbandoned = status === 'abandoned' || status === 'cancelled';
  if (
    !isAbandoned &&
    (!lastRoundResult || (status !== 'round_over' && status !== 'match_over'))
  ) {
    return null;
  }

  const isMatchOver = status === 'match_over';
  const isBotMatch = isBotMatchRoom(room);
  const isRealOnlineMatch = !isBotMatch && room.opponent === 'online';
  const stake = room.stake ?? 0;
  const isPaidMatch = isRealOnlineMatch && stake > 0;
  const pot = room.pot ?? stake * 2;
  const rakePercent = PLATFORM_FEE_ENABLED
    ? room.rakePercent ?? DEFAULT_RAKE_PERCENT
    : 0;
  const settlement = calculateMatchSettlement(pot, rakePercent);
  const rakeAmount = PLATFORM_FEE_ENABLED
    ? (room.rakeAmount ?? 0) > 0
      ? room.rakeAmount!
      : settlement.rake
    : 0;
  const winAmount = PLATFORM_FEE_ENABLED
    ? (room.winAmount ?? 0) > 0
      ? room.winAmount!
      : settlement.winAmount
    : settlement.winAmount;

  const roundWinnerPlayer = lastRoundResult
    ? players[lastRoundResult.winner]
    : players.white;
  const matchWinnerSide = scores.white >= scores.black ? 'white' : 'black';
  const matchLoserSide = matchWinnerSide === 'white' ? 'black' : 'white';
  const matchWinnerPlayer = players[matchWinnerSide];
  const matchLoserPlayer = players[matchLoserSide];
  const localSide = room.localSide ?? 'white';
  const viewerWonMatch =
    room.opponent !== 'online' || localSide === matchWinnerSide;
  const isOnlineSurrenderMatchOver =
    room.opponent === 'online' &&
    isMatchOver &&
    room.winReason === 'surrender';
  const isTimeoutMatchOver = isMatchOver && room.winReason === 'timeout';
  const localRematchVote = room.rematchOffer?.votes?.[localSide] ?? null;
  const oppSide = localSide === 'white' ? 'black' : 'white';
  const oppRematchVote = room.rematchOffer?.votes?.[oppSide] ?? null;

  const rankDescription = lastRoundResult
    ? lastRoundResult.byTimeout || room.winReason === 'timeout'
      ? t('goTimeoutWin')
      : lastRoundResult.bySurrender
      ? lastRoundResult.rank === 'mars'
        ? t('goSurrenderMars')
        : t('goSurrenderNormal')
      : lastRoundResult.rank === 'mars'
      ? t('goMarsWin')
      : t('goOinWin')
    : '';

  const nextStarterSide =
    room.nextRoundStarter ?? lastRoundResult?.winner ?? 'white';
  const nextStarterPlayer = players[nextStarterSide];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
      data-testid="gameover-modal"
    >
      <div className="emerald-modal-frameless w-full max-w-md rounded-3xl text-[var(--color-text)] p-6 sm:p-7">
        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-full bg-[var(--color-surface-active)] border border-[var(--color-accent)] flex items-center justify-center mb-3.5">
            <Trophy className="w-7 h-7 text-[var(--color-accent)]" />
          </div>

          {isAbandoned ? (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#f87171]">
                {t('goAbandonedBadge')}
              </div>
              <h2
                id="gameover-title"
                className="font-display text-2xl sm:text-3xl font-bold text-[var(--color-text)] mt-1"
              >
                {t('goAbandonedTitle')}
              </h2>
              <p className="mt-1.5 text-sm text-[var(--color-text-secondary)]">
                {t('goAbandonedDesc')}
              </p>
            </>
          ) : isMatchOver ? (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
                {targetScore === 1 ? t('goSingleDone') : t('goMatchDone')}
              </div>
              <h2
                id="gameover-title"
                className="font-display text-3xl font-bold text-[var(--color-text)] mt-1"
              >
                {t('goWinnerPrefix', { name: matchWinnerPlayer.name })}
              </h2>
            </>
          ) : (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
                {t('goRoundDone', { n: lastRoundResult?.roundNumber ?? 1 })}
              </div>
              <h2
                id="gameover-title"
                className="font-display text-3xl font-bold text-[var(--color-text)] mt-1"
              >
                {t('goRoundWinnerPrefix', { name: roundWinnerPlayer.name })}
              </h2>
            </>
          )}

          {!isAbandoned && lastRoundResult && (
            <p className="mt-1.5 text-sm font-medium text-[var(--color-accent)]">
              {rankDescription} (+{lastRoundResult.pointsAwarded})
            </p>
          )}
          {!isAbandoned && isMatchOver && room.opponent === 'online' && (
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Победитель: <span className="font-semibold text-emerald-400">{matchWinnerPlayer.name}</span> · Проигравший: <span className="font-semibold text-rose-400">{matchLoserPlayer.name}</span>
            </p>
          )}
        </div>

        {/* Series Scoreboard */}
        <div className="mt-5 pt-4 border-t border-white/[0.07] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AvatarDisplay
              avatar={players.white.avatar}
              name={players.white.name}
              size="sm"
            />
            <span className="text-xs font-semibold text-[var(--color-text)] truncate">
              {players.white.name}
            </span>
          </div>

          <div className="px-3 py-1 rounded-lg bg-[var(--color-surface-elevated)] border border-[var(--color-border)] font-mono-tabular text-lg font-bold text-[var(--color-text)] shrink-0">
            {scores.white} : {scores.black}
            {targetScore > 1 && (
              <span className="text-xs font-normal text-[var(--color-text-dim)] ml-1.5">
                / {targetScore}
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 min-w-0 flex-1">
            <span className="text-xs font-semibold text-[var(--color-text)] truncate text-right">
              {players.black.name}
            </span>
            <AvatarDisplay
              avatar={players.black.avatar}
              name={players.black.name}
              size="sm"
            />
          </div>
        </div>

        {!isAbandoned && lastRoundResult && (
          <div className="mt-4 grid grid-cols-3 gap-3 border-y border-[var(--color-border-subtle)] py-3.5 text-center">
            <div>
              <div className="text-[11px] text-[var(--color-text-dim)]">{t('goModeLabel')}</div>
              <div className="text-sm font-semibold text-[var(--color-text)] mt-0.5">
                {mode === 'short' ? t('shortLabel') : t('longLabel')}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--color-text-dim)]">
                {t('goLoserOffLabel')}
              </div>
              <div className="font-mono-tabular text-sm font-semibold text-[var(--color-text)] mt-0.5">
                {lastRoundResult.loserBorneOff}/15
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--color-text-dim)]">{t('goTurnsLabel')}</div>
              <div className="font-mono-tabular text-sm font-semibold text-[var(--color-text)] mt-0.5">
                {boardState.turnNumber}
              </div>
            </div>
          </div>
        )}

        {!isAbandoned && isMatchOver && isPaidMatch && (
          <div
            className="mt-4 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] p-3.5 space-y-1.5 text-xs"
            data-testid="gameover-payout-breakdown"
          >
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300 pb-1 border-b border-[var(--color-border-subtle)]">
              <Banknote className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>{t('goFinanceTitle')}</span>
            </div>
            <div className="flex items-center justify-between text-[var(--color-text-secondary)]">
              <span>{t('goPlayerStake')}</span>
              <span className="font-mono-tabular font-semibold">
                {formatCoins(stake)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--color-text-secondary)]">
              <span>{t('goTotalPot')}</span>
              <span className="font-mono-tabular font-semibold">
                {formatCoins(pot)}
              </span>
            </div>
            {PLATFORM_FEE_ENABLED && (
              <div className="flex items-center justify-between text-[var(--color-text-muted)]">
                <span>{t('setupPlatformFee', { percent: rakePercent })}</span>
                <span className="font-mono-tabular">{formatCoins(rakeAmount)}</span>
              </div>
            )}
            <div
              className={`flex items-center justify-between pt-1.5 border-t border-[var(--color-border-subtle)] font-bold text-sm ${
                viewerWonMatch ? 'text-[#4ade80]' : 'text-[#f87171]'
              }`}
              data-testid="gameover-net-payout"
            >
              <span>{viewerWonMatch ? t('goNetWin') : t('goStakeOutcome')}</span>
              <span className="font-mono-tabular">
                {viewerWonMatch
                  ? `+${formatCoins(winAmount)}`
                  : `-${formatCoins(stake)}`}
              </span>
            </div>
          </div>
        )}

        {!isAbandoned && isMatchOver && isRealOnlineMatch && ratingFeedback && (
          <div
            className={`mt-3.5 rounded-xl border px-3.5 py-2.5 text-xs ${
              ratingFeedback.status === 'error'
                ? 'border-rose-500/45 bg-rose-950/35 text-rose-200'
                : ratingFeedback.status === 'saved'
                ? 'border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]'
                : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]'
            }`}
            data-testid="gameover-rating-feedback"
          >
            {ratingFeedback.status === 'saving' && (
              <div className="text-center">Сохраняем рейтинг и статистику…</div>
            )}
            {ratingFeedback.status === 'already_recorded' && (
              <div className="text-center">
                Результат этого матча уже учтён в рейтинге ({ratingFeedback.ratingAfter ?? '—'} ELO).
              </div>
            )}
            {ratingFeedback.status === 'saved' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tabular font-bold">
                  <span
                    className={
                      (ratingFeedback.ratingDelta ?? 0) >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }
                  >
                    {(ratingFeedback.ratingDelta ?? 0) >= 0 ? '+' : ''}
                    {ratingFeedback.ratingDelta ?? 0} ELO
                  </span>
                  {typeof ratingFeedback.ratingAfter === 'number' && (
                    <span className="ml-1.5 font-normal text-[var(--color-text-muted)]">
                      (всего {ratingFeedback.ratingAfter})
                    </span>
                  )}
                </span>
                <span className="font-mono-tabular text-[11px] text-[var(--color-text-muted)]">
                  Марсы: +{ratingFeedback.marsWinsDelta ?? 0} / −{ratingFeedback.marsLossesDelta ?? 0} · Раундов: {ratingFeedback.roundsPlayedDelta ?? Math.max(1, room.roundNumber)}
                </span>
              </div>
            )}
            {ratingFeedback.status === 'error' && (
              <div
                className="flex flex-wrap items-center justify-between gap-2"
                role="alert"
              >
                <div className="flex-1 min-w-[160px] leading-snug">
                  {ratingFeedback.message}
                </div>
                {onRetryRating && (
                  <button
                    type="button"
                    data-testid="gameover-retry-rating-btn"
                    onClick={onRetryRating}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#d4af37]/50 bg-[#1a332a] hover:bg-[#234539] text-[#f5e7b5] font-semibold text-xs transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Повторить</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!isAbandoned && isMatchOver && isBotMatch && (
          <div className="mt-3 text-center text-[11px] text-[var(--color-text-dim)]">
            Матч против бота не влияет на рейтинг ELO и статистику.
          </div>
        )}

        {!isAbandoned && !isMatchOver && lastRoundResult && (
          <div
            className="mt-3.5 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] px-3.5 py-2.5 text-center text-xs text-[var(--color-text-secondary)]"
            data-testid="next-round-starter"
          >
            {t('goNextStarter')}{' '}
            <span className="font-semibold text-[var(--color-text)]">
              {nextStarterPlayer.name}
            </span>{' '}
            <span className="text-[var(--color-accent)]">
              ({nextStarterSide === 'white' ? t('white') : t('black')})
            </span>
          </div>
        )}

        {isMatchOver && room.winReason === 'surrender' && !isAbandoned && (
          <div
            className="mt-4 rounded-xl border border-[var(--color-accent-border)] bg-[var(--color-surface-elevated)] p-3.5 text-center"
            data-testid="rematch-offer-panel"
          >
            <div className="text-sm font-bold text-[var(--color-text)]">
              Хотите сыграть ещё?
            </div>
            {isOnlineSurrenderMatchOver && (
              <div className="mt-1 text-xs text-[var(--color-text-secondary)]">
                {localRematchVote === 'yes' && oppRematchVote !== 'yes'
                  ? 'Вы согласились. Ожидание ответа соперника…'
                  : oppRematchVote === 'yes'
                  ? `${players[oppSide].name} хочет сыграть ещё!`
                  : 'Те же правила и та же ставка.'}
                {typeof rematchSecondsLeft === 'number' && (
                  <span
                    className="ml-1.5 font-mono-tabular font-semibold text-[var(--color-accent)]"
                    data-testid="rematch-countdown"
                  >
                    ({Math.max(0, rematchSecondsLeft)} с)
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {isRealOnlineMatch && syncError && (
          <div
            role="alert"
            data-testid="gameover-sync-error"
            className="mt-4 rounded-xl border border-[#6b342e]/85 bg-[#2a1513] px-3.5 py-2.5 text-left text-xs text-[#fca5a5] flex flex-wrap items-center justify-between gap-2"
          >
            <span className="flex-1 min-w-[160px]">{syncError}</span>
            {onRetrySync && (
              <button
                type="button"
                data-testid="gameover-retry-sync-btn"
                disabled={syncBusy}
                onClick={onRetrySync}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#d4af37]/50 bg-[#1a332a] hover:bg-[#234539] disabled:opacity-60 text-[#f5e7b5] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{syncBusy ? 'Повтор…' : 'Повторить'}</span>
              </button>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-col sm:flex-row gap-3">
          {isAbandoned ? (
            <button
              type="button"
              data-testid="back-to-settings-btn"
              onClick={onBackToMenu}
              className="gold-cta-btn flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full font-bold text-sm transition-all whitespace-nowrap cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>{t('goReturnLobby')}</span>
            </button>
          ) : isOnlineSurrenderMatchOver && onRematchYes && onRematchNo ? (
            <>
              <button
                type="button"
                data-testid="rematch-yes-btn"
                disabled={rematchBusy || localRematchVote === 'yes'}
                onClick={onRematchYes}
                className="gold-cta-btn flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full disabled:opacity-60 font-bold text-sm transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-4 h-4" />
                <span>
                  {localRematchVote === 'yes' ? 'Ожидание…' : 'Да'}
                </span>
              </button>
              <button
                type="button"
                data-testid="rematch-no-btn"
                disabled={rematchBusy}
                onClick={onRematchNo}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#562925] bg-[#2a1513] hover:bg-[#3a1c19] disabled:opacity-60 text-[#f3cbc6] font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
              >
                <span>Нет</span>
              </button>
            </>
          ) : isMatchOver ? (
            <>
              {!isPaidMatch && !isTimeoutMatchOver && (
                <button
                  type="button"
                  data-start="true"
                  data-testid="rematch-btn"
                  onClick={onRematch}
                  className="gold-cta-btn flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full font-bold text-sm transition-all whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t('goRematch')}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="back-to-settings-btn"
                onClick={onBackToMenu}
                className={`${
                  isPaidMatch || isTimeoutMatchOver ? 'flex-1' : ''
                } inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full ${
                  isPaidMatch || isTimeoutMatchOver
                    ? 'gold-cta-btn font-bold'
                    : 'border border-white/[0.1] bg-white/[0.04] hover:bg-emerald-900/35 text-[var(--color-text-secondary)] font-semibold'
                } text-sm transition-all whitespace-nowrap cursor-pointer`}
              >
                <Home className="w-4 h-4" />
                <span>{t('goReturnLobby')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-start="true"
                data-testid="next-round-btn"
                onClick={onNextRound}
                className="gold-cta-btn flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full font-bold text-sm transition-all whitespace-nowrap cursor-pointer"
              >
                <span>{t('goNextRound')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onBackToMenu}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)] font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>{t('lobby')}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
