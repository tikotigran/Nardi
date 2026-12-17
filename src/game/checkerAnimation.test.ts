import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMoveStep,
  createInitialGameState,
  startTurnWithDice,
  undoLastMoveStep,
} from './rules';
import {
  buildHiddenCheckerSlots,
  detectCheckerFlights,
} from './checkerAnimation';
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

test('detectCheckerFlights detects standard point-to-point move and hides destination top checker', () => {
  const prev = startTurnWithDice(
    { ...createInitialGameState(SHORT_CFG), currentPlayer: 'white', turnPhase: 'waiting_roll' },
    3,
    1
  );
  const next = applyMoveStep(prev, { from: 24, to: 21, dieValue: 3, dieSlotIndex: 0, isHit: false });

  const flights = detectCheckerFlights(prev, next, 320);
  assert.equal(flights.length, 1);
  assert.equal(flights[0].owner, 'white');
  assert.equal(flights[0].from, 24);
  assert.equal(flights[0].to, 21);
  assert.equal(flights[0].sourceStackIndex, 1);
  assert.equal(flights[0].destStackIndex, 0);
  assert.equal(flights[0].durationMs, 320);
  assert.equal(flights[0].isHitFlight, undefined);

  const hidden = buildHiddenCheckerSlots(flights);
  assert.equal(hidden.get('pt:21:white'), 1);
  assert.equal(hidden.get('bar:white'), undefined);
});

test('detectCheckerFlights detects simultaneous mover flight and hit blot flying to bar', () => {
  const prev = cloneState(createInitialGameState(SHORT_CFG));
  // Place a single black blot on point 21 (1-indexed)
  prev.points[21] = { owner: 'black', count: 1 };
  const next = cloneState(prev);
  // White moves 24 -> 21 and hits black blot to bar
  next.points[24] = { owner: 'white', count: prev.points[24].count - 1 };
  next.points[21] = { owner: 'white', count: 1 };
  next.bar.black += 1;

  const flights = detectCheckerFlights(prev, next, 280);
  assert.equal(flights.length, 2);

  const whiteFlight = flights.find((f) => f.owner === 'white');
  const blackFlight = flights.find((f) => f.owner === 'black');

  assert.ok(whiteFlight);
  assert.equal(whiteFlight.from, 24);
  assert.equal(whiteFlight.to, 21);
  assert.equal(whiteFlight.sourceStackIndex, 1);
  assert.equal(whiteFlight.destStackIndex, 0);
  assert.equal(whiteFlight.isHitFlight, undefined);

  assert.ok(blackFlight);
  assert.equal(blackFlight.from, 21);
  assert.equal(blackFlight.to, 'bar');
  assert.equal(blackFlight.sourceStackIndex, 0);
  assert.equal(blackFlight.destStackIndex, 0);
  assert.equal(blackFlight.isHitFlight, true);

  const hidden = buildHiddenCheckerSlots(flights);
  assert.equal(hidden.get('pt:21:white'), 1);
  assert.equal(hidden.get('bar:black'), 1);
});

test('detectCheckerFlights detects bar entry, bear-off, and undo cleanly', () => {
  const prev = cloneState(createInitialGameState(SHORT_CFG));
  // Bar entry: white bar -> point 22
  prev.bar.white = 1;
  const entered = cloneState(prev);
  entered.bar.white = 0;
  entered.points[22] = { owner: 'white', count: 1 };

  const enterFlights = detectCheckerFlights(prev, entered, 250);
  assert.equal(enterFlights.length, 1);
  assert.equal(enterFlights[0].owner, 'white');
  assert.equal(enterFlights[0].from, 'bar');
  assert.equal(enterFlights[0].to, 22);

  // Bear off: white point 6 -> off (point 6 starts with 5 white checkers)
  const bearOffNext = cloneState(entered);
  bearOffNext.points[6] = { owner: 'white', count: entered.points[6].count - 1 };
  bearOffNext.borneOff.white += 1;
  const bearOffFlights = detectCheckerFlights(entered, bearOffNext, 300);
  assert.equal(bearOffFlights.length, 1);
  assert.equal(bearOffFlights[0].owner, 'white');
  assert.equal(bearOffFlights[0].from, 6);
  assert.equal(bearOffFlights[0].to, 'off');
  assert.equal(bearOffFlights[0].sourceStackIndex, 4);

  // Undo step
  const base = startTurnWithDice(
    { ...createInitialGameState(SHORT_CFG), currentPlayer: 'white', turnPhase: 'waiting_roll' },
    2,
    1
  );
  const moved = applyMoveStep(base, { from: 24, to: 22, dieValue: 2, dieSlotIndex: 0, isHit: false });
  const undone = undoLastMoveStep(moved);
  const undoFlights = detectCheckerFlights(moved, undone, 200);
  assert.equal(undoFlights.length, 1);
  assert.equal(undoFlights[0].owner, 'white');
  assert.equal(undoFlights[0].from, 22);
  assert.equal(undoFlights[0].to, 24);
});

test('detectCheckerFlights skips animation on full board reset or mode switch', () => {
  const shortState = createInitialGameState(SHORT_CFG);
  const longState = createInitialGameState(LONG_CFG);

  assert.deepEqual(detectCheckerFlights(shortState, longState, 280), []);
  assert.deepEqual(detectCheckerFlights(shortState, shortState, 280), []);
});
