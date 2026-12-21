import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createDefaultProfile } from './profileService';
import { forfeitMatchByLeave, timeoutCurrentMatch } from './matchService';
import {
  DISCONNECT_WAIT_TIMEOUT_MS,
  FirestoreRoomDoc,
  REMATCH_OFFER_TIMEOUT_MS,
  buildNewOnlineRoomPayload,
  buildReopenedWaitingRoomPatch,
  firestoreDocToRoomState,
  isRoomReconnectable,
  pickMostRecentActiveRoom,
  sanitizeDisconnectedAt,
  sanitizeRematchOffer,
} from './onlineRoomService';

function makeActiveOnlineRoom(
  overrides: Partial<FirestoreRoomDoc> = {}
): FirestoreRoomDoc {
  const hostProfile = { ...createDefaultProfile(), id: 'host_1', name: 'Host' };
  const base = buildNewOnlineRoomPayload({
    mode: 'short',
    targetScore: 5,
    scoringMode: 'wins',
    colorChoice: 'white',
    stake: 0,
    profile: hostProfile,
    hostUid: 'host_1',
    isPublic: true,
    customCode: 'NRD-TEST',
  });
  const now = Date.now();
  return {
    ...base,
    guestUid: 'guest_1',
    status: 'playing',
    lastMoveAt: now,
    updatedAt: now,
    players: {
      white: { ...base.players.white, id: 'host_1', name: 'Host', isBot: false },
      black: {
        id: 'guest_1',
        side: 'black',
        name: 'Guest',
        avatar: base.players.white.avatar,
        isBot: false,
        rating: 1000,
        country: 'RU',
      },
    },
    ...overrides,
  };
}

test('DISCONNECT_WAIT_TIMEOUT_MS is 3 minutes', () => {
  assert.equal(DISCONNECT_WAIT_TIMEOUT_MS, 3 * 60 * 1000);
});

test('sanitizeDisconnectedAt normalizes numbers and nulls', () => {
  assert.deepEqual(sanitizeDisconnectedAt(undefined), { white: null, black: null });
  assert.deepEqual(sanitizeDisconnectedAt({ white: 123456, black: null }), {
    white: 123456,
    black: null,
  });
  assert.deepEqual(sanitizeDisconnectedAt({ white: 'bad', black: 98765 }), {
    white: null,
    black: 98765,
  });
});

test('isRoomReconnectable accepts active playing and round_over rooms for participants', () => {
  const now = Date.now();
  const playing = makeActiveOnlineRoom({ status: 'playing', lastMoveAt: now });
  const roundOver = makeActiveOnlineRoom({ status: 'round_over', lastMoveAt: now });

  assert.equal(isRoomReconnectable(playing, 'host_1', now), true);
  assert.equal(isRoomReconnectable(playing, 'guest_1', now), true);
  assert.equal(isRoomReconnectable(roundOver, 'host_1', now), true);
  assert.equal(isRoomReconnectable(roundOver, 'guest_1', now), true);
});

test('isRoomReconnectable rejects waiting, finished, abandoned, non-participant, missing guest, bot, and stale rooms', () => {
  const now = Date.now();
  const waiting = makeActiveOnlineRoom({ status: 'waiting', guestUid: null });
  const finished = makeActiveOnlineRoom({ status: 'match_over' });
  const abandoned = makeActiveOnlineRoom({ status: 'abandoned' });
  const missingGuest = makeActiveOnlineRoom({ status: 'playing', guestUid: null });
  const staleTs = now - 31 * 60 * 1000;
  const stale = makeActiveOnlineRoom({
    status: 'playing',
    lastMoveAt: staleTs,
    updatedAt: staleTs,
    hostLastSeenMs: staleTs,
    lastHeartbeatAtMs: staleTs,
    expiresAtMs: undefined,
    createdAtMs: staleTs,
  });
  const base = makeActiveOnlineRoom({ status: 'playing', lastMoveAt: now });
  const vsBot = makeActiveOnlineRoom({
    status: 'playing',
    lastMoveAt: now,
    players: {
      white: base.players.white,
      black: { ...base.players.black, isBot: true },
    },
  });

  assert.equal(isRoomReconnectable(waiting, 'host_1', now), false);
  assert.equal(isRoomReconnectable(finished, 'host_1', now), false);
  assert.equal(isRoomReconnectable(abandoned, 'host_1', now), false);
  assert.equal(isRoomReconnectable(missingGuest, 'host_1', now), false);
  assert.equal(isRoomReconnectable(base, 'stranger_9', now), false);
  assert.equal(isRoomReconnectable(stale, 'host_1', now), false);
  assert.equal(isRoomReconnectable(vsBot, 'host_1', now), false);
});

test('pickMostRecentActiveRoom chooses the most recently active valid room', () => {
  const now = Date.now();
  const olderTs = now - 5 * 60 * 1000;
  const newerTs = now - 10 * 1000;
  const older = makeActiveOnlineRoom({
    roomCode: 'NRD-OLD1',
    lastMoveAt: olderTs,
    updatedAt: olderTs,
    hostLastSeenMs: olderTs,
    lastHeartbeatAtMs: olderTs,
    expiresAtMs: undefined,
    createdAtMs: olderTs,
  });
  const newer = makeActiveOnlineRoom({
    roomCode: 'NRD-NEW2',
    lastMoveAt: newerTs,
    updatedAt: newerTs,
    hostLastSeenMs: newerTs,
    lastHeartbeatAtMs: newerTs,
    expiresAtMs: undefined,
    createdAtMs: newerTs,
  });
  const done = makeActiveOnlineRoom({
    roomCode: 'NRD-DONE',
    status: 'match_over',
    lastMoveAt: now,
    updatedAt: now,
  });

  const picked = pickMostRecentActiveRoom([older, done, newer], 'host_1', now);
  assert.equal(picked?.roomCode, 'NRD-NEW2');
});

test('forfeitMatchByLeave produces match_over preserving marsCount and roundNumber', () => {
  const doc = makeActiveOnlineRoom({
    roundNumber: 4,
    seriesNumber: 2,
    scores: { white: 2, black: 1 },
    marsCount: { white: 1, black: 0 },
  });
  const state = firestoreDocToRoomState(doc, 'host_1');
  const forfeited = forfeitMatchByLeave(state, 'white');

  assert.equal(forfeited.status, 'match_over');
  assert.equal(forfeited.roundNumber, 4);
  assert.equal(forfeited.seriesNumber, 2);
  assert.deepEqual(forfeited.marsCount, { white: 1, black: 0 });
  assert.equal(forfeited.winReason, 'surrender');
  assert.equal(forfeited.lastRoundResult?.winner, 'black');
});

test('firestore.rules permits activeMatchId lifecycle and validates disconnectedAt map', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rules, /'lastRatedRoomCode', 'lastRatedMatchKey', 'activeMatchId'/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(\['activeMatchId', 'updatedAt'\]\)/);
  assert.match(
    rules,
    /'stats', 'modeStats', 'lastRatedRoomCode', 'lastRatedMatchKey', 'activeMatchId', 'updatedAt'/
  );
  assert.match(
    rules,
    /!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['disconnectedAt'\]\)/
  );
  assert.match(rules, /\|\| incoming\(\)\.disconnectedAt == null/);
  assert.match(rules, /\|\| incoming\(\)\.disconnectedAt is map/);
  assert.match(
    rules,
    /!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['rematchOffer'\]\)/
  );
  assert.match(
    rules,
    /affectedKeys\(\)\.hasOnly\(\['rematchOffer', 'updatedAt'\]\)/
  );
});

test('REMATCH_OFFER_TIMEOUT_MS is 30 seconds and sanitizeRematchOffer normalizes payload', () => {
  assert.equal(REMATCH_OFFER_TIMEOUT_MS, 30 * 1000);
  assert.equal(sanitizeRematchOffer(null), null);
  assert.deepEqual(
    sanitizeRematchOffer({
      votes: { white: 'yes', black: 'invalid' },
      expiresAtMs: 999999,
      outcome: 'pending',
      nextRoomCode: 'nrd-next',
    }),
    {
      votes: { white: 'yes', black: null },
      expiresAtMs: 999999,
      outcome: 'pending',
      nextRoomCode: 'NRD-NEXT',
    }
  );
});

test('buildReopenedWaitingRoomPatch preserves host, rules, and stake while resetting match state', () => {
  const finished = makeActiveOnlineRoom({
    status: 'match_over',
    mode: 'long',
    targetScore: 3,
    scoringMode: 'points',
    stake: 100,
    pot: 200,
    scores: { white: 3, black: 1 },
    roundNumber: 4,
    seriesNumber: 2,
    marsCount: { white: 1, black: 0 },
    payoutSettled: true,
    payoutWinnerUid: 'host_1',
    winReason: 'timeout',
    disconnectedAt: { white: null, black: 123456 },
    rematchOffer: { votes: { white: 'yes', black: 'no' }, outcome: 'declined' },
  });
  const now = Date.now();
  const patch = buildReopenedWaitingRoomPatch(finished, now);

  assert.equal(patch.status, 'waiting');
  assert.equal(patch.guestUid, null);
  assert.equal(patch.players?.white.id, 'host_1');
  assert.equal(patch.players?.black.id, 'waiting_guest');
  assert.deepEqual(patch.scores, { white: 0, black: 0 });
  assert.equal(patch.roundNumber, 1);
  assert.equal(patch.seriesNumber, 3);
  assert.deepEqual(patch.marsCount, { white: 0, black: 0 });
  assert.equal(patch.payoutSettled, false);
  assert.equal(patch.payoutWinnerUid, null);
  assert.equal(patch.winReason, null);
  assert.equal(patch.rematchOffer, null);
  assert.deepEqual(patch.disconnectedAt, { white: null, black: null });
  assert.equal(patch.hostLastSeenMs, now);
  assert.equal(patch.boardState?.config.mode, 'long');
  assert.equal(patch.boardState?.config.targetScore, 3);
  assert.equal(patch.boardState?.borneOff.white, 0);
  assert.equal(patch.boardState?.borneOff.black, 0);
});

test('timeoutCurrentMatch finishes both playing and round_over rooms with winReason timeout', () => {
  const doc = makeActiveOnlineRoom({
    status: 'round_over',
    scores: { white: 1, black: 0 },
  });
  const state = firestoreDocToRoomState(doc, 'host_1');
  const timedOut = timeoutCurrentMatch(state, 'black');

  assert.equal(timedOut.status, 'match_over');
  assert.equal(timedOut.winReason, 'timeout');
  assert.equal(timedOut.lastRoundResult?.byTimeout, true);
  assert.equal(timedOut.lastRoundResult?.winner, 'white');
  assert.equal(timedOut.rematchOffer ?? null, null);
});
