import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMoveStep,
  createInitialGameState,
  getLegalNextSteps,
  startTurnWithDice,
} from '../game/rules';
import { GameConfig } from '../game/types';
import {
  applyAdminForcedDiceToBoard,
  assertAdminDiceAccess,
  assertAdminDiceAllowedForStake,
  buildAdminDiceRollMeta,
  pickRandomDoubleDieValue,
  validateDieValue,
} from './adminDiceLogic';

const BASE_CONFIG: GameConfig = {
  mode: 'short',
  opponent: 'online',
  aiDifficulty: 'medium',
  targetScore: 1,
  scoringMode: 'wins',
};

test('Non-admin users are strictly blocked from forcing dice', () => {
  const board = createInitialGameState(BASE_CONFIG, { startingPlayer: 'white' });
  assert.throws(
    () => applyAdminForcedDiceToBoard(board, 6, 6, { isAdmin: false }),
    /Только администратор|администратору/i
  );
  assert.throws(() => assertAdminDiceAccess(false), /администратору/i);
  assert.equal(board.dice, null);
  assert.equal(board.turnPhase, 'waiting_roll');
});

test('validateDieValue rejects out-of-range or non-integer dice values', () => {
  assert.equal(validateDieValue(1), 1);
  assert.equal(validateDieValue(6), 6);
  assert.throws(() => validateDieValue(0));
  assert.throws(() => validateDieValue(7));
  assert.throws(() => validateDieValue(3.5));
  assert.throws(() => validateDieValue(Number.NaN));
});

test('Admin can force any [die1, die2] combination and legal moves are immediately playable', () => {
  const board = createInitialGameState(BASE_CONFIG, { startingPlayer: 'white' });
  const next = applyAdminForcedDiceToBoard(board, 3, 5, { isAdmin: true });

  assert.deepEqual(next.dice, [3, 5]);
  assert.equal(next.turnPhase, 'moving');
  assert.equal(next.diceSlots.length, 2);
  assert.deepEqual(
    next.diceSlots.map((s) => s.value),
    [3, 5]
  );

  const legal = getLegalNextSteps(next);
  assert.ok(legal.length > 0);
  assert.ok(legal.some((s) => s.from === 24 && s.to === 21));
  assert.ok(legal.some((s) => s.from === 13 && s.to === 8));
});

test('Admin double (Близнецы) sets 4 diceSlots and supports full 4-step turn in Short & Long Narde', () => {
  const longStart = createInitialGameState(
    { ...BASE_CONFIG, mode: 'long' },
    { startingPlayer: 'white' }
  );
  const rolled66 = applyAdminForcedDiceToBoard(longStart, 6, 6, { isAdmin: true });
  assert.deepEqual(rolled66.dice, [6, 6]);
  assert.equal(rolled66.turnPhase, 'moving');
  assert.equal(rolled66.diceSlots.length, 4);
  assert.ok(rolled66.diceSlots.every((s) => s.value === 6 && !s.used));

  const shortStart = createInitialGameState(BASE_CONFIG, { startingPlayer: 'white' });
  const rolled44 = applyAdminForcedDiceToBoard(shortStart, 4, 4, { isAdmin: true });
  assert.equal(rolled44.diceSlots.length, 4);
  const step1 = getLegalNextSteps(rolled44)[0];
  assert.ok(step1);
  const afterStep1 = applyMoveStep(rolled44, step1);
  assert.equal(
    afterStep1.diceSlots.filter((s) => !s.used).length,
    3,
    '3 unused double slots must remain after first move'
  );
});

test('Admin re-rolling dice mid-turn cleanly restores turn-start checkers without losing pieces', () => {
  const start = createInitialGameState(BASE_CONFIG, { startingPlayer: 'white' });
  const initialRolled = startTurnWithDice(start, 2, 1);
  const step = getLegalNextSteps(initialRolled)[0];
  const midTurn = applyMoveStep(initialRolled, step);
  assert.equal(midTurn.undoStack.length, 1);

  const reRolled = applyAdminForcedDiceToBoard(midTurn, 5, 5, { isAdmin: true });
  assert.deepEqual(reRolled.dice, [5, 5]);
  assert.equal(reRolled.diceSlots.length, 4);
  assert.equal(reRolled.undoStack.length, 0);

  const whiteTotal =
    reRolled.bar.white +
    reRolled.borneOff.white +
    reRolled.points.reduce((sum, pt) => sum + (pt.owner === 'white' ? pt.count : 0), 0);
  const blackTotal =
    reRolled.bar.black +
    reRolled.borneOff.black +
    reRolled.points.reduce((sum, pt) => sum + (pt.owner === 'black' ? pt.count : 0), 0);
  assert.equal(whiteTotal, 15);
  assert.equal(blackTotal, 15);
});

test('Opening roll supports distinct forced dice and forced doubles cleanly', () => {
  const openingBoard = createInitialGameState(BASE_CONFIG);
  assert.equal(openingBoard.turnPhase, 'opening_roll');

  const resolvedDistinct = applyAdminForcedDiceToBoard(openingBoard, 2, 6, {
    isAdmin: true,
  });
  assert.equal(resolvedDistinct.currentPlayer, 'black');
  assert.equal(resolvedDistinct.turnPhase, 'moving');
  assert.deepEqual(resolvedDistinct.dice, [6, 2]);

  const resolvedDouble = applyAdminForcedDiceToBoard(openingBoard, 6, 6, {
    isAdmin: true,
    openingWinnerSide: 'white',
  });
  assert.equal(resolvedDouble.currentPlayer, 'white');
  assert.equal(resolvedDouble.turnPhase, 'moving');
  assert.deepEqual(resolvedDouble.dice, [6, 6]);
  assert.equal(resolvedDouble.diceSlots.length, 4);
});

test('pickRandomDoubleDieValue and buildAdminDiceRollMeta return valid metadata', () => {
  const d = pickRandomDoubleDieValue(() => 4);
  assert.equal(d, 4);
  const meta = buildAdminDiceRollMeta(3, 3, 'admin_uid_1', 1700000000000);
  assert.deepEqual(meta.dice, [3, 3]);
  assert.equal(meta.isDouble, true);
  assert.equal(meta.byUid, 'admin_uid_1');
  assert.equal(meta.atMs, 1700000000000);
  assert.ok(meta.rollId.startsWith('adm_1700000000000_'));
});

test('Admin forced dice is strictly blocked on any paid table (stake > 0)', () => {
  const board = createInitialGameState(BASE_CONFIG, { startingPlayer: 'white' });
  assert.doesNotThrow(() => assertAdminDiceAllowedForStake(0));
  assert.doesNotThrow(() => assertAdminDiceAllowedForStake(undefined));
  assert.throws(
    () => assertAdminDiceAllowedForStake(50),
    /платных столах/i
  );
  assert.throws(
    () => applyAdminForcedDiceToBoard(board, 6, 6, { isAdmin: true, stake: 100 }),
    /платных столах/i
  );
  assert.equal(board.dice, null);
});
