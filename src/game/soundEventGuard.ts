import { GameState, OpeningRollState, Player } from './types';

/**
 * Compact value-based fingerprint of all checker positions on the board.
 * Identical across local optimistic states and deserialized Firestore echoes.
 */
export function buildBoardPiecesSignature(state: GameState): string {
  const parts: string[] = [];
  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt && pt.count > 0 && pt.owner) {
      parts.push(`${p}:${pt.owner === 'white' ? 'w' : 'b'}${pt.count}`);
    }
  }
  return `${parts.join(',')}|bar:${state.bar.white}/${state.bar.black}|off:${state.borneOff.white}/${state.borneOff.black}`;
}

/**
 * Returns true strictly when at least one checker changed position on the board,
 * bar, or bear-off tray between two consecutive GameStates.
 */
export function hasBoardPiecesChanged(
  prev: GameState | null | undefined,
  next: GameState | null | undefined
): boolean {
  if (!prev || !next) return false;
  return buildBoardPiecesSignature(prev) !== buildBoardPiecesSignature(next);
}

/**
 * Deterministic value-based identifier for a checker move state.
 * Stable across Firestore snapshots (which deserialize fresh object references for `lastMove`)
 * while distinguishing sequential moves, undos, and re-played moves after an undo.
 */
export function buildCheckerMoveSoundKey(state: GameState): string {
  const usedDice = state.diceSlots.reduce((acc, s) => acc + (s.used ? 1 : 0), 0);
  const lm = state.lastMove
    ? `${state.lastMove.from}->${state.lastMove.to}:${state.lastMove.dieValue}:${state.lastMove.isHit ? 1 : 0}`
    : 'none';
  return `t${state.turnNumber}:${state.currentPlayer}:${state.turnPhase}:u${state.undoStack.length}:d${usedDice}:${lm}:${buildBoardPiecesSignature(state)}`;
}

/**
 * Canonical event key for an opening_roll state.
 */
export function buildOpeningRollEventKey(
  roomCode: string,
  roundNumber: number,
  openingRoll: OpeningRollState | null | undefined
): string {
  const attempt = openingRoll?.attempt ?? 1;
  const w = openingRoll?.whiteDie ?? '_';
  const b = openingRoll?.blackDie ?? '_';
  const tie = openingRoll?.isTie ? 1 : 0;
  return `${roomCode}:r${roundNumber}:op:a${attempt}:w${w}:b${b}:tie${tie}`;
}

/**
 * Canonical event key for a normal/resolved dice roll state (moving or no_moves).
 */
export function buildDiceRollEventKey(
  roomCode: string,
  roundNumber: number,
  board: GameState
): string {
  const d0 = board.dice ? board.dice[0] : '_';
  const d1 = board.dice ? board.dice[1] : '_';
  const opAttempt = board.openingRoll ? `:op${board.openingRoll.attempt ?? 1}` : '';
  const seedPart =
    board.diceSeed != null || board.moveSeq != null
      ? `:ms${board.moveSeq ?? 0}:s${board.diceSeed ?? 0}`
      : '';
  return `${roomCode}:r${roundNumber}:t${board.turnNumber}:${board.currentPlayer}:${board.turnPhase}:${d0}-${d1}${opAttempt}${seedPart}`;
}

export interface OnlineDiceTransitionInput {
  roomCode: string;
  roundNumber: number;
  prevBoard: GameState;
  nextBoard: GameState;
  adminRollChanged: boolean;
  adminRollId?: string | null;
  lastHandledOpeningRollKey: string | null;
  lastHandledDiceRollKey: string | null;
}

export interface OnlineDiceTransitionDecision {
  kind:
    | 'none'
    | 'opening_die'
    | 'opening_resolved'
    | 'normal_roll'
    | 'admin_roll'
    | 'no_moves';
  animateOpeningSides: Player[];
  animateNormalDice: boolean;
  playDiceSound: boolean;
  playNoMovesSound: boolean;
  nextOpeningRollKey: string | null;
  nextDiceRollKey: string | null;
}

/**
 * Pure classifier for incoming online room snapshots (Firestore / local bus).
 * Ensures opening-roll single-die animations, tie resets, opening-roll resolutions,
 * normal rolls, and admin rolls fire strictly once per unique roll event — never on
 * Firestore echoes, serverTimestamp updates, or already-settled opening dice.
 */
export function classifyOnlineDiceTransition(
  input: OnlineDiceTransitionInput
): OnlineDiceTransitionDecision {
  const {
    roomCode,
    roundNumber,
    prevBoard,
    nextBoard,
    adminRollChanged,
    adminRollId,
    lastHandledOpeningRollKey,
    lastHandledDiceRollKey,
  } = input;

  const noop = (
    nextOpeningRollKey: string | null = lastHandledOpeningRollKey,
    nextDiceRollKey: string | null = lastHandledDiceRollKey
  ): OnlineDiceTransitionDecision => ({
    kind: 'none',
    animateOpeningSides: [],
    animateNormalDice: false,
    playDiceSound: false,
    playNoMovesSound: false,
    nextOpeningRollKey,
    nextDiceRollKey,
  });

  if (adminRollChanged && adminRollId) {
    const adminKey = `${roomCode}:r${roundNumber}:admin:${adminRollId}`;
    if (lastHandledDiceRollKey === adminKey) {
      return noop();
    }
    return {
      kind: 'admin_roll',
      animateOpeningSides: [],
      animateNormalDice: true,
      playDiceSound: true,
      playNoMovesSound: false,
      nextOpeningRollKey: lastHandledOpeningRollKey,
      nextDiceRollKey: adminKey,
    };
  }

  if (nextBoard.turnPhase === 'opening_roll') {
    const nextOp = nextBoard.openingRoll ?? null;
    const openingKey = buildOpeningRollEventKey(roomCode, roundNumber, nextOp);

    if (openingKey === lastHandledOpeningRollKey) {
      return noop(openingKey, lastHandledDiceRollKey);
    }

    const whiteDie = nextOp?.whiteDie ?? null;
    const blackDie = nextOp?.blackDie ?? null;

    // Tie reset or fresh opening phase with no dice rolled yet -> record key silently, never roll/sound
    if (whiteDie === null && blackDie === null) {
      return noop(openingKey, lastHandledDiceRollKey);
    }

    const prevOp = prevBoard.openingRoll ?? null;
    const sameAttempt =
      prevBoard.turnPhase === 'opening_roll' &&
      (prevOp?.attempt ?? 1) === (nextOp?.attempt ?? 1);

    const animateOpeningSides: Player[] = [];
    if (whiteDie !== null && (!sameAttempt || (prevOp?.whiteDie ?? null) === null)) {
      animateOpeningSides.push('white');
    }
    if (blackDie !== null && (!sameAttempt || (prevOp?.blackDie ?? null) === null)) {
      animateOpeningSides.push('black');
    }

    if (animateOpeningSides.length === 0) {
      return noop(openingKey, lastHandledDiceRollKey);
    }

    return {
      kind: 'opening_die',
      animateOpeningSides,
      animateNormalDice: false,
      playDiceSound: true,
      playNoMovesSound: false,
      nextOpeningRollKey: openingKey,
      nextDiceRollKey: lastHandledDiceRollKey,
    };
  }

  if (nextBoard.turnPhase === 'no_moves') {
    const noMovesKey = buildDiceRollEventKey(roomCode, roundNumber, nextBoard);
    if (noMovesKey === lastHandledDiceRollKey) {
      return noop();
    }
    const isFreshNoMoves =
      prevBoard.turnPhase !== 'no_moves' ||
      prevBoard.turnNumber !== nextBoard.turnNumber;
    if (!isFreshNoMoves) {
      return noop(lastHandledOpeningRollKey, noMovesKey);
    }
    return {
      kind: 'no_moves',
      animateOpeningSides: [],
      animateNormalDice: false,
      playDiceSound: false,
      playNoMovesSound: true,
      nextOpeningRollKey: lastHandledOpeningRollKey,
      nextDiceRollKey: noMovesKey,
    };
  }

  if (nextBoard.dice && nextBoard.turnPhase === 'moving') {
    const diceKey = buildDiceRollEventKey(roomCode, roundNumber, nextBoard);
    const resolvedOpeningKey = nextBoard.openingRoll
      ? buildOpeningRollEventKey(roomCode, roundNumber, nextBoard.openingRoll)
      : lastHandledOpeningRollKey;

    if (diceKey === lastHandledDiceRollKey) {
      return noop(resolvedOpeningKey, diceKey);
    }

    const isFreshRoll =
      prevBoard.turnPhase === 'waiting_roll' ||
      prevBoard.turnPhase === 'opening_roll' ||
      prevBoard.turnNumber !== nextBoard.turnNumber;

    if (!isFreshRoll) {
      return noop(resolvedOpeningKey, diceKey);
    }

    return {
      kind:
        prevBoard.turnPhase === 'opening_roll'
          ? 'opening_resolved'
          : 'normal_roll',
      animateOpeningSides: [],
      animateNormalDice: true,
      playDiceSound: true,
      playNoMovesSound: false,
      nextOpeningRollKey: resolvedOpeningKey,
      nextDiceRollKey: diceKey,
    };
  }

  return noop();
}
