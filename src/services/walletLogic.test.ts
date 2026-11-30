import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RAKE_PERCENT,
  PAID_RESERVE_BANK_MS,
  PAID_TURN_DURATION_SEC,
  calculateMatchSettlement,
  computePaidTimerDisplay,
  consumeTurnTimeFromReserve,
  createInitialReserveBankMs,
  formatCoins,
  getActiveClockSide,
  getTurnDurationSecForStake,
  normalizeStake,
} from './walletLogic';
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

test('calculateMatchSettlement computes 5% floor rake and exact net winner payout', () => {
  assert.deepEqual(calculateMatchSettlement(200, DEFAULT_RAKE_PERCENT), {
    pot: 200,
    rake: 10,
    winAmount: 190,
  });

  // Odd pot: 5% of 50 = 2.5 -> Math.floor(2.5) = 2; winAmount = 48
  assert.deepEqual(calculateMatchSettlement(50, 5), {
    pot: 50,
    rake: 2,
    winAmount: 48,
  });

  // Small pot: 5% of 20 = 1; winAmount = 19
  assert.deepEqual(calculateMatchSettlement(20, 5), {
    pot: 20,
    rake: 1,
    winAmount: 19,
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
  assert.equal(timedOut.rakeAmount, 10);
  assert.equal(timedOut.winAmount, 190);
  assert.equal(timedOut.payoutWinnerUid, 'host_uid');

  const forfeited = forfeitMatchByLeave(paidRoom, 'white');
  assert.equal(forfeited.status, 'match_over');
  assert.equal(forfeited.winReason, 'surrender');
  assert.equal(forfeited.lastRoundResult?.bySurrender, true);
  assert.equal(forfeited.lastRoundResult?.winner, 'black');
  assert.equal(forfeited.scores.black, 3);
  assert.equal(forfeited.rakeAmount, 10);
  assert.equal(forfeited.winAmount, 190);
  assert.equal(forfeited.payoutWinnerUid, 'guest_uid');
});
