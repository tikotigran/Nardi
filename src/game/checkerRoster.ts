import { CheckerLocation } from './checkerAnimation';
import { GameState, Player } from './types';

export const CHECKERS_PER_PLAYER = 15;

export interface CheckerPieceIdentity {
  id: string;
  owner: Player;
  loc: CheckerLocation;
  stackIndex: number;
}

export interface CheckerRosterTransition {
  roster: CheckerPieceIdentity[];
  movedIds: Set<string>;
}

function makeSlotKey(loc: CheckerLocation, stackIndex: number): string {
  return `${String(loc)}:${stackIndex}`;
}

function collectOwnerSlots(
  state: GameState,
  owner: Player
): Array<{ loc: CheckerLocation; stackIndex: number }> {
  const slots: Array<{ loc: CheckerLocation; stackIndex: number }> = [];

  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt && pt.owner === owner && pt.count > 0) {
      for (let i = 0; i < pt.count; i++) {
        slots.push({ loc: p, stackIndex: i });
      }
    }
  }

  const barCount = Math.max(0, state.bar[owner] ?? 0);
  for (let i = 0; i < barCount; i++) {
    slots.push({ loc: 'bar', stackIndex: i });
  }

  const offCount = Math.max(0, state.borneOff[owner] ?? 0);
  for (let i = 0; i < offCount; i++) {
    slots.push({ loc: 'off', stackIndex: i });
  }

  return slots;
}

function createOwnerRoster(state: GameState, owner: Player): CheckerPieceIdentity[] {
  const slots = collectOwnerSlots(state, owner);
  const result: CheckerPieceIdentity[] = [];

  for (let i = 0; i < CHECKERS_PER_PLAYER; i++) {
    const slot = slots[i] ?? { loc: 'off' as const, stackIndex: i };
    result.push({
      id: `${owner}-${i}`,
      owner,
      loc: slot.loc,
      stackIndex: slot.stackIndex,
    });
  }

  return result;
}

/**
 * Builds the deterministic 30-checker roster (white-0..14, black-0..14)
 * for an initial board state or after a hard reset/mode switch.
 */
export function createCheckerRoster(state: GameState): CheckerPieceIdentity[] {
  return [
    ...createOwnerRoster(state, 'white'),
    ...createOwnerRoster(state, 'black'),
  ];
}

function reconcileOwnerRoster(
  prevOwnerPieces: CheckerPieceIdentity[],
  state: GameState,
  owner: Player
): CheckerRosterTransition {
  const targetSlots = collectOwnerSlots(state, owner);
  const needed = new Map<string, { loc: CheckerLocation; stackIndex: number }>();

  for (let i = 0; i < Math.min(CHECKERS_PER_PLAYER, targetSlots.length); i++) {
    const s = targetSlots[i];
    needed.set(makeSlotKey(s.loc, s.stackIndex), s);
  }
  // Defensive fallback if an impossible state ever had < 15 checkers
  for (let i = targetSlots.length; i < CHECKERS_PER_PLAYER; i++) {
    const fallback = { loc: 'off' as const, stackIndex: i };
    needed.set(makeSlotKey(fallback.loc, fallback.stackIndex), fallback);
  }

  // Index previous pieces by ID so output order stays stable across renders
  const prevById = new Map<string, CheckerPieceIdentity>();
  for (const piece of prevOwnerPieces) {
    prevById.set(piece.id, piece);
  }

  const orderedPrev: CheckerPieceIdentity[] = [];
  for (let i = 0; i < CHECKERS_PER_PLAYER; i++) {
    const id = `${owner}-${i}`;
    orderedPrev.push(
      prevById.get(id) ?? { id, owner, loc: 'off', stackIndex: i }
    );
  }

  const assignedById = new Map<string, CheckerPieceIdentity>();
  const movedIds = new Set<string>();
  const unmatchedIds: CheckerPieceIdentity[] = [];

  // Pass 1: keep every unmoved checker strictly pinned to its exact (loc, stackIndex)
  for (const piece of orderedPrev) {
    const key = makeSlotKey(piece.loc, piece.stackIndex);
    const exactMatch = needed.get(key);
    if (exactMatch) {
      assignedById.set(piece.id, {
        id: piece.id,
        owner,
        loc: exactMatch.loc,
        stackIndex: exactMatch.stackIndex,
      });
      needed.delete(key);
    } else {
      unmatchedIds.push(piece);
    }
  }

  // Pass 2: prefer keeping checkers on the same location (e.g., stack shifted/compressed)
  const remainingIds: CheckerPieceIdentity[] = [];
  for (const piece of unmatchedIds) {
    let matchedKey: string | null = null;
    for (const [key, slot] of needed.entries()) {
      if (slot.loc === piece.loc) {
        matchedKey = key;
        break;
      }
    }
    if (matchedKey) {
      const slot = needed.get(matchedKey)!;
      needed.delete(matchedKey);
      assignedById.set(piece.id, {
        id: piece.id,
        owner,
        loc: slot.loc,
        stackIndex: slot.stackIndex,
      });
    } else {
      remainingIds.push(piece);
    }
  }

  // Pass 3: pair truly moved checker IDs with newly occupied destination slots
  const remainingSlots = Array.from(needed.values());
  for (let i = 0; i < remainingIds.length; i++) {
    const piece = remainingIds[i];
    const slot = remainingSlots[i] ?? { loc: 'off' as const, stackIndex: i };
    if (piece.loc !== slot.loc) {
      movedIds.add(piece.id);
    }
    assignedById.set(piece.id, {
      id: piece.id,
      owner,
      loc: slot.loc,
      stackIndex: slot.stackIndex,
    });
  }

  const roster: CheckerPieceIdentity[] = [];
  for (let i = 0; i < CHECKERS_PER_PLAYER; i++) {
    roster.push(assignedById.get(`${owner}-${i}`)!);
  }

  return { roster, movedIds };
}

/**
 * Transitions the 30 persistent checker identities to a new GameState.
 * Unmoved checkers retain their exact ID and slot; only moved checkers change coordinates.
 */
export function reconcileCheckerRoster(
  prevRoster: CheckerPieceIdentity[],
  nextState: GameState
): CheckerRosterTransition {
  const whitePrev = prevRoster.filter((p) => p.owner === 'white');
  const blackPrev = prevRoster.filter((p) => p.owner === 'black');

  const whiteNext = reconcileOwnerRoster(whitePrev, nextState, 'white');
  const blackNext = reconcileOwnerRoster(blackPrev, nextState, 'black');

  const movedIds = new Set<string>();
  for (const id of whiteNext.movedIds) movedIds.add(id);
  for (const id of blackNext.movedIds) movedIds.add(id);

  return {
    roster: [...whiteNext.roster, ...blackNext.roster],
    movedIds,
  };
}
