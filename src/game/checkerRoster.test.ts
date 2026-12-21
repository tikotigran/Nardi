import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMoveStep,
  createInitialGameState,
  startTurnWithDice,
  undoLastMoveStep,
} from './rules';
import {
  CHECKERS_PER_PLAYER,
  createCheckerRoster,
  reconcileCheckerRoster,
} from './checkerRoster';
import { GameState } from './types';

const SHORT_CFG = { mode: 'short' as const, opponent: 'ai' as const, aiDifficulty: 'medium' as const };
const LONG_CFG = { mode: 'long' as const, opponent: 'ai' as const, aiDifficulty: 'medium' as const };

function cloneState(state: GameState): GameState {
  return {
    ...state,
    points: state.points.map((p) => (p ? { ...p } : p)),
    bar: { ...state.bar },
    borneOff: { ...state.borneOff },
  };
}

function assertValidRoster(roster: ReturnType<typeof createCheckerRoster>) {
  assert.equal(roster.length, CHECKERS_PER_PLAYER * 2);
  const ids = new Set(roster.map((p) => p.id));
  assert.equal(ids.size, 30);
  assert.equal(roster.filter((p) => p.owner === 'white').length, 15);
  assert.equal(roster.filter((p) => p.owner === 'black').length, 15);
  const slots = new Set(roster.map((p) => `${p.owner}:${String(p.loc)}:${p.stackIndex}`));
  assert.equal(slots.size, 30);
}

test('createCheckerRoster creates 30 unique persistent IDs for short and long modes', () => {
  const shortRoster = createCheckerRoster(createInitialGameState(SHORT_CFG));
  assertValidRoster(shortRoster);

  const longRoster = createCheckerRoster(createInitialGameState(LONG_CFG));
  assertValidRoster(longRoster);

  // White head starts at point 24 in long mode with 15 checkers
  const whiteAt24 = longRoster.filter((p) => p.owner === 'white' && p.loc === 24);
  assert.equal(whiteAt24.length, 15);
});

test('reconcileCheckerRoster keeps all 29 unmoved checkers pinned on a standard move', () => {
  const prev = startTurnWithDice(
    { ...createInitialGameState(SHORT_CFG), currentPlayer: 'white', turnPhase: 'waiting_roll' },
    3,
    1
  );
  const next = applyMoveStep(prev, { from: 24, to: 21, dieValue: 3, dieSlotIndex: 0, isHit: false });

  const initialRoster = createCheckerRoster(prev);
  const topOn24 = initialRoster.find(
    (p) => p.owner === 'white' && p.loc === 24 && p.stackIndex === 1
  );
  assert.ok(topOn24);

  const { roster: nextRoster, movedIds } = reconcileCheckerRoster(initialRoster, next);
  assertValidRoster(nextRoster);
  assert.deepEqual(Array.from(movedIds), [topOn24.id]);

  // Moved checker kept its exact ID and landed on point 21 slot 0
  const afterMoved = nextRoster.find((p) => p.id === topOn24.id);
  assert.deepEqual(afterMoved, {
    id: topOn24.id,
    owner: 'white',
    loc: 21,
    stackIndex: 0,
  });

  // All 29 other checkers kept exact ID, loc, and stackIndex
  for (const before of initialRoster) {
    if (before.id === topOn24.id) continue;
    const after = nextRoster.find((p) => p.id === before.id);
    assert.deepEqual(after, before);
  }
});

test('reconcileCheckerRoster moves only mover and hit blot to bar', () => {
  const prev = cloneState(createInitialGameState(SHORT_CFG));
  // Move one black checker from point 1 to point 21 so black total remains 15
  prev.points[1] = { owner: 'black', count: prev.points[1].count - 1 };
  prev.points[21] = { owner: 'black', count: 1 };
  const next = cloneState(prev);
  next.points[24] = { owner: 'white', count: prev.points[24].count - 1 };
  next.points[21] = { owner: 'white', count: 1 };
  next.bar.black += 1;

  const r0 = createCheckerRoster(prev);
  const whiteMover = r0.find((p) => p.owner === 'white' && p.loc === 24 && p.stackIndex === 1)!;
  const blackBlot = r0.find((p) => p.owner === 'black' && p.loc === 21 && p.stackIndex === 0)!;

  const { roster: r1, movedIds } = reconcileCheckerRoster(r0, next);
  assertValidRoster(r1);
  assert.equal(movedIds.size, 2);
  assert.ok(movedIds.has(whiteMover.id));
  assert.ok(movedIds.has(blackBlot.id));

  assert.deepEqual(r1.find((p) => p.id === whiteMover.id), {
    id: whiteMover.id,
    owner: 'white',
    loc: 21,
    stackIndex: 0,
  });
  assert.deepEqual(r1.find((p) => p.id === blackBlot.id), {
    id: blackBlot.id,
    owner: 'black',
    loc: 'bar',
    stackIndex: 0,
  });
});

test('reconcileCheckerRoster preserves IDs across bar entry, bear-off, and undo', () => {
  const base = cloneState(createInitialGameState(SHORT_CFG));
  base.bar.white = 1;
  base.points[24] = { owner: 'white', count: 1 }; // Keep total white = 15

  const r0 = createCheckerRoster(base);
  assertValidRoster(r0);

  const barPiece = r0.find((p) => p.owner === 'white' && p.loc === 'bar' && p.stackIndex === 0)!;
  const entered = cloneState(base);
  entered.bar.white = 0;
  entered.points[22] = { owner: 'white', count: 1 };

  const { roster: r1, movedIds: m1 } = reconcileCheckerRoster(r0, entered);
  assertValidRoster(r1);
  assert.deepEqual(Array.from(m1), [barPiece.id]);
  assert.equal(r1.find((p) => p.id === barPiece.id)?.loc, 22);

  // Bear off from point 6
  const topOn6 = r1.find((p) => p.owner === 'white' && p.loc === 6 && p.stackIndex === 4)!;
  const borne = cloneState(entered);
  borne.points[6] = { owner: 'white', count: 4 };
  borne.borneOff.white = 1;

  const { roster: r2, movedIds: m2 } = reconcileCheckerRoster(r1, borne);
  assertValidRoster(r2);
  assert.deepEqual(Array.from(m2), [topOn6.id]);
  assert.deepEqual(r2.find((p) => p.id === topOn6.id), {
    id: topOn6.id,
    owner: 'white',
    loc: 'off',
    stackIndex: 0,
  });

  // Undo standard move restores same IDs
  const start = startTurnWithDice(
    { ...createInitialGameState(SHORT_CFG), currentPlayer: 'white', turnPhase: 'waiting_roll' },
    2,
    1
  );
  const moved = applyMoveStep(start, { from: 24, to: 22, dieValue: 2, dieSlotIndex: 0, isHit: false });
  const undone = undoLastMoveStep(moved);

  const s0 = createCheckerRoster(start);
  const s1 = reconcileCheckerRoster(s0, moved);
  const s2 = reconcileCheckerRoster(s1.roster, undone);
  assertValidRoster(s2.roster);
  assert.deepEqual(s2.roster, s0);
});
