import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COIN_PACKS,
  quoteCoinPackDeposit,
  DAILY_BONUS_COOLDOWN_MS,
  DAILY_BONUS_REWARDS,
  DAILY_BONUS_RESET_MS,
  DEFAULT_RAKE_PERCENT,
  MIN_TABLE_STAKE,
  PAID_RESERVE_BANK_MS,
  PAID_TURN_DURATION_SEC,
  PLATFORM_FEE_ENABLED,
  PLATFORM_FEE_RATE,
  RESCUE_AMOUNT,
  RESCUE_INTERVAL_MS,
  STAKE_PRESETS,
  calculateMatchSettlement,
  computeDailyBonusStatus,
  computePaidTimerDisplay,
  computeRescueStatus,
  consumeTurnTimeFromReserve,
  createInitialReserveBankMs,
  formatCoins,
  formatCountdownMs,
  getActiveClockSide,
  getTurnDurationSecForStake,
  normalizeStake,
  INITIAL_WALLET_BALANCE,
  REAL_INITIAL_WALLET_BALANCE,
  computeInitial1000Migration,
  extractFirestoreErrorCode,
  formatWalletClaimErrorMessage,
  planProfilePreparationForClaim,
  clampStakeSliderIndex,
  getMaxAffordableStakeIndex,
  validateTableStake,
} from './walletLogic';
import { quoteDepositConversion } from './cashierLogic';
import {
  createMatchRoom,
  forfeitMatchByLeave,
  timeoutCurrentMatch,
} from './matchService';
import { PlayerProfile, RoomState } from '../game/types';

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

test('formatCoins and normalizeStake format and sanitize coin amounts cleanly', () => {
  assert.equal(formatCoins(0), '0 🪙');
  assert.equal(formatCoins(1000), '1 000 🪙');
  assert.equal(formatCoins(1250000), '1 250 000 🪙');
  assert.equal(formatCoins(-100), '-100 🪙');

  assert.equal(normalizeStake(-50), 0);
  assert.equal(normalizeStake(Number.NaN), 0);
  assert.equal(normalizeStake(99.9), 99);
  assert.equal(normalizeStake(5_000_000), 1_000_000);
});

test('calculateMatchSettlement disables platform fee and pays full pot (x2) to winner', () => {
  assert.equal(PLATFORM_FEE_ENABLED, false);
  assert.equal(PLATFORM_FEE_RATE, 0);
  assert.equal(DEFAULT_RAKE_PERCENT, 0);

  assert.deepEqual(calculateMatchSettlement(200, DEFAULT_RAKE_PERCENT), {
    pot: 200,
    rake: 0,
    winAmount: 200,
  });

  // Stake 50 -> pot 100 -> winner gets full 100 even if legacy 5% is passed
  assert.deepEqual(calculateMatchSettlement(100, 5), {
    pot: 100,
    rake: 0,
    winAmount: 100,
  });

  // Zero pot
  assert.deepEqual(calculateMatchSettlement(0, 5), {
    pot: 0,
    rake: 0,
    winAmount: 0,
  });
});

test('getTurnDurationSecForStake and createInitialReserveBankMs enforce 45s + 90s on paid tables', () => {
  assert.equal(getTurnDurationSecForStake(0), 60);
  assert.equal(getTurnDurationSecForStake(100), PAID_TURN_DURATION_SEC);
  assert.deepEqual(createInitialReserveBankMs(0), { white: 0, black: 0 });
  assert.deepEqual(createInitialReserveBankMs(100), {
    white: PAID_RESERVE_BANK_MS,
    black: PAID_RESERVE_BANK_MS,
  });
});

test('consumeTurnTimeFromReserve deducts only overrun past 45s and flags timeout when exhausted', () => {
  const t0 = 1_700_000_000_000;

  // Move completed in 20s (< 45s) -> zero reserve spent
  const fast = consumeTurnTimeFromReserve({
    turnDurationSec: 45,
    turnStartedAtMs: t0,
    nowMs: t0 + 20_000,
    currentReserveMs: 90_000,
  });
  assert.equal(fast.overrunMs, 0);
  assert.equal(fast.nextReserveMs, 90_000);
  assert.equal(fast.isTimedOut, false);

  // Move completed in 60s -> 15s overrun subtracted from 90s reserve -> 75s left
  const slow = consumeTurnTimeFromReserve({
    turnDurationSec: 45,
    turnStartedAtMs: t0,
    nowMs: t0 + 60_000,
    currentReserveMs: 90_000,
  });
  assert.equal(slow.overrunMs, 15_000);
  assert.equal(slow.nextReserveMs, 75_000);
  assert.equal(slow.isTimedOut, false);

  // Elapsed exceeds 45s + 90s (136s) -> reserve becomes 0 and isTimedOut is true
  const expired = consumeTurnTimeFromReserve({
    turnDurationSec: 45,
    turnStartedAtMs: t0,
    nowMs: t0 + 136_000,
    currentReserveMs: 90_000,
  });
  assert.equal(expired.nextReserveMs, 0);
  assert.equal(expired.isTimedOut, true);
});

test('computePaidTimerDisplay tracks turn countdown, reserve bank phase, and opening_roll staller', () => {
  const t0 = 1_700_000_000_000;
  const baseRoom = createMatchRoom(
    {
      mode: 'short',
      opponent: 'online',
      aiDifficulty: 'medium',
      targetScore: 1,
      scoringMode: 'wins',
      profile: makeProfile('u1', 'Белый'),
      opponentPlayerOverride: {
        id: 'u2',
        name: 'Чёрный',
        country: 'RU',
        avatar: { type: 'preset', id: 'crown' },
        rating: 1200,
        isBot: false,
      },
    },
    t0
  );

  // Neither player rolled in opening_roll -> no active clock side
  assert.equal(getActiveClockSide(baseRoom.boardState), null);

  // White rolled opening die, black hasn't -> black is on the clock
  const openingWaitBoard = {
    ...baseRoom.boardState,
    openingRoll: { whiteDie: 5, blackDie: null, isTie: false, attempt: 1 },
  };
  assert.equal(getActiveClockSide(openingWaitBoard), 'black');

  // 50s elapsed -> turnSecondsLeft = 0, inReserve = true, black reserve = 85s
  const reserveView = computePaidTimerDisplay({
    status: 'playing',
    stake: 100,
    turnDurationSec: 45,
    turnStartedAtMs: t0,
    turnDeadline: t0 + 45_000,
    reserveBankMs: { white: 90_000, black: 90_000 },
    boardState: openingWaitBoard,
    nowMs: t0 + 50_000,
  });
  assert.equal(reserveView.activeSide, 'black');
  assert.equal(reserveView.turnSecondsLeft, 0);
  assert.equal(reserveView.inReserve, true);
  assert.equal(reserveView.reserveSecondsLeft.white, 90);
  assert.equal(reserveView.reserveSecondsLeft.black, 85);
  assert.equal(reserveView.isTimedOut, false);

  // 136s elapsed -> isTimedOut = true
  const timedOutView = computePaidTimerDisplay({
    status: 'playing',
    stake: 100,
    turnDurationSec: 45,
    turnStartedAtMs: t0,
    turnDeadline: t0 + 45_000,
    reserveBankMs: { white: 90_000, black: 90_000 },
    boardState: openingWaitBoard,
    nowMs: t0 + 136_000,
  });
  assert.equal(timedOutView.isTimedOut, true);
  assert.equal(timedOutView.reserveSecondsLeft.black, 0);
});

test('timeoutCurrentMatch and forfeitMatchByLeave settle paid match fields cleanly', () => {
  const base = createMatchRoom({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 3,
    scoringMode: 'wins',
    profile: makeProfile('host_uid', 'Хост'),
    opponentPlayerOverride: {
      id: 'guest_uid',
      name: 'Гость',
      country: 'RU',
      avatar: { type: 'preset', id: 'crown' },
      rating: 1200,
      isBot: false,
    },
  });

  const paidRoom: RoomState = {
    ...base,
    stake: 100,
    pot: 200,
    rakePercent: 5,
    turnDurationSec: 45,
    reserveBankMs: { white: 90_000, black: 90_000 },
  };

  const timedOut = timeoutCurrentMatch(paidRoom, 'black');
  assert.equal(timedOut.status, 'match_over');
  assert.equal(timedOut.winReason, 'timeout');
  assert.equal(timedOut.lastRoundResult?.byTimeout, true);
  assert.equal(timedOut.lastRoundResult?.winner, 'white');
  assert.equal(timedOut.scores.white, 3);
  assert.equal(timedOut.rakeAmount, 0);
  assert.equal(timedOut.winAmount, 200);
  assert.equal(timedOut.payoutWinnerUid, 'host_uid');

  const forfeited = forfeitMatchByLeave(paidRoom, 'white');
  assert.equal(forfeited.status, 'match_over');
  assert.equal(forfeited.winReason, 'surrender');
  assert.equal(forfeited.lastRoundResult?.bySurrender, true);
  assert.equal(forfeited.lastRoundResult?.winner, 'black');
  assert.equal(forfeited.scores.black, 3);
  assert.equal(forfeited.rakeAmount, 0);
  assert.equal(forfeited.winAmount, 200);
  assert.equal(forfeited.payoutWinnerUid, 'guest_uid');
});

test('computeDailyBonusStatus follows 7-day schedule, 24h cooldown, 48h reset, and cycle restart', () => {
  const t0 = 1_700_000_000_000;
  assert.deepEqual([...DAILY_BONUS_REWARDS], [100, 100, 100, 100, 100, 150, 200]);

  // First ever claim -> Day 1 (+100)
  const first = computeDailyBonusStatus({ dailyBonusStreak: 0, lastDailyBonusClaimAtMs: null, nowMs: t0 });
  assert.equal(first.canClaim, true);
  assert.equal(first.nextStreakDay, 1);
  assert.equal(first.nextReward, 100);
  assert.equal(first.streakResetDueToMissedDay, false);

  // Within 24h -> blocked with remaining countdown
  const cooldown = computeDailyBonusStatus({
    dailyBonusStreak: 1,
    lastDailyBonusClaimAtMs: t0,
    nowMs: t0 + DAILY_BONUS_COOLDOWN_MS - 5000,
  });
  assert.equal(cooldown.canClaim, false);
  assert.equal(cooldown.nextStreakDay, 2);
  assert.equal(cooldown.remainingMs, 5000);

  // Day 6 -> +150
  const day6 = computeDailyBonusStatus({
    dailyBonusStreak: 5,
    lastDailyBonusClaimAtMs: t0,
    nowMs: t0 + DAILY_BONUS_COOLDOWN_MS,
  });
  assert.equal(day6.canClaim, true);
  assert.equal(day6.nextStreakDay, 6);
  assert.equal(day6.nextReward, 150);

  // Day 7 -> +200
  const day7 = computeDailyBonusStatus({
    dailyBonusStreak: 6,
    lastDailyBonusClaimAtMs: t0,
    nowMs: t0 + DAILY_BONUS_COOLDOWN_MS,
  });
  assert.equal(day7.canClaim, true);
  assert.equal(day7.nextStreakDay, 7);
  assert.equal(day7.nextReward, 200);

  // After Day 7 -> cycles back to Day 1 (+100)
  const cycled = computeDailyBonusStatus({
    dailyBonusStreak: 7,
    lastDailyBonusClaimAtMs: t0,
    nowMs: t0 + DAILY_BONUS_COOLDOWN_MS,
  });
  assert.equal(cycled.canClaim, true);
  assert.equal(cycled.nextStreakDay, 1);
  assert.equal(cycled.nextReward, 100);
  assert.equal(cycled.streakResetDueToMissedDay, false);

  // Missed > 48h -> resets to Day 1 and flags reset notice
  const missed = computeDailyBonusStatus({
    dailyBonusStreak: 5,
    lastDailyBonusClaimAtMs: t0,
    nowMs: t0 + DAILY_BONUS_RESET_MS + 1000,
  });
  assert.equal(missed.canClaim, true);
  assert.equal(missed.nextStreakDay, 1);
  assert.equal(missed.nextReward, 100);
  assert.equal(missed.streakResetDueToMissedDay, true);
});

test('computeRescueStatus activates only below 50 coins with 4-hour cooldown and +100 amount', () => {
  const t0 = 1_700_000_000_000;
  assert.equal(MIN_TABLE_STAKE, 10);
  assert.equal(RESCUE_AMOUNT, 100);

  // Balance >= 50 -> inactive
  const enough = computeRescueStatus({ coinsBalance: 50, lastRescueClaimAtMs: null, nowMs: t0 });
  assert.equal(enough.isBelowThreshold, false);
  assert.equal(enough.canClaim, false);

  // Balance < 50, never claimed -> ready
  const ready = computeRescueStatus({ coinsBalance: 49, lastRescueClaimAtMs: null, nowMs: t0 });
  assert.equal(ready.isBelowThreshold, true);
  assert.equal(ready.canClaim, true);
  assert.equal(ready.amount, 100);

  // Balance < 50, claimed 1h ago -> cooldown 3h
  const waiting = computeRescueStatus({
    coinsBalance: 0,
    lastRescueClaimAtMs: t0,
    nowMs: t0 + 60 * 60 * 1000,
  });
  assert.equal(waiting.isBelowThreshold, true);
  assert.equal(waiting.canClaim, false);
  assert.equal(waiting.remainingMs, 3 * 60 * 60 * 1000);
  assert.equal(formatCountdownMs(waiting.remainingMs), '03:00:00');

  // After 4h -> ready again
  const unlocked = computeRescueStatus({
    coinsBalance: 10,
    lastRescueClaimAtMs: t0,
    nowMs: t0 + RESCUE_INTERVAL_MS,
  });
  assert.equal(unlocked.canClaim, true);
  assert.equal(unlocked.remainingMs, 0);
});

test('validateTableStake rejects 0 and values below 10, STAKE_PRESETS defines slider steps, and slider clamps to balance', () => {
  assert.deepEqual(
    [...STAKE_PRESETS],
    [10, 100, 250, 500, 1000, 5000, 10000, 20000, 50000, 100000]
  );
  assert.ok(validateTableStake(0));
  assert.ok(validateTableStake(-10));
  assert.ok(validateTableStake(9));
  assert.equal(validateTableStake(10), null);
  assert.equal(validateTableStake(50), null);
  assert.equal(validateTableStake(500), null);
  assert.equal(getMaxAffordableStakeIndex(0), -1);
  assert.equal(getMaxAffordableStakeIndex(9), -1);
  assert.equal(getMaxAffordableStakeIndex(10), 0);
  assert.equal(getMaxAffordableStakeIndex(1000), 4);
  assert.equal(getMaxAffordableStakeIndex(250000), 9);
  assert.equal(clampStakeSliderIndex(8, 5), 0);
  assert.equal(clampStakeSliderIndex(8, 1000), 4);
  assert.equal(clampStakeSliderIndex(2, 1000), 2);
  assert.equal(clampStakeSliderIndex(-3, 1000), 0);

  assert.deepEqual(
    COIN_PACKS.map((p) => ({
      label: p.label,
      coins: p.coins,
      usdtPrice: p.usdtPrice,
      starsPrice: p.starsPrice,
      badge: p.badge ?? null,
    })),
    [
      { label: 'Старт', coins: 2000, usdtPrice: 0.5, starsPrice: 25, badge: null },
      { label: 'Популярный', coins: 5000, usdtPrice: 1.0, starsPrice: 50, badge: 'popular' },
      { label: 'Выгодно', coins: 20000, usdtPrice: 3.0, starsPrice: 150, badge: 'best' },
    ]
  );

  const startStars = quoteCoinPackDeposit(COIN_PACKS[0], 'telegram_stars');
  assert.equal(startStars.amountCoins, 2000);
  assert.equal(startStars.method, 'telegram_stars');
  assert.equal(startStars.settlementRail, 'stars');
  assert.equal(startStars.estimatedAssetAmount, 25);
  assert.equal(startStars.estimatedAssetSymbol, 'STARS');
  assert.equal(startStars.gatewayFeeUsd, 0);

  const bestUsdt = quoteCoinPackDeposit(COIN_PACKS[2], 'usdt_ton');
  assert.equal(bestUsdt.amountCoins, 20000);
  assert.equal(bestUsdt.method, 'ton_direct');
  assert.equal(bestUsdt.settlementRail, 'usdt');
  assert.equal(bestUsdt.fiatChargeUsd, 3.0);
  assert.equal(bestUsdt.estimatedAssetAmount, 3.0);
  assert.equal(bestUsdt.estimatedAssetSymbol, 'USDT');
  assert.equal(bestUsdt.gatewayFeeUsd, 0);

  const starsQuote = quoteDepositConversion({
    amountCoins: 500,
    method: 'telegram_stars',
    settlementRail: 'stars',
  });
  assert.equal(starsQuote.convertedAssetSymbol, 'STARS');
  assert.ok(starsQuote.convertedAssetAmount > 0);
  assert.equal(starsQuote.gatewayFeeUsd, 0);
});

test('initial balance is 1000 and one-time migration only tops up balances below 1000 once', () => {
  assert.equal(INITIAL_WALLET_BALANCE, 1000);
  assert.equal(REAL_INITIAL_WALLET_BALANCE, 1000);

  const legacyLow = computeInitial1000Migration({
    currentBalance: 350,
    initial1000Granted: false,
  });
  assert.deepEqual(legacyLow, {
    shouldMigrate: true,
    previousBalance: 350,
    nextBalance: 1000,
    delta: 650,
  });

  const legacyHigh = computeInitial1000Migration({
    currentBalance: 1450,
    initial1000Granted: undefined,
  });
  assert.deepEqual(legacyHigh, {
    shouldMigrate: true,
    previousBalance: 1450,
    nextBalance: 1450,
    delta: 0,
  });

  const alreadyMigrated = computeInitial1000Migration({
    currentBalance: 200,
    initial1000Granted: true,
  });
  assert.deepEqual(alreadyMigrated, {
    shouldMigrate: false,
    previousBalance: 200,
    nextBalance: 200,
    delta: 0,
  });
});

test('extractFirestoreErrorCode and formatWalletClaimErrorMessage handle JSON, codes, and Russian messages', () => {
  assert.equal(
    extractFirestoreErrorCode({ code: 'permission-denied' }),
    'permission-denied'
  );
  assert.equal(
    extractFirestoreErrorCode(
      new Error(
        JSON.stringify({
          code: 'permission-denied',
          error: '[permission-denied] Missing or insufficient permissions.',
        })
      )
    ),
    'permission-denied'
  );
  assert.equal(
    extractFirestoreErrorCode(new Error('[unavailable] client is offline')),
    'unavailable'
  );

  const permMsg = formatWalletClaimErrorMessage(
    new Error(JSON.stringify({ error: '[permission-denied] Denied' })),
    'Fallback'
  );
  assert.match(permMsg, /Нет прав доступа/);

  const netMsg = formatWalletClaimErrorMessage(
    { code: 'unavailable' },
    'Fallback'
  );
  assert.match(netMsg, /ошибки сети/);

  const domainMsg = formatWalletClaimErrorMessage(
    new Error('Ежедневный бонус уже получен. Следующий будет доступен через 01:00:00.'),
    'Fallback'
  );
  assert.match(domainMsg, /уже получен/);

  assert.equal(
    formatWalletClaimErrorMessage(new Error('unknown error'), 'Fallback'),
    'Fallback'
  );
});

test('planProfilePreparationForClaim handles missing Telegram profile, stale authUid, legacy phone field, and ready state', () => {
  // Missing profile -> create + init wallet
  assert.deepEqual(
    planProfilePreparationForClaim({
      isTelegramActor: true,
      authUid: 'anon_new',
      userExists: false,
      userData: null,
      walletExists: false,
    }),
    {
      needsCreate: true,
      needsAuthRelink: false,
      needsLegacyCleanup: false,
      needsProfileRepair: false,
      needsWalletInit: true,
    }
  );

  // Existing Telegram profile with stale authUid -> relink BEFORE wallet read/init
  assert.deepEqual(
    planProfilePreparationForClaim({
      isTelegramActor: true,
      authUid: 'anon_new',
      userExists: true,
      userData: {
        uid: 'tg_12345',
        authUid: 'anon_old',
        createdAt: { toMillis: () => 1 },
        initial1000Granted: true,
        coinsBalance: 1000,
      },
      walletExists: true,
    }),
    {
      needsCreate: false,
      needsAuthRelink: true,
      needsLegacyCleanup: false,
      needsProfileRepair: true,
      needsWalletInit: false,
    }
  );

  // Existing Telegram profile missing authUid and containing deprecated phone field
  assert.deepEqual(
    planProfilePreparationForClaim({
      isTelegramActor: true,
      authUid: 'anon_new',
      userExists: true,
      userData: {
        uid: 'tg_12345',
        phone: '+70000000000',
        createdAt: { toMillis: () => 1 },
        initial1000Granted: true,
        coinsBalance: 1000,
      },
      walletExists: true,
    }),
    {
      needsCreate: false,
      needsAuthRelink: true,
      needsLegacyCleanup: true,
      needsProfileRepair: true,
      needsWalletInit: false,
    }
  );

  // Healthy Telegram profile & wallet -> no repair or init needed
  assert.deepEqual(
    planProfilePreparationForClaim({
      isTelegramActor: true,
      authUid: 'anon_new',
      userExists: true,
      userData: {
        uid: 'tg_12345',
        authUid: 'anon_new',
        createdAt: { toMillis: () => 1 },
        initial1000Granted: true,
        coinsBalance: 1000,
      },
      walletExists: true,
    }),
    {
      needsCreate: false,
      needsAuthRelink: false,
      needsLegacyCleanup: false,
      needsProfileRepair: false,
      needsWalletInit: false,
    }
  );

  // Google user profile -> never requests Telegram auth relink
  assert.deepEqual(
    planProfilePreparationForClaim({
      isTelegramActor: false,
      authUid: 'google_uid_1',
      userExists: true,
      userData: {
        uid: 'google_uid_1',
        createdAt: { toMillis: () => 1 },
        initial1000Granted: true,
        coinsBalance: 1000,
      },
      walletExists: false,
    }),
    {
      needsCreate: false,
      needsAuthRelink: false,
      needsLegacyCleanup: false,
      needsProfileRepair: false,
      needsWalletInit: true,
    }
  );
});

