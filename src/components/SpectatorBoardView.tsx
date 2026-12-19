import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Coins,
  Clock,
  Dices,
  Eye,
  History,
  Lock,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { BoardThemeConfig, Player, WalletDoc } from '../game/types';
import { adminForceRoomDice } from '../services/adminService';
import {
  FirestoreRoomDoc,
  subscribeToOnlineRoom,
} from '../services/onlineRoomService';
import {
  SpectatorFeedEvent,
  SpectatorSideInfo,
  buildSpectatorEventsFromSnapshot,
  computeSpectatorMatchTelemetry,
  getSideLabelRu,
} from '../services/spectatorLogic';
import { PLATFORM_FEE_ENABLED, formatCoins } from '../services/walletLogic';
import { AdminDiceControlPanel } from './AdminDiceControlPanel';
import { AvatarDisplay } from './AvatarDisplay';
import { BackgammonBoard } from './BackgammonBoard';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../i18n/I18nContext';

interface SpectatorBoardViewProps {
  roomCode: string;
  initialRoom: FirestoreRoomDoc | null;
  walletMap: Record<string, WalletDoc>;
  defaultRakePercent: number;
  boardTheme?: BoardThemeConfig;
  isAdmin?: boolean;
  adminUid?: string | null;
  onBackToAdmin: () => void;
}

const NOOP = () => {};
const EMPTY_LEGAL_STEPS: never[] = [];
const EMPTY_MOVE_OPTIONS: never[] = [];

function formatEventTime(ms: number, intlLocale = 'ru-RU'): string {
  try {
    return new Date(ms).toLocaleTimeString(intlLocale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

function getRoomStatusBadge(status: FirestoreRoomDoc['status']): {
  label: string;
  colorClass: string;
} {
  switch (status) {
    case 'waiting':
      return { label: 'Ожидание игрока', colorClass: 'text-[var(--color-accent)]' };
    case 'playing':
      return { label: 'Матч в прямом эфире', colorClass: 'text-[#86efac]' };
    case 'round_over':
      return { label: 'Пауза между раундами', colorClass: 'text-[#93c5fd]' };
    case 'match_over':
      return { label: 'Матч завершён', colorClass: 'text-[var(--color-text-secondary)]' };
    case 'abandoned':
      return { label: 'Стол закрыт', colorClass: 'text-[#f87171]' };
    case 'cancelled':
      return { label: 'Отменён админом', colorClass: 'text-[#f87171]' };
  }
}

function formatReadOnlyTurnStatus(room: FirestoreRoomDoc): string {
  if (room.status === 'waiting') {
    return 'Ожидание подключения второго игрока к столу…';
  }
  if (room.status === 'abandoned' || room.status === 'cancelled') {
    return 'Стол закрыт — партия остановлена.';
  }
  if (room.status === 'round_over' && room.lastRoundResult) {
    const winnerLabel = getSideLabelRu(room.lastRoundResult.winner);
    return `Раунд ${room.lastRoundResult.roundNumber} завершён: победили ${winnerLabel} (+${room.lastRoundResult.pointsAwarded} очк.).`;
  }
  if (room.status === 'match_over') {
    const winnerLabel =
      room.scores.white >= room.scores.black ? 'Белые' : 'Чёрные';
    return `Матч завершён со счётом ${room.scores.white}:${room.scores.black}. Победили ${winnerLabel}.`;
  }

  const b = room.boardState;
  const activeLabel = getSideLabelRu(b.currentPlayer);
  if (b.turnPhase === 'opening_roll') {
    const w = b.openingRoll?.whiteDie;
    const bl = b.openingRoll?.blackDie;
    if (b.openingRoll?.isTie) {
      return `Жребий первого хода: ничья (${w}–${bl}), ожидание переброса`;
    }
    return `Жребий первого хода · Белые: ${w ?? '—'}, Чёрные: ${bl ?? '—'}`;
  }
  if (b.turnPhase === 'waiting_roll') {
    return `Ход: ${activeLabel} — ожидание броска кубиков`;
  }
  if (b.turnPhase === 'no_moves') {
    return `Ход: ${activeLabel} — нет доступных ходов`;
  }
  if (b.dice) {
    return `Ход: ${activeLabel} · Кубики: ${b.dice[0]}–${b.dice[1]}`;
  }
  return `Ход: ${activeLabel}`;
}

export const SpectatorBoardView: React.FC<SpectatorBoardViewProps> = ({
  roomCode,
  initialRoom,
  walletMap,
  defaultRakePercent,
  boardTheme,
  isAdmin = false,
  adminUid = null,
  onBackToAdmin,
}) => {
  const { t, intlLocale } = useI18n();
  const [room, setRoom] = useState<FirestoreRoomDoc | null>(initialRoom);
  const [roomDeleted, setRoomDeleted] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [perspectiveSide, setPerspectiveSide] = useState<Player>('white');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [diceRolling, setDiceRolling] = useState(false);
  const [adminDiceBusy, setAdminDiceBusy] = useState(false);
  const [adminDiceError, setAdminDiceError] = useState<string | null>(null);
  const [adminDiceNotice, setAdminDiceNotice] = useState<string | null>(null);
  const [feed, setFeed] = useState<SpectatorFeedEvent[]>(() =>
    initialRoom ? buildSpectatorEventsFromSnapshot(null, initialRoom, Date.now(), 0) : []
  );

  const prevRoomRef = useRef<FirestoreRoomDoc | null>(initialRoom);
  const seqRef = useRef<number>(feed.length);
  const rollAnimTimerRef = useRef<number | null>(null);

  const triggerDiceRollAnimation = () => {
    if (rollAnimTimerRef.current !== null) {
      window.clearTimeout(rollAnimTimerRef.current);
    }
    setDiceRolling(true);
    rollAnimTimerRef.current = window.setTimeout(() => {
      setDiceRolling(false);
      rollAnimTimerRef.current = null;
    }, 480);
  };

  useEffect(() => {
    return () => {
      if (rollAnimTimerRef.current !== null) {
        window.clearTimeout(rollAnimTimerRef.current);
      }
    };
  }, []);

  // Close on Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onBackToAdmin();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onBackToAdmin]);

  // 1-second timer tick for live turn & reserve countdowns
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Read-only real-time onSnapshot subscription to rooms/{roomCode}
  useEffect(() => {
    setStreamError(null);
    setRoomDeleted(false);

    const unsubscribe = subscribeToOnlineRoom(
      roomCode,
      (nextDoc) => {
        if (!nextDoc) {
          setRoomDeleted(true);
          setFeed((prev) => {
            const event: SpectatorFeedEvent = {
              id: `${roomCode}-deleted-${Date.now()}`,
              timestampMs: Date.now(),
              kind: 'status',
              text: 'Стол был удалён или отменён до начала партии',
            };
            return [event, ...prev].slice(0, 40);
          });
          return;
        }

        const prevDoc = prevRoomRef.current;
        const adminRollChanged = Boolean(
          nextDoc.adminDiceRoll &&
            nextDoc.adminDiceRoll.rollId !== prevDoc?.adminDiceRoll?.rollId
        );
        const normalRollChanged = Boolean(
          nextDoc.boardState.dice &&
            (nextDoc.boardState.turnPhase === 'moving' ||
              nextDoc.boardState.turnPhase === 'no_moves') &&
            prevDoc &&
            (prevDoc.boardState.turnPhase === 'waiting_roll' ||
              prevDoc.boardState.turnPhase === 'opening_roll' ||
              prevDoc.boardState.turnNumber !== nextDoc.boardState.turnNumber)
        );

        if (adminRollChanged || normalRollChanged) {
          triggerDiceRollAnimation();
        }

        const newEvents = buildSpectatorEventsFromSnapshot(
          prevDoc,
          nextDoc,
          Date.now(),
          seqRef.current
        );
        seqRef.current += newEvents.length;
        prevRoomRef.current = nextDoc;
        setRoom(nextDoc);
        setRoomDeleted(false);

        if (newEvents.length > 0) {
          setFeed((prev) => [...[...newEvents].reverse(), ...prev].slice(0, 40));
        }
      },
      (err) => {
        setStreamError(err.message || 'Ошибка подписки на стол.');
      }
    );

    return () => {
      unsubscribe();
    };
  }, [roomCode]);

  const handleAdminApplyDice = async (
    die1: number,
    die2: number,
    openingWinnerSide?: Player
  ) => {
    if (isAdmin !== true || !adminUid) return;
    if ((room?.stake ?? 0) > 0) {
      setAdminDiceError('Управление зарами запрещено на платных столах (ставка > 0).');
      return;
    }
    setAdminDiceBusy(true);
    setAdminDiceError(null);
    setAdminDiceNotice(null);
    try {
      await adminForceRoomDice({
        roomCode,
        die1,
        die2,
        adminUid,
        isAdmin: true,
        openingWinnerSide,
      });
      triggerDiceRollAnimation();
      setAdminDiceNotice(
        die1 === die2
          ? `Выставлен дубль ${die1}–${die2} (4 хода)`
          : `Выставлены зары ${die1}–${die2}`
      );
      window.setTimeout(() => setAdminDiceNotice(null), 3000);
    } catch (err) {
      setAdminDiceError(
        err instanceof Error ? err.message : 'Не удалось задать зары.'
      );
    } finally {
      setAdminDiceBusy(false);
    }
  };

  const telemetry = useMemo(() => {
    if (!room) return null;
    return computeSpectatorMatchTelemetry(
      room,
      walletMap,
      defaultRakePercent,
      nowMs
    );
  }, [defaultRakePercent, nowMs, room, walletMap]);

  const renderPlayerCard = (info: SpectatorSideInfo) => {
    const isWhite = info.side === 'white';
    const sideLabel = isWhite ? t('white') : t('black');
    const turnLeft = telemetry?.timer.turnSecondsLeft;
    const reserveLeft = telemetry?.timer.reserveSecondsLeft[info.side] ?? 0;
    const showInReserve = info.isOnClock && telemetry?.timer.inReserve;

    return (
      <div
        key={info.side}
        data-testid={`spectator-player-${info.side}`}
        className={`rounded-xl border p-3 transition-colors ${
          info.isOnClock || info.isActiveTurn
            ? 'border-[var(--color-accent)] bg-[var(--color-surface-elevated)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface)]'
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <AvatarDisplay
              avatar={info.player.avatar}
              name={info.player.name}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    isWhite
                      ? 'bg-[#f4ebd9] border border-[#a88e67]'
                      : 'bg-[#1a1310] border border-[#725b4c]'
                  }`}
                />
                <span className="font-semibold text-sm text-[var(--color-text)] truncate">
                  {info.isJoined ? info.player.name : t('sideWaitOpp')}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--color-text-muted)]">
                <span>{sideLabel}</span>
                <span className="font-mono-tabular text-[var(--color-accent)] font-semibold">
                  ★ {info.player.rating}
                </span>
                {(info.isOnClock || info.isActiveTurn) && (
                  <span className="text-[#86efac] font-semibold">
                    {t('sideMoving')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-dim)]">
              Счёт
            </div>
            <div
              className="font-mono-tabular text-lg font-bold text-[var(--color-text)] leading-tight"
              data-testid={`spectator-score-${info.side}`}
            >
              {info.score}
              <span className="text-xs font-normal text-[var(--color-text-dim)]">
                /{telemetry?.targetScore ?? 1}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-2.5 pt-2.5 border-t border-[var(--color-border-subtle)] grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-1 text-[var(--color-text-muted)]">
            <span className="inline-flex items-center gap-1 truncate">
              <Wallet className="w-3 h-3 text-[var(--color-accent)] shrink-0" />
              <span>Баланс:</span>
            </span>
            <span
              className="font-mono-tabular font-semibold text-[var(--color-text)] whitespace-nowrap"
              data-testid={`spectator-balance-${info.side}`}
            >
              {info.availableBalance !== null
                ? formatCoins(info.availableBalance)
                : '—'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-1 text-[var(--color-text-muted)]">
            <span>В ставках:</span>
            <span className="font-mono-tabular font-semibold text-[var(--color-accent)] whitespace-nowrap">
              {info.frozenBalance !== null
                ? formatCoins(info.frozenBalance)
                : '—'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-1 text-[var(--color-text-muted)]">
            <span>Сброшено:</span>
            <span className="font-mono-tabular font-semibold text-[var(--color-text-secondary)]">
              {info.borneOff}/15
            </span>
          </div>

          <div className="flex items-center justify-between gap-1 text-[var(--color-text-muted)]">
            <span>Очки до дома:</span>
            <span className="font-mono-tabular font-semibold text-[var(--color-text-secondary)]">
              {info.pipCount}
            </span>
          </div>
        </div>

        <div className="mt-2 pt-2 border-t border-[var(--color-border-subtle)] flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 text-[var(--color-text-muted)]">
            <Clock className="w-3 h-3 text-[var(--color-accent)]" />
            <span>
              {info.isOnClock
                ? showInReserve
                  ? 'Идёт резерв'
                  : 'Осталось на ход'
                : 'Таймер хода'}
            </span>
          </span>
          <div className="flex items-center gap-2.5 font-mono-tabular">
            <span
              data-testid={`spectator-turn-timer-${info.side}`}
              className={`font-bold ${
                info.isOnClock
                  ? showInReserve
                    ? 'text-[#f87171]'
                    : (turnLeft ?? 45) <= 10
                    ? 'text-[#fbbf24]'
                    : 'text-[#86efac]'
                  : 'text-[var(--color-text-dim)]'
              }`}
            >
              {info.isOnClock && turnLeft !== null ? `${turnLeft}с` : '—'}
            </span>
            {(telemetry?.stake ?? 0) > 0 && (
              <span
                data-testid={`spectator-reserve-timer-${info.side}`}
                className={`text-[11px] ${
                  showInReserve
                    ? 'text-[#f87171] font-bold'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                резерв {reserveLeft}с
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const statusMeta = room ? getRoomStatusBadge(room.status) : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--color-bg)] text-[var(--color-text)] flex flex-col overflow-y-auto lg:overflow-hidden"
      data-testid="spectator-board-view"
    >
      {/* Top Administrator Spectator Bar */}
      <header className="shrink-0 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 sm:px-5 py-2.5">
        <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--color-accent-border)] bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold text-xs whitespace-nowrap">
              <Eye className="w-4 h-4 shrink-0" />
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{t('spectatorModeBadge')}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)] min-w-0">
              <span className="font-mono-tabular font-bold text-[var(--color-text)]">
                {t('lobbyTableCode', { code: roomCode })}
              </span>
              {room && (
                <>
                  <span>·</span>
                  <span>
                    {room.mode === 'short' ? t('backgammonShort') : t('backgammonLong')}
                  </span>
                  <span>·</span>
                  <span>
                    {room.targetScore === 1
                      ? t('lobbyFormat1Game')
                      : t('lobbyFormatToN', { n: room.targetScore })}
                  </span>
                  <span>·</span>
                  <span className="font-mono-tabular">#{room.roundNumber}</span>
                  {statusMeta && (
                    <>
                      <span>·</span>
                      <span className={`font-semibold ${statusMeta.colorClass}`}>
                        {statusMeta.label}
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Perspective Switch */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]"
              role="group"
              aria-label={t('setupColorSide')}
            >
              <button
                type="button"
                onClick={() => setPerspectiveSide('white')}
                data-testid="spectator-perspective-white"
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  perspectiveSide === 'white'
                    ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                }`}
              >
                {t('spectatorViewWhite')}
              </button>
              <button
                type="button"
                onClick={() => setPerspectiveSide('black')}
                data-testid="spectator-perspective-black"
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  perspectiveSide === 'black'
                    ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                }`}
              >
                {t('spectatorViewBlack')}
              </button>
            </div>

            <button
              type="button"
              onClick={onBackToAdmin}
              data-testid="spectator-back-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t('spectatorBackAdmin')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 max-w-[1320px] w-full mx-auto p-3 sm:p-4 flex flex-col lg:flex-row gap-3.5">
        {/* Left Telemetry & Feed Sidebar */}
        <aside className="w-full lg:w-[360px] shrink-0 flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto theme-scrollbar pr-0.5">
          {telemetry && (
            <>
              {/* Economy Summary */}
              <section
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
                data-testid="spectator-economy-panel"
              >
                <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[var(--color-border-subtle)]">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-accent)]">
                    <Coins className="w-3.5 h-3.5" />
                    <span>{t('spectatorEconomyTitle')}</span>
                  </span>
                  <span className="text-[11px] font-mono-tabular text-[var(--color-text-muted)]">
                    {telemetry.turnDurationSec}s
                    {telemetry.stake > 0 ? ' + 90s' : ''}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      Ставка
                    </div>
                    <div className="font-mono-tabular font-bold text-[var(--color-text)]">
                      {telemetry.stake > 0
                        ? formatCoins(telemetry.stake)
                        : 'Бесплатный'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      Общий банк
                    </div>
                    <div className="font-mono-tabular font-bold text-[var(--color-accent)]">
                      {telemetry.stake > 0 ? formatCoins(telemetry.pot) : '0 🪙'}
                    </div>
                  </div>
                  {PLATFORM_FEE_ENABLED && (
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-dim)]">
                        Комиссия ({telemetry.rakePercent}%)
                      </div>
                      <div className="font-mono-tabular font-bold text-[#86efac]">
                        {telemetry.stake > 0
                          ? formatCoins(telemetry.rakeAmount)
                          : '0 🪙'}
                      </div>
                    </div>
                  )}
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      Выплата победителю
                    </div>
                    <div className="font-mono-tabular font-bold text-[var(--color-text)]">
                      {telemetry.stake > 0
                        ? formatCoins(telemetry.winAmount)
                        : 'Без ставки'}
                    </div>
                  </div>
                </div>
              </section>

              {/* Players Cards (White & Black) */}
              {renderPlayerCard(telemetry.white)}
              {renderPlayerCard(telemetry.black)}
            </>
          )}

          {isAdmin === true && room && room.status === 'playing' && (room.stake ?? 0) <= 0 && (
            <DraggableFloatingWindow
              isOpen={true}
              docked={true}
              testId="spectator-admin-dice-window"
            >
              {({ dragHandleProps, isDragging, isFloating, onDockBack }) => (
                <AdminDiceControlPanel
                  isAdmin={isAdmin}
                  stake={room.stake ?? 0}
                  boardState={room.boardState}
                  roomStatus={room.status}
                  compact
                  busy={adminDiceBusy}
                  error={adminDiceError}
                  notice={adminDiceNotice}
                  dragHandleProps={dragHandleProps}
                  isDragging={isDragging}
                  isFloating={isFloating}
                  onDockBack={onDockBack}
                  onApplyDice={handleAdminApplyDice}
                />
              )}
            </DraggableFloatingWindow>
          )}

          {isAdmin === true && room && room.status === 'playing' && (room.stake ?? 0) > 0 && (
            <div
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2.5 flex items-center gap-2 text-xs text-[var(--color-text-muted)]"
              data-testid="spectator-dice-locked-notice"
            >
              <Lock className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
              <span>Платный стол — управление зарами заблокировано</span>
            </div>
          )}

          {/* Live Move Feed */}
          <section
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 flex-1 min-h-[160px] flex flex-col overflow-hidden"
            data-testid="spectator-move-feed"
          >
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[var(--color-border-subtle)] shrink-0">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text)]">
                <History className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <span>{t('spectatorFeedTitle')}</span>
              </span>
              <span className="font-mono-tabular text-[11px] text-[var(--color-text-dim)]">
                {feed.length}
              </span>
            </div>

            {feed.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--color-text-dim)] py-4">
                {t('spectatorFeedEmpty')}
              </div>
            ) : (
              <ul className="flex-1 overflow-y-auto theme-scrollbar space-y-1.5 pr-1 text-xs">
                {feed.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-baseline justify-between gap-2 py-1 border-b border-[var(--color-border-subtle)] last:border-b-0"
                  >
                    <span
                      className={
                        ev.kind === 'match_end' || ev.kind === 'round_end'
                          ? 'text-[#86efac] font-semibold'
                          : ev.kind === 'no_moves'
                          ? 'text-[#fca5a5]'
                          : ev.kind === 'roll'
                          ? 'text-[var(--color-accent)]'
                          : 'text-[var(--color-text-secondary)]'
                      }
                    >
                      {ev.text}
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[var(--color-text-dim)] shrink-0">
                      {formatEventTime(ev.timestampMs, intlLocale)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>

        {/* Right Read-Only Live Board */}
        <section className="flex-1 min-w-0 min-h-0 flex flex-col items-center justify-between gap-2.5">
          {streamError && (
            <div className="w-full max-w-[820px] rounded-xl border border-[#74342d] bg-[#2a1412] px-4 py-2.5 text-xs text-[#fca5a5] flex items-center gap-2 shrink-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{streamError}</span>
            </div>
          )}

          {roomDeleted && (
            <div className="w-full max-w-[820px] rounded-xl border border-amber-500/45 bg-[var(--color-surface-elevated)] px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-3 shrink-0">
              <span>Стол больше не существует в базе (отменён или удалён).</span>
              <button
                type="button"
                onClick={onBackToAdmin}
                className="underline font-semibold text-[var(--color-text)] hover:text-[var(--color-accent)] whitespace-nowrap cursor-pointer"
              >
                Закрыть просмотр
              </button>
            </div>
          )}

          {room ? (
            <>
              <BackgammonBoard
                state={room.boardState}
                viewerSide={perspectiveSide}
                theme={boardTheme}
                legalSteps={EMPTY_LEGAL_STEPS}
                moveOptionsForSelected={EMPTY_MOVE_OPTIONS}
                selectedSource={null}
                isHumanTurn={false}
                diceRolling={diceRolling}
                canClickBoardToRoll={false}
                onSelectSource={NOOP}
                onExecuteOption={NOOP}
                onBoardRoll={NOOP}
              />

              {/* Read-Only Spectator Status Footer */}
              <div
                className="w-full max-w-[820px] shrink-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                data-testid="spectator-status-bar"
              >
                <div className="flex items-center gap-2 min-w-0 text-[var(--color-text-secondary)]">
                  <Dices className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                  <span className="font-medium truncate">
                    {formatReadOnlyTurnStatus(room)}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--color-text-dim)] whitespace-nowrap">
                  {isAdmin && room.status === 'playing' && (room.stake ?? 0) <= 0
                    ? t('adminDiceTitle')
                    : t('spectatorReadOnlyNotice')}
                </span>
              </div>
            </>
          ) : (
            <div className="flex-1 w-full max-w-[820px] rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] flex items-center justify-center p-8 text-sm text-[var(--color-text-muted)]">
              Подключение к трансляции стола {roomCode}…
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
