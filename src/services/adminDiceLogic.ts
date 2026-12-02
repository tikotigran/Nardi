import {
  clonePoints,
  resolveOpeningRollPair,
  rollSingleDie,
  startTurnWithDice,
} from '../game/rules';
import { AdminDiceRollMeta, GameState, Player } from '../game/types';

export interface AdminForcedDiceOptions {
  isAdmin: boolean;
  stake?: number;
  openingWinnerSide?: Player;
}

export function assertAdminDiceAccess(isAdmin: boolean): void {
  if (isAdmin !== true) {
    throw new Error(
      'Доступ запрещён: принудительный выбор кубиков доступен только администратору.'
    );
  }
}

export function assertAdminDiceAllowedForStake(stake?: number | null): void {
  const normalized =
    typeof stake === 'number' && Number.isFinite(stake) ? stake : 0;
  if (normalized > 0) {
    throw new Error(
      'Управление зарами запрещено на платных столах (ставка > 0).'
    );
  }
}

export function validateDieValue(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 6
  ) {
    throw new Error('Значение каждого кубика должно быть целым числом от 1 до 6.');
  }
  return value;
}

export function pickRandomDoubleDieValue(
  rollFn: () => number = rollSingleDie
): number {
  return validateDieValue(rollFn());
}

export function buildAdminDiceRollMeta(
  die1: number,
  die2: number,
  adminUid: string,
  nowMs: number = Date.now()
): AdminDiceRollMeta {
  const d1 = validateDieValue(die1);
  const d2 = validateDieValue(die2);
  const cleanUid = (adminUid || 'admin').trim().slice(0, 128) || 'admin';
  const randSuffix = Math.random().toString(36).slice(2, 6);
  return {
    rollId: `adm_${Math.round(nowMs)}_${randSuffix}`,
    dice: [d1, d2],
    isDouble: d1 === d2,
    byUid: cleanUid,
    atMs: Math.round(nowMs),
  };
}

/**
 * Applies admin-selected dice [die1, die2] to the current match turn.
 * Strictly guards against non-admin invocation and preserves full game invariants:
 * - Rewinds partial mid-turn moves via undoStack[0] so 15 checkers per side are preserved
 * - Produces 4 diceSlots on doubles (1-1..6-6) via startTurnWithDice
 * - Evaluates legal moves & sets 'moving' or 'no_moves' automatically
 */
export function applyAdminForcedDiceToBoard(
  board: GameState,
  die1: number,
  die2: number,
  options: AdminForcedDiceOptions
): GameState {
  assertAdminDiceAccess(options?.isAdmin === true);
  assertAdminDiceAllowedForStake(options?.stake);

  const d1 = validateDieValue(die1);
  const d2 = validateDieValue(die2);

  if (board.turnPhase === 'game_over' || board.winInfo) {
    throw new Error('Раунд уже завершён — нельзя задать кубики.');
  }

  let baseBoard = board;
  if (board.turnPhase === 'moving' && board.undoStack.length > 0) {
    const turnStartSnap = board.undoStack[0];
    baseBoard = {
      ...board,
      points: clonePoints(turnStartSnap.points),
      bar: { ...turnStartSnap.bar },
      borneOff: { ...turnStartSnap.borneOff },
      diceSlots: [],
      headMovesThisTurn: 0,
      undoStack: [],
      lastMove: turnStartSnap.lastMove ? { ...turnStartSnap.lastMove } : null,
      turnPhase: 'waiting_roll',
    };
  }

  if (baseBoard.turnPhase === 'opening_roll') {
    if (d1 !== d2) {
      return resolveOpeningRollPair(baseBoard, d1, d2);
    }
    // Admin explicitly forced a double ('Близнецы') on opening roll:
    // Start Turn 1 directly for the chosen/default starter with 4 double moves.
    const starter: Player =
      options.openingWinnerSide ??
      (baseBoard.currentPlayer === 'black' ? 'black' : 'white');
    return startTurnWithDice(
      {
        ...baseBoard,
        currentPlayer: starter,
        openingRoll: null,
      },
      d1,
      d2
    );
  }

  return startTurnWithDice(baseBoard, d1, d2);
}
