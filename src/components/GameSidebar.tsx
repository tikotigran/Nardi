import React from 'react';
import {
  Banknote,
  Dices,
  Flag,
  LogOut,
  Undo2,
  UserRound,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Player, RoomState } from '../game/types';
import { formatCreditsAmount } from '../game/skinShop';
import { useI18n } from '../i18n/I18nContext';
import { PaidTimerDisplay } from '../services/walletLogic';
import { AvatarDisplay } from './AvatarDisplay';

interface GameSidebarProps {
  room: RoomState;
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
  onOpenProfile: () => void;
  onOpenOpponentProfile: () => void;
  onCancelWaiting?: () => void;
  waitingBusy?: boolean;
}

function formatSeconds(sec: number | null): string | null {
  if (sec === null) return null;
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function formatRingSeconds(sec: number | null): string | null {
  if (sec === null) return null;
  const clamped = Math.max(0, Math.floor(sec));
  if (clamped < 100) return `${clamped}s`;
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function splitPlayerDisplayName(name: string): { main: string; sub: string | null } {
  const trimmed = name.trim();
  const m = trimmed.match(/^(.+?)\s*(\([^)]+\))$/);
  if (!m) return { main: trimmed, sub: null };
  return { main: m[1].trim(), sub: m[2].trim() };
}

export const GameSidebar: React.FC<GameSidebarProps> = ({
  room,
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
  onOpenProfile,
  onOpenOpponentProfile,
  onCancelWaiting,
  waitingBusy = false,
}) => {
  const { t } = useI18n();
  const { boardState, players, scores, targetScore, mode, scoringMode } = room;
  const localSide: Player = room.localSide ?? 'white';
  const activePlayer: Player = boardState.currentPlayer;
  const isOnline = room.opponent === 'online';
  const isWaitingForOpponent = isOnline && room.status === 'lobby';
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
    if (isWaitingForOpponent) return null;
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

    if (isWaitingForOpponent && side !== localSide) {
      return (
        <section
          className="waiting-opponent-slot rounded-2xl p-2.5"
          data-testid="waiting-opponent-slot"
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            <div className="relative shrink-0 w-9 h-9 rounded-xl border border-dashed border-[var(--color-accent)]/45 bg-emerald-950/40 flex items-center justify-center">
              <span
                className="absolute inset-0 rounded-xl border border-[var(--color-accent)]/35 animate-waiting-ring pointer-events-none"
                aria-hidden="true"
              />
              <UserRound
                className="w-4 h-4 text-[var(--color-accent)]/85"
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1 text-[13px] font-semibold text-[var(--color-accent-bright)] leading-snug">
                <span className="truncate">{t('waitSlotTitle')}</span>
                <span className="inline-flex items-center gap-[2px] shrink-0" aria-hidden="true">
                  <span className="w-1 h-1 rounded-full bg-[var(--color-accent-bright)] animate-waiting-dot" />
                  <span
                    className="w-1 h-1 rounded-full bg-[var(--color-accent-bright)] animate-waiting-dot"
                    style={{ animationDelay: '0.18s' }}
                  />
                  <span
                    className="w-1 h-1 rounded-full bg-[var(--color-accent-bright)] animate-waiting-dot"
                    style={{ animationDelay: '0.36s' }}
                  />
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium tracking-[0.01em] text-emerald-300/90">
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)] animate-pulse shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">{t('waitTableOpen')}</span>
              </div>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section
        key={isOnline && side !== localSide ? `opp-${player.id}` : `side-${side}`}
        className={`rounded-2xl border p-2.5 transition-colors ${
          isOnline && side !== localSide ? 'animate-opponent-reveal ' : ''
        }${
          isTurn
            ? 'border-[var(--color-accent-border)] bg-emerald-950/45 shadow-[0_0_20px_rgba(31,111,84,0.22)]'
            : 'border-white/[0.06] bg-white/[0.02]'
        }`}
        data-testid={testId}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={localSide === side ? onOpenProfile : onOpenOpponentProfile}
            aria-label={
              localSide === side
                ? `Открыть свой профиль: ${player.name}`
                : `Открыть профиль соперника: ${player.name}`
            }
            title={localSide === side ? 'Мой профиль' : 'Профиль соперника'}
            data-testid={
              localSide === side ? 'sidebar-player-avatar-btn' : 'sidebar-opponent-avatar-btn'
            }
            className="shrink-0 rounded-xl transition-transform hover:scale-[1.04] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] cursor-pointer"
          >
            <AvatarDisplay
              avatar={player.avatar}
              name={player.name}
              size="md"
              activeRing={isTurn}
            />
          </button>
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

        {isPaidMatch && !isWaitingForOpponent && (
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
      </section>
    );
  };

  const mobileLeftSide: Player = localSide;
  const mobileRightSide: Player = localSide === 'white' ? 'black' : 'white';
  const baseTurnSec = Math.max(5, Math.round(room.turnDurationSec || 45));
  const centerReserveSec = Math.max(
    0,
    Math.round(
      ((room.reserveBankMs?.[mobileLeftSide] ??
        room.reserveBankMs?.[mobileRightSide] ??
        0) as number) / 1000
    )
  );
  const showTurnPlusReserve = isPaidMatch || centerReserveSec > 0;
  const centerTimerSummary = showTurnPlusReserve
    ? `${t('sideSecondsShort', { s: baseTurnSec })} + ${t('sideSecondsShort', { s: centerReserveSec })}`
    : t('sideSecondsShort', { s: baseTurnSec });

  const renderMobilePlayerCard = (side: Player) => {
    const player = players[side];
    const isLocal = side === localSide;
    const isTurn = getSideIsTurn(side);
    const isClockActive = getSideClockActive(side);
    const isLowClock = getSideLowClock(side);
    const isDisconnected =
      isOnline &&
      (room.status === 'playing' || room.status === 'round_over') &&
      !isLocal &&
      Boolean(room.disconnectedAt?.[side]);

    if (isWaitingForOpponent && !isLocal) {
      return (
        <div
          className="waiting-opponent-slot rounded-xl border border-dashed border-[var(--color-accent)]/45 bg-[#101c19]/80 px-2 py-2 flex flex-col items-center justify-center gap-1.5 min-h-[118px]"
          data-testid="mobile-waiting-opponent-slot"
          aria-live="polite"
        >
          <div className="relative w-[56px] h-[56px] rounded-full border border-dashed border-[var(--color-accent)]/55 bg-emerald-950/35 flex items-center justify-center">
            <span
              className="absolute inset-0 rounded-full border border-[var(--color-accent)]/30 animate-waiting-ring pointer-events-none"
              aria-hidden="true"
            />
            <UserRound
              className="w-6 h-6 text-[var(--color-accent)]/85 animate-pulse"
              aria-hidden="true"
            />
          </div>
          <div className="text-[11.5px] font-semibold text-[var(--color-accent-bright)] text-center leading-tight">
            {t('waitSlotTitle')}
          </div>
          <div className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300/85">
            <span
              className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">{t('waitTableOpen')}</span>
          </div>
        </div>
      );
    }

    const activeSeconds =
      paidTimerDisplay && paidTimerDisplay.turnSecondsLeft !== null
        ? paidTimerDisplay.inReserve
          ? paidTimerDisplay.reserveSecondsLeft[side]
          : paidTimerDisplay.turnSecondsLeft
        : secondsLeft;
    const rawRingSec = isClockActive
      ? activeSeconds ?? baseTurnSec
      : baseTurnSec;
    const ringText = isWaitingForOpponent
      ? formatRingSeconds(baseTurnSec)
      : formatRingSeconds(rawRingSec);
    const totalForArc =
      isClockActive && paidTimerDisplay?.inReserve
        ? Math.max(1, centerReserveSec || 90)
        : Math.max(1, baseTurnSec);
    const arcFraction = isClockActive
      ? Math.max(0, Math.min(1, rawRingSec / totalForArc))
      : 1;
    const ringRadius = 27.5;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringDashOffset = ringCircumference * (1 - arcFraction);
    const ringStrokeColor = !isClockActive
      ? 'rgba(255, 255, 255, 0.16)'
      : isLowClock
      ? '#f87171'
      : '#e7c374';
    const trackStrokeColor = isClockActive
      ? 'rgba(231, 195, 116, 0.2)'
      : 'rgba(255, 255, 255, 0.08)';
    const { main: nameMain, sub: nameSub } = splitPlayerDisplayName(player.name);

    return (
      <button
        key={isOnline && !isLocal ? `m-opp-${player.id}` : `m-side-${side}`}
        type="button"
        onClick={isLocal ? onOpenProfile : onOpenOpponentProfile}
        aria-label={
          isLocal
            ? `Открыть свой профиль: ${player.name}`
            : `Открыть профиль соперника: ${player.name}`
        }
        className={`w-full rounded-xl border px-1.5 py-1.5 flex flex-col items-center justify-between gap-1 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] cursor-pointer ${
          isOnline && !isLocal ? 'animate-opponent-reveal ' : ''
        }${
          isTurn
            ? 'border-[#dfc078]/85 bg-[#15241f]/92 shadow-[0_0_16px_rgba(223,192,120,0.28),inset_0_1px_0_rgba(255,235,180,0.18)]'
            : 'border-white/[0.11] bg-[#101c19]/82'
        }`}
      >
        {/* Circular Avatar with SVG Timer Ring & Inner Time Badge */}
        <div className="relative w-[60px] h-[60px] flex items-center justify-center shrink-0">
          <svg
            viewBox="0 0 60 60"
            className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
            aria-hidden="true"
          >
            <circle
              cx="30"
              cy="30"
              r={ringRadius}
              fill="none"
              stroke={trackStrokeColor}
              strokeWidth="2.4"
            />
            <circle
              cx="30"
              cy="30"
              r={ringRadius}
              fill="none"
              stroke={ringStrokeColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringDashOffset}
              style={
                isClockActive && !isLowClock
                  ? { filter: 'drop-shadow(0 0 3px rgba(231,195,116,0.65))' }
                  : isClockActive && isLowClock
                  ? { filter: 'drop-shadow(0 0 3px rgba(248,113,113,0.65))' }
                  : undefined
              }
            />
          </svg>
          <div className="relative w-[49px] h-[49px] rounded-full overflow-hidden border border-white/[0.12] bg-[#0a1310]">
            <AvatarDisplay
              avatar={player.avatar}
              name={player.name}
              size="lg"
              className="!w-full !h-full !rounded-full !border-0"
            />
            <div
              className="absolute inset-0 flex items-center justify-center pointer-events-none"
              style={{
                background: isClockActive
                  ? 'radial-gradient(circle, rgba(8,14,12,0.52) 0%, rgba(8,14,12,0.22) 100%)'
                  : 'radial-gradient(circle, rgba(8,14,12,0.62) 0%, rgba(8,14,12,0.4) 100%)',
              }}
            >
              {ringText && (
                <span
                  data-testid={`turn-timer-${side}`}
                  className={`font-mono-tabular text-[15px] font-bold leading-none tracking-tight ${
                    isLowClock
                      ? 'text-[#fca5a5] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]'
                      : isClockActive
                      ? 'text-[#f8e7be] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]'
                      : 'text-white/55 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]'
                  }`}
                >
                  {ringText}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Name (1-2 clean compact lines, no stars/ratings) */}
        <div className="w-full px-0.5 min-h-[28px] flex flex-col items-center justify-center">
          <div
            className={`text-[12.5px] font-semibold leading-[1.15] truncate max-w-full ${
              isDisconnected ? 'text-amber-300' : 'text-[#f4f1ea]'
            }`}
          >
            {nameMain}
          </div>
          {nameSub ? (
            <div className="text-[11px] font-normal leading-[1.1] text-white/65 truncate max-w-full">
              {nameSub}
            </div>
          ) : isDisconnected ? (
            <div className="text-[10px] font-medium leading-[1.1] text-amber-400 truncate max-w-full">
              Нет связи
            </div>
          ) : null}
        </div>

        {/* Small Glossy Side Checker Marker */}
        <span
          aria-hidden="true"
          className="w-[21px] h-[21px] rounded-full shrink-0 block"
          style={
            side === 'white'
              ? {
                  background:
                    'radial-gradient(circle at 34% 30%, #ffffff 0%, #ede4d1 46%, #c7b99e 82%, #8e8068 100%)',
                  boxShadow:
                    'inset 0 1px 1.5px rgba(255,255,255,0.9), inset 0 -2px 3px rgba(90,74,50,0.38), 0 2px 5px rgba(0,0,0,0.45)',
                  border: '1px solid rgba(255,250,235,0.65)',
                }
              : {
                  background:
                    'radial-gradient(circle at 34% 30%, #4b4e52 0%, #27292c 48%, #141517 85%, #090a0b 100%)',
                  boxShadow:
                    'inset 0 1px 1.5px rgba(255,255,255,0.22), inset 0 -2px 3px rgba(0,0,0,0.75), 0 2px 5px rgba(0,0,0,0.55)',
                  border: '1px solid rgba(160,165,170,0.35)',
                }
          }
        />
      </button>
    );
  };

  return (
    <>
      {/* Desktop Left Sidebar */}
      <aside
        className="hidden lg:flex lg:flex-col lg:w-[264px] h-full min-h-0 shrink-0 rounded-2xl emerald-panel p-2.5 justify-between gap-2 overflow-y-auto overscroll-contain touch-pan-y theme-scrollbar"
        data-testid="desktop-sidebar"
      >
        {renderDesktopPlayerCard(topSide, 'opponent-card')}

        <section className="py-2.5 px-1.5 border-y border-white/[0.06] flex flex-col gap-2.5">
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
                className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full border border-emerald-400/30 bg-emerald-950/35 font-mono-tabular text-xs font-bold text-emerald-200"
                data-testid="sidebar-stake-pot"
                title={`На кону: ${formatCreditsAmount(pot)}`}
                aria-label={`На кону: ${formatCreditsAmount(pot)}`}
              >
                <Banknote className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{formatCreditsAmount(pot)}</span>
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
          </div>

          <div className="space-y-1.5">
            {isWaitingForOpponent ? (
              <>
                <button
                  type="button"
                  onClick={onCancelWaiting}
                  disabled={waitingBusy || !onCancelWaiting}
                  data-testid="cancel-waiting-table-btn"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[#6b342e]/85 bg-[#2a1513]/85 hover:bg-[#3a1c19] disabled:opacity-50 text-[#fca5a5] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <LogOut className="w-3.5 h-3.5 text-[#f87171] shrink-0" />
                  <span>{t('waitCloseTable')}</span>
                </button>
                {stake > 0 && (
                  <p className="text-center text-[10.5px] leading-snug text-[var(--color-text-muted)]">
                    {t('waitRefundShort')}
                  </p>
                )}
              </>
            ) : (
              <>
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

                <button
                  type="button"
                  onClick={onSurrender}
                  disabled={!canSurrender}
                  data-testid="surrender-btn"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#562925] bg-[#2a1513] hover:bg-[#3a1c19] disabled:opacity-40 text-[#f3cbc6] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Flag className="w-3.5 h-3.5 text-[#f87171]" />
                  <span>{t('sideSurrender')}</span>
                </button>
              </>
            )}
          </div>
        </section>

        {renderDesktopPlayerCard(bottomSide, 'player-card')}
      </aside>

      {/* Mobile / Telegram Mini App Redesigned Top Panel + Quick Action Bar */}
      <div
        className="lg:hidden flex flex-col gap-1.5 shrink-0"
        data-testid="mobile-top-hud"
      >
        {/* Row 1: Side-by-side Player Cards + Center Score / Stake / Pot */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2 px-0.5">
          {renderMobilePlayerCard(mobileLeftSide)}

          <div className="flex flex-col items-center justify-center gap-1.5 min-w-[88px] max-w-[108px]">
            <div className="w-full rounded-xl border border-white/[0.11] bg-[#0e1a17]/88 px-2.5 py-2 flex flex-col items-center justify-center text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <div
                className="flex items-baseline justify-center gap-1 font-mono-tabular text-[22px] font-bold leading-none tracking-[0.04em] text-white"
                data-testid="mobile-match-score"
              >
                <span>{scores.white}</span>
                <span className="text-white/55 text-[18px]">:</span>
                <span>{scores.black}</span>
                {targetScore > 1 && (
                  <span className="text-[10px] font-normal text-white/45 ml-0.5">
                    /{targetScore}
                  </span>
                )}
              </div>

              <div className="mt-1.5 text-[10.5px] font-medium text-white/75 leading-tight whitespace-nowrap">
                {stake > 0
                  ? t('sideStakeLabel', { stake: formatCreditsAmount(stake) })
                  : mode === 'short'
                  ? t('lobbyFilterShort')
                  : t('lobbyFilterLong')}
              </div>

              <div className="mt-0.5 font-mono-tabular text-[10px] text-white/55 leading-tight whitespace-nowrap">
                {centerTimerSummary}
              </div>
            </div>

            {stake > 0 && (
              <div
                className="inline-flex items-center justify-center gap-1.5 font-mono-tabular text-[13px] font-bold text-[#dceba1] leading-none"
                data-testid="mobile-stake-pot"
                title={formatCreditsAmount(pot)}
                aria-label={formatCreditsAmount(pot)}
              >
                <span>{formatCreditsAmount(pot)}</span>
                <Banknote
                  className="w-4 h-4 text-[#6ec25a] shrink-0"
                  aria-hidden="true"
                />
              </div>
            )}
          </div>

          {renderMobilePlayerCard(mobileRightSide)}
        </div>

        {/* Row 2: Quick Action Bar (Mute + Auto-roll left, Undo + Surrender right; no Settings icon) */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? t('sideMuteOn') : t('sideMuteOff')}
              title={muted ? t('sideMuteOn') : t('sideMuteOff')}
              className="w-9 h-9 rounded-lg border border-white/[0.12] bg-[#14231f]/88 hover:bg-[#1b2e29] flex items-center justify-center transition-colors cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-[17px] h-[17px] text-white/60" />
              ) : (
                <Volume2 className="w-[17px] h-[17px] text-[#e7c374]" />
              )}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={autoRoll}
              onClick={onToggleAutoRoll}
              aria-label={t('sideAutoRoll')}
              title={t('sideAutoRoll')}
              data-testid="mobile-autoroll-toggle"
              className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                autoRoll
                  ? 'border-[#dfc078]/75 bg-[#2a2818]/90 text-[#f1d58c] shadow-[0_0_10px_rgba(223,192,120,0.2)]'
                  : 'border-white/[0.12] bg-[#14231f]/88 hover:bg-[#1b2e29] text-white/75'
              }`}
            >
              <Dices className="w-[17px] h-[17px]" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {isWaitingForOpponent ? (
              <button
                type="button"
                onClick={onCancelWaiting}
                disabled={waitingBusy || !onCancelWaiting}
                data-testid="mobile-cancel-waiting-table-btn"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#6b342e]/85 bg-[#2a1513]/85 disabled:opacity-50 text-[#fca5a5] text-[12px] font-semibold whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-[#f87171]" />
                <span>{t('waitCloseTable')}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  aria-label={t('sideUndo')}
                  title={t('sideUndo')}
                  data-testid="mobile-undo-btn"
                  className="w-9 h-9 rounded-lg border border-white/[0.12] bg-[#14231f]/88 hover:bg-[#1b2e29] disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Undo2
                    className={`w-[17px] h-[17px] ${
                      canUndo ? 'text-[#e7c374]' : 'text-white/50'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={onSurrender}
                  disabled={!canSurrender}
                  data-testid="mobile-surrender-btn"
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-white/[0.13] bg-[#14231f]/88 hover:bg-[#231918] hover:border-[#6b342e]/75 disabled:opacity-40 text-[12.5px] font-semibold text-[#f1f0eb] whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Flag className="w-3.5 h-3.5 text-white/75" />
                  <span>{t('sideSurrender')}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
