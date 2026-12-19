import { formatCredits, formatShopCoins } from './skinShop';

export type CoinToCreditPackageBadge = 'popular' | 'best' | null;

export interface CoinToCreditPackage {
  id: string;
  coinsCost: number;
  creditsReward: number;
  badge?: CoinToCreditPackageBadge;
  order?: number;
}

export type CoinToCreditPackageMap = Record<string, CoinToCreditPackage>;

export const MAX_COIN_TO_CREDIT_PACKAGES = 12;
export const DEFAULT_AD_REWARD_CREDITS = 1450;
export const DEFAULT_AD_REWARD_COOLDOWN_SEC = 3600; // 60 minutes
export const DEFAULT_AD_REWARD_DAILY_LIMIT = 5;
export const AD_WATCH_DURATION_SEC = 5;

export const MIN_PACKAGE_COINS = 1;
export const MAX_PACKAGE_COINS = 1_000_000;
export const MIN_PACKAGE_CREDITS = 1;
export const MAX_PACKAGE_CREDITS = 100_000_000;

export const MIN_AD_REWARD_CREDITS = 100;
export const MAX_AD_REWARD_CREDITS = 50_000;
export const MIN_AD_REWARD_COOLDOWN_SEC = 60;
export const MAX_AD_REWARD_COOLDOWN_SEC = 86_400;
export const MIN_AD_REWARD_DAILY_LIMIT = 1;
export const MAX_AD_REWARD_DAILY_LIMIT = 50;

/**
 * Exact default package exchange grid: yellow coins (shop) -> green credits (room stakes).
 * Keep strictly mirrored with fallback helpers in /firestore.rules.
 */
export const DEFAULT_COIN_TO_CREDIT_PACKAGES: readonly CoinToCreditPackage[] = [
  { id: 'pkg_30', coinsCost: 30, creditsReward: 10_000, badge: null, order: 0 },
  { id: 'pkg_100', coinsCost: 100, creditsReward: 35_000, badge: null, order: 1 },
  { id: 'pkg_300', coinsCost: 300, creditsReward: 110_000, badge: 'popular', order: 2 },
  { id: 'pkg_1000', coinsCost: 1_000, creditsReward: 385_000, badge: null, order: 3 },
  { id: 'pkg_3000', coinsCost: 3_000, creditsReward: 1_200_000, badge: null, order: 4 },
  { id: 'pkg_10000', coinsCost: 10_000, creditsReward: 4_150_000, badge: 'best', order: 5 },
] as const;

export function cloneDefaultPackages(): CoinToCreditPackage[] {
  return DEFAULT_COIN_TO_CREDIT_PACKAGES.map((pkg) => ({ ...pkg }));
}

export function sanitizePackageId(raw: unknown, fallbackIndex = 0): string {
  const cleaned =
    typeof raw === 'string'
      ? raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
      : '';
  if (cleaned.length >= 2) return cleaned;
  return `pkg_custom_${fallbackIndex + 1}`;
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function sanitizeBadge(raw: unknown): CoinToCreditPackageBadge {
  if (raw === 'popular' || raw === 'best') return raw;
  return null;
}

function normalizeOnePackage(
  raw: unknown,
  keyHint: string | null,
  fallbackIndex: number
): CoinToCreditPackage | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const coinsCost =
    typeof obj.coinsCost === 'number' && Number.isFinite(obj.coinsCost)
      ? Math.round(obj.coinsCost)
      : 0;
  const creditsReward =
    typeof obj.creditsReward === 'number' && Number.isFinite(obj.creditsReward)
      ? Math.round(obj.creditsReward)
      : 0;
  if (
    coinsCost < MIN_PACKAGE_COINS ||
    coinsCost > MAX_PACKAGE_COINS ||
    creditsReward < MIN_PACKAGE_CREDITS ||
    creditsReward > MAX_PACKAGE_CREDITS
  ) {
    return null;
  }
  const id = sanitizePackageId(obj.id ?? keyHint, fallbackIndex);
  const order =
    typeof obj.order === 'number' && Number.isFinite(obj.order)
      ? Math.max(0, Math.min(99, Math.round(obj.order)))
      : fallbackIndex;
  return {
    id,
    coinsCost,
    creditsReward,
    badge: sanitizeBadge(obj.badge),
    order,
  };
}

/**
 * Accepts either an ordered array (UI / localStorage) or a Firestore map keyed by packageId.
 * Always returns a sorted, deduplicated non-empty array of valid packages.
 */
export function sanitizeCoinToCreditPackages(raw: unknown): CoinToCreditPackage[] {
  const candidates: CoinToCreditPackage[] = [];

  if (Array.isArray(raw)) {
    raw.forEach((entry, idx) => {
      const normalized = normalizeOnePackage(entry, null, idx);
      if (normalized) candidates.push(normalized);
    });
  } else if (raw && typeof raw === 'object') {
    const entries = Object.entries(raw as Record<string, unknown>);
    entries.forEach(([key, entry], idx) => {
      const normalized = normalizeOnePackage(entry, key, idx);
      if (normalized) candidates.push(normalized);
    });
  }

  if (candidates.length === 0) {
    return cloneDefaultPackages();
  }

  const seen = new Set<string>();
  const deduped: CoinToCreditPackage[] = [];
  for (const pkg of candidates) {
    if (seen.has(pkg.id)) continue;
    seen.add(pkg.id);
    deduped.push(pkg);
    if (deduped.length >= MAX_COIN_TO_CREDIT_PACKAGES) break;
  }

  if (deduped.length === 0) {
    return cloneDefaultPackages();
  }

  return deduped
    .sort((a, b) => {
      const oa = typeof a.order === 'number' ? a.order : 99;
      const ob = typeof b.order === 'number' ? b.order : 99;
      if (oa !== ob) return oa - ob;
      return a.coinsCost - b.coinsCost;
    })
    .map((pkg, idx) => ({ ...pkg, order: idx }));
}

export function packagesArrayToMap(
  packages: readonly CoinToCreditPackage[]
): CoinToCreditPackageMap {
  const map: CoinToCreditPackageMap = {};
  const clean = sanitizeCoinToCreditPackages(packages);
  clean.forEach((pkg, idx) => {
    map[pkg.id] = {
      id: pkg.id,
      coinsCost: pkg.coinsCost,
      creditsReward: pkg.creditsReward,
      badge: pkg.badge ?? null,
      order: idx,
    };
  });
  return map;
}

export function packagesMapToArray(raw: unknown): CoinToCreditPackage[] {
  return sanitizeCoinToCreditPackages(raw);
}

export function findCoinToCreditPackage(
  packages: readonly CoinToCreditPackage[],
  packageId: string
): CoinToCreditPackage | null {
  return packages.find((pkg) => pkg.id === packageId) ?? null;
}

export function formatPackageRate(pkg: CoinToCreditPackage): string {
  if (pkg.coinsCost <= 0) return '—';
  const ratio = Math.round(pkg.creditsReward / pkg.coinsCost);
  return `${ratio.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} 💵 / 🪙`;
}

export function sanitizeAdRewardSettings(raw?: {
  adRewardCredits?: unknown;
  adRewardCooldownSec?: unknown;
  adRewardDailyLimit?: unknown;
} | null): {
  adRewardCredits: number;
  adRewardCooldownSec: number;
  adRewardDailyLimit: number;
} {
  return {
    adRewardCredits: clampInt(
      raw?.adRewardCredits,
      DEFAULT_AD_REWARD_CREDITS,
      MIN_AD_REWARD_CREDITS,
      MAX_AD_REWARD_CREDITS
    ),
    adRewardCooldownSec: clampInt(
      raw?.adRewardCooldownSec,
      DEFAULT_AD_REWARD_COOLDOWN_SEC,
      MIN_AD_REWARD_COOLDOWN_SEC,
      MAX_AD_REWARD_COOLDOWN_SEC
    ),
    adRewardDailyLimit: clampInt(
      raw?.adRewardDailyLimit,
      DEFAULT_AD_REWARD_DAILY_LIMIT,
      MIN_AD_REWARD_DAILY_LIMIT,
      MAX_AD_REWARD_DAILY_LIMIT
    ),
  };
}

export interface CoinsToCreditsExchangePlan {
  valid: boolean;
  packageItem: CoinToCreditPackage | null;
  coinsToSpend: number;
  creditsToReceive: number;
  nextShopCoins: number;
  nextRoomCredits: number;
  missingCoins: number;
  error: string | null;
}

export function planCoinsToCreditsExchange(params: {
  packageId: string;
  packages: readonly CoinToCreditPackage[];
  currentShopCoins: number;
  currentRoomCredits: number;
}): CoinsToCreditsExchangePlan {
  const currentShopCoins = Math.max(
    0,
    Math.floor(Number.isFinite(params.currentShopCoins) ? params.currentShopCoins : 0)
  );
  const currentRoomCredits = Math.max(
    0,
    Math.floor(Number.isFinite(params.currentRoomCredits) ? params.currentRoomCredits : 0)
  );
  const pkg = findCoinToCreditPackage(params.packages, params.packageId);

  if (!pkg) {
    return {
      valid: false,
      packageItem: null,
      coinsToSpend: 0,
      creditsToReceive: 0,
      nextShopCoins: currentShopCoins,
      nextRoomCredits: currentRoomCredits,
      missingCoins: 0,
      error: 'Выбранный пакет обмена не найден.',
    };
  }

  if (currentShopCoins < pkg.coinsCost) {
    const missing = pkg.coinsCost - currentShopCoins;
    return {
      valid: false,
      packageItem: pkg,
      coinsToSpend: pkg.coinsCost,
      creditsToReceive: pkg.creditsReward,
      nextShopCoins: currentShopCoins,
      nextRoomCredits: currentRoomCredits,
      missingCoins: missing,
      error: `Недостаточно жёлтых монет (coins): нужно ${formatShopCoins(pkg.coinsCost)}, доступно ${formatShopCoins(currentShopCoins)}.`,
    };
  }

  return {
    valid: true,
    packageItem: pkg,
    coinsToSpend: pkg.coinsCost,
    creditsToReceive: pkg.creditsReward,
    nextShopCoins: currentShopCoins - pkg.coinsCost,
    nextRoomCredits: currentRoomCredits + pkg.creditsReward,
    missingCoins: 0,
    error: null,
  };
}

export function formatUtcDayKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface AdRewardStatus {
  rewardCredits: number;
  cooldownSec: number;
  dailyLimit: number;
  dailyClaimed: number;
  dailyRemaining: number;
  dayKey: string;
  cooldownRemainingMs: number;
  isDailyLimitReached: boolean;
  isOnCooldown: boolean;
  canClaim: boolean;
  nextClaimAtMs: number | null;
}

export function computeAdRewardStatus(params: {
  lastAdRewardClaimAtMs?: number | null;
  adRewardDailyCount?: number | null;
  adRewardDailyKey?: string | null;
  rewardCredits?: number | null;
  cooldownSec?: number | null;
  dailyLimit?: number | null;
  nowMs?: number;
}): AdRewardStatus {
  const nowMs = params.nowMs ?? Date.now();
  const settings = sanitizeAdRewardSettings({
    adRewardCredits: params.rewardCredits,
    adRewardCooldownSec: params.cooldownSec,
    adRewardDailyLimit: params.dailyLimit,
  });
  const dayKey = formatUtcDayKey(nowMs);
  const rawDailyCount =
    typeof params.adRewardDailyCount === 'number' && Number.isFinite(params.adRewardDailyCount)
      ? Math.max(0, Math.floor(params.adRewardDailyCount))
      : 0;
  const dailyClaimed = params.adRewardDailyKey === dayKey ? rawDailyCount : 0;
  const dailyRemaining = Math.max(0, settings.adRewardDailyLimit - dailyClaimed);
  const isDailyLimitReached = dailyRemaining <= 0;

  const lastClaimMs =
    typeof params.lastAdRewardClaimAtMs === 'number' &&
    Number.isFinite(params.lastAdRewardClaimAtMs) &&
    params.lastAdRewardClaimAtMs > 0
      ? params.lastAdRewardClaimAtMs
      : null;

  const cooldownMs = settings.adRewardCooldownSec * 1000;
  const nextClaimAtMs = lastClaimMs ? lastClaimMs + cooldownMs : null;
  const cooldownRemainingMs =
    nextClaimAtMs && nextClaimAtMs > nowMs ? nextClaimAtMs - nowMs : 0;
  const isOnCooldown = cooldownRemainingMs > 0;

  return {
    rewardCredits: settings.adRewardCredits,
    cooldownSec: settings.adRewardCooldownSec,
    dailyLimit: settings.adRewardDailyLimit,
    dailyClaimed,
    dailyRemaining,
    dayKey,
    cooldownRemainingMs,
    isDailyLimitReached,
    isOnCooldown,
    canClaim: !isDailyLimitReached && !isOnCooldown,
    nextClaimAtMs,
  };
}

export function buildCoinsToCreditsTxDescription(pkg: CoinToCreditPackage): string {
  return `Обмен ${formatShopCoins(pkg.coinsCost)} → ${formatCredits(pkg.creditsReward)}`.slice(0, 140);
}
