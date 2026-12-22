import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  AdminUserRecord,
  PlatformLedgerEntry,
  WalletDoc,
} from '../game/types';
import {
  OWNER_ADMIN_EMAIL,
  STALE_ROOM_INACTIVITY_MS,
  computePlatformKpis,
  createAdminAuditLogPayload,
  filterAndSortAdminPlayers,
  isAdminRoomStale,
  isOwnerAdminEmail,
  sanitizeEconomyConfig,
} from './adminLogic';
import type { FirestoreRoomDoc } from './onlineRoomService';

test('isOwnerAdminEmail requires exact owner email and verified email', () => {
  assert.equal(isOwnerAdminEmail(OWNER_ADMIN_EMAIL, true), true);
  assert.equal(isOwnerAdminEmail('  Tikjan1983@gmail.com ', true), true);
  assert.equal(isOwnerAdminEmail(OWNER_ADMIN_EMAIL, false), false);
  assert.equal(isOwnerAdminEmail('other@gmail.com', true), false);
  assert.equal(isOwnerAdminEmail(null, true), false);
});

test('sanitizeEconomyConfig clamps values to valid bounds and defaults', () => {
  const sanitized = sanitizeEconomyConfig({
    rakePercent: 42,
    initialBalance: -10,
    faucetThreshold: 250,
    faucetAmount: 75000,
  });
  assert.equal(sanitized.rakePercent, 30);
  assert.equal(sanitized.initialBalance, 0);
  assert.equal(sanitized.faucetThreshold, 250);
  assert.equal(sanitized.faucetAmount, 50000);

  const defaults = sanitizeEconomyConfig({});
  assert.equal(defaults.rakePercent, 0);
  assert.equal(defaults.initialBalance, 1000);
  assert.equal(defaults.faucetThreshold, 50);
  assert.equal(defaults.faucetAmount, 100);
});

test('computePlatformKpis aggregates rake windows, turnover, wallet totals, and active tables', () => {
  const nowMs = new Date(2026, 10, 30, 15, 0, 0).getTime();
  const todayEntryMs = nowMs - 60 * 60 * 1000;
  const threeDaysAgoMs = nowMs - 3 * 24 * 60 * 60 * 1000;
  const twentyDaysAgoMs = nowMs - 20 * 24 * 60 * 60 * 1000;

  const ledger: PlatformLedgerEntry[] = [
    {
      entryId: 'NRD-1',
      roomCode: 'NRD-1',
      mode: 'short',
      stake: 100,
      pot: 200,
      rakePercent: 5,
      rakeAmount: 10,
      winAmount: 190,
      hostUid: 'u1',
      guestUid: 'u2',
      hostName: 'P1',
      guestName: 'P2',
      winnerUid: 'u1',
      winnerName: 'P1',
      winReason: 'board_win',
      createdAtMs: todayEntryMs,
    },
    {
      entryId: 'NRD-2',
      roomCode: 'NRD-2',
      mode: 'long',
      stake: 250,
      pot: 500,
      rakePercent: 5,
      rakeAmount: 25,
      winAmount: 475,
      hostUid: 'u1',
      guestUid: 'u3',
      hostName: 'P1',
      guestName: 'P3',
      winnerUid: 'u1',
      winnerName: 'P1',
      winReason: 'board_win',
      createdAtMs: threeDaysAgoMs,
    },
    {
      entryId: 'NRD-3',
      roomCode: 'NRD-3',
      mode: 'short',
      stake: 500,
      pot: 1000,
      rakePercent: 5,
      rakeAmount: 50,
      winAmount: 950,
      hostUid: 'u2',
      guestUid: 'u3',
      hostName: 'P2',
      guestName: 'P3',
      winnerUid: 'u2',
      winnerName: 'P2',
      winReason: 'surrender',
      createdAtMs: twentyDaysAgoMs,
    },
  ];

  const wallets: WalletDoc[] = [
    { uid: 'u1', balance: 1200, frozen: 100, shopCoinsBalance: 250, lastRoomCode: null, lastTxId: null, lastAction: 'init' },
    { uid: 'u2', balance: 800, frozen: 50, lastRoomCode: null, lastTxId: null, lastAction: 'init' },
  ];

  const rooms = [
    { roomCode: 'NRD-W1', status: 'waiting', hostUid: 'u1', guestUid: null },
    { roomCode: 'NRD-P1', status: 'playing', hostUid: 'u2', guestUid: 'u3' },
    { roomCode: 'NRD-M1', status: 'match_over', hostUid: 'u4', guestUid: 'u5' },
  ] as unknown as FirestoreRoomDoc[];

  const kpis = computePlatformKpis({
    ledger,
    wallets,
    rooms,
    usersCount: 5,
    nowMs,
  });

  assert.equal(kpis.totalRake, 85);
  assert.equal(kpis.todayRake, 10);
  assert.equal(kpis.last7dRake, 35);
  assert.equal(kpis.totalTurnover, 1700);
  assert.equal(kpis.settledMatchesCount, 3);
  assert.equal(kpis.totalPlayerAvailable, 2000);
  assert.equal(kpis.totalPlayerFrozen, 150);
  assert.equal(kpis.totalSystemCoins, 2150);
  assert.equal(kpis.totalSystemShopCoins, 250);
  assert.equal(kpis.waitingTablesCount, 1);
  assert.equal(kpis.activePlayingTablesCount, 1);
  assert.equal(kpis.activePlayersCount, 3);
  assert.equal(kpis.totalUsersCount, 5);
});

test('filterAndSortAdminPlayers searches by name/email/uid/country and sorts correctly', () => {
  const players: AdminUserRecord[] = [
    {
      uid: 'u1',
      name: 'Алексей',
      email: 'alex@example.com',
      country: 'Москва',
      avatar: { type: 'preset', id: 'crown' },
      rating: 1250,
      stats: { matchesPlayed: 5, wins: 3, losses: 2, marsWins: 1, currentStreak: 1, bestStreak: 2 },
      isBanned: false,
      bannedReason: null,
      createdAtMs: 1000,
      lastLoginAtMs: 5000,
      updatedAtMs: 5000,
    },
    {
      uid: 'u2',
      name: 'Борис',
      email: 'boris@test.ru',
      country: 'Казань',
      avatar: { type: 'preset', id: 'lion' },
      rating: 1400,
      stats: { matchesPlayed: 10, wins: 8, losses: 2, marsWins: 2, currentStreak: 4, bestStreak: 4 },
      isBanned: true,
      bannedReason: 'spam',
      createdAtMs: 2000,
      lastLoginAtMs: 3000,
      updatedAtMs: 3000,
    },
  ];
  const walletMap: Record<string, WalletDoc> = {
    u1: { uid: 'u1', balance: 1500, frozen: 0, lastRoomCode: null, lastTxId: null, lastAction: 'init' },
    u2: { uid: 'u2', balance: 500, frozen: 1200, shopCoinsBalance: 40, lastRoomCode: null, lastTxId: null, lastAction: 'init' },
  };

  assert.deepEqual(
    filterAndSortAdminPlayers(players, walletMap, '', 'balance').map((p) => p.uid),
    ['u1', 'u2']
  );
  assert.deepEqual(
    filterAndSortAdminPlayers(players, walletMap, '', 'totalBalance').map((p) => p.uid),
    ['u2', 'u1']
  );
  assert.deepEqual(
    filterAndSortAdminPlayers(players, walletMap, '', 'shopCoins').map((p) => p.uid),
    ['u2', 'u1']
  );
  assert.deepEqual(
    filterAndSortAdminPlayers(players, walletMap, 'казань', 'rating').map((p) => p.uid),
    ['u2']
  );
  assert.deepEqual(
    filterAndSortAdminPlayers(players, walletMap, 'alex@', 'lastLogin').map((p) => p.uid),
    ['u1']
  );
});

test('isAdminRoomStale flags waiting/playing rooms inactive >30 min and excludes them from active KPI counts', () => {
  const nowMs = 1_700_000_000_000;
  const freshPlaying = {
    roomCode: 'NRD-FRESH',
    status: 'playing',
    hostUid: 'u1',
    guestUid: 'u2',
    updatedAt: nowMs - 5 * 60 * 1000,
  } as unknown as FirestoreRoomDoc;

  const stalePlaying = {
    roomCode: 'NRD-J4HC',
    status: 'playing',
    hostUid: 'u3',
    guestUid: 'u4',
    updatedAt: nowMs - STALE_ROOM_INACTIVITY_MS - 10_000,
  } as unknown as FirestoreRoomDoc;

  const staleWaiting = {
    roomCode: 'NRD-WAIT-OLD',
    status: 'waiting',
    hostUid: 'u5',
    guestUid: null,
    createdAt: nowMs - STALE_ROOM_INACTIVITY_MS - 60_000,
  } as unknown as FirestoreRoomDoc;

  const closedCancelled = {
    roomCode: 'NRD-CANC',
    status: 'cancelled',
    hostUid: 'u6',
    guestUid: 'u7',
    updatedAt: nowMs - STALE_ROOM_INACTIVITY_MS - 60_000,
  } as unknown as FirestoreRoomDoc;

  assert.equal(isAdminRoomStale(freshPlaying, nowMs), false);
  assert.equal(isAdminRoomStale(stalePlaying, nowMs), true);
  assert.equal(isAdminRoomStale(staleWaiting, nowMs), true);
  assert.equal(isAdminRoomStale(closedCancelled, nowMs), false);

  const kpis = computePlatformKpis({
    ledger: [],
    wallets: [],
    rooms: [freshPlaying, stalePlaying, staleWaiting, closedCancelled],
    usersCount: 7,
    nowMs,
  });

  assert.equal(kpis.waitingTablesCount, 0);
  assert.equal(kpis.activePlayingTablesCount, 1);
  assert.equal(kpis.staleTablesCount, 2);
  assert.equal(kpis.activePlayersCount, 2);
});

test('createAdminAuditLogPayload builds sanitized audit record matching Firestore rules constraints', () => {
  const longDetails = 'x'.repeat(300);
  const entry = createAdminAuditLogPayload({
    action: 'balance_adjust',
    adminUid: 'admin_123',
    adminEmail: 'garagerennes35@gmail.com',
    targetUid: 'player_456',
    roomCode: ' nrd-abc1 ',
    details: longDetails,
    metadata: { delta: 500 },
    nowMs: 1_700_000_000_000,
  });

  assert.ok(entry.logId.startsWith('adm_log_1700000000000_'));
  assert.equal(entry.action, 'balance_adjust');
  assert.equal(entry.adminUid, 'admin_123');
  assert.equal(entry.adminEmail, 'garagerennes35@gmail.com');
  assert.equal(entry.targetUid, 'player_456');
  assert.equal(entry.roomCode, 'NRD-ABC1');
  assert.equal(entry.details.length, 240);
  assert.deepEqual(entry.metadata, { delta: 500 });
});

test('unified admin game settings panel matches 1-to-1 across desktop and mobile without hidden controls', () => {
  const panelSrc = fs.readFileSync(
    'src/components/AdminGameSettingsPanel.tsx',
    'utf8'
  );
  const dashboardSrc = fs.readFileSync(
    'src/components/AdminDashboard.tsx',
    'utf8'
  );
  const customizerSrc = fs.readFileSync(
    'src/components/BoardDesignCustomizer.tsx',
    'utf8'
  );
  const adminServiceSrc = fs.readFileSync(
    'src/services/adminService.ts',
    'utf8'
  );
  const cssSrc = fs.readFileSync('src/index.css', 'utf8');

  // All 5 required groups + sticky bottom save bar with safe-area padding
  for (const id of [
    'game-settings-group-modes',
    'game-settings-group-rules',
    'game-settings-group-timers',
    'game-settings-group-stakes',
    'game-settings-group-visual',
    'game-settings-sticky-save-bar',
    'game-settings-save-btn',
  ]) {
    assert.ok(panelSrc.includes(id), `AdminGameSettingsPanel must render ${id}`);
  }
  assert.ok(panelSrc.includes('env(safe-area-inset-bottom'));
  assert.ok(panelSrc.includes('sticky bottom-0'));
  assert.ok(!/\bhidden\s+(?:sm|md|lg|xl):/.test(panelSrc));

  // Shared economy fields and single game tab in AdminDashboard with overflow-x-clip
  assert.ok(dashboardSrc.includes("id: 'game', label: t('adminTabGame')"));
  assert.ok(dashboardSrc.includes('overflow-x-clip'));
  assert.ok(dashboardSrc.includes('renderEconomyFields={economyFieldsNode}'));
  assert.ok(dashboardSrc.includes('{economyFieldsNode}'));
  assert.ok(dashboardSrc.includes('no-scrollbar'));

  // BoardDesignCustomizer imperative bridge, embedded mode, mobile preview priority, and touch sliders
  assert.ok(customizerSrc.includes('useImperativeHandle'));
  assert.ok(customizerSrc.includes('setBooleanFlag'));
  assert.ok(customizerSrc.includes('order-1 xl:order-2'));
  assert.ok(customizerSrc.includes('design-mobile-preview-toggle'));
  assert.ok(customizerSrc.includes('admin-range'));
  assert.ok(customizerSrc.includes('min-h-[42px]'));

  // Local cross-tab sync for economy config + CSS slider class
  assert.ok(adminServiceSrc.includes("window.addEventListener('storage'"));
  assert.ok(adminServiceSrc.includes('LOCAL_ECONOMY_KEY'));
  assert.ok(cssSrc.includes('.admin-range'));
  assert.ok(cssSrc.includes('.no-scrollbar'));
});
