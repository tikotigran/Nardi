import { GameState, Player } from '../game/types';

export const INITIAL_WALLET_BALANCE = 1000;
export const REAL_INITIAL_WALLET_BALANCE = 0;
export const FAUCET_THRESHOLD = 100;
export const FAUCET_AMOUNT = 500;
export const DEFAULT_RAKE_PERCENT = 5;
export const PAID_TURN_DURATION_SEC = 45;
export const PAID_RESERVE_BANK_MS = 90_000;
export const MAX_STAKE_AMOUNT = 1_000_000;
export const STAKE_PRESETS = [0, 10, 50, 100, 250, 500] as const;

export function formatCoins(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  const absFormatted = Math.abs(safe)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return safe < 0 ? `-${absFormatted} 🪙` : `${absFormatted} 🪙`;
}

export function normalizeStake(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(MAX_STAKE_AMOUNT, Math.floor(raw)));
}

export interface SettlementResult {
  pot: number;
  rake: number;
  winAmount: number;
}

export function calculateMatchSettlement(
  pot: number,
  rakePercent: number = DEFAULT_RAKE_PERCENT
): SettlementResult {
  const safePot = Math.max(0, Math.floor(Number.isFinite(pot) ? pot : 0));
  const safePct = Math.max(0, Math.min(50, Math.floor(Number.isFinite(rakePercent) ? rakePercent : 0)));
  if (safePot <= 0) {
    return { pot: 0, rake: 0, winAmount: 0 };
  }
  const rake = Math.floor((safePot * safePct) / 100);
  const winAmount = Math.max(0, safePot - rake);
  return { pot: safePot, rake, winAmount };
}

export function getTurnDurationSecForStake(stake: number): number {
  return stake > 0 ? PAID_TURN_DURATION_SEC : 60;
}

export function createInitialReserveBankMs(stake: number): Record<Player, number> {
  const initial = stake > 0 ? PAID_RESERVE_BANK_MS : 0;
  return { white: initial, black: initial };
}

export function consumeTurnTimeFromReserve(params: {
  turnDurationSec: number;
  turnStartedAtMs: number;
  nowMs: number;
  currentReserveMs: number;
}): {
  elapsedMs: number;
  overrunMs: number;
  nextReserveMs: number;
  isTimedOut: boolean;
} {
  const turnLimitMs = Math.max(1000, params.turnDurationSec * 1000);
  const elapsedMs = Math.max(0, params.nowMs - params.turnStartedAtMs);
  const overrunMs = Math.max(0, elapsedMs - turnLimitMs);
  const currentReserve = Math.max(0, Math.floor(params.currentReserveMs));
  const nextReserveMs = Math.max(0, currentReserve - overrunMs);
  const isTimedOut = elapsedMs > turnLimitMs + currentReserve;

  return {
    elapsedMs,
    overrunMs,
    nextReserveMs,
    isTimedOut,
  };
}

/**
 * Returns which player side is currently on the clock.
 * During opening_roll, returns the side that still hasn't rolled if the other already rolled;
 * returns null if both or neither have rolled (no single staller).
 */
export function getActiveClockSide(boardState: GameState): Player | null {
  if (boardState.winInfo) return null;
  if (boardState.turnPhase === 'opening_roll') {
    const w = boardState.openingRoll?.whiteDie ?? null;
    const b = boardState.openingRoll?.blackDie ?? null;
    if (w === null && b !== null) return 'white';
    if (b === null && w !== null) return 'black';
    return null;
  }
  return boardState.currentPlayer;
}

export interface PaidTimerDisplay {
  activeSide: Player | null;
  turnSecondsLeft: number | null;
  inReserve: boolean;
  reserveSecondsLeft: Record<Player, number>;
  isTimedOut: boolean;
}

export function computePaidTimerDisplay(params: {
  status: string;
  stake: number;
  turnDurationSec: number;
  turnStartedAtMs: number | null | undefined;
  turnDeadline: number | null;
  reserveBankMs: Record<Player, number> | undefined;
  boardState: GameState;
  nowMs: number;
}): PaidTimerDisplay {
  const baseReserve = params.reserveBankMs ?? { white: 0, black: 0 };
  const activeSide =
    params.status === 'playing' ? getActiveClockSide(params.boardState) : null;

  const whiteSec = Math.max(0, Math.ceil(baseReserve.white / 1000));
  const blackSec = Math.max(0, Math.ceil(baseReserve.black / 1000));

  if (params.status !== 'playing' || !activeSide) {
    return {
      activeSide: null,
      turnSecondsLeft: null,
      inReserve: false,
      reserveSecondsLeft: { white: whiteSec, black: blackSec },
      isTimedOut: false,
    };
  }

  const startMs =
    params.turnStartedAtMs ??
    (params.turnDeadline !== null
      ? params.turnDeadline - params.turnDurationSec * 1000
      : null);

  if (startMs === null || !Number.isFinite(startMs)) {
    return {
      activeSide,
      turnSecondsLeft: params.turnDurationSec,
      inReserve: false,
      reserveSecondsLeft: { white: whiteSec, black: blackSec },
      isTimedOut: false,
    };
  }

  const turnLimitMs = params.turnDurationSec * 1000;
  const elapsedMs = Math.max(0, params.nowMs - startMs);
  const turnRemainingMs = Math.max(0, turnLimitMs - elapsedMs);
  const overrunMs = Math.max(0, elapsedMs - turnLimitMs);

  if (params.stake <= 0) {
    return {
      activeSide,
      turnSecondsLeft: Math.ceil(turnRemainingMs / 1000),
      inReserve: false,
      reserveSecondsLeft: { white: 0, black: 0 },
      isTimedOut: false,
    };
  }

  const currentSideReserve = Math.max(0, baseReserve[activeSide]);
  const remainingSideReserveMs = Math.max(0, currentSideReserve - overrunMs);
  const isTimedOut = elapsedMs > turnLimitMs + currentSideReserve;

  const nextReserveSeconds: Record<Player, number> = {
    white:
      activeSide === 'white'
        ? Math.ceil(remainingSideReserveMs / 1000)
        : whiteSec,
    black:
      activeSide === 'black'
        ? Math.ceil(remainingSideReserveMs / 1000)
        : blackSec,
  };

  return {
    activeSide,
    turnSecondsLeft: Math.ceil(turnRemainingMs / 1000),
    inReserve: turnRemainingMs === 0 && !isTimedOut,
    reserveSecondsLeft: nextReserveSeconds,
    isTimedOut,
  };
}
