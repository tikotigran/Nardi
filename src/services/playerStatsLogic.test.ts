import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeNextOnlineMatchStats,
  computeNextRatingAfterOnlineMatch,
  computeWinRatePercent,
  createEmptyPlayerModeStats,
  deriveNumericPlayerId,
  getPlayerRank,
  resolveProfileDisplayStats,
} from './playerStatsLogic';
import { createDefaultProfile, recordMatchOutcome } from './profileService';

test('getPlayerRank returns correct club tiers for rating thresholds', () => {
  assert.equal(getPlayerRank(0).label, 'Новичок');
  assert.equal(getPlayerRank(1099).label, 'Новичок');
  assert.equal(getPlayerRank(1100).label, 'Игрок');
  assert.equal(getPlayerRank(1299).label, 'Игрок');
  assert.equal(getPlayerRank(1300).label, 'Мастер');
  assert.equal(getPlayerRank(1599).label, 'Мастер');
  assert.equal(getPlayerRank(1600).label, 'Легенда');
  assert.equal(getPlayerRank(2400).label, 'Легенда');
  assert.equal(getPlayerRank(1600).nextRating, null);
  assert.equal(getPlayerRank(1600).progressPercent, 100);
});

test('deriveNumericPlayerId returns deterministic digits and preserves Telegram IDs', () => {
  const idA = deriveNumericPlayerId('firebase_uid_abc123');
  const idB = deriveNumericPlayerId('firebase_uid_abc123');
  assert.equal(idA, idB);
  assert.match(idA, /^\d{8}$/);
  assert.equal(deriveNumericPlayerId('tg_987654321'), '987654321');
});

test('computeNextRatingAfterOnlineMatch applies +20/-15 clamped at 0', () => {
  assert.equal(computeNextRatingAfterOnlineMatch(1000, true), 1020);
  assert.equal(computeNextRatingAfterOnlineMatch(1000, false), 985);
  assert.equal(computeNextRatingAfterOnlineMatch(10, false), 0);
  assert.equal(computeNextRatingAfterOnlineMatch(0, false), 0);
});

test('computeNextOnlineMatchStats updates overall, streaks, and target mode only', () => {
  const win1 = computeNextOnlineMatchStats({
    rating: 1000,
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      marsWins: 0,
      currentStreak: 0,
      bestStreak: 0,
    },
    modeStats: createEmptyPlayerModeStats(),
    mode: 'short',
    won: true,
  });

  assert.equal(win1.rating, 1020);
  assert.equal(win1.gamesPlayed, 1);
  assert.equal(win1.wins, 1);
  assert.equal(win1.losses, 0);
  assert.equal(win1.currentWinStreak, 1);
  assert.equal(win1.bestWinStreak, 1);
  assert.equal(win1.modeStats.short.wins, 1);
  assert.equal(win1.modeStats.long.gamesPlayed, 0);

  const loss2 = computeNextOnlineMatchStats({
    ...win1,
    mode: 'long',
    won: false,
  });

  assert.equal(loss2.rating, 1005);
  assert.equal(loss2.gamesPlayed, 2);
  assert.equal(loss2.wins, 1);
  assert.equal(loss2.losses, 1);
  assert.equal(loss2.currentWinStreak, 0);
  assert.equal(loss2.bestWinStreak, 1);
  assert.equal(loss2.modeStats.short.gamesPlayed, 1);
  assert.equal(loss2.modeStats.long.losses, 1);
  assert.equal(computeWinRatePercent(loss2.wins, loss2.gamesPlayed), 50);
});

test('bot matches do not change main rating via recordMatchOutcome', () => {
  const profile = createDefaultProfile();
  assert.equal(profile.rating, 1000);
  const afterBotWin = recordMatchOutcome(profile, {
    won: true,
    wonByMars: false,
    mode: 'short',
    isOnline: false,
  });
  assert.equal(afterBotWin.rating, 1000);
  assert.equal(afterBotWin.gamesPlayed, 0);
  assert.equal(afterBotWin.wins, 0);
});

test('resolveProfileDisplayStats supports all, short, and long tabs', () => {
  const base = createDefaultProfile();
  base.gamesPlayed = 5;
  base.wins = 3;
  base.losses = 2;
  base.currentWinStreak = 2;
  base.bestWinStreak = 3;
  base.modeStats = {
    short: { gamesPlayed: 4, wins: 3, losses: 1, currentWinStreak: 2, bestWinStreak: 3 },
    long: { gamesPlayed: 1, wins: 0, losses: 1, currentWinStreak: 0, bestWinStreak: 0 },
  };

  assert.equal(resolveProfileDisplayStats(base, 'all').winRatePercent, 60);
  assert.equal(resolveProfileDisplayStats(base, 'short').winRatePercent, 75);
  assert.equal(resolveProfileDisplayStats(base, 'long').winRatePercent, 0);
});
