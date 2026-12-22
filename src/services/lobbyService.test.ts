import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerProfile } from '../game/types';
import {
  LocalTableMap,
  createLocalTableInMap,
  filterOpenTablesByMode,
  inspectLobbyTableVisibility,
  isTableOpenInLobby,
  joinLocalTableInMap,
  pruneStaleLocalTables,
  touchLocalTableHeartbeatInMap,
} from './lobbyService';
import {
  HOST_ONLINE_TIMEOUT_MS,
  STALE_ROOM_INACTIVITY_MS,
  WAITING_ROOM_TTL_MS,
  extractFirestoreFailureDetails,
  getRoomHostLastSeenMs,
  hasOpenGuestSlot,
  isRoomExpired,
  isRoomHostOnline,
  isRoomStale,
  shouldIgnoreStaleRoomSnapshot,
} from './onlineRoomService';
import { isAdminRoomStale } from './adminLogic';

function makeProfile(id: string, name: string): PlayerProfile {
  return {
    id,
    name,
    country: 'RU',
    avatar: { type: 'preset', id: 'crown' },
    rating: 1200,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      marsWins: 0,
      currentStreak: 0,
      bestStreak: 0,
    },
  };
}

test('isRoomHostOnline honors hostLastSeenMs and Firestore Timestamp updatedAt', () => {
  const t0 = 1_700_000_000_000;
  assert.equal(
    isRoomHostOnline(
      { status: 'waiting', hostLastSeenMs: t0 },
      t0 + HOST_ONLINE_TIMEOUT_MS - 1000
    ),
    true
  );
  assert.equal(
    isRoomHostOnline(
      { status: 'waiting', hostLastSeenMs: t0 },
      t0 + HOST_ONLINE_TIMEOUT_MS + 1000
    ),
    false
  );
  assert.equal(
    isRoomHostOnline(
      {
        status: 'waiting',
        updatedAt: { toMillis: () => t0 + 10_000 },
        hostLastSeenMs: t0,
      },
      t0 + 10_000 + HOST_ONLINE_TIMEOUT_MS - 500
    ),
    true
  );
});

test('filterOpenTablesByMode hides tables whose host went offline', () => {
  const t0 = 1_700_000_000_000;
  const hostProfile = makeProfile('host_1', 'Хост');
  const { nextMap: map1, table: table1 } = createLocalTableInMap(
    {},
    {
      mode: 'short',
      targetScore: 1,
      scoringMode: 'wins',
      colorChoice: 'auto',
      profile: hostProfile,
      hostUid: 'host_1',
    },
    t0
  );
  const { nextMap: map2, table: table2 } = createLocalTableInMap(
    map1,
    {
      mode: 'long',
      targetScore: 3,
      scoringMode: 'points',
      colorChoice: 'white',
      profile: makeProfile('host_2', 'Онлайн'),
      hostUid: 'host_2',
    },
    t0
  );

  // Advance clock past timeout, but only host_2 sends a heartbeat
  const later = t0 + HOST_ONLINE_TIMEOUT_MS + 5000;
  const updatedMap = touchLocalTableHeartbeatInMap(map2, table2.roomCode, later - 5000);
  const visible = filterOpenTablesByMode(Object.values(updatedMap), 'all', later);

  assert.equal(visible.length, 1);
  assert.equal(visible[0].roomCode, table2.roomCode);
  assert.notEqual(visible[0].roomCode, table1.roomCode);
});

test('joinLocalTableInMap rejects joining a table when host is offline and allows active host', () => {
  const t0 = 1_700_000_000_000;
  const hostProfile = makeProfile('host_1', 'Хост');
  const guestProfile = makeProfile('guest_1', 'Гость');

  const { nextMap, table } = createLocalTableInMap(
    {},
    {
      mode: 'short',
      targetScore: 1,
      scoringMode: 'wins',
      colorChoice: 'auto',
      profile: hostProfile,
      hostUid: 'host_1',
    },
    t0
  );

  // Offline after timeout -> rejected
  assert.throws(
    () =>
      joinLocalTableInMap(
        nextMap,
        {
          tableId: table.roomCode,
          profile: guestProfile,
          guestUid: 'guest_1',
        },
        t0 + HOST_ONLINE_TIMEOUT_MS + 1000
      ),
    /вышел из сети/
  );

  // Online within timeout -> succeeds
  const joined = joinLocalTableInMap(
    nextMap,
    {
      tableId: table.roomCode,
      profile: guestProfile,
      guestUid: 'guest_1',
    },
    t0 + 10_000
  );
  assert.equal(joined.result.kind, 'joined');
  assert.equal(joined.result.room.status, 'playing');
  assert.equal(joined.result.room.guestUid, 'guest_1');
});

test('pruneStaleLocalTables removes expired waiting tables without touching fresh ones', () => {
  const t0 = 1_700_000_000_000;
  const { nextMap, table } = createLocalTableInMap(
    {} as LocalTableMap,
    {
      mode: 'short',
      targetScore: 1,
      scoringMode: 'wins',
      colorChoice: 'auto',
      profile: makeProfile('host_1', 'Хост'),
      hostUid: 'host_1',
    },
    t0
  );

  const kept = pruneStaleLocalTables(nextMap, t0 + HOST_ONLINE_TIMEOUT_MS - 100);
  assert.equal(Object.keys(kept).length, 1);

  const pruned = pruneStaleLocalTables(nextMap, t0 + HOST_ONLINE_TIMEOUT_MS + 100);
  assert.equal(Object.keys(pruned).length, 0);
  assert.equal(pruned[table.roomCode], undefined);
});

test('joinLocalTableInMap blocks host from joining their own waiting table', () => {
  const t0 = 1_700_000_000_000;
  const hostProfile = makeProfile('host_1', 'Хост');
  const { nextMap, table } = createLocalTableInMap(
    {},
    {
      mode: 'short',
      targetScore: 1,
      scoringMode: 'wins',
      colorChoice: 'auto',
      profile: hostProfile,
      hostUid: 'host_1',
    },
    t0
  );

  assert.throws(
    () =>
      joinLocalTableInMap(
        nextMap,
        {
          tableId: table.roomCode,
          profile: hostProfile,
          guestUid: 'host_1',
        },
        t0 + 1000
      ),
    /Нельзя войти за свой собственный стол с этого же аккаунта/
  );
});

test('createLocalTableInMap and joinLocalTableInMap configure stake, pot, 45s timer, and 90s reserve bank', () => {
  const t0 = 1_700_000_000_000;
  const hostProfile = makeProfile('host_1', 'Хост');
  const guestProfile = makeProfile('guest_1', 'Гость');

  const { nextMap, table } = createLocalTableInMap(
    {},
    {
      mode: 'short',
      targetScore: 1,
      scoringMode: 'wins',
      colorChoice: 'white',
      stake: 250,
      profile: hostProfile,
      hostUid: 'host_1',
    },
    t0
  );

  assert.equal(table.stake, 250);
  assert.equal(table.pot, 250);
  assert.equal(table.rakePercent, 0);
  assert.equal(table.turnDurationSec, 45);
  assert.deepEqual(table.reserveBankMs, { white: 90_000, black: 90_000 });

  const joined = joinLocalTableInMap(
    nextMap,
    {
      tableId: table.roomCode,
      profile: guestProfile,
      guestUid: 'guest_1',
    },
    t0 + 5_000
  );
  assert.equal(joined.result.kind, 'joined');
  assert.equal(joined.result.room.pot, 500);
  assert.equal(joined.result.room.stake, 250);
  assert.equal(joined.result.room.turnStartedAtMs, t0 + 5_000);
});

test('pruneStaleLocalTables invokes onPrunedWaitingTable for expired waiting paid tables', () => {
  const t0 = 1_700_000_000_000;
  const { nextMap, table } = createLocalTableInMap(
    {} as LocalTableMap,
    {
      mode: 'long',
      targetScore: 1,
      scoringMode: 'wins',
      colorChoice: 'auto',
      stake: 100,
      profile: makeProfile('host_paid', 'Платный'),
      hostUid: 'host_paid',
    },
    t0
  );

  const prunedWaiting: string[] = [];
  const next = pruneStaleLocalTables(
    nextMap,
    t0 + HOST_ONLINE_TIMEOUT_MS + 1000,
    (expiredTable) => {
      prunedWaiting.push(expiredTable.roomCode);
    }
  );
  assert.deepEqual(prunedWaiting, [table.roomCode]);
  assert.equal(next[table.roomCode], undefined);
});

test('isRoomStale detects >30m inactivity across waiting/playing rooms and excludes them from open lobby tables', () => {
  const nowMs = 1_700_050_000_000;
  const freshWaiting = {
    roomCode: 'TBL-1',
    status: 'waiting' as const,
    mode: 'short' as const,
    guestUid: null,
    hostLastSeenMs: nowMs - 10_000,
    updatedAt: nowMs - 10_000,
    createdAtMs: nowMs - 10_000,
  };
  const deadWaiting = {
    roomCode: 'TBL-DEAD',
    status: 'waiting' as const,
    mode: 'short' as const,
    guestUid: null,
    updatedAt: nowMs - STALE_ROOM_INACTIVITY_MS - 5000,
    createdAtMs: nowMs - STALE_ROOM_INACTIVITY_MS - 5000,
  };
  const deadPlaying = {
    roomCode: 'NRD-J4HC',
    status: 'playing' as const,
    mode: 'short' as const,
    guestUid: 'g1',
    lastMoveAt: nowMs - STALE_ROOM_INACTIVITY_MS - 1000,
  };

  assert.equal(isRoomStale(freshWaiting as never, nowMs), false);
  assert.equal(isRoomStale(deadWaiting as never, nowMs), true);
  assert.equal(isRoomStale(deadPlaying as never, nowMs), true);

  const visible = filterOpenTablesByMode(
    [freshWaiting as never, deadWaiting as never],
    'all',
    nowMs
  );
  assert.deepEqual(
    visible.map((t) => t.roomCode),
    ['TBL-1']
  );
});

test('room TTL expiresAtMs and lastHeartbeatAtMs govern waiting visibility, pruning, and admin stale detection', () => {
  const nowMs = 1_700_100_000_000;
  const { table, nextMap } = createLocalTableInMap(
    {},
    {
      mode: 'short',
      targetScore: 1,
      scoringMode: 'wins',
      colorChoice: 'auto',
      profile: makeProfile('h1', 'Host'),
      hostUid: 'h1',
    },
    nowMs
  );

  assert.equal(table.lastHeartbeatAtMs, nowMs);
  assert.equal(table.expiresAtMs, nowMs + WAITING_ROOM_TTL_MS);
  assert.equal(isRoomExpired(table, nowMs + WAITING_ROOM_TTL_MS - 1), false);
  assert.equal(isRoomExpired(table, nowMs + WAITING_ROOM_TTL_MS), true);
  assert.equal(isRoomStale(table, nowMs + WAITING_ROOM_TTL_MS), true);
  assert.equal(isAdminRoomStale(table, nowMs + WAITING_ROOM_TTL_MS), true);

  assert.equal(
    filterOpenTablesByMode([table], 'all', nowMs + WAITING_ROOM_TTL_MS).length,
    0
  );

  // Heartbeat extends TTL cleanly
  const touched = touchLocalTableHeartbeatInMap(nextMap, table.roomCode, nowMs + 60_000);
  const refreshed = touched[table.roomCode];
  assert.equal(refreshed.lastHeartbeatAtMs, nowMs + 60_000);
  assert.equal(refreshed.expiresAtMs, nowMs + 60_000 + WAITING_ROOM_TTL_MS);
  assert.equal(isRoomExpired(refreshed, nowMs + WAITING_ROOM_TTL_MS), false);

  // Pruner drops expired waiting tables even if hostLastSeenMs is fresh
  const pruned = pruneStaleLocalTables(
    {
      [table.roomCode]: {
        ...table,
        hostLastSeenMs: nowMs + WAITING_ROOM_TTL_MS,
        expiresAtMs: nowMs - 1,
      },
    },
    nowMs
  );
  assert.equal(pruned[table.roomCode], undefined);
});

test('getRoomHostLastSeenMs picks newest timestamp instead of short-circuiting on older updatedAt', () => {
  const t0 = 1_700_200_000_000;
  assert.equal(
    getRoomHostLastSeenMs({
      updatedAt: { toMillis: () => t0 - 60_000 },
      lastHeartbeatAt: null,
      lastHeartbeatAtMs: t0 - 15_000,
      hostLastSeenMs: t0,
      createdAt: { toMillis: () => t0 - 90_000 },
      createdAtMs: t0 - 90_000,
    }),
    t0
  );
  assert.equal(
    isRoomHostOnline(
      {
        status: 'waiting',
        updatedAt: { toMillis: () => t0 - HOST_ONLINE_TIMEOUT_MS - 10_000 },
        hostLastSeenMs: t0,
      },
      t0 + 5_000
    ),
    true
  );
});

test('filterOpenTablesByMode separates waiting open tables from playing/joined/private and sorts newest first', () => {
  const nowMs = 1_700_300_000_000;
  assert.equal(hasOpenGuestSlot({ guestUid: null }), true);
  assert.equal(hasOpenGuestSlot({ guestUid: undefined }), true);
  assert.equal(hasOpenGuestSlot({ guestUid: '' }), true);
  assert.equal(hasOpenGuestSlot({ guestUid: '   ' }), true);
  assert.equal(hasOpenGuestSlot({ guestUid: 'guest_1' }), false);

  const olderWaiting = {
    roomCode: 'NRD-OLD',
    status: 'waiting' as const,
    mode: 'short' as const,
    isPublic: true,
    guestUid: null,
    hostLastSeenMs: nowMs - 5_000,
    createdAt: { toMillis: () => nowMs - 40_000 },
  };
  const missingGuestWaiting = {
    roomCode: 'NRD-NEW',
    status: 'waiting' as const,
    mode: 'long' as const,
    isPublic: true,
    guestUid: undefined,
    hostLastSeenMs: nowMs - 2_000,
    createdAt: { toMillis: () => nowMs - 5_000 },
  };
  const emptyGuestWaiting = {
    roomCode: 'NRD-MID',
    status: 'waiting' as const,
    mode: 'short' as const,
    isPublic: true,
    guestUid: '',
    hostLastSeenMs: nowMs - 3_000,
    createdAtMs: nowMs - 20_000,
  };
  const playingJoined = {
    roomCode: 'NRD-PLAY',
    status: 'playing' as const,
    mode: 'short' as const,
    isPublic: true,
    guestUid: 'black_prod',
    hostLastSeenMs: nowMs - 1_000,
    createdAtMs: nowMs - 1_000,
  };
  const waitingButJoined = {
    roomCode: 'NRD-OCCUPIED',
    status: 'waiting' as const,
    mode: 'short' as const,
    isPublic: true,
    guestUid: 'black_prod',
    hostLastSeenMs: nowMs - 1_000,
    createdAtMs: nowMs - 1_000,
  };
  const privateWaiting = {
    roomCode: 'NRD-PRIV',
    status: 'waiting' as const,
    mode: 'short' as const,
    isPublic: false,
    guestUid: null,
    hostLastSeenMs: nowMs - 1_000,
    createdAtMs: nowMs - 1_000,
  };

  assert.equal(isTableOpenInLobby(playingJoined as never, nowMs), false);
  assert.equal(isTableOpenInLobby(waitingButJoined as never, nowMs), false);
  assert.equal(isTableOpenInLobby(privateWaiting as never, nowMs), false);

  const visible = filterOpenTablesByMode(
    [
      olderWaiting as never,
      playingJoined as never,
      emptyGuestWaiting as never,
      waitingButJoined as never,
      privateWaiting as never,
      missingGuestWaiting as never,
    ],
    'all',
    nowMs
  );
  assert.deepEqual(
    visible.map((t) => t.roomCode),
    ['NRD-NEW', 'NRD-MID', 'NRD-OLD']
  );

  const shortOnly = filterOpenTablesByMode(
    [olderWaiting as never, emptyGuestWaiting as never, missingGuestWaiting as never],
    'short',
    nowMs
  );
  assert.deepEqual(
    shortOnly.map((t) => t.roomCode),
    ['NRD-MID', 'NRD-OLD']
  );
});

test('inspectLobbyTableVisibility reports exact reasons why a table is hidden or visible', () => {
  const nowMs = 1_700_400_000_000;
  const openDiag = inspectLobbyTableVisibility(
    {
      roomCode: 'NRD-OPEN',
      status: 'waiting',
      mode: 'short',
      isPublic: true,
      hostUid: 'host_1',
      guestUid: null,
      hostLastSeenMs: nowMs - 5_000,
      expiresAtMs: nowMs + 60_000,
      boardState: { config: { opponent: 'online' } },
    } as never,
    'all',
    nowMs
  );
  assert.equal(openDiag.visible, true);
  assert.equal(openDiag.playersCount, 1);
  assert.equal(openDiag.isPrivate, false);
  assert.deepEqual(openDiag.reasons, []);

  const hiddenDiag = inspectLobbyTableVisibility(
    {
      roomCode: 'NRD-HIDE',
      status: 'playing',
      mode: 'long',
      isPublic: false,
      hostUid: 'host_1',
      guestUid: 'guest_2',
      hostLastSeenMs: nowMs - 5_000,
      expiresAtMs: nowMs - 10_000,
      boardState: { config: { opponent: 'online' } },
    } as never,
    'short',
    nowMs
  );
  assert.equal(hiddenDiag.visible, false);
  assert.equal(hiddenDiag.playersCount, 2);
  assert.equal(hiddenDiag.isPrivate, true);
  assert.ok(hiddenDiag.reasons.includes('status=playing'));
  assert.ok(hiddenDiag.reasons.includes('isPrivate=true'));
  assert.ok(hiddenDiag.reasons.includes('guest_occupied(guest_2)'));
  assert.ok(hiddenDiag.reasons.some((r) => r.startsWith('expired(')));
  assert.ok(hiddenDiag.reasons.includes('mode=long!=short'));
});

test('extractFirestoreFailureDetails extracts code and message from raw and JSON-wrapped errors', () => {
  const raw = Object.assign(new Error('Missing or insufficient permissions.'), {
    code: 'permission-denied',
  });
  assert.deepEqual(extractFirestoreFailureDetails(raw), {
    code: 'permission-denied',
    message: 'Missing or insufficient permissions.',
  });

  const wrapped = new Error(
    JSON.stringify({
      code: 'failed-precondition',
      error: '[failed-precondition] The query requires an index.',
    })
  );
  assert.deepEqual(extractFirestoreFailureDetails(wrapped), {
    code: 'failed-precondition',
    message: '[failed-precondition] The query requires an index.',
  });

  assert.deepEqual(extractFirestoreFailureDetails(new Error('plain error')), {
    code: null,
    message: 'plain error',
  });
});

test('shouldIgnoreStaleRoomSnapshot ignores stale cached waiting and null snapshots after guest join', () => {
  const joinedPrevRoom = {
    roomCode: 'NRD-JOIN',
    status: 'playing' as const,
    hostUid: 'host_1',
    guestUid: 'guest_2',
    opponent: 'online' as const,
  };

  // Classic Firestore runTransaction race: local cache still holds waiting/guestUid=null
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: { status: 'waiting', hostUid: 'host_1', guestUid: null },
      prevRoom: joinedPrevRoom,
      roomCode: 'NRD-JOIN',
      actorId: 'guest_2',
      meta: { fromCache: true, hasPendingWrites: false },
      protectJoinedRoom: true,
    }),
    true
  );

  // Even without fromCache flag, protectJoinedRoom blocks stale waiting doc
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: { status: 'waiting', hostUid: 'host_1', guestUid: null },
      prevRoom: { ...joinedPrevRoom, status: 'lobby', guestUid: null },
      roomCode: 'nrd-join',
      actorId: 'guest_2',
      meta: { fromCache: false },
      protectJoinedRoom: true,
    }),
    true
  );

  // Stale waiting doc when prevRoom already has this guest actively playing
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: { status: 'waiting', hostUid: 'host_1', guestUid: null },
      prevRoom: joinedPrevRoom,
      roomCode: 'NRD-JOIN',
      actorId: 'guest_2',
      meta: { fromCache: false },
      protectJoinedRoom: false,
    }),
    true
  );

  // Cached null snapshot right after join must not drop the room
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: null,
      prevRoom: joinedPrevRoom,
      roomCode: 'NRD-JOIN',
      actorId: 'guest_2',
      meta: { fromCache: true },
      protectJoinedRoom: true,
    }),
    true
  );

  // Confirmed server deletion (not cached) is NOT ignored
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: null,
      prevRoom: joinedPrevRoom,
      roomCode: 'NRD-JOIN',
      actorId: 'guest_2',
      meta: { fromCache: false },
      protectJoinedRoom: true,
    }),
    false
  );

  // Confirmed server reopen after match_over IS allowed so guest returns to lobby cleanly
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: { status: 'waiting', hostUid: 'host_1', guestUid: null },
      prevRoom: { ...joinedPrevRoom, status: 'match_over' },
      roomCode: 'NRD-JOIN',
      actorId: 'guest_2',
      meta: { fromCache: false },
      protectJoinedRoom: false,
    }),
    false
  );

  // Normal server playing snapshot is NOT ignored
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: { status: 'playing', hostUid: 'host_1', guestUid: 'guest_2' },
      prevRoom: joinedPrevRoom,
      roomCode: 'NRD-JOIN',
      actorId: 'guest_2',
      meta: { fromCache: false },
      protectJoinedRoom: true,
    }),
    false
  );

  // Host must NOT revert from playing back to waiting on a stale cached snapshot
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: { status: 'waiting', hostUid: 'host_1', guestUid: null },
      prevRoom: joinedPrevRoom,
      roomCode: 'NRD-JOIN',
      actorId: 'host_1',
      meta: { fromCache: true },
      protectJoinedRoom: false,
    }),
    true
  );

  // Creator in waiting lobby must NOT be kicked out by a transient cached null snapshot
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: null,
      prevRoom: { ...joinedPrevRoom, status: 'lobby', guestUid: null },
      roomCode: 'NRD-JOIN',
      actorId: 'host_1',
      meta: { fromCache: true },
      protectJoinedRoom: false,
    }),
    true
  );

  // Confirmed server deletion of waiting room IS processed
  assert.equal(
    shouldIgnoreStaleRoomSnapshot({
      docData: null,
      prevRoom: { ...joinedPrevRoom, status: 'lobby', guestUid: null },
      roomCode: 'NRD-JOIN',
      actorId: 'host_1',
      meta: { fromCache: false },
      protectJoinedRoom: false,
    }),
    false
  );
});

test('createLocalTableInMap writes real Telegram player name and only falls back to TG #id when empty', () => {
  const hostProfile: PlayerProfile = {
    ...makeProfile('tg_778899', 'Arman Grigoryan'),
    telegramId: 778899,
    firstName: 'Arman',
    lastName: 'Grigoryan',
    username: 'arman_g',
    provider: 'telegram',
  };
  const { table } = createLocalTableInMap({}, {
    mode: 'short',
    targetScore: 1,
    scoringMode: 'wins',
    colorChoice: 'white',
    stake: 1000,
    profile: hostProfile,
    hostUid: 'tg_778899',
  });
  assert.equal(table.players.white.name, 'Arman Grigoryan');

  const emptyNameProfile: PlayerProfile = {
    ...makeProfile('tg_112233', ''),
    telegramId: 112233,
    firstName: '',
    lastName: '',
    username: '',
    provider: 'telegram',
  };
  const { table: fallbackTable } = createLocalTableInMap({}, {
    mode: 'short',
    targetScore: 1,
    scoringMode: 'wins',
    colorChoice: 'white',
    stake: 500,
    profile: emptyNameProfile,
    hostUid: 'tg_112233',
  });
  assert.equal(fallbackTable.players.white.name, 'TG #112233');
});



