import {
  DieSlot,
  GameConfig,
  GameMode,
  GameState,
  MoveOption,
  MoveStep,
  OpeningRollState,
  Player,
  PointData,
  TurnSnapshot,
  VictoryRank,
  WinInfo,
} from './types';

export function otherPlayer(player: Player): Player {
  return player === 'white' ? 'black' : 'white';
}

export function createEmptyPoints(): PointData[] {
  return Array.from({ length: 25 }, () => ({ owner: null, count: 0 }));
}

export function clonePoints(points: PointData[]): PointData[] {
  return points.map((p) => ({ owner: p.owner, count: p.count }));
}

export function createInitialPoints(mode: GameMode): PointData[] {
  const points = createEmptyPoints();

  if (mode === 'short') {
    // White moves 24 -> 1 (Home 1..6)
    points[24] = { owner: 'white', count: 2 };
    points[13] = { owner: 'white', count: 5 };
    points[8] = { owner: 'white', count: 3 };
    points[6] = { owner: 'white', count: 5 };

    // Black moves 1 -> 24 (Home 19..24)
    points[1] = { owner: 'black', count: 2 };
    points[12] = { owner: 'black', count: 5 };
    points[17] = { owner: 'black', count: 3 };
    points[19] = { owner: 'black', count: 5 };
  } else {
    // Long Narde: both move counter-clockwise (decreasing point index wrapping 1 -> 24)
    // White Head: 24 (Home 1..6)
    points[24] = { owner: 'white', count: 15 };
    // Black Head: 12 (Home 13..18)
    points[12] = { owner: 'black', count: 15 };
  }

  return points;
}

export function createInitialGameState(
  config: GameConfig,
  options?: { startingPlayer?: Player }
): GameState {
  const startingPlayer = options?.startingPlayer;
  const hasPresetStarter =
    startingPlayer === 'white' || startingPlayer === 'black';

  return {
    config,
    points: createInitialPoints(config.mode),
    bar: { white: 0, black: 0 },
    borneOff: { white: 0, black: 0 },
    currentPlayer: hasPresetStarter ? startingPlayer : 'white',
    turnPhase: hasPresetStarter ? 'waiting_roll' : 'opening_roll',
    dice: null,
    diceSlots: [],
    openingRoll: hasPresetStarter
      ? null
      : {
          whiteDie: null,
          blackDie: null,
          isTie: false,
          attempt: 1,
        },
    isFirstTurnForPlayer: { white: true, black: true },
    headMovesThisTurn: 0,
    undoStack: [],
    turnNumber: 1,
    lastMove: null,
    winInfo: null,
  };
}

export function getHeadPoint(player: Player): number {
  return player === 'white' ? 24 : 12;
}

/**
 * Remaining distance to bear off (1..24) for a checker on point `point`.
 * - In Short Backgammon: White moves 24->1, Black moves 1->24.
 * - In Long Narde: White moves 24->1, Black moves 12->1->24->13.
 */
export function getRemainingDistance(
  mode: GameMode,
  player: Player,
  point: number
): number {
  if (mode === 'short') {
    return player === 'white' ? point : 25 - point;
  }
  // Long Narde
  if (player === 'white') {
    return point;
  }
  return point <= 12 ? point + 12 : point - 12;
}

/**
 * Converts a player's remaining distance (1..24) back to board point (1..24).
 */
export function distanceToPoint(
  mode: GameMode,
  player: Player,
  remaining: number
): number {
  if (mode === 'short') {
    return player === 'white' ? remaining : 25 - remaining;
  }
  if (player === 'white') {
    return remaining;
  }
  return remaining <= 12 ? remaining + 12 : remaining - 12;
}

export function isPointInHome(
  mode: GameMode,
  player: Player,
  point: number
): boolean {
  return getRemainingDistance(mode, player, point) <= 6;
}

export function getHomePoints(mode: GameMode, player: Player): number[] {
  if (mode === 'short') {
    return player === 'white' ? [1, 2, 3, 4, 5, 6] : [19, 20, 21, 22, 23, 24];
  }
  return player === 'white' ? [1, 2, 3, 4, 5, 6] : [13, 14, 15, 16, 17, 18];
}

export function getPipCount(state: GameState, player: Player): number {
  let total = state.bar[player] * 25;
  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt.owner === player && pt.count > 0) {
      total += pt.count * getRemainingDistance(state.config.mode, player, p);
    }
  }
  return total;
}

export function allCheckersInHome(
  points: PointData[],
  bar: Record<Player, number>,
  mode: GameMode,
  player: Player
): boolean {
  if (bar[player] > 0) return false;
  for (let p = 1; p <= 24; p++) {
    const pt = points[p];
    if (pt.owner === player && pt.count > 0) {
      if (getRemainingDistance(mode, player, p) > 6) {
        return false;
      }
    }
  }
  return true;
}

export function getHighestOccupiedDistanceInHome(
  points: PointData[],
  mode: GameMode,
  player: Player
): number {
  let maxDist = 0;
  for (let p = 1; p <= 24; p++) {
    const pt = points[p];
    if (pt.owner === player && pt.count > 0) {
      const dist = getRemainingDistance(mode, player, p);
      if (dist <= 6 && dist > maxDist) {
        maxDist = dist;
      }
    }
  }
  return maxDist;
}

export function getMaxHeadMovesAllowed(state: GameState, player: Player): number {
  if (state.config.mode !== 'long') return Infinity;
  if (!state.dice) return 1;
  const [d1, d2] = state.dice;
  if (
    state.isFirstTurnForPlayer[player] &&
    d1 === d2 &&
    (d1 === 6 || d1 === 4 || d1 === 3)
  ) {
    return 2;
  }
  return 1;
}

/**
 * Checks Long Narde 6-in-a-row block rule:
 * A player may NOT form 6+ consecutive points of their own checkers
 * if there are NO opponent checkers ahead of that block (towards opponent's home/off).
 */
export function violatesSixBlock(
  points: PointData[],
  borneOff: Record<Player, number>,
  movingPlayer: Player
): boolean {
  const opp = otherPlayer(movingPlayer);
  // If opponent already bore off at least 1 checker, they are not trapped behind a block.
  if (borneOff[opp] > 0) return false;

  // Traverse all 24 points in the opponent's direction of travel:
  // from opp's farthest point (oppRemaining = 24) down to opp's closest point (oppRemaining = 1).
  let streak = 0;
  for (let oppRem = 24; oppRem >= 1; oppRem--) {
    const ptIndex = distanceToPoint('long', opp, oppRem);
    const pt = points[ptIndex];

    if (pt.owner === movingPlayer && pt.count > 0) {
      streak++;
      if (streak >= 6) {
        // Check if opponent has any checker strictly ahead (oppRemAhead < oppRem)
        let oppAhead = false;
        for (let aheadRem = oppRem - 1; aheadRem >= 1; aheadRem--) {
          const aheadIdx = distanceToPoint('long', opp, aheadRem);
          if (points[aheadIdx].owner === opp && points[aheadIdx].count > 0) {
            oppAhead = true;
            break;
          }
        }
        if (!oppAhead) {
          return true;
        }
      }
    } else {
      streak = 0;
    }
  }

  return false;
}

function canLandOnPoint(
  points: PointData[],
  mode: GameMode,
  player: Player,
  targetPoint: number
): { allowed: boolean; isHit: boolean } {
  const pt = points[targetPoint];
  if (pt.count === 0 || !pt.owner || pt.owner === player) {
    return { allowed: true, isHit: false };
  }
  if (mode === 'short') {
    if (pt.count === 1) {
      return { allowed: true, isHit: true };
    }
    return { allowed: false, isHit: false };
  }
  // Long Narde: cannot land on any point occupied by opponent
  return { allowed: false, isHit: false };
}

/**
 * Generates raw candidate single-die moves without checking future dice maximization.
 */
export function getRawMovesForDieSlot(
  state: GameState,
  player: Player,
  dieSlotIndex: number
): MoveStep[] {
  const slot = state.diceSlots[dieSlotIndex];
  if (!slot || slot.used) return [];

  const die = slot.value;
  const mode = state.config.mode;
  const moves: MoveStep[] = [];

  // 1. Short Backgammon: Bar re-entry has absolute priority
  if (mode === 'short' && state.bar[player] > 0) {
    const entryRemaining = 25 - die; // entering into opponent's home: distance 24..19
    const targetPoint = distanceToPoint('short', player, entryRemaining);
    const { allowed, isHit } = canLandOnPoint(
      state.points,
      'short',
      player,
      targetPoint
    );
    if (allowed) {
      moves.push({
        from: 'bar',
        to: targetPoint,
        dieValue: die,
        dieSlotIndex,
        isHit,
      });
    }
    return moves;
  }

  const canBearOff = allCheckersInHome(state.points, state.bar, mode, player);
  const highestDistInHome = canBearOff
    ? getHighestOccupiedDistanceInHome(state.points, mode, player)
    : 0;

  const headPoint = getHeadPoint(player);
  const maxHeadMoves = getMaxHeadMovesAllowed(state, player);

  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt.owner !== player || pt.count <= 0) continue;

    // Long Narde Head rule
    if (mode === 'long' && p === headPoint && state.headMovesThisTurn >= maxHeadMoves) {
      continue;
    }

    const rem = getRemainingDistance(mode, player, p);
    const newRem = rem - die;

    if (newRem > 0) {
      const targetPoint = distanceToPoint(mode, player, newRem);
      const { allowed, isHit } = canLandOnPoint(
        state.points,
        mode,
        player,
        targetPoint
      );
      if (!allowed) continue;

      if (mode === 'long') {
        // Test 6-block rule on resulting board
        const nextPoints = clonePoints(state.points);
        nextPoints[p].count -= 1;
        if (nextPoints[p].count === 0) nextPoints[p].owner = null;
        nextPoints[targetPoint] = {
          owner: player,
          count: nextPoints[targetPoint].count + 1,
        };
        if (violatesSixBlock(nextPoints, state.borneOff, player)) {
          continue;
        }
      }

      moves.push({
        from: p,
        to: targetPoint,
        dieValue: die,
        dieSlotIndex,
        isHit,
      });
    } else if (canBearOff) {
      // Exact bear off OR higher die when no checker sits on a higher home point
      if (newRem === 0 || rem === highestDistInHome) {
        moves.push({
          from: p,
          to: 'off',
          dieValue: die,
          dieSlotIndex,
          isHit: false,
        });
      }
    }
  }

  return moves;
}

/**
 * Pure transition of a single MoveStep (without mutating input state).
 */
export function applyStepPure(state: GameState, step: MoveStep): GameState {
  const player = state.currentPlayer;
  const opp = otherPlayer(player);
  const nextPoints = clonePoints(state.points);
  const nextBar = { ...state.bar };
  const nextBorneOff = { ...state.borneOff };
  const nextDiceSlots = state.diceSlots.map((s, idx) =>
    idx === step.dieSlotIndex ? { ...s, used: true } : { ...s }
  );

  // Remove from source
  if (step.from === 'bar') {
    nextBar[player] -= 1;
  } else {
    nextPoints[step.from].count -= 1;
    if (nextPoints[step.from].count === 0) {
      nextPoints[step.from].owner = null;
    }
  }

  // Place on destination
  if (step.to === 'off') {
    nextBorneOff[player] += 1;
  } else {
    if (step.isHit && nextPoints[step.to].owner === opp) {
      nextPoints[step.to] = { owner: player, count: 1 };
      nextBar[opp] += 1;
    } else {
      nextPoints[step.to] = {
        owner: player,
        count: nextPoints[step.to].count + 1,
      };
    }
  }

  const headPoint = getHeadPoint(player);
  const nextHeadMoves =
    state.config.mode === 'long' && step.from === headPoint
      ? state.headMovesThisTurn + 1
      : state.headMovesThisTurn;

  return {
    ...state,
    points: nextPoints,
    bar: nextBar,
    borneOff: nextBorneOff,
    diceSlots: nextDiceSlots,
    headMovesThisTurn: nextHeadMoves,
    lastMove: step,
  };
}

function getUnusedUniqueDieSlots(diceSlots: DieSlot[]): number[] {
  const seenValues = new Set<number>();
  const indices: number[] = [];
  for (let i = 0; i < diceSlots.length; i++) {
    if (!diceSlots[i].used && !seenValues.has(diceSlots[i].value)) {
      seenValues.add(diceSlots[i].value);
      indices.push(i);
    }
  }
  return indices;
}

function boardSignature(state: GameState): string {
  const pts = state.points
    .slice(1)
    .map((p) => (p.count === 0 ? '0' : `${p.owner === 'white' ? 'w' : 'b'}${p.count}`))
    .join(',');
  return `${pts}|${state.bar.white},${state.bar.black}|${state.borneOff.white},${state.borneOff.black}|${state.headMovesThisTurn}`;
}

/**
 * Computes the maximum number of remaining dice usable from `state`.
 */
function maxUsableDiceFrom(
  state: GameState,
  targetCap: number,
  memo: Map<string, number>
): number {
  const remainingCount = state.diceSlots.filter((s) => !s.used).length;
  if (remainingCount === 0) return 0;
  if (state.borneOff[state.currentPlayer] === 15) return 0;

  const sig =
    boardSignature(state) +
    '|' +
    state.diceSlots
      .filter((s) => !s.used)
      .map((s) => s.value)
      .sort()
      .join(',');
  const cached = memo.get(sig);
  if (cached !== undefined) return cached;

  const uniqueSlotIndices = getUnusedUniqueDieSlots(state.diceSlots);
  let best = 0;

  for (const slotIdx of uniqueSlotIndices) {
    const candidates = getRawMovesForDieSlot(state, state.currentPlayer, slotIdx);
    for (const move of candidates) {
      const nextState = applyStepPure(state, move);
      const sub = 1 + maxUsableDiceFrom(nextState, targetCap - 1, memo);
      if (sub > best) best = sub;
      if (best >= targetCap) {
        memo.set(sig, best);
        return best;
      }
    }
  }

  memo.set(sig, best);
  return best;
}

/**
 * Returns all strictly legal next MoveSteps from the current state,
 * enforcing:
 * 1. Maximum number of dice must be played if possible.
 * 2. If only 1 of 2 distinct dice can be played (max = 1), and both are individually
 *    playable, only the larger die is legal.
 */
export function getLegalNextSteps(state: GameState): MoveStep[] {
  if (state.turnPhase !== 'moving' || !state.dice) return [];
  if (state.borneOff[state.currentPlayer] === 15) return [];

  const unusedCount = state.diceSlots.filter((s) => !s.used).length;
  if (unusedCount === 0) return [];

  const memo = new Map<string, number>();
  const uniqueSlotIndices = getUnusedUniqueDieSlots(state.diceSlots);

  const stepDepthPairs: { step: MoveStep; totalUsable: number }[] = [];
  let globalMax = 0;

  for (const slotIdx of uniqueSlotIndices) {
    const candidates = getRawMovesForDieSlot(state, state.currentPlayer, slotIdx);
    for (const step of candidates) {
      const nextState = applyStepPure(state, step);
      const totalUsable = 1 + maxUsableDiceFrom(nextState, unusedCount - 1, memo);
      if (totalUsable > globalMax) globalMax = totalUsable;
      stepDepthPairs.push({ step, totalUsable });
    }
  }

  if (globalMax === 0) return [];

  let filtered = stepDepthPairs
    .filter((item) => item.totalUsable === globalMax)
    .map((item) => item.step);

  // Larger-die rule: when 2 distinct unused dice remain, globalMax === 1,
  // and moves exist for both die values, force the larger die value.
  if (globalMax === 1 && uniqueSlotIndices.length === 2) {
    const distinctValues = new Set(filtered.map((s) => s.dieValue));
    if (distinctValues.size === 2) {
      const maxDie = Math.max(...distinctValues);
      filtered = filtered.filter((s) => s.dieValue === maxDie);
    }
  }

  return filtered;
}

/**
 * Computes all single-step and multi-step (chained) legal move options
 * for a single selected checker starting at `source`.
 * Every intermediate step is validated by `getLegalNextSteps`, preserving
 * Bar priority, Head rule, 6-block rule, hitting intermediate blots, and max-dice usage.
 */
export function getLegalMoveOptionsForSource(
  state: GameState,
  source: number | 'bar'
): MoveOption[] {
  if (state.turnPhase !== 'moving' || !state.dice) return [];
  if (state.borneOff[state.currentPlayer] === 15) return [];

  const byTarget = new Map<number | 'off', MoveOption>();

  function dfs(
    currentState: GameState,
    currentPos: number | 'bar',
    path: MoveStep[],
    totalDie: number,
    hitsCount: number
  ) {
    const legal = getLegalNextSteps(currentState).filter(
      (s) => s.from === currentPos
    );

    for (const step of legal) {
      const nextPath = [...path, step];
      const nextTotal = totalDie + step.dieValue;
      const nextHits = hitsCount + (step.isHit ? 1 : 0);

      const candidate: MoveOption = {
        from: source,
        to: step.to,
        steps: nextPath,
        totalDieValue: nextTotal,
        hitsCount: nextHits,
      };

      const existing = byTarget.get(step.to);
      if (!existing) {
        byTarget.set(step.to, candidate);
      } else {
        // Prefer hitting intermediate/final blots, then fewer steps (or larger first die)
        if (
          candidate.hitsCount > existing.hitsCount ||
          (candidate.hitsCount === existing.hitsCount &&
            candidate.steps.length < existing.steps.length)
        ) {
          byTarget.set(step.to, candidate);
        }
      }

      if (step.to !== 'off') {
        const nextState = applyStepPure(currentState, step);
        dfs(nextState, step.to, nextPath, nextTotal, nextHits);
      }
    }
  }

  dfs(state, source, [], 0, 0);
  return Array.from(byTarget.values());
}

/**
 * Applies a sequence of 1..N MoveSteps as a single atomic Undo entry.
 */
export function applyMoveSequence(
  state: GameState,
  steps: MoveStep[]
): GameState {
  if (steps.length === 0) return state;

  const snapshot: TurnSnapshot = {
    points: clonePoints(state.points),
    bar: { ...state.bar },
    borneOff: { ...state.borneOff },
    diceSlots: state.diceSlots.map((s) => ({ ...s })),
    headMovesThisTurn: state.headMovesThisTurn,
    lastMove: state.lastMove,
  };

  let current = state;
  for (const step of steps) {
    current = applyStepPure(current, step);
    if (current.borneOff[current.currentPlayer] >= 15) {
      break;
    }
  }

  const winInfo = evaluateWinCondition(current);
  const nextMoveSeq = (state.moveSeq ?? 0) + 1;
  if (winInfo) {
    return {
      ...current,
      moveSeq: nextMoveSeq,
      undoStack: [...state.undoStack, snapshot],
      turnPhase: 'game_over',
      winInfo,
    };
  }

  return {
    ...current,
    moveSeq: nextMoveSeq,
    undoStack: [...state.undoStack, snapshot],
  };
}

/**
 * Applies a player-selected MoveStep and pushes an undo snapshot onto `undoStack`.
 */
export function applyMoveStep(state: GameState, step: MoveStep): GameState {
  return applyMoveSequence(state, [step]);
}

export function undoLastMoveStep(state: GameState): GameState {
  if (state.undoStack.length === 0) return state;
  const lastSnap = state.undoStack[state.undoStack.length - 1];
  return {
    ...state,
    moveSeq: (state.moveSeq ?? 0) + 1,
    points: clonePoints(lastSnap.points),
    bar: { ...lastSnap.bar },
    borneOff: { ...lastSnap.borneOff },
    diceSlots: lastSnap.diceSlots.map((s) => ({ ...s })),
    headMovesThisTurn: lastSnap.headMovesThisTurn,
    lastMove: lastSnap.lastMove,
    undoStack: state.undoStack.slice(0, -1),
    turnPhase: 'moving',
    winInfo: null,
  };
}

export function startTurnWithDice(
  state: GameState,
  d1: number,
  d2: number
): GameState {
  const diceSlots: DieSlot[] =
    d1 === d2
      ? [
          { value: d1, used: false },
          { value: d1, used: false },
          { value: d1, used: false },
          { value: d1, used: false },
        ]
      : [
          { value: d1, used: false },
          { value: d2, used: false },
        ];

  const nextState: GameState = {
    ...state,
    dice: [d1, d2],
    diceSlots,
    diceSeed: generateDiceSeed(),
    moveSeq: (state.moveSeq ?? 0) + 1,
    headMovesThisTurn: 0,
    undoStack: [],
    turnPhase: 'moving',
    lastMove: null,
  };

  const legal = getLegalNextSteps(nextState);
  if (legal.length === 0) {
    return {
      ...nextState,
      turnPhase: 'no_moves',
    };
  }

  return nextState;
}

const MAX_FAIR_UINT32 = 4294967292; // 2^32 - (2^32 % 6)

function getCryptoRandomValues(
  buf: Uint32Array<ArrayBuffer>
): Uint32Array<ArrayBuffer> {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(buf);
  }
  throw new Error('Web Crypto API (crypto.getRandomValues) is unavailable');
}

function drawFairDieFromUint32(initialValue?: number): number {
  const retryBuf: Uint32Array<ArrayBuffer> = new Uint32Array(1);
  let candidate = initialValue;
  while (candidate === undefined || candidate >= MAX_FAIR_UINT32) {
    getCryptoRandomValues(retryBuf);
    candidate = retryBuf[0];
  }
  return (candidate % 6) + 1;
}

export function rollSingleDie(): number {
  const buf: Uint32Array<ArrayBuffer> = new Uint32Array(2);
  getCryptoRandomValues(buf);
  return drawFairDieFromUint32(buf[0]);
}

export function rollDicePair(): [number, number] {
  const buf: Uint32Array<ArrayBuffer> = new Uint32Array(2);
  getCryptoRandomValues(buf);
  const d1 = drawFairDieFromUint32(buf[0]);
  const d2 = drawFairDieFromUint32(buf[1]);
  return [d1, d2];
}

export function generateDiceSeed(): number {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const buf: Uint32Array<ArrayBuffer> = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return (buf[0] >>> 0) || 1;
  }
  return Math.max(1, Math.floor(Math.random() * 0xffffffff) >>> 0);
}

export function resolveOpeningRollPair(
  state: GameState,
  whiteDie: number,
  blackDie: number,
  attemptOverride?: number
): GameState {
  const attempt = attemptOverride ?? state.openingRoll?.attempt ?? 1;

  if (whiteDie === blackDie) {
    return {
      ...state,
      turnPhase: 'opening_roll',
      dice: [whiteDie, blackDie],
      diceSlots: [],
      diceSeed: generateDiceSeed(),
      moveSeq: (state.moveSeq ?? 0) + 1,
      openingRoll: {
        whiteDie,
        blackDie,
        isTie: true,
        attempt,
      },
    };
  }

  const winner: Player = whiteDie > blackDie ? 'white' : 'black';
  const [firstDie, secondDie]: [number, number] =
    winner === 'white' ? [whiteDie, blackDie] : [blackDie, whiteDie];

  return startTurnWithDice(
    {
      ...state,
      currentPlayer: winner,
      openingRoll: {
        whiteDie,
        blackDie,
        isTie: false,
        attempt,
      },
    },
    firstDie,
    secondDie
  );
}

export function submitOpeningDie(
  state: GameState,
  side: Player,
  dieValue: number
): GameState {
  if (state.turnPhase !== 'opening_roll') return state;
  const currentOpening: OpeningRollState = state.openingRoll ?? {
    whiteDie: null,
    blackDie: null,
    isTie: false,
    attempt: 1,
  };
  if (currentOpening.isTie) return state;
  if (side === 'white' && currentOpening.whiteDie !== null) return state;
  if (side === 'black' && currentOpening.blackDie !== null) return state;

  const whiteDie = side === 'white' ? dieValue : currentOpening.whiteDie;
  const blackDie = side === 'black' ? dieValue : currentOpening.blackDie;

  if (whiteDie === null || blackDie === null) {
    return {
      ...state,
      diceSeed: generateDiceSeed(),
      moveSeq: (state.moveSeq ?? 0) + 1,
      openingRoll: {
        whiteDie,
        blackDie,
        isTie: false,
        attempt: currentOpening.attempt,
      },
    };
  }

  return resolveOpeningRollPair(state, whiteDie, blackDie, currentOpening.attempt);
}

export function resetOpeningTie(state: GameState): GameState {
  if (state.turnPhase !== 'opening_roll' || !state.openingRoll?.isTie) {
    return state;
  }
  return {
    ...state,
    dice: null,
    diceSlots: [],
    diceSeed: null,
    moveSeq: (state.moveSeq ?? 0) + 1,
    openingRoll: {
      whiteDie: null,
      blackDie: null,
      isTie: false,
      attempt: (state.openingRoll.attempt ?? 1) + 1,
    },
  };
}

export function isTurnComplete(state: GameState): boolean {
  if (state.turnPhase === 'game_over') return true;
  if (state.turnPhase !== 'moving') return false;
  return getLegalNextSteps(state).length === 0;
}

export function confirmTurn(state: GameState): GameState {
  const finishedPlayer = state.currentPlayer;
  const nextPlayer = otherPlayer(finishedPlayer);

  return {
    ...state,
    currentPlayer: nextPlayer,
    turnPhase: 'waiting_roll',
    dice: null,
    diceSlots: [],
    diceSeed: null,
    moveSeq: (state.moveSeq ?? 0) + 1,
    openingRoll: null,
    isFirstTurnForPlayer: {
      ...state.isFirstTurnForPlayer,
      [finishedPlayer]: false,
    },
    headMovesThisTurn: 0,
    undoStack: [],
    turnNumber: state.turnNumber + 1,
  };
}

export function evaluateWinCondition(state: GameState): WinInfo | null {
  for (const player of ['white', 'black'] as Player[]) {
    if (state.borneOff[player] >= 15) {
      const loser = otherPlayer(player);
      const loserBorneOff = state.borneOff[loser];
      const loserPipCount = getPipCount(state, loser);

      const rank: VictoryRank = loserBorneOff === 0 ? 'mars' : 'oin';

      return {
        winner: player,
        rank,
        loserBorneOff,
        loserPipCount,
      };
    }
  }
  return null;
}

export function getVictoryRankLabel(rank: VictoryRank): string {
  switch (rank) {
    case 'oin':
      return 'Обычная победа';
    case 'mars':
      return 'Марс (двойная победа)';
  }
}
