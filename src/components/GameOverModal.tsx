import React from 'react';
import { ArrowRight, Coins, Home, RotateCcw, Trophy } from 'lucide-react';
import { RoomState } from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import {
  DEFAULT_RAKE_PERCENT,
  PLATFORM_FEE_ENABLED,
  calculateMatchSettlement,
  formatCoins,
} from '../services/walletLogic';
import { AvatarDisplay } from './AvatarDisplay';

interface GameOverModalProps {
  room: RoomState;
  onNextRound: () => void;
  onRematch: () => void;
  onBackToMenu: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  room,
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
  const stake = room.stake ?? 0;
  const isPaidMatch = room.opponent === 'online' && stake > 0;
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
  const matchWinnerPlayer = players[matchWinnerSide];
  const viewerWonMatch =
    room.opponent !== 'online' || (room.localSide ?? 'white') === matchWinnerSide;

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
      <div className="w-full max-w-md rounded-2xl border border-[#724e2f] bg-[#1e140e] text-[#f3ead8] p-6 sm:p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-full bg-[#362416] border border-[#d4a359] flex items-center justify-center mb-3.5">
            <Trophy className="w-7 h-7 text-[#e5b869]" />
          </div>

          {isAbandoned ? (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#f87171]">
                {t('goAbandonedBadge')}
              </div>
              <h2
                id="gameover-title"
                className="font-display text-2xl sm:text-3xl font-bold text-[#faf2e4] mt-1"
              >
                {t('goAbandonedTitle')}
              </h2>
              <p className="mt-1.5 text-sm text-[#cbb699]">
                {t('goAbandonedDesc')}
              </p>
            </>
          ) : isMatchOver ? (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#d4a359]">
                {targetScore === 1 ? t('goSingleDone') : t('goMatchDone')}
              </div>
              <h2
                id="gameover-title"
                className="font-display text-3xl font-bold text-[#faf2e4] mt-1"
              >
                {t('goWinnerPrefix', { name: matchWinnerPlayer.name })}
              </h2>
            </>
          ) : (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#d4a359]">
                {t('goRoundDone', { n: lastRoundResult?.roundNumber ?? 1 })}
              </div>
              <h2
                id="gameover-title"
                className="font-display text-3xl font-bold text-[#faf2e4] mt-1"
              >
                {t('goRoundWinnerPrefix', { name: roundWinnerPlayer.name })}
              </h2>
            </>
          )}

          {!isAbandoned && lastRoundResult && (
            <p className="mt-1.5 text-sm font-medium text-[#e5b869]">
              {rankDescription} (+{lastRoundResult.pointsAwarded})
            </p>
          )}
        </div>

        {/* Series Scoreboard */}
        <div className="mt-5 rounded-xl bg-[#160f0a] border border-[#3a2618] p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AvatarDisplay
              avatar={players.white.avatar}
              name={players.white.name}
              size="sm"
            />
            <span className="text-xs font-semibold text-[#faf2e4] truncate">
              {players.white.name}
            </span>
          </div>

          <div className="px-3 py-1 rounded-lg bg-[#241810] border border-[#49301e] font-mono-tabular text-lg font-bold text-[#faf2e4] shrink-0">
            {scores.white} : {scores.black}
            {targetScore > 1 && (
              <span className="text-xs font-normal text-[#a99173] ml-1.5">
                / {targetScore}
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 min-w-0 flex-1">
            <span className="text-xs font-semibold text-[#faf2e4] truncate text-right">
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
          <div className="mt-4 grid grid-cols-3 gap-3 border-y border-[#3b2718] py-3.5 text-center">
            <div>
              <div className="text-[11px] text-[#a99173]">{t('goModeLabel')}</div>
              <div className="text-sm font-semibold text-[#f3ead8] mt-0.5">
                {mode === 'short' ? t('shortLabel') : t('longLabel')}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#a99173]">
                {t('goLoserOffLabel')}
              </div>
              <div className="font-mono-tabular text-sm font-semibold text-[#f3ead8] mt-0.5">
                {lastRoundResult.loserBorneOff}/15
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#a99173]">{t('goTurnsLabel')}</div>
              <div className="font-mono-tabular text-sm font-semibold text-[#f3ead8] mt-0.5">
                {boardState.turnNumber}
              </div>
            </div>
          </div>
        )}

        {!isAbandoned && isMatchOver && isPaidMatch && (
          <div
            className="mt-4 rounded-xl border border-[#5f4124] bg-[#160f0a] p-3.5 space-y-1.5 text-xs"
            data-testid="gameover-payout-breakdown"
          >
            <div className="flex items-center gap-1.5 font-semibold text-[#e5b869] pb-1 border-b border-[#2e1e13]">
              <Coins className="w-3.5 h-3.5" />
              <span>{t('goFinanceTitle')}</span>
            </div>
            <div className="flex items-center justify-between text-[#dfd1bc]">
              <span>{t('goPlayerStake')}</span>
              <span className="font-mono-tabular font-semibold">
                {formatCoins(stake)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#dfd1bc]">
              <span>{t('goTotalPot')}</span>
              <span className="font-mono-tabular font-semibold">
                {formatCoins(pot)}
              </span>
            </div>
            {PLATFORM_FEE_ENABLED && (
              <div className="flex items-center justify-between text-[#bfa98a]">
                <span>{t('setupPlatformFee', { percent: rakePercent })}</span>
                <span className="font-mono-tabular">{formatCoins(rakeAmount)}</span>
              </div>
            )}
            <div
              className={`flex items-center justify-between pt-1.5 border-t border-[#2e1e13] font-bold text-sm ${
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

        {!isAbandoned && !isMatchOver && lastRoundResult && (
          <div
            className="mt-3.5 rounded-xl bg-[#160f0a] border border-[#3a2618] px-3.5 py-2.5 text-center text-xs text-[#cbb699]"
            data-testid="next-round-starter"
          >
            {t('goNextStarter')}{' '}
            <span className="font-semibold text-[#faf2e4]">
              {nextStarterPlayer.name}
            </span>{' '}
            <span className="text-[#d4a359]">
              ({nextStarterSide === 'white' ? t('white') : t('black')})
            </span>
          </div>
        )}

        <div className="mt-5 flex flex-col sm:flex-row gap-3">
          {isAbandoned ? (
            <button
              type="button"
              data-testid="back-to-settings-btn"
              onClick={onBackToMenu}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-bold text-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>{t('goReturnLobby')}</span>
            </button>
          ) : isMatchOver ? (
            <>
              {!isPaidMatch && (
                <button
                  type="button"
                  data-start="true"
                  data-testid="rematch-btn"
                  onClick={onRematch}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-bold text-sm transition-colors whitespace-nowrap cursor-pointer"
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
                  isPaidMatch ? 'flex-1' : ''
                } inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl ${
                  isPaidMatch
                    ? 'bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-bold'
                    : 'border border-[#4c3320] bg-[#261911] hover:bg-[#322116] text-[#e8d9c3] font-semibold'
                } text-sm transition-colors whitespace-nowrap cursor-pointer`}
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
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-bold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>{t('goNextRound')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onBackToMenu}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#4c3320] bg-[#261911] hover:bg-[#322116] text-[#e8d9c3] font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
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
