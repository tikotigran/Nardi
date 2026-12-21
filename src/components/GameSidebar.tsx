import React from 'react';
import {
  BookOpen,
  Coins,
  Flag,
  Home,
  Undo2,
  UserCog,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Player, RoomState, WalletDoc } from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import { PaidTimerDisplay, formatCoins } from '../services/walletLogic';
import { AvatarDisplay } from './AvatarDisplay';

interface GameSidebarProps {
  room: RoomState;
  wallet?: WalletDoc;
  paidTimerDisplay?: PaidTimerDisplay;
  whitePip: number;
  blackPip: number;
  secondsLeft: number | null;
  autoRoll: boolean;
  muted: boolean;
  canUndo: boolean;
  canSurrender: boolean;
  onToggleAutoRoll: () => void;
  onToggleMute: () => void;
  onUndo: () => void;
  onSurrender: () => void;
  onBackToMenu: () => void;
  onOpenProfile: () => void;
  onOpenRules: () => void;
}

function formatSeconds(sec: number | null): string | null {
  if (sec === null) return null;
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const GameSidebar: React.FC<GameSidebarProps> = ({
  room,
  wallet,
  paidTimerDisplay,
  secondsLeft,
  autoRoll,
  muted,
  canUndo,
  canSurrender,
  onToggleAutoRoll,
  onToggleMute,
  onUndo,
  onSurrender,
  onBackToMenu,
  onOpenProfile,
  onOpenRules,
}) => {
  const { t } = useI18n();
  const { boardState, players, scores, targetScore, mode, scoringMode } = room;
  const localSide: Player = room.localSide ?? 'white';
  const activePlayer: Player = boardState.currentPlayer;
  const isOnline = room.opponent === 'online';
  const stake = room.stake ?? 0;
  const pot = room.pot ?? stake * 2;
  const isPaidMatch = isOnline && stake > 0;
  const isOpeningRoll = boardState.turnPhase === 'opening_roll';
  const isBlackTurn =
    !isOpeningRoll && activePlayer === 'black' && room.status === 'playing';
  const isWhiteTurn =
    !isOpeningRoll && activePlayer === 'white' && room.status === 'playing';

  const getSideStatusText = (side: Player) => {
    const isTurn = side === 'black' ? isBlackTurn : isWhiteTurn;
    const player = players[side];
    if (room.status === 'lobby' && isOnline && side !== localSide) {
      return t('sideWaitOpp');
    }
    if (room.status === 'abandoned' || room.status === 'cancelled') {
      return isOnline && side !== localSide ? t('sideLeftGame') : t('sideMatchEnded');
    }
    if (isOpeningRoll && room.status === 'playing') {
      const sideDie =
        side === 'white'
          ? boardState.openingRoll?.whiteDie ?? null
          : boardState.openingRoll?.blackDie ?? null;
      if (boardState.openingRoll?.isTie) {
        return t('sideTieReroll');
      }
      if (sideDie !== null) {
        return t('sideRolledN', { die: sideDie });
      }
      return side === localSide || !isOnline ? t('sideOpeningRoll') : t('sideWaitRoll');
    }
    if (
      isOnline &&
      (room.status === 'playing' || room.status === 'round_over') &&
      side !== localSide &&
      Boolean(room.disconnectedAt?.[side])
    ) {
      return 'Нет связи · ожидание';
    }
    if (isTurn) {
      if (player.isBot) return t('sideThinking');
      return side === localSide ? t('sideYourTurn') : t('sideMoving');
    }
    if (player.isBot) return t('sideBot');
    return t('sideWaitingTurn');
  };

  const topSide: Player = localSide === 'black' ? 'white' : 'black';
  const bottomSide: Player = topSide === 'white' ? 'black' : 'white';

  const getSideIsTurn = (side: Player) => {
    if (isOpeningRoll && room.status === 'playing') {
      if (!isOnline) return side === localSide;
      const sideDie =
        side === 'white'
          ? boardState.openingRoll?.whiteDie ?? null
          : boardState.openingRoll?.blackDie ?? null;
      return sideDie === null;
    }
    return side === 'black' ? isBlackTurn : isWhiteTurn;
  };

  const getSideClockActive = (side: Player) =>
    paidTimerDisplay ? paidTimerDisplay.activeSide === side : getSideIsTurn(side);

  const getSideTimerText = (side: Player): string | null => {
    if (!getSideClockActive(side)) return null;
    if (paidTimerDisplay && paidTimerDisplay.turnSecondsLeft !== null) {
      if (paidTimerDisplay.inReserve) return t('sideReserve');
      return formatSeconds(paidTimerDisplay.turnSecondsLeft);
    }
    return formatSeconds(secondsLeft);
  };

  const getSideLowClock = (side: Player) =>
    getSideClockActive(side) &&
    ((paidTimerDisplay?.inReserve ?? false) ||
      (paidTimerDisplay?.turnSecondsLeft ?? secondsLeft ?? 99) <= 10);

  const getReserveSec = (side: Player) =>
    paidTimerDisplay
      ? paidTimerDisplay.reserveSecondsLeft[side]
      : Math.ceil((room.reserveBankMs?.[side] ?? 0) / 1000);

  const renderDesktopPlayerCard = (
    side: Player,
    testId: 'opponent-card' | 'player-card'
  ) => {
    const player = players[side];
    const isTurn = getSideIsTurn(side);
    const isClockActive = getSideClockActive(side);
    const timerText = getSideTimerText(side);
    const statusText = getSideStatusText(side);
    const reserveSec = getReserveSec(side);
    const isLowClock = getSideLowClock(side);

    return (
      <section
        className={`rounded-xl border p-2.5 transition-colors ${
          isTurn
            ? 'border-[var(--color-accent)] bg-[var(--color-surface-elevated)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface)]'
        }`}
        data-testid={testId}
      >
        <div className="flex items-center gap-2.5">
          <AvatarDisplay
            avatar={player.avatar}
            name={player.name}
            size="md"
            activeRing={isTurn}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  side === 'white'
                    ? 'bg-[#f4ebd9] border border-[#a88e67]'
                    : 'bg-[#1a1310] border border-[#725b4c]'
                }`}
              />
              <span className="text-sm font-bold text-[var(--color-text)] truncate">
                {player.name}
                {isOnline && localSide === side ? t('sideYouTag') : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-0.5 text-xs">
              <span
                className={`truncate ${
                  isOnline &&
                  (room.status === 'playing' || room.status === 'round_over') &&
                  side !== localSide &&
                  Boolean(room.disconnectedAt?.[side])
                    ? 'text-amber-400 font-semibold'
                    : isTurn
                    ? 'text-[var(--color-accent)] font-semibold'
                    : 'text-[var(--color-text-dim)]'
                }`}
              >
                {statusText}
              </span>
              {timerText && (
                <span
                  className={`font-mono-tabular font-semibold shrink-0 ${
                    isLowClock
                      ? 'text-[#f87171]'
                      : isClockActive
                      ? 'text-[var(--color-accent)]'
                      : 'text-[var(--color-text-dim)]'
                  }`}
                  data-testid={`turn-timer-${side}`}
                >
                  {timerText}
                </span>
              )}
            </div>
          </div>
        </div>

        {isPaidMatch && (
          <div className="mt-1.5 pt-1 border-t border-[var(--color-border-subtle)] flex items-center justify-between text-[11px]">
            <span className="text-[var(--color-text-dim)]">{t('sideReserveBank')}</span>
            <span
              className={`font-mono-tabular font-semibold ${
                isClockActive && paidTimerDisplay?.inReserve
                  ? 'text-[#f87171]'
                  : 'text-[var(--color-text-secondary)]'
              }`}
              data-testid={`reserve-timer-${side}`}
            >
              {formatSeconds(reserveSec)}
            </span>
          </div>
        )}

        {localSide === side && (
          <div className="mt-2 space-y-1.5">
            {wallet && (
              <div
                className="flex items-center justify-between px-2.5 py-1 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] text-[11px]"
                data-testid="sidebar-wallet-balance"
              >
                <span className="text-[var(--color-text-muted)] inline-flex items-center gap-1">
                  <Coins className="w-3 h-3 text-[var(--color-accent)]" />
                  <span>{t('sideBalance')}</span>
                </span>
                <span className="font-mono-tabular font-bold text-[var(--color-accent-hover)]">
                  {formatCoins(wallet.balance)}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={onOpenProfile}
              data-testid="sidebar-profile-btn"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] transition-colors cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5 text-[var(--color-accent)]" />
              <span>{t('sideProfileBtn')}</span>
            </button>
          </div>
        )}
      </section>
    );
  };

  const topTimerText = getSideTimerText(topSide);
  const bottomTimerText = getSideTimerText(bottomSide);
  const topReserveText = isPaidMatch ? formatSeconds(getReserveSec(topSide)) : null;
  const bottomReserveText = isPaidMatch ? formatSeconds(getReserveSec(bottomSide)) : null;

  return (
    <>
      {/* Desktop Left Sidebar */}
      <aside
        className="hidden lg:flex lg:flex-col lg:w-[264px] h-full min-h-0 shrink-0 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-2.5 justify-between gap-2 shadow-xl overflow-y-auto overscroll-contain touch-pan-y theme-scrollbar"
        data-testid="desktop-sidebar"
      >
        {renderDesktopPlayerCard(topSide, 'opponent-card')}

        <section className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2.5 flex flex-col gap-2">
          <div className="text-center">
            <div className="text-[11px] font-semibold tracking-wider uppercase text-[var(--color-text-muted)]">
              {mode === 'short' ? t('backgammonShort') : t('backgammonLong')}
            </div>
            <div className="text-[11px] text-[var(--color-text-dim)]">
              {targetScore === 1
                ? t('lobbyFormat1Game')
                : `${t('lobbyFormatToN', { n: targetScore })} (${
                    scoringMode === 'wins'
                      ? t('lobbyScoringWins')
                      : t('lobbyScoringPoints')
                  })`}
            </div>
            {isPaidMatch && (
              <div
                className="mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-0.5 rounded-md border border-[var(--color-accent-border)] bg-[var(--color-surface-elevated)] font-mono-tabular text-[11px] font-bold text-[var(--color-accent-hover)]"
                data-testid="sidebar-stake-pot"
              >
                <Coins className="w-3 h-3 text-[var(--color-accent)]" />
                <span>
                  {t('sideStakePot', {
                    stake: formatCoins(stake),
                    pot: formatCoins(pot),
                  })}
                </span>
              </div>
            )}
          </div>

          <div
            className="flex items-center justify-center gap-4 py-1.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border-subtle)]"
            data-testid="match-score"
          >
            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[var(--color-text-muted)]">
                {t('white')}
              </span>
              <span className="font-mono-tabular text-2xl font-bold text-[var(--color-text)] leading-tight">
                {scores.white}
              </span>
            </div>
            <span className="font-mono-tabular text-xl font-bold text-[var(--color-text-dim)]">
              :
            </span>
            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[var(--color-text-muted)]">
                {t('black')}
              </span>
              <span className="font-mono-tabular text-2xl font-bold text-[var(--color-text)] leading-tight">
                {scores.black}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={autoRoll}
              onClick={onToggleAutoRoll}
              data-testid="autoroll-toggle"
              className={`flex-1 inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                autoRoll
                  ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              <span>{t('sideAutoRoll')}</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  autoRoll ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-border-strong)]'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-[var(--color-accent-text)] transition-transform ${
                    autoRoll ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? t('sideMuteOn') : t('sideMuteOff')}
              title={muted ? t('sideMuteOn') : t('sideMuteOff')}
              className="p-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)] transition-colors cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-[var(--color-text-dim)]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[var(--color-accent)]" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              aria-label={t('rulesTitle')}
              title={t('rulesTitle')}
              className="p-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)] transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-[var(--color-accent)]" />
            </button>
          </div>

          <div className="space-y-1.5">
            {!isOpeningRoll && (
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40 text-[var(--color-text)] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <span>{t('sideUndo')}</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onSurrender}
                disabled={!canSurrender}
                data-testid="surrender-btn"
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#562925] bg-[#2a1513] hover:bg-[#3a1c19] disabled:opacity-40 text-[#f3cbc6] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Flag className="w-3.5 h-3.5 text-[#f87171]" />
                <span>{t('sideSurrender')}</span>
              </button>

              <button
                type="button"
                onClick={onBackToMenu}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)] font-semibold text-xs transition-colors cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
                <span>{t('lobby')}</span>
              </button>
            </div>
          </div>
        </section>

        {renderDesktopPlayerCard(bottomSide, 'player-card')}
      </aside>

      {/* Mobile / Telegram Mini App Compact Top Strip */}
      <div
        className="lg:hidden flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[var(--color-surface)]/95 border border-[var(--color-border)] shadow-md shrink-0"
        data-testid="mobile-top-hud"
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <AvatarDisplay
            avatar={players[topSide].avatar}
            name={players[topSide].name}
            size="sm"
            activeRing={getSideIsTurn(topSide)}
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-[var(--color-text)] truncate leading-tight">
              {players[topSide].name}
              {isOnline && localSide === topSide ? t('sideYouTag') : ''}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] leading-tight min-w-0">
              <span
                className={`truncate ${
                  isOnline &&
                  (room.status === 'playing' || room.status === 'round_over') &&
                  topSide !== localSide &&
                  Boolean(room.disconnectedAt?.[topSide])
                    ? 'text-amber-400 font-semibold'
                    : getSideIsTurn(topSide)
                    ? 'text-[var(--color-accent)] font-semibold'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                {getSideStatusText(topSide)}
              </span>
              {topTimerText && (
                <span
                  className={`font-mono-tabular font-semibold shrink-0 px-1 rounded bg-[var(--color-surface-elevated)] ${
                    getSideLowClock(topSide)
                      ? 'text-[#f87171]'
                      : 'text-[var(--color-accent)]'
                  }`}
                  data-testid={`turn-timer-${topSide}`}
                >
                  {topTimerText}
                </span>
              )}
              {topReserveText && (
                <span
                  className="font-mono-tabular text-[10px] text-[var(--color-text-secondary)] shrink-0"
                  data-testid={`reserve-timer-${topSide}`}
                >
                  {t('sideReserveShort', { time: topReserveText })}
                </span>
              )}
            </div>
          </div>
        </div>

        <div
          className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--color-surface-elevated)] border border-[var(--color-border)] font-mono-tabular text-xs font-bold text-[var(--color-text)] shrink-0"
          data-testid="mobile-match-score"
        >
          <span>{scores.white}</span>
          <span className="text-[var(--color-text-dim)]">:</span>
          <span>{scores.black}</span>
          {targetScore > 1 && (
            <span className="text-[10px] font-normal text-[var(--color-text-muted)]">
              / {targetScore}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? t('sideMuteOn') : t('sideMuteOff')}
            className="p-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)]"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-[var(--color-text-dim)]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenRules}
            aria-label={t('lobbyRules')}
            className="p-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)]"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          </button>
          <button
            type="button"
            onClick={onBackToMenu}
            aria-label={t('goReturnLobby')}
            className="p-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)]"
          >
            <Home className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
          </button>
        </div>
      </div>

      {/* Mobile / Telegram Mini App Compact Bottom Local Player Strip */}
      <div
        className="lg:hidden order-last flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[var(--color-surface)]/95 border border-[var(--color-border)] shadow-md shrink-0"
        data-testid="mobile-bottom-hud"
      >
        <button
          type="button"
          onClick={onOpenProfile}
          className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
        >
          <AvatarDisplay
            avatar={players[bottomSide].avatar}
            name={players[bottomSide].name}
            size="sm"
            activeRing={getSideIsTurn(bottomSide)}
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-[var(--color-text)] truncate leading-tight">
              {players[bottomSide].name}
              {isOnline && localSide === bottomSide ? t('sideYouTag') : ''}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] leading-tight min-w-0">
              <span
                className={`truncate ${
                  getSideIsTurn(bottomSide)
                    ? 'text-[var(--color-accent)] font-semibold'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                {getSideStatusText(bottomSide)}
              </span>
              {bottomTimerText && (
                <span
                  className={`font-mono-tabular font-semibold shrink-0 px-1 rounded bg-[var(--color-surface-elevated)] ${
                    getSideLowClock(bottomSide)
                      ? 'text-[#f87171]'
                      : 'text-[var(--color-accent)]'
                  }`}
                  data-testid={`turn-timer-${bottomSide}`}
                >
                  {bottomTimerText}
                </span>
              )}
              {bottomReserveText && (
                <span
                  className="font-mono-tabular text-[10px] text-[var(--color-text-secondary)] shrink-0"
                  data-testid={`reserve-timer-${bottomSide}`}
                >
                  {t('sideReserveShort', { time: bottomReserveText })}
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={autoRoll}
            onClick={onToggleAutoRoll}
            className={`px-2 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${
              autoRoll
                ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-muted)]'
            }`}
          >
            {autoRoll ? t('sideAutoMobileOn') : t('sideAutoMobileOff')}
          </button>
          <button
            type="button"
            onClick={onSurrender}
            disabled={!canSurrender}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#562925] bg-[#2a1513] disabled:opacity-40 text-[#f3cbc6] text-[11px] font-semibold"
          >
            <Flag className="w-3 h-3 text-[#f87171]" />
            <span>{t('sideSurrender')}</span>
          </button>
        </div>
      </div>
    </>
  );
};
