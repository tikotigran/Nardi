import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerProfile } from '../game/types';
import {
  LocalTableMap,
  createLocalTableInMap,
  filterOpenTablesByMode,
  joinLocalTableInMap,
  pruneStaleLocalTables,
  touchLocalTableHeartbeatInMap,
} from './lobbyService';
import {
  HOST_ONLINE_TIMEOUT_MS,
  STALE_ROOM_INACTIVITY_MS,
  WAITING_ROOM_TTL_MS,
  isRoomExpired,
  isRoomHostOnline,
  isRoomStale,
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

