import { getPipCount } from '../game/rules';
import {
  GameState,
  MatchPlayer,
  MoveStep,
  Player,
  WalletDoc,
} from '../game/types';
import { extractAnyTimestampMs } from './adminLogic';
import type { FirestoreRoomDoc } from './onlineRoomService';
import {
  DEFAULT_RAKE_PERCENT,
  PLATFORM_FEE_ENABLED,
  PaidTimerDisplay,
  calculateMatchSettlement,
  computePaidTimerDisplay,
  normalizeStake,
} from './walletLogic';

export interface SpectatorFeedEvent {
  id: string;
  timestampMs: number;
  kind: 'status' | 'roll' | 'move' | 'no_moves' | 'round_end' | 'match_end';
  side?: Player;
  text: string;
}

export interface SpectatorSideInfo {
  side: Player;
  uid: string | null;
  player: MatchPlayer;
  isJoined: boolean;
  score: number;
  pipCount: number;
  borneOff: number;
  barCount: number;
  availableBalance: number | null;
  frozenBalance: number | null;
  isActiveTurn: boolean;
  isOnClock: boolean;
}

export interface SpectatorMatchTelemetry {
  roomCode: string;
  status: FirestoreRoomDoc['status'];
  mode: FirestoreRoomDoc['mode'];
  targetScore: FirestoreRoomDoc['targetScore'];
  roundNumber: number;
  stake: number;
  pot: number;
  rakePercent: number;
  rakeAmount: number;
  winAmount: number;
  turnDurationSec: number;
  timer: PaidTimerDisplay;
  white: SpectatorSideInfo;
  black: SpectatorSideInfo;
}

export function getSideLabelRu(side: Player): string {
  return side === 'white' ? 'Белые' : 'Чёрные';
}

export function formatMoveStepRu(player: Player, step: MoveStep): string {
  const sideLabel = getSideLabelRu(player);
  const fromLabel = step.from === 'bar' ? 'Бар' : String(step.from);
  const toLabel = step.to === 'off' ? 'Сброс' : String(step.to);
  const hitSuffix = step.isHit ? ' (сбита шашка)' : '';
  return `${sideLabel}: ${fromLabel} → ${toLabel} [${step.dieValue}]${hitSuffix}`;
}

function getUsedDiceCount(board: GameState): number {
  return board.diceSlots.filter((slot) => slot.used).length;
}

function isSameMoveStep(a: MoveStep | null, b: MoveStep | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.dieValue === b.dieValue &&
    a.dieSlotIndex === b.dieSlotIndex &&
    a.isHit === b.isHit
  );
}

function isSameDice(
  a: [number, number] | null,
  b: [number, number] | null
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1];
}

export function buildSpectatorEventsFromSnapshot(
  prev: FirestoreRoomDoc | null,
  next: FirestoreRoomDoc,
  nowMs: number = Date.now(),
  seqOffset: number = 0
): SpectatorFeedEvent[] {
  const events: SpectatorFeedEvent[] = [];
  let seq = seqOffset;
  const push = (
    kind: SpectatorFeedEvent['kind'],
    text: string,
    side?: Player
  ) => {
    seq += 1;
    events.push({
      id: `${next.roomCode}-${nowMs}-${seq}`,
      timestampMs: nowMs,
      kind,
      side,
      text,
    });
  };

  if (!prev) {
    if (next.status === 'waiting') {
      push('status', `Стол ${next.roomCode} открыт — ожидание соперника`);
    } else if (next.status === 'playing') {
      push('status', `Подключён прямой эфир: раунд ${next.roundNumber}`);
    } else if (next.status === 'round_over') {
      push('round_end', `Раунд ${next.roundNumber} завершён`);
    } else if (next.status === 'match_over') {
      push(
        'match_end',
        `Матч завершён со счётом ${next.scores.white}:${next.scores.black}`
      );
    } else if (next.status === 'abandoned' || next.status === 'cancelled') {
      push('status', 'Стол закрыт');
    }

    if (next.boardState.lastMove) {
      const sideGuess =
        next.boardState.turnPhase === 'waiting_roll'
          ? next.boardState.currentPlayer === 'white'
            ? 'black'
            : 'white'
          : next.boardState.currentPlayer;
      push(
        'move',
        formatMoveStepRu(sideGuess, next.boardState.lastMove),
        sideGuess
      );
    }
    return events;
  }

  if (prev.status === 'waiting' && next.status === 'playing') {
    const guestSide: Player = next.hostSide === 'black' ? 'white' : 'black';
    const guestName = next.players[guestSide]?.name ?? 'Соперник';
    push(
      'status',
      `Игрок ${guestName} (${getSideLabelRu(guestSide)}) присоединился. Матч начался`,
      guestSide
    );
  }

  if (
    prev.status !== 'abandoned' &&
    prev.status !== 'cancelled' &&
    (next.status === 'abandoned' || next.status === 'cancelled')
  ) {
    push('status', 'Стол закрыт');
  }

  if (prev.roundNumber !== next.roundNumber && next.status === 'playing') {
    push('status', `Начался раунд ${next.roundNumber}`);
  }

  const adminForcedChanged = Boolean(
    next.adminDiceRoll &&
      next.adminDiceRoll.rollId !== prev.adminDiceRoll?.rollId
  );

  // Opening roll detection (skip if admin forced roll settled opening directly)
  if (
    !adminForcedChanged &&
    (prev.boardState.turnPhase === 'opening_roll' ||
      next.boardState.turnPhase === 'opening_roll')
  ) {
    const prevOp = prev.boardState.openingRoll ?? null;
    const nextOp = next.boardState.openingRoll ?? null;
    if (
      nextOp?.whiteDie !== null &&
      nextOp?.whiteDie !== undefined &&
      nextOp.whiteDie !== prevOp?.whiteDie
    ) {
      push('roll', `Белые: жребий ${nextOp.whiteDie}`, 'white');
    }
    if (
      nextOp?.blackDie !== null &&
      nextOp?.blackDie !== undefined &&
      nextOp.blackDie !== prevOp?.blackDie
    ) {
      push('roll', `Чёрные: жребий ${nextOp.blackDie}`, 'black');
    }
    if (nextOp?.isTie && !prevOp?.isTie) {
      push('roll', 'Ничья в жребии — переброс первого хода');
    }
  }

  // Detect dice roll (admin forced vs regular player roll)
  const nextDice = next.boardState.dice;
  if (adminForcedChanged && next.adminDiceRoll) {
    const d = next.adminDiceRoll.dice;
    const roller = next.boardState.currentPlayer;
    const doubleSuffix = next.adminDiceRoll.isDouble ? ' (Дубль · 4 хода)' : '';
    push(
      'roll',
      `Администратор задал зары для ${getSideLabelRu(roller)}: ${d[0]}–${d[1]}${doubleSuffix}`,
      roller
    );
  } else {
    const diceJustRolled =
      nextDice !== null &&
      (next.boardState.turnPhase === 'moving' ||
        next.boardState.turnPhase === 'no_moves') &&
      (prev.boardState.turnPhase === 'waiting_roll' ||
        prev.boardState.turnPhase === 'opening_roll' ||
        prev.boardState.turnNumber !== next.boardState.turnNumber ||
        prev.boardState.currentPlayer !== next.boardState.currentPlayer ||
        !isSameDice(prev.boardState.dice, nextDice));

    if (diceJustRolled && nextDice) {
      const roller = next.boardState.currentPlayer;
      push(
        'roll',
        `${getSideLabelRu(roller)}: бросок ${nextDice[0]}–${nextDice[1]}`,
        roller
      );
    }
  }

  // Detect new checker move
  const prevUsed = getUsedDiceCount(prev.boardState);
  const nextUsed = getUsedDiceCount(next.boardState);
  const turnAdvanced =
    next.boardState.turnNumber !== prev.boardState.turnNumber ||
    next.boardState.currentPlayer !== prev.boardState.currentPlayer;
  const stepChanged =
    next.boardState.lastMove !== null &&
    (!isSameMoveStep(prev.boardState.lastMove, next.boardState.lastMove) ||
      nextUsed > prevUsed ||
      (turnAdvanced && next.boardState.turnPhase === 'waiting_roll'));

  if (stepChanged && next.boardState.lastMove) {
    const mover: Player = turnAdvanced
      ? prev.boardState.currentPlayer
      : next.boardState.currentPlayer;
    push('move', formatMoveStepRu(mover, next.boardState.lastMove), mover);
  }

  // Detect no_moves
  if (
    next.boardState.turnPhase === 'no_moves' &&
    prev.boardState.turnPhase !== 'no_moves'
  ) {
    const side = next.boardState.currentPlayer;
    push('no_moves', `${getSideLabelRu(side)}: нет возможных ходов`, side);
  }

  // Detect round_over
  if (
    next.status === 'round_over' &&
    prev.status !== 'round_over' &&
    next.lastRoundResult
  ) {
    const rr = next.lastRoundResult;
    const rankLabel = rr.rank === 'mars' ? ' (Марс)' : '';
    const bySurrenderLabel = rr.bySurrender ? ' — сдача' : '';
    push(
      'round_end',
      `Раунд ${rr.roundNumber}: победили ${getSideLabelRu(rr.winner)}${rankLabel}${bySurrenderLabel} (+${rr.pointsAwarded} очк.)`,
      rr.winner
    );
  }

  // Detect match_over
  if (next.status === 'match_over' && prev.status !== 'match_over') {
    const winner: Player =
      next.scores.white >= next.scores.black ? 'white' : 'black';
    const reasonLabel =
      next.winReason === 'surrender'
        ? ' (сдача соперника)'
        : next.winReason === 'timeout'
        ? ' (тайм-аут)'
        : '';
    push(
      'match_end',
      `Матч завершён: победили ${getSideLabelRu(winner)} (${next.scores.white}:${next.scores.black})${reasonLabel}`,
      winner
    );
  }

  return events;
}

export function computeSpectatorMatchTelemetry(
  roomDoc: FirestoreRoomDoc,
  walletMap: Record<string, WalletDoc>,
  defaultRakePercent: number = DEFAULT_RAKE_PERCENT,
  nowMs: number = Date.now()
): SpectatorMatchTelemetry {
  const hostSide: Player = roomDoc.hostSide === 'black' ? 'black' : 'white';
  const whiteUid = hostSide === 'white' ? roomDoc.hostUid : roomDoc.guestUid;
  const blackUid = hostSide === 'black' ? roomDoc.hostUid : roomDoc.guestUid;

  const whiteWallet = whiteUid ? walletMap[whiteUid] ?? null : null;
  const blackWallet = blackUid ? walletMap[blackUid] ?? null : null;

  const stake = normalizeStake(roomDoc.stake ?? 0);
  const pot = Math.max(
    0,
    Math.floor(roomDoc.pot ?? (roomDoc.guestUid ? stake * 2 : stake))
  );
  const rakePercent =
    PLATFORM_FEE_ENABLED && stake > 0
      ? typeof roomDoc.rakePercent === 'number' &&
        Number.isFinite(roomDoc.rakePercent)
        ? Math.max(0, Math.min(50, Math.round(roomDoc.rakePercent)))
        : defaultRakePercent
      : 0;
  const settlement = calculateMatchSettlement(pot, rakePercent);

  const turnDurationSec =
    typeof roomDoc.turnDurationSec === 'number' &&
    Number.isFinite(roomDoc.turnDurationSec) &&
    roomDoc.turnDurationSec > 0
      ? Math.round(roomDoc.turnDurationSec)
      : stake > 0
      ? 45
      : 60;

  const extractedTurnStart = extractAnyTimestampMs(
    roomDoc.turnStartedAt,
    roomDoc.turnStartedAtMs ?? undefined
  );
  const turnStartedAtMs = extractedTurnStart > 0 ? extractedTurnStart : null;

  const timer = computePaidTimerDisplay({
    status: roomDoc.status,
    stake,
    turnDurationSec,
    turnStartedAtMs,
    turnDeadline: roomDoc.turnDeadline ?? null,
    reserveBankMs: roomDoc.reserveBankMs,
    boardState: roomDoc.boardState,
    nowMs,
  });

  const buildSideInfo = (
    side: Player,
    uid: string | null,
    wallet: WalletDoc | null
  ): SpectatorSideInfo => {
    const player = roomDoc.players[side];
    const isHost = hostSide === side;
    const isJoined = isHost || Boolean(roomDoc.guestUid);
    const isActiveTurn =
      roomDoc.status === 'playing' &&
      roomDoc.boardState.turnPhase !== 'opening_roll' &&
      roomDoc.boardState.currentPlayer === side;
    const isOnClock = timer.activeSide === side;

    return {
      side,
      uid,
      player,
      isJoined,
      score: Math.max(0, Math.round(roomDoc.scores?.[side] ?? 0)),
      pipCount: getPipCount(roomDoc.boardState, side),
      borneOff: Math.max(0, Math.round(roomDoc.boardState.borneOff?.[side] ?? 0)),
      barCount: Math.max(0, Math.round(roomDoc.boardState.bar?.[side] ?? 0)),
      availableBalance: wallet ? Math.max(0, Math.round(wallet.balance)) : null,
      frozenBalance: wallet ? Math.max(0, Math.round(wallet.frozen)) : null,
      isActiveTurn,
      isOnClock,
    };
  };

  return {
    roomCode: roomDoc.roomCode,
    status: roomDoc.status,
    mode: roomDoc.mode,
    targetScore: roomDoc.targetScore,
    roundNumber: roomDoc.roundNumber,
    stake,
    pot,
    rakePercent,
    rakeAmount:
      PLATFORM_FEE_ENABLED &&
      typeof roomDoc.rakeAmount === 'number' &&
      roomDoc.payoutSettled
        ? Math.max(0, Math.round(roomDoc.rakeAmount))
        : settlement.rake,
    winAmount:
      PLATFORM_FEE_ENABLED &&
      typeof roomDoc.winAmount === 'number' &&
      roomDoc.payoutSettled
        ? Math.max(0, Math.round(roomDoc.winAmount))
        : settlement.winAmount,
    turnDurationSec,
    timer,
    white: buildSideInfo('white', whiteUid, whiteWallet),
    black: buildSideInfo('black', blackUid, blackWallet),
  };
}
