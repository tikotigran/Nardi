import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createDefaultProfile } from './profileService';
import { forfeitMatchByLeave, timeoutCurrentMatch } from './matchService';
import {
  DISCONNECT_WAIT_TIMEOUT_MS,
  FirestoreRoomDoc,
  RECONNECT_GRACE_PERIOD_MS,
  REMATCH_OFFER_TIMEOUT_MS,
  buildNewOnlineRoomPayload,
  buildReopenedWaitingRoomPatch,
  canClientAbandonRoom,
  classifyActiveRoomForReconnect,
  firestoreDocToRoomState,
  isRoomReconnectable,
  pickMostRecentActiveRoom,
  sanitizeDisconnectedAt,
  sanitizeRematchOffer,
  shouldIgnoreStaleRoomSnapshot,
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
    playerLastSeenMs: undefined,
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
    playerLastSeenMs: undefined,
    lastHeartbeatAtMs: olderTs,
    expiresAtMs: undefined,
    createdAtMs: olderTs,
  });
  const newer = makeActiveOnlineRoom({
    roomCode: 'NRD-NEW2',
    lastMoveAt: newerTs,
    updatedAt: newerTs,
    hostLastSeenMs: newerTs,
    playerLastSeenMs: undefined,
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

test('firestore.rules supports disconnect timeout and keeps settlement lookups within Firestore limit', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rules, /function isRoomDisconnectedTimedOut\(stallingSide\)/);
  assert.match(rules, /'disconnectedAt' in existing\(\)/);
  assert.match(rules, /existing\(\)\.disconnectedAt\[stallingSide\] \+ 180000/);
  assert.match(rules, /return isRoomDisconnectedTimedOut\(stallingSide\)/);

  const txCreateBlock = rules.match(
    /incoming\(\)\.type in \['win', 'rake', 'loss'\][\s\S]{0,200};/
  )?.[0];
  assert.ok(txCreateBlock, 'settlement tx allow create rule must exist');
  assert.doesNotMatch(txCreateBlock, /isValidWalletTxEnvelope/);
  assert.match(txCreateBlock, /isValidWalletTxRoomSettlement\(userId, txId\)/);

  const settlementFn = rules.match(
    /function isValidWalletTxRoomSettlement\(userId, txId\) \{[\s\S]*?\n    \}/
  )?.[0];
  assert.ok(settlementFn, 'isValidWalletTxRoomSettlement must exist');
  const settlementLookups =
    settlementFn.match(/\b(?:get|getAfter|exists|existsAfter)\(/g) ?? [];
  assert.equal(settlementLookups.length, 2);

  const ledgerFn = rules.match(
    /function isValidPlatformLedgerCreate\(entryId\) \{[\s\S]*?\n    \}/
  )?.[0];
  assert.ok(ledgerFn, 'isValidPlatformLedgerCreate must exist');
  const ledgerLookups =
    ledgerFn.match(/\b(?:get|getAfter|exists|existsAfter)\(/g) ?? [];
  assert.equal(ledgerLookups.length, 1);
});

test('game UI and ReconnectMatchModal keep only two buttons and no admin refund or lobby-bypass button', () => {
  const modalPath = path.resolve(
    process.cwd(),
    'src/components/ReconnectMatchModal.tsx'
  );
  const modalSrc = fs.readFileSync(modalPath, 'utf8');
  assert.doesNotMatch(
    modalSrc,
    /onAdminForceClose|canAdminForceClose|вернуть ставки|Админ|onDismiss|Выйти в лобби/i
  );
  assert.match(modalSrc, /Вернуться в игру/);
  assert.match(modalSrc, /Выйти \/ Сдаться/);
  assert.match(modalSrc, /reconnect-countdown/);
  assert.match(modalSrc, /onExpired/);
  assert.equal((modalSrc.match(/<button\b/g) ?? []).length, 2);

  const appPath = path.resolve(process.cwd(), 'src/App.tsx');
  const appSrc = fs.readFileSync(appPath, 'utf8');
  assert.doesNotMatch(appSrc, /adminForceCloseRoom|handleAdminForceCloseStuckMatch|Закрыть и вернуть ставки/);
});

test('classifyActiveRoomForReconnect handles countdown, single-side timeout, both offline, stale activity, and TTL expiry', () => {
  const now = Date.now();
  const grace = RECONNECT_GRACE_PERIOD_MS;

  const localDiscActive = makeActiveOnlineRoom({
    lastMoveAt: now - 30_000,
    updatedAt: now - 10_000,
    disconnectedAt: { white: now - 60_000, black: null },
    playerLastSeenMs: { white: now - 60_000, black: now - 5_000 },
  });
  const s1 = classifyActiveRoomForReconnect(localDiscActive, 'host_1', now, grace);
  assert.equal(s1.kind, 'reconnectable');
  if (s1.kind === 'reconnectable') {
    assert.equal(s1.timedSide, 'white');
    assert.equal(s1.deadlineMs, now - 60_000 + grace);
    assert.equal(s1.remainingMs, grace - 60_000);
  }

  const localDiscExpired = makeActiveOnlineRoom({
    lastMoveAt: now - 10_000,
    updatedAt: now - 5_000,
    disconnectedAt: { white: now - grace - 5_000, black: null },
    playerLastSeenMs: { white: now - grace - 5_000, black: now - 5_000 },
  });
  const s2 = classifyActiveRoomForReconnect(localDiscExpired, 'host_1', now, grace);
  assert.deepEqual(s2, {
    kind: 'expired_timeout',
    losingSide: 'white',
    reason: 'local_disconnected',
  });

  const oppDiscExpired = makeActiveOnlineRoom({
    lastMoveAt: now - 10_000,
    updatedAt: now - 5_000,
    disconnectedAt: { white: null, black: now - grace - 1_000 },
    playerLastSeenMs: { white: now - 5_000, black: now - grace - 1_000 },
  });
  const s3 = classifyActiveRoomForReconnect(oppDiscExpired, 'host_1', now, grace);
  assert.deepEqual(s3, {
    kind: 'expired_timeout',
    losingSide: 'black',
    reason: 'opponent_disconnected',
  });

  const bothOffline = makeActiveOnlineRoom({
    lastMoveAt: now - 5_000,
    updatedAt: now - 5_000,
    playerLastSeenMs: { white: now - grace - 10_000, black: now - grace - 10_000 },
  });
  const s4 = classifyActiveRoomForReconnect(bothOffline, 'host_1', now, grace);
  assert.deepEqual(s4, { kind: 'dead_abandoned', reason: 'both_offline' });

  const staleActivity = makeActiveOnlineRoom({
    lastMoveAt: now - grace - 10_000,
    updatedAt: now - grace - 10_000,
    hostLastSeenMs: now - grace - 10_000,
    playerLastSeenMs: undefined,
    lastHeartbeatAtMs: now - grace - 10_000,
    createdAtMs: now - grace - 10_000,
    expiresAtMs: undefined,
  });
  const s5 = classifyActiveRoomForReconnect(staleActivity, 'host_1', now, grace);
  assert.deepEqual(s5, { kind: 'dead_abandoned', reason: 'stale_activity' });

  const ttlExpired = makeActiveOnlineRoom({
    lastMoveAt: now,
    updatedAt: now,
    expiresAtMs: now - 1_000,
  });
  const s6 = classifyActiveRoomForReconnect(ttlExpired, 'host_1', now, grace);
  assert.deepEqual(s6, { kind: 'dead_abandoned', reason: 'expired_ttl' });
});

test('firestore.rules validates playerLastSeenMs and guards paid room abandonment', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rules, /function isRoomInactiveExpired\(\)/);
  assert.match(
    rules,
    /!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['playerLastSeenMs'\]\)/
  );
  assert.match(rules, /\|\| incoming\(\)\.playerLastSeenMs is map/);
  assert.match(
    rules,
    /!\(incoming\(\)\.status in \['abandoned', 'cancelled'\]\)\s*\|\|\s*existing\(\)\.status == 'waiting'\s*\|\|\s*isRoomInactiveExpired\(\)/
  );
});

test('canClientAbandonRoom mirrors firestore.rules and skips non-expired active paid rooms', () => {
  const now = 1_700_500_000_000;
  // Active paid room with fresh server heartbeat/expiresAt -> blocked
  assert.equal(
    canClientAbandonRoom(
      {
        status: 'playing',
        stake: 100,
        expiresAt: { toMillis: () => now + 60_000 },
        lastHeartbeatAtMs: now - 30_000,
        updatedAt: { toMillis: () => now - 30_000 },
      },
      now
    ),
    false
  );
  // Active paid room just expired with 5s buffer -> allowed
  assert.equal(
    canClientAbandonRoom(
      {
        status: 'playing',
        stake: 100,
        expiresAt: { toMillis: () => now - 6_000 },
        lastHeartbeatAtMs: now - 30_000,
        updatedAt: { toMillis: () => now - 30_000 },
      },
      now
    ),
    true
  );
  // Active paid room with stale heartbeat (>180s + 5s) -> allowed
  assert.equal(
    canClientAbandonRoom(
      {
        status: 'round_over',
        stake: 100,
        expiresAt: { toMillis: () => now + 60_000 },
        lastHeartbeatAtMs: now - 190_000,
        updatedAt: { toMillis: () => now - 190_000 },
      },
      now
    ),
    true
  );
  // Free room or waiting paid room -> allowed; already closed -> skipped
  assert.equal(canClientAbandonRoom({ status: 'playing', stake: 0 }, now), true);
  assert.equal(canClientAbandonRoom({ status: 'waiting', stake: 100 }, now), true);
  assert.equal(canClientAbandonRoom({ status: 'abandoned', stake: 0 }, now), false);
  assert.equal(canClientAbandonRoom({ status: 'match_over', stake: 100 }, now), false);
});

test('shouldIgnoreStaleRoomSnapshot enforces monotonic stateVersion while allowing round and terminal transitions', () => {
  const prevRoom = {
    roomCode: 'NRD-VER1',
    status: 'playing' as const,
    guestUid: 'guest_1',
    hostUid: 'host_1',
    opponent: 'online' as const,
    stateVersion: 5,
    roundNumber: 1,
    seriesNumber: 1,
  };

  // Older stateVersion on same round while playing -> ignored
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: {
        status: 'playing',
        hostUid: 'host_1',
        guestUid: 'guest_1',
        stateVersion: 4,
        roundNumber: 1,
        seriesNumber: 1,
      },
      prevRoom,
      roomCode: 'NRD-VER1',
      actorId: 'host_1',
      meta: { fromCache: false },
    }),
    true
  );

  // Equal stateVersion -> accepted
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: {
        status: 'playing',
        hostUid: 'host_1',
        guestUid: 'guest_1',
        stateVersion: 5,
        roundNumber: 1,
        seriesNumber: 1,
      },
      prevRoom,
      roomCode: 'NRD-VER1',
      actorId: 'host_1',
      meta: { fromCache: false },
    }),
    false
  );

  // Higher stateVersion -> accepted
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: {
        status: 'playing',
        hostUid: 'host_1',
        guestUid: 'guest_1',
        stateVersion: 6,
        roundNumber: 1,
        seriesNumber: 1,
      },
      prevRoom,
      roomCode: 'NRD-VER1',
      actorId: 'host_1',
      meta: { fromCache: false },
    }),
    false
  );

  // Terminal transition (match_over) allowed even if version is lower
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: {
        status: 'match_over',
        hostUid: 'host_1',
        guestUid: 'guest_1',
        stateVersion: 4,
        roundNumber: 1,
        seriesNumber: 1,
      },
      prevRoom,
      roomCode: 'NRD-VER1',
      actorId: 'host_1',
      meta: { fromCache: false },
    }),
    false
  );

  // Next round transition allowed even if version is lower
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: {
        status: 'playing',
        hostUid: 'host_1',
        guestUid: 'guest_1',
        stateVersion: 1,
        roundNumber: 2,
        seriesNumber: 1,
      },
      prevRoom,
      roomCode: 'NRD-VER1',
      actorId: 'host_1',
      meta: { fromCache: false },
    }),
    false
  );
});
