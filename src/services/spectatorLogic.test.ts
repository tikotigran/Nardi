import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGameState } from '../game/rules';
import { GameState, WalletDoc } from '../game/types';
import type { FirestoreRoomDoc } from './onlineRoomService';
import {
  buildSpectatorEventsFromSnapshot,
  computeSpectatorMatchTelemetry,
  formatMoveStepRu,
} from './spectatorLogic';

function makeRoomDoc(overrides?: Partial<FirestoreRoomDoc>): FirestoreRoomDoc {
  const board = createInitialGameState({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 3,
    scoringMode: 'points',
  });
  return {
    roomId: 'RM-101',
    roomCode: 'RM-101',
    hostUid: 'u-white',
    guestUid: 'u-black',
    hostSide: 'white',
    colorChoice: 'white',
    isPublic: true,
    status: 'playing',
    mode: 'short',
    targetScore: 3,
    scoringMode: 'points',
    players: {
      white: {
        id: 'u-white',
        side: 'white',
        name: 'Алексей',
        avatar: { type: 'preset', id: 'crown' },
        rating: 1350,
        isBot: false,
      },
      black: {
        id: 'u-black',
        side: 'black',
        name: 'Мария',
        avatar: { type: 'preset', id: 'owl' },
        rating: 1290,
        isBot: false,
      },
    },
    scores: { white: 1, black: 0 },
    roundNumber: 2,
    lastRoundResult: null,
    boardState: board,
    turnDeadline: 1_700_000_045_000,
    turnStartedAtMs: 1_700_000_000_000,
    turnDurationSec: 45,
    reserveBankMs: { white: 90_000, black: 82_000 },
    stake: 100,
    pot: 200,
    rakePercent: 5,
    payoutSettled: false,
    ...overrides,
  };
}

test('formatMoveStepRu formats regular, bar, bear-off, and hit steps cleanly', () => {
  assert.equal(
    formatMoveStepRu('white', {
      from: 24,
      to: 21,
      dieValue: 3,
      dieSlotIndex: 0,
      isHit: false,
    }),
    'Белые: 24 → 21 [3]'
  );

  assert.equal(
    formatMoveStepRu('black', {
      from: 'bar',
      to: 4,
      dieValue: 4,
      dieSlotIndex: 1,
      isHit: true,
    }),
    'Чёрные: Бар → 4 [4] (сбита шашка)'
  );

  assert.equal(
    formatMoveStepRu('white', {
      from: 3,
      to: 'off',
      dieValue: 5,
      dieSlotIndex: 0,
      isHit: false,
    }),
    'Белые: 3 → Сброс [5]'
  );
});

test('computeSpectatorMatchTelemetry resolves balances, pot, rake, and live timers', () => {
  const board = createInitialGameState({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 3,
    scoringMode: 'points',
  });
  const playingBoard: GameState = {
    ...board,
    currentPlayer: 'white',
    turnPhase: 'moving',
    dice: [5, 2],
    diceSlots: [
      { value: 5, used: false },
      { value: 2, used: false },
    ],
    openingRoll: null,
  };
  const room = makeRoomDoc({
    hostSide: 'black',
    hostUid: 'u-black',
    guestUid: 'u-white',
    boardState: playingBoard,
  });

  const wallets: Record<string, WalletDoc> = {
    'u-white': {
      uid: 'u-white',
      balance: 900,
      frozen: 100,
      lastRoomCode: 'RM-101',
      lastTxId: 'tx1',
      lastAction: 'stake_lock_guest',
    },
    'u-black': {
      uid: 'u-black',
      balance: 1450,
      frozen: 100,
      lastRoomCode: 'RM-101',
      lastTxId: 'tx2',
      lastAction: 'stake_lock_host',
    },
  };

  const telemetry = computeSpectatorMatchTelemetry(
    room,
    wallets,
    5,
    1_700_000_015_000
  );

  assert.equal(telemetry.white.uid, 'u-white');
  assert.equal(telemetry.black.uid, 'u-black');
  assert.equal(telemetry.white.availableBalance, 900);
  assert.equal(telemetry.white.frozenBalance, 100);
  assert.equal(telemetry.black.availableBalance, 1450);
  assert.equal(telemetry.pot, 200);
  assert.equal(telemetry.rakePercent, 5);
  assert.equal(telemetry.rakeAmount, 10);
  assert.equal(telemetry.winAmount, 190);
  assert.equal(telemetry.timer.activeSide, 'white');
  assert.equal(telemetry.timer.turnSecondsLeft, 30);
  assert.equal(telemetry.timer.reserveSecondsLeft.white, 90);
  assert.equal(telemetry.timer.reserveSecondsLeft.black, 82);
  assert.equal(telemetry.white.isActiveTurn, true);
  assert.equal(telemetry.black.isActiveTurn, false);
});

test('buildSpectatorEventsFromSnapshot detects dice rolls, moves, turn completion, and match end without duplicates', () => {
  const baseBoard = createInitialGameState({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: 'points',
  });

  const s0 = makeRoomDoc({
    status: 'playing',
    boardState: {
      ...baseBoard,
      currentPlayer: 'white',
      turnPhase: 'waiting_roll',
      dice: null,
      diceSlots: [],
      openingRoll: null,
    },
  });

  const initialEvents = buildSpectatorEventsFromSnapshot(null, s0, 1000);
  assert.equal(initialEvents.length, 1);
  assert.equal(initialEvents[0].kind, 'status');

  // Same snapshot again -> 0 events
  assert.equal(buildSpectatorEventsFromSnapshot(s0, s0, 2000).length, 0);

  // White rolls 6-3
  const s1 = makeRoomDoc({
    boardState: {
      ...s0.boardState,
      currentPlayer: 'white',
      turnPhase: 'moving',
      dice: [6, 3],
      diceSlots: [
        { value: 6, used: false },
        { value: 3, used: false },
      ],
    },
  });
  const rollEvents = buildSpectatorEventsFromSnapshot(s0, s1, 3000);
  assert.equal(rollEvents.length, 1);
  assert.equal(rollEvents[0].kind, 'roll');
  assert.ok(rollEvents[0].text.includes('6–3'));

  // White makes final step that flips turn to black
  const s2 = makeRoomDoc({
    boardState: {
      ...s1.boardState,
      currentPlayer: 'black',
      turnPhase: 'waiting_roll',
      turnNumber: 2,
      dice: null,
      diceSlots: [],
      lastMove: {
        from: 13,
        to: 7,
        dieValue: 6,
        dieSlotIndex: 0,
        isHit: true,
      },
    },
  });
  const moveEvents = buildSpectatorEventsFromSnapshot(s1, s2, 4000);
  assert.equal(moveEvents.length, 1);
  assert.equal(moveEvents[0].kind, 'move');
  assert.equal(moveEvents[0].side, 'white');
  assert.ok(moveEvents[0].text.includes('Белые: 13 → 7 [6] (сбита шашка)'));

  // Match ends
  const s3 = makeRoomDoc({
    status: 'match_over',
    scores: { white: 2, black: 0 },
    winReason: 'surrender',
    boardState: {
      ...s2.boardState,
      turnPhase: 'game_over',
    },
  });
  const endEvents = buildSpectatorEventsFromSnapshot(s2, s3, 5000);
  assert.equal(endEvents.some((e) => e.kind === 'match_end'), true);
});

test('buildSpectatorEventsFromSnapshot logs admin forced dice without duplicate roll events', () => {
  const baseBoard = createInitialGameState({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: 'points',
  });

  const prev = makeRoomDoc({
    status: 'playing',
    boardState: {
      ...baseBoard,
      currentPlayer: 'black',
      turnPhase: 'waiting_roll',
      dice: null,
      diceSlots: [],
      openingRoll: null,
    },
  });

  const next = makeRoomDoc({
    status: 'playing',
    boardState: {
      ...prev.boardState,
      currentPlayer: 'black',
      turnPhase: 'moving',
      dice: [6, 6],
      diceSlots: [
        { value: 6, used: false },
        { value: 6, used: false },
        { value: 6, used: false },
        { value: 6, used: false },
      ],
    },
    adminDiceRoll: {
      rollId: 'adm_1700000000000_abcd',
      dice: [6, 6],
      isDouble: true,
      byUid: 'admin-uid-1',
      atMs: 1_700_000_000_000,
    },
  });

  const events = buildSpectatorEventsFromSnapshot(prev, next, 6000);
  const rollEvents = events.filter((e) => e.kind === 'roll');
  assert.equal(rollEvents.length, 1);
  assert.ok(rollEvents[0].text.includes('Администратор задал зары'));
  assert.ok(rollEvents[0].text.includes('6–6'));
  assert.ok(rollEvents[0].text.includes('Дубль'));
});
