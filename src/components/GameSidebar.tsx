import React, { useEffect, useRef, useState } from 'react';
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
import {
  REACTION_EMOJIS,
  getActiveReactionEmoji,
  getNextReactionExpiryMs,
  getReactionStickerUrl,
} from '../game/reactions';
import { preloadReactionStickersOnce } from '../game/skinImagePreloader';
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
  onSendReaction?: (emoji: string) => void;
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

const GameSidebarComponent: React.FC<GameSidebarProps> = ({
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
  onSendReaction,
  onCancelWaiting,
  waitingBusy = false,
}) => {
  const { t } = useI18n();
  const { boardState, players, scores, targetScore, mode, scoringMode } = room;
  const localSide: Player = room.localSide ?? 'white';
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [reactionTickMs, setReactionTickMs] = useState(() => Date.now());
  const desktopPickerRef = useRef<HTMLDivElement | null>(null);
  const mobilePickerRef = useRef<HTMLDivElement | null>(null);

  const whiteReactionExpiry = room.reactions?.white?.expiresAtMs ?? null;
  const blackReactionExpiry = room.reactions?.black?.expiresAtMs ?? null;

  useEffect(() => {
    preloadReactionStickersOnce();
  }, []);

  useEffect(() => {
    const now = Date.now();
    const soonestExpiry = getNextReactionExpiryMs(room, now);
    if (soonestExpiry === null) return;
    const delay = Math.max(40, soonestExpiry - now + 30);
    const timer = window.setTimeout(() => {
      setReactionTickMs(Date.now());
    }, delay);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whiteReactionExpiry, blackReactionExpiry]);

  useEffect(() => {
    if (!reactionPickerOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (desktopPickerRef.current?.contains(target)) return;
      if (mobilePickerRef.current?.contains(target)) return;
      setReactionPickerOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setReactionPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [reactionPickerOpen]);

  const handleAvatarClick = (isLocal: boolean) => {
    if (!isLocal) {
      onOpenOpponentProfile();
      return;
    }
    if (!onSendReaction) {
      onOpenProfile();
      return;
    }
    setReactionPickerOpen((prev) => !prev);
  };

  const handlePickEmoji = (emoji: string) => {
    setReactionPickerOpen(false);
    setReactionTickMs(Date.now());
    onSendReaction?.(emoji);
  };

  const renderReactionPopover = (placement: 'mobile' | 'desktop') => {
    if (!reactionPickerOpen || !onSendReaction) return null;
    const positionClass =
      placement === 'mobile'
        ? 'top-[calc(100%+6px)] left-0'
        : 'bottom-[calc(100%+8px)] left-0';
    return (
      <div
        role="menu"
        aria-label="Выбор смайлика"
        data-testid={
          placement === 'mobile'
            ? 'mobile-reaction-popover'
            : 'desktop-reaction-popover'
        }
        className={`absolute ${positionClass} z-50 w-[244px] rounded-2xl emerald-modal-frameless p-2.5 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grid grid-cols-4 gap-1.5 max-h-[268px] overflow-y-auto overscroll-contain theme-scrollbar pr-0.5">
          {REACTION_EMOJIS.map((emoji) => {
            const stickerUrl = getReactionStickerUrl(emoji);
            return (
              <button
                key={emoji}
                type="button"
                role="menuitem"
                aria-label={emoji}
                data-testid={`reaction-emoji-${emoji}`}
                onClick={() => handlePickEmoji(emoji)}
                className="h-12 w-full rounded-xl bg-white/[0.03] hover:bg-emerald-900/45 hover:scale-105 active:scale-95 border border-white/[0.07] hover:border-[var(--color-accent-border)] flex items-center justify-center p-1 transition-[transform,background-color,border-color] duration-150 cursor-pointer"
              >
                {stickerUrl ? (
                  <img
                    src={stickerUrl}
                    alt={emoji}
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />
                ) : (
                  <span className="text-[28px] leading-none">{emoji}</span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => {
            setReactionPickerOpen(false);
            onOpenProfile();
          }}
          data-testid="reaction-popover-profile-btn"
          className="mt-1.5 w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-xl bg-white/[0.04] hover:bg-emerald-900/45 border border-white/[0.08] text-[11.5px] font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
        >
          <UserRound className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
          <span>Профиль</span>
        </button>
      </div>
    );
  };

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
          <div
            ref={localSide === side ? desktopPickerRef : undefined}
            className="relative shrink-0"
          >
            <button
              type="button"
              onClick={() => handleAvatarClick(localSide === side)}
              aria-label={
                localSide === side
                  ? onSendReaction
                    ? `Отправить смайлик или открыть профиль: ${player.name}`
                    : `Открыть свой профиль: ${player.name}`
                  : `Открыть профиль соперника: ${player.name}`
              }
              title={
                localSide === side
                  ? onSendReaction
                    ? 'Смайлик / Профиль'
                    : 'Мой профиль'
                  : 'Профиль соперника'
              }
              data-testid={
                localSide === side ? 'sidebar-player-avatar-btn' : 'sidebar-opponent-avatar-btn'
              }
              className="shrink-0 rounded-xl transition-transform hover:scale-[1.04] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] cursor-pointer"
            >
              {(() => {
                const activeEmoji = getActiveReactionEmoji(room, side, reactionTickMs);
                const activeSentAt = room.reactions?.[side]?.sentAtMs ?? 0;
                const desktopAvatarStyle: React.CSSProperties = {
                  width: 'var(--avatar-size, 48px)',
                  height: 'var(--avatar-size, 48px)',
                };
                if (activeEmoji) {
                  const stickerUrl = getReactionStickerUrl(activeEmoji);
                  return (
                    <div
                      data-testid={`avatar-reaction-${side}`}
                      style={desktopAvatarStyle}
                      className="relative flex items-center justify-center overflow-visible select-none z-30"
                    >
                      <AvatarDisplay
                        avatar={player.avatar}
                        name={player.name}
                        size="fill"
                        activeRing={isTurn}
                        className="rounded-xl opacity-25 scale-[0.98]"
                      />
                      {stickerUrl ? (
                        <img
                          key={`${activeEmoji}-${activeSentAt}`}
                          src={stickerUrl}
                          alt={activeEmoji}
                          draggable={false}
                          style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
                          className="animate-reaction-pop absolute inset-0 z-30 w-full h-full object-contain pointer-events-none select-none"
                        />
                      ) : (
                        <span
                          key={`${activeEmoji}-${activeSentAt}`}
                          style={{ fontSize: 'calc(var(--avatar-size, 48px) * 0.78)' }}
                          className="animate-reaction-pop absolute inset-0 z-30 inline-flex items-center justify-center leading-none pointer-events-none select-none"
                        >
                          {activeEmoji}
                        </span>
                      )}
                    </div>
                  );
                }
                return (
                  <div style={desktopAvatarStyle} className="relative flex items-center justify-center">
                    <AvatarDisplay
                      avatar={player.avatar}
                      name={player.name}
                      size="fill"
                      activeRing={isTurn}
                      className="rounded-xl"
                    />
                  </div>
                );
              })()}
            </button>
            {localSide === side && renderReactionPopover('desktop')}
          </div>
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
          className="waiting-opponent-slot flex flex-col items-center justify-start gap-1.5 px-1 pt-0.5"
          data-testid="mobile-waiting-opponent-slot"
          aria-live="polite"
        >
          <div className="mobile-avatar-ring relative rounded-full border border-dashed border-[var(--color-accent)]/50 bg-emerald-950/25 flex items-center justify-center shrink-0">
            <span
              className="absolute inset-0 rounded-full border border-[var(--color-accent)]/25 animate-waiting-ring pointer-events-none"
              aria-hidden="true"
            />
            <UserRound
              className="w-7 h-7 text-[var(--color-accent)]/80 animate-pulse"
              aria-hidden="true"
            />
          </div>
          <div className="text-[12px] font-medium text-[var(--color-accent-bright)] text-center leading-tight">
            {t('waitSlotTitle')}
          </div>
          <div className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300/80">
            <span
              className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0"
              aria-hidden="true"
            />
            <span>{t('waitTableOpen')}</span>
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
    const ringRadius = 36.5;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringDashOffset = -ringCircumference * (1 - arcFraction);
    const ringStrokeColor = !isClockActive
      ? 'rgba(255, 255, 255, 0.28)'
      : isLowClock
      ? '#f87171'
      : '#f2d37f';
    const trackStrokeColor = isClockActive
      ? 'rgba(242, 211, 127, 0.22)'
      : 'rgba(255, 255, 255, 0.12)';
    const { main: nameMain, sub: nameSub } = splitPlayerDisplayName(player.name);
    const checkerDotStyle: React.CSSProperties =
      side === 'white'
        ? {
            background:
              'radial-gradient(circle at 34% 30%, #ffffff 0%, #ede4d1 55%, #b9aa8f 100%)',
            border: '1px solid rgba(255,250,235,0.75)',
            boxShadow: '0 1px 2px rgba(0,0,0,0.4)',
          }
        : {
            background:
              'radial-gradient(circle at 34% 30%, #4e5155 0%, #242629 55%, #111214 100%)',
            border: '1px solid rgba(190,195,200,0.38)',
            boxShadow: '0 1px 2px rgba(0,0,0,0.55)',
          };

    const activeEmoji = getActiveReactionEmoji(room, side, reactionTickMs);

    return (
      <div
        key={isOnline && !isLocal ? `m-opp-${player.id}` : `m-side-${side}`}
        ref={isLocal ? mobilePickerRef : undefined}
        className={`relative w-full min-w-0 flex flex-col items-center justify-start ${
          isOnline && !isLocal ? 'animate-opponent-reveal' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => handleAvatarClick(isLocal)}
          aria-label={
            isLocal
              ? onSendReaction
                ? `Отправить смайлик или открыть профиль: ${player.name}`
                : `Открыть свой профиль: ${player.name}`
              : `Открыть профиль соперника: ${player.name}`
          }
          data-testid={
            isLocal ? 'mobile-player-avatar-btn' : 'mobile-opponent-avatar-btn'
          }
          className="w-full min-w-0 bg-transparent border-0 px-0.5 pt-0.5 pb-0 flex flex-col items-center justify-start gap-1.5 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] rounded-xl cursor-pointer"
        >
          {/* Minimalist Circular Avatar with Thin Timer Ring & Top-Right Seconds Pill */}
          <div className="mobile-avatar-ring relative flex items-center justify-center shrink-0">
            <svg
              viewBox="0 0 80 80"
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
              aria-hidden="true"
            >
              <circle
                cx="40"
                cy="40"
                r={ringRadius}
                fill="none"
                stroke={trackStrokeColor}
                strokeWidth="3.8"
              />
              <circle
                cx="40"
                cy="40"
                r={ringRadius}
                fill="none"
                stroke={ringStrokeColor}
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
                style={
                  isClockActive && !isLowClock
                    ? { filter: 'drop-shadow(0 0 5px rgba(242,211,127,0.65))' }
                    : isClockActive && isLowClock
                    ? { filter: 'drop-shadow(0 0 5px rgba(248,113,113,0.7))' }
                    : undefined
                }
              />
            </svg>

            <div
              className={`mobile-avatar-inner relative rounded-full bg-[#0a1713] flex items-center justify-center transition-[filter,opacity] duration-150 ${
                activeEmoji
                  ? 'overflow-visible z-30'
                  : isTurn
                  ? 'overflow-hidden brightness-[1.08] contrast-[1.03]'
                  : 'overflow-hidden brightness-[0.82] opacity-90'
              }`}
            >
              <AvatarDisplay
                avatar={player.avatar}
                name={player.name}
                size="fill"
                className={`rounded-full border-0 transition-opacity ${
                  activeEmoji ? 'opacity-20' : 'opacity-100'
                }`}
              />
              {activeEmoji &&
                (() => {
                  const stickerUrl = getReactionStickerUrl(activeEmoji);
                  const activeSentAt = room.reactions?.[side]?.sentAtMs ?? 0;
                  return stickerUrl ? (
                    <img
                      key={`${activeEmoji}-${activeSentAt}`}
                      src={stickerUrl}
                      alt={activeEmoji}
                      draggable={false}
                      data-testid={`mobile-avatar-reaction-${side}`}
                      style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
                      className="animate-reaction-pop absolute inset-0 z-30 w-full h-full object-contain pointer-events-none select-none"
                    />
                  ) : (
                    <span
                      key={`${activeEmoji}-${activeSentAt}`}
                      data-testid={`mobile-avatar-reaction-${side}`}
                      style={{ fontSize: 'calc(var(--avatar-size, 60px) * 0.72)' }}
                      className="animate-reaction-pop absolute inset-0 z-30 inline-flex items-center justify-center leading-none pointer-events-none select-none"
                    >
                      {activeEmoji}
                    </span>
                  );
                })()}
            </div>

          {ringText && (
            <span
              data-testid={`turn-timer-${side}`}
              className={`absolute -top-0.5 -right-2 font-mono-tabular text-[11px] font-bold leading-none px-1.5 py-[3px] rounded-full border shadow-[0_2px_6px_rgba(0,0,0,0.45)] ${
                isLowClock
                  ? 'bg-[#2e1413]/95 border-[#f87171]/65 text-[#fca5a5]'
                  : isClockActive
                  ? 'bg-[#2a2416]/95 border-[#dfc078]/70 text-[#f8e7be]'
                  : 'bg-[#101c19]/92 border-white/15 text-white/75'
              }`}
            >
              {ringText}
            </span>
          )}
        </div>

        {/* Full Player Name + Tiny Inline Checker Color Indicator */}
        <div className="w-full min-w-0 flex flex-col items-center justify-center px-0.5">
          <div className="inline-flex items-center justify-center gap-1.5 max-w-full">
            <span
              className={`mobile-hud-name font-semibold leading-[1.15] whitespace-normal break-words ${
                isDisconnected
                  ? 'text-amber-300'
                  : isTurn
                  ? 'text-[#f8f5ef]'
                  : 'text-white/90'
              }`}
            >
              {nameMain}
            </span>
            <span
              aria-hidden="true"
              style={checkerDotStyle}
              className="w-[11px] h-[11px] rounded-full shrink-0 inline-block"
            />
          </div>
          {!player.isBot && nameSub ? (
            <div className="text-[11px] font-normal leading-[1.15] text-white/55 whitespace-normal break-words max-w-full">
              {nameSub}
            </div>
          ) : isDisconnected ? (
            <div className="text-[10px] font-medium leading-[1.1] text-amber-400">
              Нет связи
            </div>
          ) : null}
        </div>
        </button>
        {isLocal && renderReactionPopover('mobile')}
      </div>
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

          {targetScore > 1 && (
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
          )}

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

      {/* Mobile / Telegram Mini App Minimalist Top Avatar Row + Quick Action Bar */}
      <div
        className="mobile-top-hud lg:hidden flex flex-col justify-center items-center w-full shrink-0"
        data-testid="mobile-top-hud"
      >
        {/* Row 1: Borderless Avatars + Center Score / Mode & Time / Pot */}
        <div className="w-full grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 px-3 shrink-0">
          {renderMobilePlayerCard(mobileLeftSide)}

          <div
            className={`mobile-hud-center flex flex-col items-center justify-center min-w-[88px] text-center ${
              targetScore <= 1 ? 'self-center !pt-0' : ''
            }`}
          >
            {targetScore > 1 && (
              <div
                className="mobile-hud-score flex items-baseline justify-center gap-1.5 font-mono-tabular font-bold leading-none tracking-[0.04em] text-white"
                data-testid="mobile-match-score"
              >
                <span>{scores.white}</span>
                <span className="text-white/55 text-[0.8em]">:</span>
                <span>{scores.black}</span>
                <span className="text-[11px] font-normal text-white/45 ml-0.5">
                  /{targetScore}
                </span>
              </div>
            )}

            <div
              className={`mobile-hud-meta font-medium text-white/65 leading-tight whitespace-nowrap ${
                targetScore > 1 ? 'mt-1.5 text-[11px]' : 'text-[12px]'
              }`}
              data-testid="mobile-hud-meta"
            >
              {mode === 'short' ? t('lobbyFilterShort') : t('lobbyFilterLong')}
              <span className="mx-1 text-white/35">•</span>
              <span className="font-mono-tabular">{centerTimerSummary}</span>
            </div>

            {stake > 0 && (
              <div
                className="mobile-hud-pot mt-1.5 inline-flex items-center justify-center gap-1.5 font-mono-tabular text-[13.5px] font-bold text-[#65df83] leading-none"
                data-testid="mobile-stake-pot"
                title={formatCreditsAmount(pot)}
                aria-label={formatCreditsAmount(pot)}
              >
                <span>{formatCreditsAmount(pot)}</span>
                <Banknote
                  className="w-4 h-4 text-[#65df83] shrink-0"
                  aria-hidden="true"
                />
              </div>
            )}
          </div>

          {renderMobilePlayerCard(mobileRightSide)}
        </div>

        {/* Row 2: Thin Action Row (Mute + Auto-roll left, Undo + White Flag icon right) */}
        <div className="w-full flex items-center justify-between gap-2 px-3.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? t('sideMuteOn') : t('sideMuteOff')}
              title={muted ? t('sideMuteOn') : t('sideMuteOff')}
              className="mobile-hud-btn rounded-lg border border-white/[0.12] bg-[#14231f]/75 hover:bg-[#1b2e29] flex items-center justify-center transition-colors cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-[17px] h-[17px] text-white/55" />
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
              className={`mobile-hud-btn rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                autoRoll
                  ? 'border-[#dfc078]/70 bg-[#282416]/85 text-[#f1d58c]'
                  : 'border-white/[0.12] bg-[#14231f]/75 hover:bg-[#1b2e29] text-white/70'
              }`}
            >
              <Dices className="w-[17px] h-[17px]" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {isWaitingForOpponent ? (
              <button
                type="button"
                onClick={onCancelWaiting}
                disabled={waitingBusy || !onCancelWaiting}
                data-testid="mobile-cancel-waiting-table-btn"
                className="inline-flex items-center gap-1.5 h-[36px] px-3 rounded-lg border border-[#6b342e]/85 bg-[#2a1513]/85 disabled:opacity-50 text-[#fca5a5] text-[12px] font-semibold whitespace-nowrap cursor-pointer"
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
                  className="mobile-hud-btn rounded-lg border border-white/[0.12] bg-[#14231f]/75 hover:bg-[#1b2e29] disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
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
                  aria-label={t('sideSurrender')}
                  title={t('sideSurrender')}
                  data-testid="mobile-surrender-btn"
                  className="mobile-hud-btn rounded-lg border border-white/[0.14] bg-[#14231f]/75 hover:bg-[#231918] hover:border-[#6b342e]/75 disabled:opacity-40 flex items-center justify-center text-white/95 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Flag className="w-[17px] h-[17px] text-white/95" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

function arePaidTimersEqual(
  a: PaidTimerDisplay | null | undefined,
  b: PaidTimerDisplay | null | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.activeSide === b.activeSide &&
    a.inReserve === b.inReserve &&
    a.turnSecondsLeft === b.turnSecondsLeft &&
    a.isTimedOut === b.isTimedOut &&
    a.reserveSecondsLeft.white === b.reserveSecondsLeft.white &&
    a.reserveSecondsLeft.black === b.reserveSecondsLeft.black
  );
}

function areGameSidebarPropsEqual(
  prev: GameSidebarProps,
  next: GameSidebarProps
): boolean {
  if (
    prev.secondsLeft !== next.secondsLeft ||
    prev.autoRoll !== next.autoRoll ||
    prev.muted !== next.muted ||
    prev.canUndo !== next.canUndo ||
    prev.canSurrender !== next.canSurrender ||
    prev.waitingBusy !== next.waitingBusy ||
    prev.onToggleAutoRoll !== next.onToggleAutoRoll ||
    prev.onToggleMute !== next.onToggleMute ||
    prev.onUndo !== next.onUndo ||
    prev.onSurrender !== next.onSurrender ||
    prev.onOpenProfile !== next.onOpenProfile ||
    prev.onOpenOpponentProfile !== next.onOpenOpponentProfile ||
    prev.onSendReaction !== next.onSendReaction ||
    prev.onCancelWaiting !== next.onCancelWaiting
  ) {
    return false;
  }

  if (!arePaidTimersEqual(prev.paidTimerDisplay, next.paidTimerDisplay)) {
    return false;
  }

  const pr = prev.room;
  const nr = next.room;
  if (pr === nr) return true;

  return (
    pr.roomId === nr.roomId &&
    pr.roomCode === nr.roomCode &&
    pr.status === nr.status &&
    pr.opponent === nr.opponent &&
    pr.localSide === nr.localSide &&
    pr.mode === nr.mode &&
    pr.targetScore === nr.targetScore &&
    pr.scoringMode === nr.scoringMode &&
    pr.stake === nr.stake &&
    pr.pot === nr.pot &&
    pr.turnDurationSec === nr.turnDurationSec &&
    pr.scores.white === nr.scores.white &&
    pr.scores.black === nr.scores.black &&
    pr.players.white.id === nr.players.white.id &&
    pr.players.white.name === nr.players.white.name &&
    pr.players.white.rating === nr.players.white.rating &&
    pr.players.white.avatar === nr.players.white.avatar &&
    pr.players.black.id === nr.players.black.id &&
    pr.players.black.name === nr.players.black.name &&
    pr.players.black.rating === nr.players.black.rating &&
    pr.players.black.avatar === nr.players.black.avatar &&
    pr.boardState.currentPlayer === nr.boardState.currentPlayer &&
    pr.boardState.turnPhase === nr.boardState.turnPhase &&
    pr.boardState.openingRoll?.whiteDie === nr.boardState.openingRoll?.whiteDie &&
    pr.boardState.openingRoll?.blackDie === nr.boardState.openingRoll?.blackDie &&
    pr.boardState.openingRoll?.isTie === nr.boardState.openingRoll?.isTie &&
    (pr.reserveBankMs?.white ?? 0) === (nr.reserveBankMs?.white ?? 0) &&
    (pr.reserveBankMs?.black ?? 0) === (nr.reserveBankMs?.black ?? 0) &&
    (pr.disconnectedAt?.white ?? null) === (nr.disconnectedAt?.white ?? null) &&
    (pr.disconnectedAt?.black ?? null) === (nr.disconnectedAt?.black ?? null) &&
    (pr.reactions?.white?.sentAtMs ?? 0) === (nr.reactions?.white?.sentAtMs ?? 0) &&
    (pr.reactions?.white?.emoji ?? '') === (nr.reactions?.white?.emoji ?? '') &&
    (pr.reactions?.black?.sentAtMs ?? 0) === (nr.reactions?.black?.sentAtMs ?? 0) &&
    (pr.reactions?.black?.emoji ?? '') === (nr.reactions?.black?.emoji ?? '')
  );
}

export const GameSidebar = React.memo(GameSidebarComponent, areGameSidebarPropsEqual);
GameSidebar.displayName = 'GameSidebar';
