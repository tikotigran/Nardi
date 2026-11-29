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
  isRoomHostOnline,
} from './onlineRoomService';

function makeProfile(id: string, name: string): PlayerProfile {
  return {
    id,
    name,
    country: 'RU',
    preferredMode: 'short',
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
