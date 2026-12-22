import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMoveSequence,
  applyMoveStep,
  confirmTurn,
  createEmptyPoints,
  createInitialGameState,
  evaluateWinCondition,
  getLegalMoveOptionsForSource,
  getLegalNextSteps,
  getPipCount,
  resetOpeningTie,
  resolveOpeningRollPair,
  rollDicePair,
  rollSingleDie,
  startTurnWithDice,
  submitOpeningDie,
  undoLastMoveStep,
  violatesSixBlock,
} from './rules';
import { chooseAITurnMoves } from './ai';
import { GameConfig, GameState } from './types';

function makeState(overrides: Partial<GameState> & { config?: GameConfig }): GameState {
  const base = createInitialGameState(
    overrides.config ?? { mode: 'short', opponent: 'local', aiDifficulty: 'medium' }
  );
  return {
    ...base,
    ...overrides,
  };
}

test('Short Backgammon initial setup has 15 checkers per side and 167 pip count', () => {
  const state = createInitialGameState({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
  });
  assert.equal(getPipCount(state, 'white'), 167);
  assert.equal(getPipCount(state, 'black'), 167);
});

test('Long Narde initial setup has 15 checkers on heads and 360 pip count', () => {
  const state = createInitialGameState({
    mode: 'long',
    opponent: 'local',
    aiDifficulty: 'medium',
  });
  assert.equal(state.points[24].owner, 'white');
  assert.equal(state.points[24].count, 15);
  assert.equal(state.points[12].owner, 'black');
  assert.equal(state.points[12].count, 15);
  assert.equal(getPipCount(state, 'white'), 360);
  assert.equal(getPipCount(state, 'black'), 360);
});

test('Short Backgammon forces re-entry from Bar before any other checker can move', () => {
  const points = createEmptyPoints();
  points[6] = { owner: 'white', count: 14 };
  points[22] = { owner: 'black', count: 2 }; // blocks 22 (die 3)
  points[24] = { owner: 'black', count: 1 }; // blot on 24 (die 1)

  let state = makeState({
    points,
    bar: { white: 1, black: 0 },
    currentPlayer: 'white',
  });

  state = startTurnWithDice(state, 1, 3);
  const legal = getLegalNextSteps(state);

  assert.equal(legal.length > 0, true);
  for (const step of legal) {
    assert.equal(step.from, 'bar');
    assert.equal(step.to, 24);
    assert.equal(step.isHit, true);
  }
});

test('Short Backgammon enforces mandatory max dice and larger-die rule', () => {
  const points = createEmptyPoints();
  // White has 1 checker on 10; Black blocks 7 (10-3) and 5 (10-5)
  // Wait: if Black blocks 7 and 4, and we roll (3, 5):
  // With 5 -> lands on 5 (open), then 3 -> lands on 2 (open). Both dice playable!
  // Now test larger-die rule: White on 10, Black blocks 2 (so 5->3 fails) AND blocks 4 (so 3->5 fails)?
  // Specifically: White on 10; Black blocks 2 (so 10->5->2 blocked, 10->7->2 blocked);
  // 10-5=5 open, 10-3=7 open, 5-3=2 blocked, 7-5=2 blocked -> max 1 die playable!
  points[10] = { owner: 'white', count: 1 };
  points[2] = { owner: 'black', count: 2 };
  // Also prevent bearing off check issues by keeping borneOff at 14
  let state = makeState({
    points,
    borneOff: { white: 14, black: 0 },
    currentPlayer: 'white',
  });

  state = startTurnWithDice(state, 3, 5);
  const legal = getLegalNextSteps(state);
  assert.equal(legal.length, 1);
  assert.equal(legal[0].dieValue, 5);
  assert.equal(legal[0].to, 5);
});

test('Short Backgammon allows bearing off with higher die when no higher checkers exist', () => {
  const points = createEmptyPoints();
  points[3] = { owner: 'white', count: 2 };
  let state = makeState({
    points,
    borneOff: { white: 13, black: 0 },
    currentPlayer: 'white',
  });

  state = startTurnWithDice(state, 5, 6);
  const legal = getLegalNextSteps(state);
  assert.equal(legal.some((m) => m.from === 3 && m.to === 'off'), true);
});

test('Long Narde wraps Black counter-clockwise across 1 -> 24 and forbids hitting', () => {
  const points = createEmptyPoints();
  points[2] = { owner: 'black', count: 2 };
  points[23] = { owner: 'white', count: 1 }; // 2 -> 1 -> 24 -> 23 (distance 3) is occupied by single white!

  let state = makeState({
    config: { mode: 'long', opponent: 'local', aiDifficulty: 'medium' },
    points,
    borneOff: { white: 14, black: 13 },
    currentPlayer: 'black',
    isFirstTurnForPlayer: { white: false, black: false },
  });

  state = startTurnWithDice(state, 3, 4);
  const legal = getLegalNextSteps(state);
  // 2 -> 23 (die 3) MUST be illegal because white has 1 checker on 23
  assert.equal(legal.some((m) => m.to === 23), false);
  // 2 -> 22 (die 4) MUST be legal
  assert.equal(legal.some((m) => m.to === 22), true);
});

test('Long Narde Head rule allows 1 off head normally and 2 on first-turn 6-6/4-4/3-3', () => {
  const normalState = startTurnWithDice(
    makeState({
      config: { mode: 'long', opponent: 'local', aiDifficulty: 'medium' },
      isFirstTurnForPlayer: { white: false, black: false },
    }),
    6,
    6
  );
  const firstStep = getLegalNextSteps(normalState)[0];
  assert.equal(firstStep.from, 24);
  const afterOne = applyMoveStep(normalState, firstStep);
  const secondSteps = getLegalNextSteps(afterOne);
  // Cannot take a second checker from Head 24 on a normal turn
  assert.equal(secondSteps.some((s) => s.from === 24), false);

  // First turn with 6-6 allows taking 2 from Head
  const firstTurnState = startTurnWithDice(
    createInitialGameState({ mode: 'long', opponent: 'local', aiDifficulty: 'medium' }),
    6,
    6
  );
  const s1 = getLegalNextSteps(firstTurnState)[0];
  const afterFirst = applyMoveStep(firstTurnState, s1);
  const s2Options = getLegalNextSteps(afterFirst);
  assert.equal(s2Options.some((s) => s.from === 24), true);
});

test('Long Narde 6-in-a-row block rule forbids trapping all opponent checkers', () => {
  const points = createEmptyPoints();
  // Black is on 12 (head, oppRem = 24)
  points[12] = { owner: 'black', count: 15 };
  // White has checkers on 10, 9, 8, 7, 6 (oppRem 22..18) and 11->? Wait: 10..6 is 5 points.
  // Adding a checker to 5 creates 6 consecutive points 10,9,8,7,6,5 ahead of Black on 12!
  points[10] = { owner: 'white', count: 2 };
  points[9] = { owner: 'white', count: 2 };
  points[8] = { owner: 'white', count: 2 };
  points[7] = { owner: 'white', count: 2 };
  points[6] = { owner: 'white', count: 2 };
  points[5] = { owner: 'white', count: 1 };

  assert.equal(violatesSixBlock(points, { white: 0, black: 0 }, 'white'), true);

  // If Black has 1 checker ahead at point 4 (oppRem = 16), the 6-block is legal!
  points[12] = { owner: 'black', count: 14 };
  points[4] = { owner: 'black', count: 1 };
  assert.equal(violatesSixBlock(points, { white: 0, black: 0 }, 'white'), false);
});

test('Undo restores exact state before move step', () => {
  let state = createInitialGameState({
    mode: 'short',
    opponent: 'local',
    aiDifficulty: 'medium',
  });
  state = startTurnWithDice(state, 3, 1);
  const pipBefore = getPipCount(state, 'white');
  const step = getLegalNextSteps(state)[0];
  const moved = applyMoveStep(state, step);
  assert.equal(getPipCount(moved, 'white') < pipBefore, true);

  const undone = undoLastMoveStep(moved);
  assert.equal(getPipCount(undone, 'white'), pipBefore);
  assert.equal(undone.diceSlots.every((s) => !s.used), true);
});

test('Victory detection distinguishes Oin and Mars (no Koks)', () => {
  const points = createEmptyPoints();
  points[12] = { owner: 'black', count: 15 };
  const marsState = makeState({
    points,
    borneOff: { white: 15, black: 0 },
  });
  assert.equal(evaluateWinCondition(marsState)?.rank, 'mars');

  // Even if loser has a checker on Bar or in winner's home with 0 borne off, it is still Mars
  const homePoints = createEmptyPoints();
  homePoints[12] = { owner: 'black', count: 14 };
  homePoints[3] = { owner: 'black', count: 1 };
  const homeState = makeState({
    points: homePoints,
    bar: { white: 0, black: 0 },
    borneOff: { white: 15, black: 0 },
  });
  assert.equal(evaluateWinCondition(homeState)?.rank, 'mars');

  const oinState = makeState({
    points,
    borneOff: { white: 15, black: 1 },
  });
  assert.equal(evaluateWinCondition(oinState)?.rank, 'oin');
});

test('AI chooses valid full-turn move sequences in both modes', () => {
  const shortState = startTurnWithDice(
    createInitialGameState({ mode: 'short', opponent: 'ai', aiDifficulty: 'medium' }),
    6,
    1
  );
  const shortMoves = chooseAITurnMoves(shortState, 'medium');
  assert.equal(shortMoves.length, 2);

  const longState = startTurnWithDice(
    createInitialGameState({ mode: 'long', opponent: 'ai', aiDifficulty: 'easy' }),
    5,
    2
  );
  const longMoves = chooseAITurnMoves(longState, 'easy');
  assert.equal(longMoves.length, 2);
});

test('Multi-step move options support +3, +5, +8 and respect blocked intermediate points', () => {
  const points = createEmptyPoints();
  points[20] = { owner: 'white', count: 1 };
  points[6] = { owner: 'white', count: 14 };
  // Both intermediate points 17 (20-3) and 15 (20-5) open -> +3, +5, +8 available
  let state = makeState({ points, currentPlayer: 'white' });
  state = startTurnWithDice(state, 3, 5);

  let options = getLegalMoveOptionsForSource(state, 20);
  const targets = options.map((o) => o.to).sort((a, b) => Number(a) - Number(b));
  assert.deepEqual(targets, [12, 15, 17]);

  // Block 17 (20-3), keep 15 (20-5) open -> 15 and 12 (+8 via 15) still available
  const ptsOneBlocked = createEmptyPoints();
  ptsOneBlocked[20] = { owner: 'white', count: 1 };
  ptsOneBlocked[6] = { owner: 'white', count: 14 };
  ptsOneBlocked[17] = { owner: 'black', count: 2 };
  let stateOneBlocked = makeState({ points: ptsOneBlocked, currentPlayer: 'white' });
  stateOneBlocked = startTurnWithDice(stateOneBlocked, 3, 5);
  options = getLegalMoveOptionsForSource(stateOneBlocked, 20);
  assert.equal(options.some((o) => o.to === 12), true);
  assert.equal(options.some((o) => o.to === 17), false);

  // Block BOTH 17 and 15 -> 12 (+8) must NOT be available
  const ptsBothBlocked = createEmptyPoints();
  ptsBothBlocked[20] = { owner: 'white', count: 1 };
  ptsBothBlocked[6] = { owner: 'white', count: 14 };
  ptsBothBlocked[17] = { owner: 'black', count: 2 };
  ptsBothBlocked[15] = { owner: 'black', count: 2 };
  let stateBothBlocked = makeState({ points: ptsBothBlocked, currentPlayer: 'white' });
  stateBothBlocked = startTurnWithDice(stateBothBlocked, 3, 5);
  options = getLegalMoveOptionsForSource(stateBothBlocked, 20);
  assert.equal(options.some((o) => o.to === 12), false);
});

test('Multi-step move hits intermediate blot on the way and Undo reverts the entire sequence', () => {
  const points = createEmptyPoints();
  points[20] = { owner: 'white', count: 1 };
  points[6] = { owner: 'white', count: 14 };
  points[17] = { owner: 'black', count: 1 }; // blot on 20-3
  points[15] = { owner: 'black', count: 2 }; // 20-5 blocked

  let state = makeState({ points, currentPlayer: 'white' });
  state = startTurnWithDice(state, 3, 5);

  const options = getLegalMoveOptionsForSource(state, 20);
  const opt12 = options.find((o) => o.to === 12);
  assert.ok(opt12);
  assert.equal(opt12.steps.length, 2);
  assert.equal(opt12.hitsCount, 1);
  assert.equal(opt12.totalDieValue, 8);

  const after = applyMoveSequence(state, opt12.steps);
  assert.equal(after.points[20].count, 0);
  assert.equal(after.points[17].count, 0);
  assert.equal(after.points[12].owner, 'white');
  assert.equal(after.points[12].count, 1);
  assert.equal(after.bar.black, 1);
  assert.equal(after.diceSlots.every((s) => s.used), true);

  // Single Undo reverts the entire compound move and restores Black's blot from Bar
  const undone = undoLastMoveStep(after);
  assert.equal(undone.points[20].owner, 'white');
  assert.equal(undone.points[20].count, 1);
  assert.equal(undone.points[17].owner, 'black');
  assert.equal(undone.points[17].count, 1);
  assert.equal(undone.points[12].count, 0);
  assert.equal(undone.bar.black, 0);
  assert.equal(undone.diceSlots.every((s) => !s.used), true);
});

test('Multi-step doubles (1-1) offer +1, +2, +3, +4 and Long Narde Head chain', () => {
  const points = createEmptyPoints();
  points[10] = { owner: 'white', count: 1 };
  points[6] = { owner: 'white', count: 14 };
  let shortDouble = makeState({ points, currentPlayer: 'white' });
  shortDouble = startTurnWithDice(shortDouble, 1, 1);

  const shortOpts = getLegalMoveOptionsForSource(shortDouble, 10);
  assert.deepEqual(
    shortOpts.map((o) => o.to).sort((a, b) => Number(a) - Number(b)),
    [6, 7, 8, 9]
  );

  // Long Narde: 1 checker leaving Head (24) with 1-1 can reach 23, 22, 21, 20
  let longDouble = createInitialGameState({
    mode: 'long',
    opponent: 'local',
    aiDifficulty: 'medium',
  });
  longDouble = startTurnWithDice(longDouble, 1, 1);
  const longOpts = getLegalMoveOptionsForSource(longDouble, 24);
  assert.deepEqual(
    longOpts.map((o) => o.to).sort((a, b) => Number(a) - Number(b)),
    [20, 21, 22, 23]
  );
  const opt20 = longOpts.find((o) => o.to === 20)!;
  const afterLong = applyMoveSequence(longDouble, opt20.steps);
  assert.equal(afterLong.points[24].count, 14);
  assert.equal(afterLong.points[20].count, 1);
  assert.equal(afterLong.headMovesThisTurn, 1);
});

import {
  calculateRoundPoints,
  createMatchRoom,
  resolveRoundWin,
  startNextRoundInRoom,
  startRematchInRoom,
  surrenderCurrentRound,
} from '../services/matchService';
import { createDefaultProfile } from '../services/profileService';

test('Match series scoring awards 1 point for wins mode and 1/2 points for Oin/Mars', () => {
  assert.equal(calculateRoundPoints('oin', 'wins', 5), 1);
  assert.equal(calculateRoundPoints('mars', 'wins', 5), 1);

  assert.equal(calculateRoundPoints('oin', 'points', 5), 1);
  assert.equal(calculateRoundPoints('mars', 'points', 5), 2);

  assert.equal(calculateRoundPoints('mars', 'points', 1), 1);
  assert.equal(calculateRoundPoints('mars', 'wins', 1), 1);
});

test('Series match transitions from round_over to next round and match_over at targetScore 5', () => {
  const profile = createDefaultProfile();
  let room = createMatchRoom({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
    targetScore: 5,
    scoringMode: 'points',
    profile,
  });

  assert.equal(room.status, 'playing');
  assert.deepEqual(room.scores, { white: 0, black: 0 });

  // White wins round 1 by Mars -> +2 points -> score 2:0, still round_over (< 5)
  room = resolveRoundWin(
    room,
    { winner: 'white', rank: 'mars', loserBorneOff: 0, loserPipCount: 120 },
    false
  );
  assert.equal(room.status, 'round_over');
  assert.deepEqual(room.scores, { white: 2, black: 0 });

  // Start round 2 -> White wins by Mars (+2 -> 4:0)
  room = startNextRoundInRoom(room);
  assert.equal(room.status, 'playing');
  assert.equal(room.roundNumber, 2);
  room = resolveRoundWin(
    room,
    { winner: 'white', rank: 'mars', loserBorneOff: 0, loserPipCount: 100 },
    false
  );
  assert.equal(room.status, 'round_over');
  assert.deepEqual(room.scores, { white: 4, black: 0 });

  // Start round 3 -> White surrenders round 3 -> Black gets 1 point -> 4:1, round_over
  room = startNextRoundInRoom(room);
  room = surrenderCurrentRound(room, 'white');
  assert.equal(room.status, 'round_over');
  assert.deepEqual(room.scores, { white: 4, black: 1 });

  // Start round 4 & White wins by Oin -> +1 point -> 5:1 -> match_over!
  room = startNextRoundInRoom(room);
  room = resolveRoundWin(
    room,
    { winner: 'white', rank: 'oin', loserBorneOff: 5, loserPipCount: 40 },
    false
  );
  assert.equal(room.status, 'match_over');
  assert.deepEqual(room.scores, { white: 5, black: 1 });

  // Rematch resets scores and round number
  const rematch = startRematchInRoom(room);
  assert.equal(rematch.status, 'playing');
  assert.deepEqual(rematch.scores, { white: 0, black: 0 });
  assert.equal(rematch.roundNumber, 1);
});

test('Crypto dice RNG produces fair values 1..6 without Math.random', () => {
  const originalRandom = Math.random;
  let mathRandomCalled = false;
  Math.random = () => {
    mathRandomCalled = true;
    return 0.5;
  };

  try {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 600; i++) {
      const s = rollSingleDie();
      assert.ok(Number.isInteger(s) && s >= 1 && s <= 6);
      counts[s]++;

      const [d1, d2] = rollDicePair();
      assert.ok(Number.isInteger(d1) && d1 >= 1 && d1 <= 6);
      assert.ok(Number.isInteger(d2) && d2 >= 1 && d2 <= 6);
      counts[d1]++;
      counts[d2]++;
    }
    assert.equal(mathRandomCalled, false);
    for (let face = 1; face <= 6; face++) {
      assert.ok(counts[face] > 180, `face ${face} appeared ${counts[face]} times`);
    }
  } finally {
    Math.random = originalRandom;
  }
});

test('Opening roll starts match, handles ties with reroll, and starts winner immediately with both dice', () => {
  const initial = createInitialGameState({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
  });
  assert.equal(initial.turnPhase, 'opening_roll');
  assert.deepEqual(initial.openingRoll, {
    whiteDie: null,
    blackDie: null,
    isTie: false,
    attempt: 1,
  });

  // White rolls 4, Black rolls 4 -> tie
  const afterWhiteTie = submitOpeningDie(initial, 'white', 4);
  assert.equal(afterWhiteTie.turnPhase, 'opening_roll');
  assert.equal(afterWhiteTie.openingRoll?.whiteDie, 4);
  assert.equal(afterWhiteTie.openingRoll?.blackDie, null);

  const afterBothTie = submitOpeningDie(afterWhiteTie, 'black', 4);
  assert.equal(afterBothTie.turnPhase, 'opening_roll');
  assert.equal(afterBothTie.openingRoll?.isTie, true);
  assert.deepEqual(afterBothTie.dice, [4, 4]);

  // Reset tie increments attempt and clears dice
  const afterReset = resetOpeningTie(afterBothTie);
  assert.equal(afterReset.turnPhase, 'opening_roll');
  assert.deepEqual(afterReset.openingRoll, {
    whiteDie: null,
    blackDie: null,
    isTie: false,
    attempt: 2,
  });

  // Attempt 2: Black rolls 6, White rolls 2 -> Black wins and moves immediately with [6, 2]
  const blackWins = resolveOpeningRollPair(afterReset, 2, 6);
  assert.equal(blackWins.turnPhase, 'moving');
  assert.equal(blackWins.currentPlayer, 'black');
  assert.deepEqual(blackWins.dice, [6, 2]);
  assert.deepEqual(
    blackWins.diceSlots.map((s) => s.value),
    [6, 2]
  );

  // Finishing turn clears openingRoll and transitions to waiting_roll for White
  const nextTurn = confirmTurn(blackWins);
  assert.equal(nextTurn.turnPhase, 'waiting_roll');
  assert.equal(nextTurn.currentPlayer, 'white');
  assert.equal(nextTurn.openingRoll, null);
});

test('Opening roll repeats across multiple consecutive ties until one die is strictly higher', () => {
  let state = createInitialGameState({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
  });

  // Tie #1: 3 vs 3
  state = resolveOpeningRollPair(state, 3, 3);
  assert.equal(state.turnPhase, 'opening_roll');
  assert.equal(state.openingRoll?.isTie, true);
  assert.equal(state.openingRoll?.attempt, 1);
  state = resetOpeningTie(state);
  assert.equal(state.turnPhase, 'opening_roll');
  assert.equal(state.openingRoll?.isTie, false);
  assert.equal(state.openingRoll?.attempt, 2);

  // Tie #2: 5 vs 5
  state = resolveOpeningRollPair(state, 5, 5);
  assert.equal(state.turnPhase, 'opening_roll');
  assert.equal(state.openingRoll?.isTie, true);
  assert.equal(state.openingRoll?.attempt, 2);
  state = resetOpeningTie(state);
  assert.equal(state.openingRoll?.attempt, 3);

  // Tie #3: 1 vs 1
  state = resolveOpeningRollPair(state, 1, 1);
  assert.equal(state.turnPhase, 'opening_roll');
  assert.equal(state.openingRoll?.isTie, true);
  state = resetOpeningTie(state);
  assert.equal(state.openingRoll?.attempt, 4);

  // Attempt 4: White 6 vs Black 4 -> White strictly wins and moves immediately with [6, 4]
  state = resolveOpeningRollPair(state, 6, 4);
  assert.equal(state.turnPhase, 'moving');
  assert.equal(state.currentPlayer, 'white');
  assert.deepEqual(state.dice, [6, 4]);
});

test('Surrender in multi-round match (targetScore > 1) counts Mars (+2) only when opponent bore off >= 1 and surrenderer bore off 0', () => {
  const profile = createDefaultProfile();
  const baseRoom = createMatchRoom({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
    targetScore: 5,
    scoringMode: 'wins',
    profile,
  });

  // Case 1: Black bore off 2, White bore off 0 -> White surrenders -> Mars (+2 for Black)
  const roomMars = {
    ...baseRoom,
    boardState: {
      ...baseRoom.boardState,
      borneOff: { white: 0, black: 2 },
    },
  };
  const afterMars = surrenderCurrentRound(roomMars, 'white');
  assert.equal(afterMars.status, 'round_over');
  assert.equal(afterMars.lastRoundResult?.bySurrender, true);
  assert.equal(afterMars.lastRoundResult?.rank, 'mars');
  assert.equal(afterMars.lastRoundResult?.pointsAwarded, 2);
  assert.equal(afterMars.lastRoundResult?.winner, 'black');
  assert.deepEqual(afterMars.scores, { white: 0, black: 2 });
  assert.equal(afterMars.nextRoundStarter, 'black');

  // Case 2: Both have borneOff === 0 -> White surrenders -> standard +1 (oin)
  const afterEarlySurrender = surrenderCurrentRound(baseRoom, 'white');
  assert.equal(afterEarlySurrender.lastRoundResult?.rank, 'oin');
  assert.equal(afterEarlySurrender.lastRoundResult?.pointsAwarded, 1);
  assert.deepEqual(afterEarlySurrender.scores, { white: 0, black: 1 });

  // Case 3: Opponent bore off 3, surrenderer already bore off 1 -> +1 (oin)
  const roomBothBorneOff = {
    ...baseRoom,
    boardState: {
      ...baseRoom.boardState,
      borneOff: { white: 1, black: 3 },
    },
  };
  const afterOin = surrenderCurrentRound(roomBothBorneOff, 'white');
  assert.equal(afterOin.lastRoundResult?.rank, 'oin');
  assert.equal(afterOin.lastRoundResult?.pointsAwarded, 1);
  assert.deepEqual(afterOin.scores, { white: 0, black: 1 });
});

test('Surrender in single-game match (targetScore === 1) does not apply series Mars (+1 -> match_over)', () => {
  const profile = createDefaultProfile();
  const singleRoom = createMatchRoom({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: 'points',
    profile,
  });

  const roomWithBearOff = {
    ...singleRoom,
    boardState: {
      ...singleRoom.boardState,
      borneOff: { white: 0, black: 4 },
    },
  };
  const after = surrenderCurrentRound(roomWithBearOff, 'white');
  assert.equal(after.status, 'match_over');
  assert.equal(after.lastRoundResult?.bySurrender, true);
  assert.equal(after.lastRoundResult?.rank, 'oin');
  assert.equal(after.lastRoundResult?.pointsAwarded, 1);
  assert.deepEqual(after.scores, { white: 0, black: 1 });
});

test('Previous round winner starts next round directly in waiting_roll (no opening roll), rematch resets to opening_roll', () => {
  const profile = createDefaultProfile();
  let room = createMatchRoom({
    mode: 'long',
    opponent: 'local',
    aiDifficulty: 'medium',
    targetScore: 5,
    scoringMode: 'points',
    profile,
  });

  assert.equal(room.boardState.turnPhase, 'opening_roll');

  // Round 1: White surrenders -> Black wins Round 1
  room = surrenderCurrentRound(room, 'white');
  assert.equal(room.nextRoundStarter, 'black');

  // Round 2: Black must start directly with waiting_roll and openingRoll === null
  const round2 = startNextRoundInRoom(room);
  assert.equal(round2.status, 'playing');
  assert.equal(round2.roundNumber, 2);
  assert.equal(round2.nextRoundStarter, 'black');
  assert.equal(round2.boardState.currentPlayer, 'black');
  assert.equal(round2.boardState.turnPhase, 'waiting_roll');
  assert.equal(round2.boardState.openingRoll, null);

  // Round 2: Black surrenders -> White wins Round 2 -> White starts Round 3
  const afterBlackSurrender = surrenderCurrentRound(round2, 'black');
  assert.equal(afterBlackSurrender.nextRoundStarter, 'white');
  const round3 = startNextRoundInRoom(afterBlackSurrender);
  assert.equal(round3.roundNumber, 3);
  assert.equal(round3.boardState.currentPlayer, 'white');
  assert.equal(round3.boardState.turnPhase, 'waiting_roll');
  assert.equal(round3.boardState.openingRoll, null);

  // Rematch resets to Round 1 with opening_roll
  const rematch = startRematchInRoom(round3);
  assert.equal(rematch.roundNumber, 1);
  assert.equal(rematch.nextRoundStarter, null);
  assert.equal(rematch.boardState.turnPhase, 'opening_roll');
  assert.ok(rematch.boardState.openingRoll !== null);
});

test('Hard AI in Short Backgammon deterministically makes the 5-point on a (3,1) roll', () => {
  let whiteState = createInitialGameState({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'hard',
  });
  whiteState = { ...whiteState, turnPhase: 'waiting_roll', currentPlayer: 'white' };
  whiteState = startTurnWithDice(whiteState, 3, 1);
  const whiteMoves = chooseAITurnMoves(whiteState, 'hard');
  const afterWhite = applyMoveSequence(whiteState, whiteMoves);
  assert.equal(afterWhite.points[5].owner, 'white');
  assert.equal(afterWhite.points[5].count, 2);

  let blackState = createInitialGameState({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'hard',
  });
  blackState = { ...blackState, turnPhase: 'waiting_roll', currentPlayer: 'black' };
  blackState = startTurnWithDice(blackState, 3, 1);
  const blackMoves = chooseAITurnMoves(blackState, 'hard');
  const afterBlack = applyMoveSequence(blackState, blackMoves);
  assert.equal(afterBlack.points[20].owner, 'black');
  assert.equal(afterBlack.points[20].count, 2);
});

test('Hard AI in Long Narde deterministically produces valid moves and advances from head legally', () => {
  let state = createInitialGameState({
    mode: 'long',
    opponent: 'ai',
    aiDifficulty: 'hard',
  });
  state = { ...state, turnPhase: 'waiting_roll', currentPlayer: 'black' };
  state = startTurnWithDice(state, 5, 3);
  const moves1 = chooseAITurnMoves(state, 'hard');
  const moves2 = chooseAITurnMoves(state, 'hard');
  assert.deepEqual(moves1, moves2);
  assert.equal(moves1.length, 2);
  const after = applyMoveSequence(state, moves1);
  assert.equal(after.points[12].count, 14);
});

test('createMatchRoom supports Hard AI and choosing black side against bot', () => {
  const profile = createDefaultProfile();
  const room = createMatchRoom({
    mode: 'long',
    opponent: 'ai',
    aiDifficulty: 'hard',
    targetScore: 3,
    scoringMode: 'points',
    colorChoice: 'black',
    profile,
  });

  assert.equal(room.localSide, 'black');
  assert.equal(room.players.black.id, profile.id);
  assert.equal(room.players.black.isBot, false);
  assert.equal(room.players.white.isBot, true);
  assert.equal(room.players.white.name, 'Нард-Бот (Высокий)');
  assert.equal(room.players.white.rating, 1720);
});

