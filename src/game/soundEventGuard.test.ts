import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMoveStep,
  confirmTurn,
  createInitialGameState,
  getLegalNextSteps,
  resetOpeningTie,
  startTurnWithDice,
  submitOpeningDie,
  undoLastMoveStep,
} from './rules';
import { GameConfig, GameState } from './types';
import {
  buildBoardPiecesSignature,
  buildCheckerMoveSoundKey,
  buildDiceRollEventKey,
  buildOpeningRollEventKey,
  classifyOnlineDiceTransition,
  hasBoardPiecesChanged,
} from './soundEventGuard';

const SHORT_CONFIG: GameConfig = {
  mode: 'short',
  opponent: 'online',
  aiDifficulty: 'medium',
  targetScore: 1,
  scoringMode: 'wins',
};

function cloneAsFirestoreEcho(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

test('hasBoardPiecesChanged and buildCheckerMoveSoundKey ignore Firestore snapshot echoes', () => {
  const opening = createInitialGameState(SHORT_CONFIG);
  const rolled = startTurnWithDice(opening, 3, 1);
  const step = getLegalNextSteps(rolled)[0];
  assert.ok(step, 'expected a legal move step');

  const afterMove = applyMoveStep(rolled, step);
  assert.equal(hasBoardPiecesChanged(rolled, afterMove), true);

  const localKey = buildCheckerMoveSoundKey(afterMove);
  const firestoreEcho = cloneAsFirestoreEcho(afterMove);

  // Deserialized Firestore snapshot creates a brand new lastMove reference
  assert.notEqual(firestoreEcho.lastMove, afterMove.lastMove);
  assert.equal(hasBoardPiecesChanged(afterMove, firestoreEcho), false);
  assert.equal(buildBoardPiecesSignature(afterMove), buildBoardPiecesSignature(firestoreEcho));
  assert.equal(buildCheckerMoveSoundKey(firestoreEcho), localKey);
});

test('buildCheckerMoveSoundKey distinguishes move -> undo -> repeat same move', () => {
  const opening = createInitialGameState(SHORT_CONFIG);
  const rolled = startTurnWithDice(opening, 4, 2);
  const step = getLegalNextSteps(rolled)[0];
  assert.ok(step);

  const afterMove1 = applyMoveStep(rolled, step);
  const afterUndo = undoLastMoveStep(afterMove1);
  const afterMove2 = applyMoveStep(afterUndo, step);

  const keyMove1 = buildCheckerMoveSoundKey(afterMove1);
  const keyUndo = buildCheckerMoveSoundKey(afterUndo);
  const keyMove2 = buildCheckerMoveSoundKey(afterMove2);

  assert.notEqual(keyMove1, keyUndo);
  assert.notEqual(keyUndo, keyMove2);
  assert.equal(hasBoardPiecesChanged(afterMove1, afterUndo), true);
  assert.equal(hasBoardPiecesChanged(afterUndo, afterMove2), true);
});

test('confirmTurn Firestore echo does not report board piece movement', () => {
  const opening = createInitialGameState(SHORT_CONFIG);
  const rolled = startTurnWithDice(opening, 3, 1);
  const step1 = getLegalNextSteps(rolled)[0];
  const after1 = applyMoveStep(rolled, step1);
  const step2 = getLegalNextSteps(after1)[0];
  const after2 = confirmTurn(applyMoveStep(after1, step2));

  assert.equal(hasBoardPiecesChanged(after1, after2), true);
  const echo = cloneAsFirestoreEcho(after2);
  assert.equal(hasBoardPiecesChanged(after2, echo), false);
  assert.equal(buildCheckerMoveSoundKey(after2), buildCheckerMoveSoundKey(echo));
});

test('opening_roll: local player first die + Firestore echo triggers strictly once', () => {
  const initial = createInitialGameState(SHORT_CONFIG);
  const afterWhiteOptimistic = submitOpeningDie(initial, 'white', 5);
  const optimisticKey = buildOpeningRollEventKey('NRD-1234', 1, afterWhiteOptimistic.openingRoll);

  // Firestore echo arrives with identical whiteDie=5
  const echo = cloneAsFirestoreEcho(afterWhiteOptimistic);
  const decision = classifyOnlineDiceTransition({
    roomCode: 'NRD-1234',
    roundNumber: 1,
    prevBoard: afterWhiteOptimistic,
    nextBoard: echo,
    adminRollChanged: false,
    lastHandledOpeningRollKey: optimisticKey,
    lastHandledDiceRollKey: null,
  });

  assert.equal(decision.kind, 'none');
  assert.deepEqual(decision.animateOpeningSides, []);
  assert.equal(decision.playDiceSound, false);
});

test('opening_roll: opponent second die on tie animates ONLY opponent die, never first player die', () => {
  const initial = createInitialGameState(SHORT_CONFIG);
  const afterWhite = submitOpeningDie(initial, 'white', 4);
  const whiteKey = buildOpeningRollEventKey('NRD-1234', 1, afterWhite.openingRoll);

  // Opponent (black) also rolls 4 -> tie
  const afterBlackTie = submitOpeningDie(afterWhite, 'black', 4);
  assert.equal(afterBlackTie.turnPhase, 'opening_roll');
  assert.equal(afterBlackTie.openingRoll?.isTie, true);

  const decision = classifyOnlineDiceTransition({
    roomCode: 'NRD-1234',
    roundNumber: 1,
    prevBoard: afterWhite,
    nextBoard: afterBlackTie,
    adminRollChanged: false,
    lastHandledOpeningRollKey: whiteKey,
    lastHandledDiceRollKey: null,
  });

  assert.equal(decision.kind, 'opening_die');
  assert.deepEqual(decision.animateOpeningSides, ['black']);
  assert.equal(decision.playDiceSound, true);

  // Duplicate snapshot of the same tie must NOT re-trigger
  const echoDecision = classifyOnlineDiceTransition({
    roomCode: 'NRD-1234',
    roundNumber: 1,
    prevBoard: afterBlackTie,
    nextBoard: cloneAsFirestoreEcho(afterBlackTie),
    adminRollChanged: false,
    lastHandledOpeningRollKey: decision.nextOpeningRollKey,
    lastHandledDiceRollKey: decision.nextDiceRollKey,
  });

  assert.equal(echoDecision.kind, 'none');
  assert.deepEqual(echoDecision.animateOpeningSides, []);
  assert.equal(echoDecision.playDiceSound, false);

  // Tie reset (4/4 -> null/null, attempt 2) must NOT trigger animation or sound!
  const afterReset = resetOpeningTie(afterBlackTie);
  const resetDecision = classifyOnlineDiceTransition({
    roomCode: 'NRD-1234',
    roundNumber: 1,
    prevBoard: afterBlackTie,
    nextBoard: afterReset,
    adminRollChanged: false,
    lastHandledOpeningRollKey: decision.nextOpeningRollKey,
    lastHandledDiceRollKey: decision.nextDiceRollKey,
  });

  assert.equal(resetDecision.kind, 'none');
  assert.deepEqual(resetDecision.animateOpeningSides, []);
  assert.equal(resetDecision.playDiceSound, false);
});

test('opening_roll: resolving opening roll to moving plays once and ignores Firestore echo', () => {
  const initial = createInitialGameState(SHORT_CONFIG);
  const afterWhite = submitOpeningDie(initial, 'white', 5);
  const whiteKey = buildOpeningRollEventKey('NRD-1234', 1, afterWhite.openingRoll);

  // Case A: Opponent (black) rolls 2 remotely -> transitions to moving with [5, 2]
  const resolved = submitOpeningDie(afterWhite, 'black', 2);
  assert.equal(resolved.turnPhase, 'moving');
  assert.equal(resolved.currentPlayer, 'white');

  const remoteDecision = classifyOnlineDiceTransition({
    roomCode: 'NRD-1234',
    roundNumber: 1,
    prevBoard: afterWhite,
    nextBoard: resolved,
    adminRollChanged: false,
    lastHandledOpeningRollKey: whiteKey,
    lastHandledDiceRollKey: null,
  });

  assert.equal(remoteDecision.kind, 'opening_resolved');
  assert.equal(remoteDecision.animateNormalDice, true);
  assert.equal(remoteDecision.playDiceSound, true);

  // Firestore serverTimestamp echo arrives for the same resolved moving state
  const echoDecision = classifyOnlineDiceTransition({
    roomCode: 'NRD-1234',
    roundNumber: 1,
    prevBoard: resolved,
    nextBoard: cloneAsFirestoreEcho(resolved),
    adminRollChanged: false,
    lastHandledOpeningRollKey: remoteDecision.nextOpeningRollKey,
    lastHandledDiceRollKey: remoteDecision.nextDiceRollKey,
  });

  assert.equal(echoDecision.kind, 'none');
  assert.equal(echoDecision.animateNormalDice, false);
  assert.equal(echoDecision.playDiceSound, false);

  // Case B: Local player rolled the 2nd opening die optimistically -> already recorded diceKey
  const localDiceKey = buildDiceRollEventKey('NRD-1234', 1, resolved);
  const localOpeningKey = buildOpeningRollEventKey('NRD-1234', 1, resolved.openingRoll);
  const localEchoDecision = classifyOnlineDiceTransition({
    roomCode: 'NRD-1234',
    roundNumber: 1,
    prevBoard: afterWhite,
    nextBoard: resolved,
    adminRollChanged: false,
    lastHandledOpeningRollKey: localOpeningKey,
    lastHandledDiceRollKey: localDiceKey,
  });

  assert.equal(localEchoDecision.kind, 'none');
  assert.equal(localEchoDecision.animateNormalDice, false);
  assert.equal(localEchoDecision.playDiceSound, false);
});

test('normal turn roll and no_moves dedupe cleanly across Firestore echoes', () => {
  const initial = createInitialGameState(SHORT_CONFIG);
  const waiting: GameState = {
    ...initial,
    turnPhase: 'waiting_roll',
    openingRoll: null,
    currentPlayer: 'black',
    turnNumber: 2,
  };
  const rolled = startTurnWithDice(waiting, 6, 4);

  const first = classifyOnlineDiceTransition({
    roomCode: 'NRD-5555',
    roundNumber: 1,
    prevBoard: waiting,
    nextBoard: rolled,
    adminRollChanged: false,
    lastHandledOpeningRollKey: null,
    lastHandledDiceRollKey: null,
  });
  assert.equal(first.kind, 'normal_roll');
  assert.equal(first.playDiceSound, true);
  assert.equal(first.animateNormalDice, true);

  const second = classifyOnlineDiceTransition({
    roomCode: 'NRD-5555',
    roundNumber: 1,
    prevBoard: rolled,
    nextBoard: cloneAsFirestoreEcho(rolled),
    adminRollChanged: false,
    lastHandledOpeningRollKey: first.nextOpeningRollKey,
    lastHandledDiceRollKey: first.nextDiceRollKey,
  });
  assert.equal(second.kind, 'none');
  assert.equal(second.playDiceSound, false);
});
