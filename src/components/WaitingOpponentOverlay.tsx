import React from 'react';
import { Coins, Loader2, LogOut, UserRoundSearch } from 'lucide-react';
import { Player, RoomState } from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import { formatCoins } from '../services/walletLogic';
import { AvatarDisplay } from './AvatarDisplay';

interface WaitingOpponentOverlayProps {
  room: RoomState;
  onCancelWaiting: () => void;
}

export const WaitingOpponentOverlay: React.FC<WaitingOpponentOverlayProps> = ({
  room,
  onCancelWaiting,
}) => {
  const { t } = useI18n();
  const localSide: Player = room.localSide ?? 'white';
  const oppSide: Player = localSide === 'white' ? 'black' : 'white';
  const me = room.players[localSide];

  const formatLabel =
    room.targetScore === 1
      ? t('lobbyFormat1Game')
      : `${t('lobbyFormatToN', { n: room.targetScore })} (${
          room.scoringMode === 'wins' ? t('lobbyScoringWins') : t('lobbyScoringPoints')
        })`;

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px] rounded-2xl"
      data-testid="waiting-opponent-screen"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)]/98 p-5 sm:p-6 shadow-2xl text-center space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-[var(--color-accent)]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{t('waitOpenInLobby')}</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[var(--color-text)]">
            {t('waitTitle')}
          </h2>
          <p className="text-xs sm:text-sm text-[var(--color-text-muted)]">
            {room.mode === 'short' ? t('backgammonShort') : t('backgammonLong')} ·{' '}
            {formatLabel}
          </p>
          {(room.stake ?? 0) > 0 && (
            <div
              className="mt-2 inline-flex flex-col items-center gap-1 rounded-xl border border-[var(--color-accent-border)] bg-[var(--color-surface-elevated)] px-3.5 py-2 text-xs"
              data-testid="waiting-stake-info"
            >
              <div className="inline-flex items-center gap-1.5 font-bold text-[var(--color-accent)]">
                <Coins className="w-3.5 h-3.5" />
                <span>
                  {t('waitStakeAfterJoin', {
                    stake: formatCoins(room.stake!),
                    pot: formatCoins(room.stake! * 2),
                  })}
                </span>
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                {t('waitTimerRefundHint')}
              </div>
            </div>
          )}
        </div>

        {/* Two Seats Visual */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4">
          <div className="flex flex-col items-center gap-2 min-w-0">
            <AvatarDisplay
              avatar={me.avatar}
              name={me.name}
              size="lg"
              activeRing
            />
            <div className="min-w-0 w-full">
              <div className="text-sm font-bold text-[var(--color-text)] truncate">
                {me.name}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                {localSide === 'white' ? t('white') : t('black')} · {me.rating}
              </div>
            </div>
          </div>

          <div className="text-xs font-bold text-[var(--color-text-dim)] px-1">VS</div>

          <div className="flex flex-col items-center gap-2 min-w-0">
            <div className="relative w-14 h-14 rounded-full border-2 border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] flex items-center justify-center">
              <UserRoundSearch className="w-6 h-6 text-[var(--color-accent)] animate-pulse" />
            </div>
            <div className="min-w-0 w-full">
              <div className="text-sm font-semibold text-[var(--color-accent)] truncate">
                {t('waitTitle')}
              </div>
              <div className="text-[11px] text-[var(--color-text-dim)]">
                {oppSide === 'white' ? t('white') : t('black')}
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancelWaiting}
          data-testid="cancel-waiting-table-btn"
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] text-sm font-semibold text-[#fca5a5] transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{t('waitCancelExit')}</span>
        </button>
      </div>
    </div>
  );
};
