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
            ? 'border-[var(--app-accent,#d4a359)] bg-[var(--app-panel-surface,#2a1b12)]'
            : 'border-[var(--app-panel-border,#3a2618)] bg-[var(--app-panel-bg,#20150e)]'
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
              <span className="text-sm font-bold text-[#faf2e4] truncate">
                {player.name}
                {isOnline && localSide === side ? t('sideYouTag') : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-0.5 text-xs">
              <span
                className={`truncate ${
                  isTurn
                    ? 'text-[var(--app-accent,#e5b869)] font-semibold'
                    : 'text-[#a89073]'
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
                      ? 'text-[var(--app-accent,#e5b869)]'
                      : 'text-[#846e54]'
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
          <div className="mt-1.5 pt-1 border-t border-[var(--app-panel-border,#372417)] flex items-center justify-between text-[11px]">
            <span className="text-[#a89073]">{t('sideReserveBank')}</span>
            <span
              className={`font-mono-tabular font-semibold ${
                isClockActive && paidTimerDisplay?.inReserve
                  ? 'text-[#f87171]'
                  : 'text-[#dfd1bc]'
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
                className="flex items-center justify-between px-2.5 py-1 rounded-lg border border-[var(--app-panel-border,#3d291a)] bg-[var(--app-panel-surface,#160f0a)] text-[11px]"
                data-testid="sidebar-wallet-balance"
              >
                <span className="text-[#bfa98a] inline-flex items-center gap-1">
                  <Coins className="w-3 h-3 text-[var(--app-accent,#e5b869)]" />
                  <span>{t('sideBalance')}</span>
                </span>
                <span className="font-mono-tabular font-bold text-[#f3d48c]">
                  {formatCoins(wallet.balance)}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={onOpenProfile}
              data-testid="sidebar-profile-btn"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--app-panel-border,#4d3421)] bg-[var(--app-panel-surface,#241810)] hover:bg-[var(--app-panel-surface-hover,#322116)] text-xs font-semibold text-[#ecdcc4] transition-colors cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5 text-[var(--app-accent,#e5b869)]" />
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
        className="hidden lg:flex lg:flex-col lg:w-[264px] h-full min-h-0 shrink-0 rounded-2xl border border-[var(--app-panel-border,#4a311e)] bg-[var(--app-panel-bg,#1a110b)]/95 p-2.5 justify-between gap-2 shadow-xl overflow-y-auto overscroll-contain touch-pan-y"
        data-testid="desktop-sidebar"
      >
        {renderDesktopPlayerCard(topSide, 'opponent-card')}

        <section className="rounded-xl border border-[var(--app-panel-border,#422c1b)] bg-[var(--app-panel-surface,#150e09)] p-2.5 flex flex-col gap-2">
          <div className="text-center">
            <div className="text-[11px] font-semibold tracking-wider uppercase text-[#b59b79]">
              {mode === 'short' ? t('backgammonShort') : t('backgammonLong')}
            </div>
            <div className="text-[11px] text-[#91785b]">
              {targetScore === 1
                ? t('lobbyFormat1Game')
                : `${t('lobbyFormatToN', { n: targetScore })} (${
                    scoringMode === 'wins'
                      ? t('lobbyScoringWins')
                      : t('lobbyScoringPoints')
                  })`}
            </div>
            {isOnline && room.roomCode && (
              <div
                className="mt-0.5 font-mono-tabular text-[11px] font-semibold tracking-wider text-[var(--app-accent,#d4a359)]"
                data-testid="sidebar-room-code"
              >
                {t('lobbyTableCode', { code: room.roomCode })}
              </div>
            )}
            {isPaidMatch && (
              <div
                className="mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-0.5 rounded-md border border-[var(--app-panel-border,#5f4124)] bg-[var(--app-panel-bg,#241810)] font-mono-tabular text-[11px] font-bold text-[#f3d48c]"
                data-testid="sidebar-stake-pot"
              >
                <Coins className="w-3 h-3 text-[var(--app-accent,#e5b869)]" />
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
            className="flex items-center justify-center gap-4 py-1.5 rounded-lg bg-[var(--app-panel-bg,#20150e)] border border-[var(--app-panel-border,#362417)]"
            data-testid="match-score"
          >
            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[#b59b79]">
                {t('white')}
              </span>
              <span className="font-mono-tabular text-2xl font-bold text-[#faf2e4] leading-tight">
                {scores.white}
              </span>
            </div>
            <span className="font-mono-tabular text-xl font-bold text-[#8d7253]">
              :
            </span>
            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[#b59b79]">
                {t('black')}
              </span>
              <span className="font-mono-tabular text-2xl font-bold text-[#faf2e4] leading-tight">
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
                  ? 'border-[var(--app-accent,#d4a359)] bg-[var(--app-panel-bg,#312014)] text-[#faf2e4]'
                  : 'border-[var(--app-panel-border,#3d281a)] bg-[var(--app-panel-bg,#21160f)] text-[#bca587] hover:text-[#ebdec9]'
              }`}
            >
              <span>{t('sideAutoRoll')}</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  autoRoll ? 'bg-[var(--app-accent,#d4a359)]' : 'bg-[#4b3525]'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-[var(--app-accent-text,#1a1008)] transition-transform ${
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
              className="p-1.5 rounded-lg border border-[var(--app-panel-border,#3d281a)] bg-[var(--app-panel-bg,#21160f)] hover:bg-[var(--app-panel-surface-hover,#2d1e14)] text-[#dfd1bc] transition-colors cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-[#9f8669]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[var(--app-accent,#d4a359)]" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              aria-label={t('rulesTitle')}
              title={t('rulesTitle')}
              className="p-1.5 rounded-lg border border-[var(--app-panel-border,#3d281a)] bg-[var(--app-panel-bg,#21160f)] hover:bg-[var(--app-panel-surface-hover,#2d1e14)] text-[#dfd1bc] transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-[var(--app-accent,#d4a359)]" />
            </button>
          </div>

          <div className="space-y-1.5">
            {!isOpeningRoll && (
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--app-panel-border,#4a311f)] bg-[var(--app-panel-bg,#261911)] hover:bg-[var(--app-panel-surface-hover,#332217)] disabled:opacity-40 text-[#ebdec9] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5 text-[var(--app-accent,#e5b869)]" />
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
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--app-panel-border,#3d281a)] bg-[var(--app-panel-bg,#21160f)] hover:bg-[var(--app-panel-surface-hover,#2d1e14)] text-[#dfd1bc] font-semibold text-xs transition-colors cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 text-[#cbb699]" />
                <span>{t('lobby')}</span>
              </button>
            </div>
          </div>
        </section>

        {renderDesktopPlayerCard(bottomSide, 'player-card')}
      </aside>

      {/* Mobile / Telegram Mini App Compact Top Strip */}
      <div
        className="lg:hidden flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[var(--app-panel-bg,#1b120c)]/95 border border-[var(--app-panel-border,#49301d)] shadow-md shrink-0"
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
            <div className="text-xs font-bold text-[#faf2e4] truncate leading-tight">
              {players[topSide].name}
              {isOnline && localSide === topSide ? t('sideYouTag') : ''}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] leading-tight min-w-0">
              <span
                className={`truncate ${
                  getSideIsTurn(topSide)
                    ? 'text-[var(--app-accent,#e5b869)] font-semibold'
                    : 'text-[#bfa98a]'
                }`}
              >
                {getSideStatusText(topSide)}
              </span>
              {topTimerText && (
                <span
                  className={`font-mono-tabular font-semibold shrink-0 px-1 rounded bg-[var(--app-panel-surface,#241810)] ${
                    getSideLowClock(topSide)
                      ? 'text-[#f87171]'
                      : 'text-[var(--app-accent,#e5b869)]'
                  }`}
                  data-testid={`turn-timer-${topSide}`}
                >
                  {topTimerText}
                </span>
              )}
              {topReserveText && (
                <span
                  className="font-mono-tabular text-[10px] text-[#cbb699] shrink-0"
                  data-testid={`reserve-timer-${topSide}`}
                >
                  {t('sideReserveShort', { time: topReserveText })}
                </span>
              )}
            </div>
          </div>
        </div>

        <div
          className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--app-panel-surface,#241810)] border border-[var(--app-panel-border,#452e1d)] font-mono-tabular text-xs font-bold text-[#faf2e4] shrink-0"
          data-testid="mobile-match-score"
        >
          <span>{scores.white}</span>
          <span className="text-[#8e7456]">:</span>
          <span>{scores.black}</span>
          {targetScore > 1 && (
            <span className="text-[10px] font-normal text-[#b59b79]">
              / {targetScore}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? t('sideMuteOn') : t('sideMuteOff')}
            className="p-1.5 rounded-md border border-[var(--app-panel-border,#3e2919)] bg-[var(--app-panel-surface,#241810)] text-[#dfd1bc]"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-[#9f8669]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[var(--app-accent,#d4a359)]" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenRules}
            aria-label={t('lobbyRules')}
            className="p-1.5 rounded-md border border-[var(--app-panel-border,#3e2919)] bg-[var(--app-panel-surface,#241810)] text-[#dfd1bc]"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--app-accent,#d4a359)]" />
          </button>
          <button
            type="button"
            onClick={onBackToMenu}
            aria-label={t('goReturnLobby')}
            className="p-1.5 rounded-md border border-[var(--app-panel-border,#3e2919)] bg-[var(--app-panel-surface,#241810)] text-[#dfd1bc]"
          >
            <Home className="w-3.5 h-3.5 text-[#cbb699]" />
          </button>
        </div>
      </div>

      {/* Mobile / Telegram Mini App Compact Bottom Local Player Strip */}
      <div
        className="lg:hidden order-last flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[var(--app-panel-bg,#1b120c)]/95 border border-[var(--app-panel-border,#49301d)] shadow-md shrink-0"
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
            <div className="text-xs font-bold text-[#faf2e4] truncate leading-tight">
              {players[bottomSide].name}
              {isOnline && localSide === bottomSide ? t('sideYouTag') : ''}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] leading-tight min-w-0">
              <span
                className={`truncate ${
                  getSideIsTurn(bottomSide)
                    ? 'text-[var(--app-accent,#e5b869)] font-semibold'
                    : 'text-[#bfa98a]'
                }`}
              >
                {getSideStatusText(bottomSide)}
              </span>
              {bottomTimerText && (
                <span
                  className={`font-mono-tabular font-semibold shrink-0 px-1 rounded bg-[var(--app-panel-surface,#241810)] ${
                    getSideLowClock(bottomSide)
                      ? 'text-[#f87171]'
                      : 'text-[var(--app-accent,#e5b869)]'
                  }`}
                  data-testid={`turn-timer-${bottomSide}`}
                >
                  {bottomTimerText}
                </span>
              )}
              {bottomReserveText && (
                <span
                  className="font-mono-tabular text-[10px] text-[#cbb699] shrink-0"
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
                ? 'border-[var(--app-accent,#d4a359)] bg-[var(--app-panel-surface,#312014)] text-[#faf2e4]'
                : 'border-[var(--app-panel-border,#3d281a)] bg-[var(--app-panel-surface,#21160f)] text-[#bca587]'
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
