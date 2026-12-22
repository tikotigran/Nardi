import { GameState, Player } from '../game/types';

export const INITIAL_WALLET_BALANCE = 1000;
export const REAL_INITIAL_WALLET_BALANCE = 1000;
export const INITIAL_1000_TARGET = 1000;
export const MIN_TABLE_STAKE = 10;
export const FAUCET_THRESHOLD = 50;
export const FAUCET_AMOUNT = 100;
export const RESCUE_THRESHOLD = 50;
export const RESCUE_AMOUNT = 100;

export interface Initial1000MigrationPlan {
  shouldMigrate: boolean;
  previousBalance: number;
  nextBalance: number;
  delta: number;
}

/**
 * Computes the one-time balance top-up to 1 000 demo coins for existing players
 * whose profile does not yet have initial1000Granted === true.
 */
export function computeInitial1000Migration(params: {
  currentBalance: number;
  initial1000Granted?: boolean | null;
}): Initial1000MigrationPlan {
  const safeBalance = Math.max(
    0,
    Math.floor(Number.isFinite(params.currentBalance) ? params.currentBalance : 0)
  );
  if (params.initial1000Granted === true) {
    return {
      shouldMigrate: false,
      previousBalance: safeBalance,
      nextBalance: safeBalance,
      delta: 0,
    };
  }
  const nextBalance = Math.max(safeBalance, INITIAL_1000_TARGET);
  return {
    shouldMigrate: true,
    previousBalance: safeBalance,
    nextBalance,
    delta: nextBalance - safeBalance,
  };
}
export const RESCUE_INTERVAL_MS = 4 * 60 * 60 * 1000;
/**
 * Daily bonus rewards are ALWAYS credited as green betting credits (`credits` / `wallet.balance`),
 * NEVER as yellow skin-shop coins (`coins` / `wallet.shopCoinsBalance`).
 */
export const DAILY_BONUS_CURRENCY = 'credits' as const;
export const DAILY_BONUS_REWARDS = [100, 100, 100, 100, 100, 150, 200] as const;
export const DAILY_BONUS_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const DAILY_BONUS_RESET_MS = 48 * 60 * 60 * 1000;
// Platform fee is currently disabled (stub kept for future re-activation).
export const PLATFORM_FEE_ENABLED = false;
export const PLATFORM_FEE_RATE = 0; // Previous rate stub: 0.05 (5%)
export const DEFAULT_RAKE_PERCENT = PLATFORM_FEE_ENABLED
  ? Math.round(PLATFORM_FEE_RATE * 100)
  : 0;
export const PAID_TURN_DURATION_SEC = 45;
export const PAID_RESERVE_BANK_MS = 90_000;
export const MAX_STAKE_AMOUNT = 1_000_000;
export const STAKE_PRESETS = [
  10, 100, 250, 500, 1000, 5000, 10000, 20000, 50000, 100000,
] as const;

export function getMaxAffordableStakeIndex(balance: number): number {
  const safeBalance = Number.isFinite(balance) ? balance : 0;
  let maxIdx = -1;
  for (let i = 0; i < STAKE_PRESETS.length; i += 1) {
    if (STAKE_PRESETS[i] <= safeBalance) {
      maxIdx = i;
    } else {
      break;
    }
  }
  return maxIdx;
}

export function clampStakeSliderIndex(index: number, balance: number): number {
  const maxAffordable = getMaxAffordableStakeIndex(balance);
  if (maxAffordable < 0) return 0;
  const safeIndex = Math.round(Number.isFinite(index) ? index : 0);
  return Math.max(0, Math.min(maxAffordable, safeIndex));
}

export type CoinPackPaymentMethod = 'telegram_stars' | 'usdt_ton';

export interface CoinPack {
  id: 'pack_start' | 'pack_popular' | 'pack_best';
  label: string;
  coins: number;
  starsPrice: number;
  usdtPrice: number;
  badge?: 'popular' | 'best';
}

export const COIN_PACKS: readonly CoinPack[] = [
  { id: 'pack_start', label: 'Старт', coins: 2000, starsPrice: 25, usdtPrice: 0.5 },
  {
    id: 'pack_popular',
    label: 'Популярный',
    coins: 5000,
    starsPrice: 50,
    usdtPrice: 1.0,
    badge: 'popular',
  },
  {
    id: 'pack_best',
    label: 'Выгодно',
    coins: 20000,
    starsPrice: 150,
    usdtPrice: 3.0,
    badge: 'best',
  },
] as const;

export interface CoinPackDepositQuote {
  amountCoins: number;
  method: 'telegram_stars' | 'ton_direct';
  settlementRail: 'stars' | 'usdt';
  fiatChargeUsd: number;
  gatewayFeeUsd: number;
  estimatedAssetAmount: number;
  estimatedAssetSymbol: 'STARS' | 'USDT';
}

export function quoteCoinPackDeposit(
  pack: CoinPack,
  paymentMethod: CoinPackPaymentMethod
): CoinPackDepositQuote {
  const isStars = paymentMethod === 'telegram_stars';
  return {
    amountCoins: pack.coins,
    method: isStars ? 'telegram_stars' : 'ton_direct',
    settlementRail: isStars ? 'stars' : 'usdt',
    fiatChargeUsd: pack.usdtPrice,
    gatewayFeeUsd: 0,
    estimatedAssetAmount: isStars ? pack.starsPrice : pack.usdtPrice,
    estimatedAssetSymbol: isStars ? 'STARS' : 'USDT',
  };
}

export function getDailyBonusReward(streakDay: number): number {
  const clamped = Math.max(1, Math.min(7, Math.floor(streakDay)));
  return DAILY_BONUS_REWARDS[clamped - 1] ?? 100;
}

export interface DailyBonusStatus {
  canClaim: boolean;
  currentStreak: number;
  nextStreakDay: number;
  nextReward: number;
  streakResetDueToMissedDay: boolean;
  remainingMs: number;
  nextClaimAtMs: number | null;
}

export function computeDailyBonusStatus(params: {
  dailyBonusStreak?: number | null;
  lastDailyBonusClaimAtMs?: number | null;
  nowMs?: number;
}): DailyBonusStatus {
  const nowMs = params.nowMs ?? Date.now();
  const prevStreak =
    typeof params.dailyBonusStreak === 'number' &&
    Number.isFinite(params.dailyBonusStreak)
      ? Math.max(0, Math.min(7, Math.floor(params.dailyBonusStreak)))
      : 0;
  const lastClaimMs =
    typeof params.lastDailyBonusClaimAtMs === 'number' &&
    Number.isFinite(params.lastDailyBonusClaimAtMs) &&
    params.lastDailyBonusClaimAtMs > 0
      ? params.lastDailyBonusClaimAtMs
      : null;

  if (lastClaimMs === null) {
    return {
      canClaim: true,
      currentStreak: 0,
      nextStreakDay: 1,
      nextReward: getDailyBonusReward(1),
      streakResetDueToMissedDay: false,
      remainingMs: 0,
      nextClaimAtMs: null,
    };
  }

  const elapsedMs = Math.max(0, nowMs - lastClaimMs);
  if (elapsedMs > DAILY_BONUS_RESET_MS) {
    return {
      canClaim: true,
      currentStreak: 0,
      nextStreakDay: 1,
      nextReward: getDailyBonusReward(1),
      streakResetDueToMissedDay: prevStreak > 0,
      remainingMs: 0,
      nextClaimAtMs: null,
    };
  }

  if (elapsedMs >= DAILY_BONUS_COOLDOWN_MS) {
    const nextStreakDay = (prevStreak % 7) + 1;
    return {
      canClaim: true,
      currentStreak: prevStreak,
      nextStreakDay,
      nextReward: getDailyBonusReward(nextStreakDay),
      streakResetDueToMissedDay: false,
      remainingMs: 0,
      nextClaimAtMs: null,
    };
  }

  const remainingMs = Math.max(0, DAILY_BONUS_COOLDOWN_MS - elapsedMs);
  const nextStreakDay = (prevStreak % 7) + 1;
  return {
    canClaim: false,
    currentStreak: prevStreak,
    nextStreakDay,
    nextReward: getDailyBonusReward(nextStreakDay),
    streakResetDueToMissedDay: false,
    remainingMs,
    nextClaimAtMs: lastClaimMs + DAILY_BONUS_COOLDOWN_MS,
  };
}

export interface RescueRefillStatus {
  isBelowThreshold: boolean;
  canClaim: boolean;
  remainingMs: number;
  nextClaimAtMs: number | null;
  amount: number;
  threshold: number;
}

export function computeRescueStatus(params: {
  coinsBalance: number;
  lastRescueClaimAtMs?: number | null;
  nowMs?: number;
}): RescueRefillStatus {
  const nowMs = params.nowMs ?? Date.now();
  const safeBalance = Math.max(0, Math.floor(Number.isFinite(params.coinsBalance) ? params.coinsBalance : 0));
  const isBelowThreshold = safeBalance < RESCUE_THRESHOLD;
  const lastClaimMs =
    typeof params.lastRescueClaimAtMs === 'number' &&
    Number.isFinite(params.lastRescueClaimAtMs) &&
    params.lastRescueClaimAtMs > 0
      ? params.lastRescueClaimAtMs
      : null;

  if (lastClaimMs === null) {
    return {
      isBelowThreshold,
      canClaim: isBelowThreshold,
      remainingMs: 0,
      nextClaimAtMs: null,
      amount: RESCUE_AMOUNT,
      threshold: RESCUE_THRESHOLD,
    };
  }

  const elapsedMs = Math.max(0, nowMs - lastClaimMs);
  const remainingMs = Math.max(0, RESCUE_INTERVAL_MS - elapsedMs);
  const cooldownDone = remainingMs === 0;

  return {
    isBelowThreshold,
    canClaim: isBelowThreshold && cooldownDone,
    remainingMs,
    nextClaimAtMs: cooldownDone ? null : lastClaimMs + RESCUE_INTERVAL_MS,
    amount: RESCUE_AMOUNT,
    threshold: RESCUE_THRESHOLD,
  };
}

export function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

export function validateTableStake(raw: number): string | null {
  const stake = normalizeStake(raw);
  if (stake < MIN_TABLE_STAKE) {
    return `Минимальная ставка за столом: ${MIN_TABLE_STAKE} очков.`;
  }
  return null;
}

export function extractFirestoreErrorCode(error: unknown): string | null {
  if (!error) return null;
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) {
      return code.trim();
    }
  }
  const msg = error instanceof Error ? error.message : String(error);
  const trimmed = msg.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { code?: unknown; error?: unknown };
      if (typeof parsed.code === 'string' && parsed.code.trim()) {
        return parsed.code.trim();
      }
      if (typeof parsed.error === 'string') {
        const bracketMatch = parsed.error.match(/\[([a-z0-9\-/]+)\]/i);
        if (bracketMatch) return bracketMatch[1];
      }
    } catch {
      // Ignore malformed JSON error strings
    }
  }
  const bracketMatch = msg.match(/\[([a-z0-9\-/]+)\]/i);
  if (bracketMatch) return bracketMatch[1];
  if (/permission[-_\s]?denied/i.test(msg)) return 'permission-denied';
  if (/unauthenticated/i.test(msg)) return 'unauthenticated';
  if (/unavailable|offline|network/i.test(msg)) return 'unavailable';
  return null;
}

export function formatWalletClaimErrorMessage(
  error: unknown,
  fallbackMessage: string
): string {
  if (error instanceof Error) {
    const msg = error.message;
    if (
      msg.includes('уже получен') ||
      msg.includes('заблокирован') ||
      msg.includes('доступен только') ||
      msg.includes('доступно через') ||
      msg.includes('не найден') ||
      msg.includes('не создан') ||
      msg.includes('Нет прав доступа') ||
      msg.includes('ошибки сети')
    ) {
      return msg;
    }
  }

  const code = extractFirestoreErrorCode(error);
  if (code === 'permission-denied') {
    return 'Нет прав доступа для начисления бонуса. Убедитесь, что актуальные правила Firestore опубликованы.';
  }
  if (code === 'unauthenticated') {
    return 'Сессия входа истекла. Перезапустите приложение и попробуйте снова.';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'Не удалось начислить бонус из-за ошибки сети. Проверьте интернет и попробуйте снова.';
  }
  return fallbackMessage;
}

export interface ProfileClaimReadinessPlan {
  needsCreate: boolean;
  needsAuthRelink: boolean;
  needsLegacyCleanup: boolean;
  needsProfileRepair: boolean;
  needsWalletInit: boolean;
}

/**
 * Pure helper determining what preparation steps are required on `users/{uid}`
 * and `wallets/{uid}` before executing a daily bonus or rescue refill transaction.
 */
export function planProfilePreparationForClaim(params: {
  isTelegramActor: boolean;
  authUid: string | null;
  userExists: boolean;
  userData: Record<string, unknown> | null;
  walletExists: boolean;
}): ProfileClaimReadinessPlan {
  const { isTelegramActor, authUid, userExists, userData, walletExists } = params;
  if (!userExists || !userData) {
    return {
      needsCreate: true,
      needsAuthRelink: false,
      needsLegacyCleanup: false,
      needsProfileRepair: false,
      needsWalletInit: true,
    };
  }

  const existingAuthUid =
    typeof userData.authUid === 'string' && userData.authUid.trim()
      ? userData.authUid.trim()
      : null;
  const needsAuthRelink =
    isTelegramActor && Boolean(authUid) && existingAuthUid !== authUid;

  const needsLegacyCleanup =
    'preferredMode' in userData ||
    'id' in userData ||
    'phone' in userData ||
    typeof userData.uid !== 'string' ||
    !userData.uid.trim() ||
    !userData.createdAt;

  const needsWalletInit =
    !walletExists ||
    userData.initial1000Granted !== true ||
    typeof userData.coinsBalance !== 'number';

  return {
    needsCreate: false,
    needsAuthRelink,
    needsLegacyCleanup,
    needsProfileRepair: needsAuthRelink || needsLegacyCleanup,
    needsWalletInit,
  };
}

export function formatCoins(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  const absFormatted = Math.abs(safe)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return safe < 0 ? `-${absFormatted} 🪙` : `${absFormatted} 🪙`;
}

export function normalizeStake(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(MAX_STAKE_AMOUNT, Math.floor(raw)));
}

export interface SettlementResult {
  pot: number;
  rake: number;
  winAmount: number;
}

export function calculateMatchSettlement(
  pot: number,
  rakePercent: number = DEFAULT_RAKE_PERCENT
): SettlementResult {
  const safePot = Math.max(0, Math.floor(Number.isFinite(pot) ? pot : 0));
  if (safePot <= 0) {
    return { pot: 0, rake: 0, winAmount: 0 };
  }
  if (!PLATFORM_FEE_ENABLED || PLATFORM_FEE_RATE <= 0) {
    return { pot: safePot, rake: 0, winAmount: safePot };
  }
  const safePct = Math.max(0, Math.min(50, Math.floor(Number.isFinite(rakePercent) ? rakePercent : 0)));
  const rake = Math.floor((safePot * safePct) / 100);
  const winAmount = Math.max(0, safePot - rake);
  return { pot: safePot, rake, winAmount };
}

export function getTurnDurationSecForStake(stake: number): number {
  return stake > 0 ? PAID_TURN_DURATION_SEC : 60;
}

export function createInitialReserveBankMs(stake: number): Record<Player, number> {
  const initial = stake > 0 ? PAID_RESERVE_BANK_MS : 0;
  return { white: initial, black: initial };
}

export function consumeTurnTimeFromReserve(params: {
  turnDurationSec: number;
  turnStartedAtMs: number;
  nowMs: number;
  currentReserveMs: number;
}): {
  elapsedMs: number;
  overrunMs: number;
  nextReserveMs: number;
  isTimedOut: boolean;
} {
  const turnLimitMs = Math.max(1000, params.turnDurationSec * 1000);
  const elapsedMs = Math.max(0, params.nowMs - params.turnStartedAtMs);
  const overrunMs = Math.max(0, elapsedMs - turnLimitMs);
  const currentReserve = Math.max(0, Math.floor(params.currentReserveMs));
  const nextReserveMs = Math.max(0, currentReserve - overrunMs);
  const isTimedOut = elapsedMs > turnLimitMs + currentReserve;

  return {
    elapsedMs,
    overrunMs,
    nextReserveMs,
    isTimedOut,
  };
}

/**
 * Returns which player side is currently on the clock.
 * During opening_roll, returns the side that still hasn't rolled if the other already rolled;
 * returns null if both or neither have rolled (no single staller).
 */
export function getActiveClockSide(boardState: GameState): Player | null {
  if (boardState.winInfo) return null;
  if (boardState.turnPhase === 'opening_roll') {
    const w = boardState.openingRoll?.whiteDie ?? null;
    const b = boardState.openingRoll?.blackDie ?? null;
    if (w === null && b !== null) return 'white';
    if (b === null && w !== null) return 'black';
    return null;
  }
  return boardState.currentPlayer;
}

export interface PaidTimerDisplay {
  activeSide: Player | null;
  turnSecondsLeft: number | null;
  inReserve: boolean;
  reserveSecondsLeft: Record<Player, number>;
  isTimedOut: boolean;
}

export function computePaidTimerDisplay(params: {
  status: string;
  stake: number;
  turnDurationSec: number;
  turnStartedAtMs: number | null | undefined;
  turnDeadline: number | null;
  reserveBankMs: Record<Player, number> | undefined;
  boardState: GameState;
  nowMs: number;
}): PaidTimerDisplay {
  const baseReserve = params.reserveBankMs ?? { white: 0, black: 0 };
  const activeSide =
    params.status === 'playing' ? getActiveClockSide(params.boardState) : null;

  const whiteSec = Math.max(0, Math.ceil(baseReserve.white / 1000));
  const blackSec = Math.max(0, Math.ceil(baseReserve.black / 1000));

  if (params.status !== 'playing' || !activeSide) {
    return {
      activeSide: null,
      turnSecondsLeft: null,
      inReserve: false,
      reserveSecondsLeft: { white: whiteSec, black: blackSec },
      isTimedOut: false,
    };
  }

  const startMs =
    params.turnStartedAtMs ??
    (params.turnDeadline !== null
      ? params.turnDeadline - params.turnDurationSec * 1000
      : null);

  if (startMs === null || !Number.isFinite(startMs)) {
    return {
      activeSide,
      turnSecondsLeft: params.turnDurationSec,
      inReserve: false,
      reserveSecondsLeft: { white: whiteSec, black: blackSec },
      isTimedOut: false,
    };
  }

  const turnLimitMs = params.turnDurationSec * 1000;
  const elapsedMs = Math.max(0, params.nowMs - startMs);
  const turnRemainingMs = Math.max(0, turnLimitMs - elapsedMs);
  const overrunMs = Math.max(0, elapsedMs - turnLimitMs);

  if (params.stake <= 0) {
    return {
      activeSide,
      turnSecondsLeft: Math.ceil(turnRemainingMs / 1000),
      inReserve: false,
      reserveSecondsLeft: { white: 0, black: 0 },
      isTimedOut: false,
    };
  }

  const currentSideReserve = Math.max(0, baseReserve[activeSide]);
  const remainingSideReserveMs = Math.max(0, currentSideReserve - overrunMs);
  const isTimedOut = elapsedMs > turnLimitMs + currentSideReserve;

  const nextReserveSeconds: Record<Player, number> = {
    white:
      activeSide === 'white'
        ? Math.ceil(remainingSideReserveMs / 1000)
        : whiteSec,
    black:
      activeSide === 'black'
        ? Math.ceil(remainingSideReserveMs / 1000)
        : blackSec,
  };

  return {
    activeSide,
    turnSecondsLeft: Math.ceil(turnRemainingMs / 1000),
    inReserve: turnRemainingMs === 0 && !isTimedOut,
    reserveSecondsLeft: nextReserveSeconds,
    isTimedOut,
  };
}

