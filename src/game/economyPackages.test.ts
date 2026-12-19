import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_AD_REWARD_COOLDOWN_SEC,
  DEFAULT_AD_REWARD_CREDITS,
  DEFAULT_AD_REWARD_DAILY_LIMIT,
  DEFAULT_COIN_TO_CREDIT_PACKAGES,
  computeAdRewardStatus,
  formatUtcDayKey,
  packagesArrayToMap,
  packagesMapToArray,
  planCoinsToCreditsExchange,
  sanitizeAdRewardSettings,
  sanitizeCoinToCreditPackages,
} from './economyPackages';
import { DEFAULT_ECONOMY_CONFIG, sanitizeEconomyConfig } from '../services/adminLogic';

test('default coins-to-credits grid matches exact requested 6 packages', () => {
  assert.deepEqual(
    DEFAULT_COIN_TO_CREDIT_PACKAGES.map((p) => [p.coinsCost, p.creditsReward]),
    [
      [30, 10_000],
      [100, 35_000],
      [300, 110_000],
      [1_000, 385_000],
      [3_000, 1_200_000],
      [10_000, 4_150_000],
    ]
  );
  assert.equal(DEFAULT_AD_REWARD_CREDITS, 1_450);
  assert.equal(DEFAULT_ECONOMY_CONFIG.adRewardCredits, 1_450);
  assert.equal(DEFAULT_ECONOMY_CONFIG.coinToCreditPackages?.length, 6);
});

test('firestore.rules default package fallbacks match TS config verbatim', () => {
  const rulesText = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  for (const pkg of DEFAULT_COIN_TO_CREDIT_PACKAGES) {
    assert.ok(
      rulesText.includes(`pkgId == '${pkg.id}' ? ${pkg.coinsCost}`),
      `Missing cost fallback for ${pkg.id} (${pkg.coinsCost})`
    );
    assert.ok(
      rulesText.includes(`pkgId == '${pkg.id}' ? ${pkg.creditsReward}`),
      `Missing reward fallback for ${pkg.id} (${pkg.creditsReward})`
    );
  }
  assert.ok(rulesText.includes(`: ${DEFAULT_AD_REWARD_CREDITS};`));
});

test('array <-> Firestore map conversion preserves order and values', () => {
  const asMap = packagesArrayToMap(DEFAULT_COIN_TO_CREDIT_PACKAGES);
  assert.equal(Object.keys(asMap).length, 6);
  assert.equal(asMap.pkg_1000.coinsCost, 1_000);
  assert.equal(asMap.pkg_1000.creditsReward, 385_000);
  const back = packagesMapToArray(asMap);
  assert.deepEqual(
    back.map((p) => [p.id, p.coinsCost, p.creditsReward, p.order]),
    DEFAULT_COIN_TO_CREDIT_PACKAGES.map((p, i) => [p.id, p.coinsCost, p.creditsReward, i])
  );
});

test('sanitizeCoinToCreditPackages and sanitizeEconomyConfig handle invalid inputs safely', () => {
  const fallback = sanitizeCoinToCreditPackages(null);
  assert.equal(fallback.length, 6);

  const custom = sanitizeEconomyConfig({
    coinToCreditPackages: [
      { id: 'pkg_bad', coinsCost: -10, creditsReward: 500 },
      { id: 'pkg_50', coinsCost: 50, creditsReward: 18_000, badge: 'popular', order: 0 },
    ],
    adRewardCredits: 999_999,
    adRewardCooldownSec: 5,
    adRewardDailyLimit: 999,
  });
  assert.equal(custom.coinToCreditPackages?.length, 1);
  assert.equal(custom.coinToCreditPackages?.[0].id, 'pkg_50');
  assert.equal(custom.adRewardCredits, 50_000);
  assert.equal(custom.adRewardCooldownSec, 60);
  assert.equal(custom.adRewardDailyLimit, 50);

  const defaults = sanitizeAdRewardSettings({});
  assert.equal(defaults.adRewardCredits, 1_450);
  assert.equal(defaults.adRewardCooldownSec, DEFAULT_AD_REWARD_COOLDOWN_SEC);
  assert.equal(defaults.adRewardDailyLimit, DEFAULT_AD_REWARD_DAILY_LIMIT);
});

test('planCoinsToCreditsExchange enforces sufficient coins and exact deltas', () => {
  const insufficient = planCoinsToCreditsExchange({
    packageId: 'pkg_300',
    packages: DEFAULT_COIN_TO_CREDIT_PACKAGES,
    currentShopCoins: 299,
    currentRoomCredits: 500,
  });
  assert.equal(insufficient.valid, false);
  assert.equal(insufficient.missingCoins, 1);
  assert.equal(insufficient.nextShopCoins, 299);
  assert.equal(insufficient.nextRoomCredits, 500);

  const valid = planCoinsToCreditsExchange({
    packageId: 'pkg_300',
    packages: DEFAULT_COIN_TO_CREDIT_PACKAGES,
    currentShopCoins: 500,
    currentRoomCredits: 2_000,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.coinsToSpend, 300);
  assert.equal(valid.creditsToReceive, 110_000);
  assert.equal(valid.nextShopCoins, 200);
  assert.equal(valid.nextRoomCredits, 112_000);

  const missingPkg = planCoinsToCreditsExchange({
    packageId: 'pkg_does_not_exist',
    packages: DEFAULT_COIN_TO_CREDIT_PACKAGES,
    currentShopCoins: 100_000,
    currentRoomCredits: 0,
  });
  assert.equal(missingPkg.valid, false);
});

test('computeAdRewardStatus enforces cooldown and UTC daily cap', () => {
  const t0 = Date.UTC(2026, 11, 19, 12, 0, 0);
  const dayKey = formatUtcDayKey(t0);

  const fresh = computeAdRewardStatus({
    lastAdRewardClaimAtMs: null,
    adRewardDailyCount: 0,
    adRewardDailyKey: null,
    rewardCredits: 1_450,
    cooldownSec: 3600,
    dailyLimit: 5,
    nowMs: t0,
  });
  assert.equal(fresh.canClaim, true);
  assert.equal(fresh.rewardCredits, 1_450);
  assert.equal(fresh.dailyRemaining, 5);

  const onCooldown = computeAdRewardStatus({
    lastAdRewardClaimAtMs: t0,
    adRewardDailyCount: 1,
    adRewardDailyKey: dayKey,
    cooldownSec: 3600,
    dailyLimit: 5,
    nowMs: t0 + 1_000 * 60 * 10,
  });
  assert.equal(onCooldown.canClaim, false);
  assert.equal(onCooldown.isOnCooldown, true);
  assert.equal(onCooldown.cooldownRemainingMs, 1_000 * 60 * 50);

  const capped = computeAdRewardStatus({
    lastAdRewardClaimAtMs: t0 - 1_000 * 60 * 120,
    adRewardDailyCount: 5,
    adRewardDailyKey: dayKey,
    cooldownSec: 3600,
    dailyLimit: 5,
    nowMs: t0,
  });
  assert.equal(capped.canClaim, false);
  assert.equal(capped.isDailyLimitReached, true);

  const nextDay = computeAdRewardStatus({
    lastAdRewardClaimAtMs: t0,
    adRewardDailyCount: 5,
    adRewardDailyKey: dayKey,
    cooldownSec: 3600,
    dailyLimit: 5,
    nowMs: t0 + 1_000 * 60 * 60 * 24,
  });
  assert.equal(nextDay.canClaim, true);
  assert.equal(nextDay.dailyClaimed, 0);
  assert.equal(nextDay.dailyRemaining, 5);
});
