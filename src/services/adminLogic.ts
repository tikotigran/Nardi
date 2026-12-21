import {
  AdminAuditAction,
  AdminAuditLogEntry,
  AdminUserRecord,
  EconomyConfigDoc,
  PlatformLedgerEntry,
  WalletDoc,
} from '../game/types';
import type { FirestoreRoomDoc } from './onlineRoomService';
import {
  DEFAULT_AD_REWARD_COOLDOWN_SEC,
  DEFAULT_AD_REWARD_CREDITS,
  DEFAULT_AD_REWARD_DAILY_LIMIT,
  cloneDefaultPackages,
  sanitizeAdRewardSettings,
  sanitizeCoinToCreditPackages,
} from '../game/economyPackages';
import { getShopCoinsBalance } from '../game/skinShop';
import {
  DEFAULT_RAKE_PERCENT,
  FAUCET_AMOUNT,
  FAUCET_THRESHOLD,
  INITIAL_WALLET_BALANCE,
} from './walletLogic';

export const OWNER_ADMIN_EMAIL = 'tikjan1983@gmail.com';
export const STALE_ROOM_INACTIVITY_MS = 30 * 60 * 1000;

export const DEFAULT_ECONOMY_CONFIG: EconomyConfigDoc = {
  rakePercent: DEFAULT_RAKE_PERCENT,
  initialBalance: INITIAL_WALLET_BALANCE,
  faucetThreshold: FAUCET_THRESHOLD,
  faucetAmount: FAUCET_AMOUNT,
  coinToCreditPackages: cloneDefaultPackages(),
  adRewardCredits: DEFAULT_AD_REWARD_CREDITS,
  adRewardCooldownSec: DEFAULT_AD_REWARD_COOLDOWN_SEC,
  adRewardDailyLimit: DEFAULT_AD_REWARD_DAILY_LIMIT,
  updatedByUid: null,
};

export function isOwnerAdminEmail(
  email?: string | null,
  emailVerified?: boolean
): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === OWNER_ADMIN_EMAIL;
}

export function sanitizeEconomyConfig(
  raw?: Partial<EconomyConfigDoc> | null
): EconomyConfigDoc {
  const clampInt = (
    val: unknown,
    fallback: number,
    min: number,
    max: number
  ): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.max(min, Math.min(max, Math.round(val)));
  };

  const adSettings = sanitizeAdRewardSettings(raw);
  const coinToCreditPackages = sanitizeCoinToCreditPackages(raw?.coinToCreditPackages);

  return {
    rakePercent: clampInt(raw?.rakePercent, DEFAULT_RAKE_PERCENT, 0, 30),
    initialBalance: clampInt(raw?.initialBalance, INITIAL_WALLET_BALANCE, 0, 100_000),
    faucetThreshold: clampInt(raw?.faucetThreshold, FAUCET_THRESHOLD, 0, 10_000),
    faucetAmount: clampInt(raw?.faucetAmount, FAUCET_AMOUNT, 0, 50_000),
    coinToCreditPackages,
    adRewardCredits: adSettings.adRewardCredits,
    adRewardCooldownSec: adSettings.adRewardCooldownSec,
    adRewardDailyLimit: adSettings.adRewardDailyLimit,
    updatedAt: raw?.updatedAt,
    updatedAtMs: raw?.updatedAtMs,
    updatedByUid: raw?.updatedByUid ?? null,
  };
}

export interface PlatformKpis {
  totalRake: number;
  todayRake: number;
  last7dRake: number;
  totalTurnover: number;
  settledMatchesCount: number;
  totalPlayerAvailable: number;
  totalPlayerFrozen: number;
  totalSystemCoins: number;
  totalSystemShopCoins: number;
  waitingTablesCount: number;
  activePlayingTablesCount: number;
  staleTablesCount: number;
  activePlayersCount: number;
  totalUsersCount: number;
}

export function extractAnyTimestampMs(value: unknown, fallbackMs?: number): number {
  if (typeof fallbackMs === 'number' && Number.isFinite(fallbackMs) && fallbackMs > 0) {
    return fallbackMs;
  }
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis?: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return 0;
}

export function getAdminRoomLastActivityMs(room: FirestoreRoomDoc): number {
  const candidates = [
    extractAnyTimestampMs(room.updatedAt, room.updatedAtMs),
    extractAnyTimestampMs(room.lastHeartbeatAt, room.lastHeartbeatAtMs),
    extractAnyTimestampMs(room.lastMoveAt),
    extractAnyTimestampMs(room.turnStartedAt, room.turnStartedAtMs ?? undefined),
    extractAnyTimestampMs(room.hostLastSeenMs),
    extractAnyTimestampMs(room.createdAt, room.createdAtMs),
  ].filter((v) => v > 0);
  if (candidates.length === 0) return 0;
  return Math.max(...candidates);
}

export function isAdminRoomStale(
  room: FirestoreRoomDoc,
  nowMs: number = Date.now(),
  thresholdMs: number = STALE_ROOM_INACTIVITY_MS
): boolean {
  if (
    room.status !== 'waiting' &&
    room.status !== 'playing' &&
    room.status !== 'round_over'
  ) {
    return false;
  }
  const expiresMs = extractAnyTimestampMs(
    room.expiresAt,
    room.expiresAtMs ?? undefined
  );
  if (expiresMs > 0 && nowMs >= expiresMs) {
    return true;
  }
  const lastActivityMs = getAdminRoomLastActivityMs(room);
  if (lastActivityMs <= 0) {
    return false;
  }
  return nowMs - lastActivityMs > thresholdMs;
}

export function computePlatformKpis(params: {
  ledger: PlatformLedgerEntry[];
  wallets: WalletDoc[];
  rooms: FirestoreRoomDoc[];
  usersCount: number;
  nowMs?: number;
}): PlatformKpis {
  const nowMs = params.nowMs ?? Date.now();
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();
  const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;

  let totalRake = 0;
  let todayRake = 0;
  let last7dRake = 0;
  let totalTurnover = 0;

  for (const entry of params.ledger) {
    const rake = Math.max(0, Math.round(entry.rakeAmount || 0));
    const pot = Math.max(0, Math.round(entry.pot || 0));
    const ts = extractAnyTimestampMs(entry.createdAt, entry.createdAtMs);
    totalRake += rake;
    totalTurnover += pot;
    if (ts >= startOfTodayMs) {
      todayRake += rake;
    }
    if (ts >= sevenDaysAgoMs) {
      last7dRake += rake;
    }
  }

  let totalPlayerAvailable = 0;
  let totalPlayerFrozen = 0;
  let totalSystemShopCoins = 0;
  for (const w of params.wallets) {
    totalPlayerAvailable += Math.max(0, Math.round(w.balance || 0));
    totalPlayerFrozen += Math.max(0, Math.round(w.frozen || 0));
    totalSystemShopCoins += getShopCoinsBalance(w);
  }

  let waitingTablesCount = 0;
  let activePlayingTablesCount = 0;
  let staleTablesCount = 0;
  const onlinePlayerIds = new Set<string>();

  for (const room of params.rooms) {
    if (isAdminRoomStale(room, nowMs)) {
      staleTablesCount += 1;
      continue;
    }
    if (room.status === 'waiting') {
      waitingTablesCount += 1;
      if (room.hostUid) onlinePlayerIds.add(room.hostUid);
    } else if (room.status === 'playing' || room.status === 'round_over') {
      activePlayingTablesCount += 1;
      if (room.hostUid) onlinePlayerIds.add(room.hostUid);
      if (room.guestUid) onlinePlayerIds.add(room.guestUid);
    }
  }

  return {
    totalRake,
    todayRake,
    last7dRake,
    totalTurnover,
    settledMatchesCount: params.ledger.length,
    totalPlayerAvailable,
    totalPlayerFrozen,
    totalSystemCoins: totalPlayerAvailable + totalPlayerFrozen,
    totalSystemShopCoins,
    waitingTablesCount,
    activePlayingTablesCount,
    staleTablesCount,
    activePlayersCount: onlinePlayerIds.size,
    totalUsersCount: params.usersCount,
  };
}

export type AdminPlayerSortField =
  | 'balance'
  | 'totalBalance'
  | 'shopCoins'
  | 'rating'
  | 'createdAt'
  | 'lastLogin';

export function filterAndSortAdminPlayers(
  players: AdminUserRecord[],
  walletMap: Record<string, WalletDoc>,
  queryText: string,
  sortBy: AdminPlayerSortField
): AdminUserRecord[] {
  const q = queryText.trim().toLowerCase();
  const filtered = q
    ? players.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q) ||
          p.uid.toLowerCase().includes(q) ||
          p.country.toLowerCase().includes(q) ||
          (p.username ?? '').toLowerCase().includes(q) ||
          (p.firstName ?? '').toLowerCase().includes(q) ||
          (p.lastName ?? '').toLowerCase().includes(q) ||
          String(p.telegramId ?? '').toLowerCase().includes(q)
      )
    : [...players];

  return filtered.sort((a, b) => {
    const wa = walletMap[a.uid];
    const wb = walletMap[b.uid];
    if (sortBy === 'balance') {
      return (wb?.balance ?? 0) - (wa?.balance ?? 0);
    }
    if (sortBy === 'totalBalance') {
      const ta = (wa?.balance ?? 0) + (wa?.frozen ?? 0);
      const tb = (wb?.balance ?? 0) + (wb?.frozen ?? 0);
      return tb - ta;
    }
    if (sortBy === 'shopCoins') {
      return getShopCoinsBalance(wb) - getShopCoinsBalance(wa);
    }
    if (sortBy === 'rating') {
      return b.rating - a.rating;
    }
    if (sortBy === 'lastLogin') {
      return (b.lastLoginAtMs ?? b.updatedAtMs ?? 0) - (a.lastLoginAtMs ?? a.updatedAtMs ?? 0);
    }
    return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
  });
}

export function createAdminAuditLogPayload(params: {
  action: AdminAuditAction;
  adminUid: string;
  adminEmail?: string | null;
  targetUid?: string | null;
  roomCode?: string | null;
  details: string;
  metadata?: Record<string, unknown> | null;
  nowMs?: number;
}): Omit<AdminAuditLogEntry, 'createdAt' | 'createdAtMs'> {
  const nowMs = Math.round(params.nowMs ?? Date.now());
  const rand = Math.random().toString(36).slice(2, 7);
  const cleanAdminUid =
    (params.adminUid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) ||
    'admin';
  const cleanEmail = params.adminEmail
    ? params.adminEmail.trim().slice(0, 128) || null
    : null;
  const cleanTargetUid = params.targetUid
    ? params.targetUid.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || null
    : null;
  const cleanRoomCode = params.roomCode
    ? params.roomCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '')
        .slice(0, 16) || null
    : null;
  const cleanDetails = (params.details || params.action).trim().slice(0, 240) || params.action;

  return {
    logId: `adm_log_${nowMs}_${rand}`,
    action: params.action,
    adminUid: cleanAdminUid,
    adminEmail: cleanEmail,
    targetUid: cleanTargetUid,
    roomCode: cleanRoomCode,
    details: cleanDetails,
    metadata: params.metadata ?? null,
  };
}
