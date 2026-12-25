import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  buildMatchRatingReceiptKey,
  computeNextOnlineMatchStats,
  computeNextRatingAfterOnlineMatch,
  computeWinRatePercent,
  createEmptyPlayerModeStats,
  deriveNumericPlayerId,
  formatRatingSyncErrorMessage,
  getPlayerRank,
  isBotMatchRoom,
  resolveProfileDisplayStats,
  resolveSeriesMarsCounts,
  shouldRecordOnlineMatchInFirestore,
} from './playerStatsLogic';
import {
  calculateRoundPoints,
  createMatchRoom,
  resolveRoundWin,
  resolveScoringModeForTarget,
  startNextRoundInRoom,
  startRematchInRoom,
} from './matchService';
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

test('computeNextOnlineMatchStats updates overall, streaks, mars, rounds, and target mode only', () => {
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
      marsLosses: 0,
      roundsPlayed: 0,
      currentStreak: 0,
      bestStreak: 0,
    },
    modeStats: createEmptyPlayerModeStats(),
    mode: 'short',
    won: true,
    marsWinsDelta: 2,
    marsLossesDelta: 1,
    roundsPlayedDelta: 9,
  });

  assert.equal(win1.rating, 1020);
  assert.equal(win1.gamesPlayed, 1);
  assert.equal(win1.wins, 1);
  assert.equal(win1.losses, 0);
  assert.equal(win1.currentWinStreak, 1);
  assert.equal(win1.bestWinStreak, 1);
  assert.equal(win1.stats.marsWins, 2);
  assert.equal(win1.stats.marsLosses, 1);
  assert.equal(win1.stats.roundsPlayed, 9);
  assert.equal(win1.modeStats.short.wins, 1);
  assert.equal(win1.modeStats.short.marsWins, 2);
  assert.equal(win1.modeStats.short.marsLosses, 1);
  assert.equal(win1.modeStats.short.roundsPlayed, 9);
  assert.equal(win1.modeStats.long.gamesPlayed, 0);
  assert.equal(win1.modeStats.long.roundsPlayed, 0);

  const loss2 = computeNextOnlineMatchStats({
    ...win1,
    mode: 'long',
    won: false,
    marsWinsDelta: 0,
    marsLossesDelta: 1,
    roundsPlayedDelta: 5,
  });

  assert.equal(loss2.rating, 1005);
  assert.equal(loss2.gamesPlayed, 2);
  assert.equal(loss2.wins, 1);
  assert.equal(loss2.losses, 1);
  assert.equal(loss2.currentWinStreak, 0);
  assert.equal(loss2.bestWinStreak, 1);
  assert.equal(loss2.stats.marsWins, 2);
  assert.equal(loss2.stats.marsLosses, 2);
  assert.equal(loss2.stats.roundsPlayed, 14);
  assert.equal(loss2.modeStats.short.gamesPlayed, 1);
  assert.equal(loss2.modeStats.short.roundsPlayed, 9);
  assert.equal(loss2.modeStats.long.losses, 1);
  assert.equal(loss2.modeStats.long.marsLosses, 1);
  assert.equal(loss2.modeStats.long.roundsPlayed, 5);
  assert.equal(computeWinRatePercent(loss2.wins, loss2.gamesPlayed), 50);
});

test('5-4 short online friend series accumulates all mars wins/losses and rounds accurately, and rematch uses a distinct receipt key', () => {
  const profile = createDefaultProfile();
  let room = createMatchRoom({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 5,
    scoringMode: 'wins',
    profile,
    roomCode: 'NRD-TEST',
  });

  // Simulate 9 rounds ending 5-4 for white, with 2 mars by white (r1, r4) and 1 mars by black (r6).
  // Final round (r9) is an ordinary 'oin' win to ensure earlier mars are NOT lost.
  const script: Array<{ winner: 'white' | 'black'; rank: 'oin' | 'mars' }> = [
    { winner: 'white', rank: 'mars' },
    { winner: 'black', rank: 'oin' },
    { winner: 'white', rank: 'oin' },
    { winner: 'white', rank: 'mars' },
    { winner: 'black', rank: 'oin' },
    { winner: 'black', rank: 'mars' },
    { winner: 'white', rank: 'oin' },
    { winner: 'black', rank: 'oin' },
    { winner: 'white', rank: 'oin' },
  ];

  for (let i = 0; i < script.length; i += 1) {
    const step = script[i];
    room = resolveRoundWin(
      room,
      {
        winner: step.winner,
        rank: step.rank,
        loserBorneOff: step.rank === 'mars' ? 0 : 7,
        loserPipCount: 40,
      },
      false
    );
    if (i < script.length - 1) {
      assert.equal(room.status, 'round_over');
      room = startNextRoundInRoom(room);
    }
  }

  assert.equal(room.status, 'match_over');
  assert.deepEqual(room.scores, { white: 5, black: 4 });
  assert.equal(room.roundNumber, 9);
  assert.equal(room.seriesNumber, 1);
  assert.deepEqual(room.marsCount, { white: 2, black: 1 });

  const marsCounts = resolveSeriesMarsCounts(room);
  const afterWin = recordMatchOutcome(profile, {
    won: true,
    wonByMars: marsCounts.white > 0,
    marsWinsDelta: marsCounts.white,
    marsLossesDelta: marsCounts.black,
    roundsPlayedDelta: room.roundNumber,
    mode: room.mode,
    isOnline: true,
  });

  assert.equal(afterWin.rating, 1020);
  assert.equal(afterWin.gamesPlayed, 1);
  assert.equal(afterWin.wins, 1);
  assert.equal(afterWin.losses, 0);
  assert.equal(afterWin.stats.marsWins, 2);
  assert.equal(afterWin.stats.marsLosses, 1);
  assert.equal(afterWin.stats.roundsPlayed, 9);

  const shortDisplay = resolveProfileDisplayStats(afterWin, 'short');
  const allDisplay = resolveProfileDisplayStats(afterWin, 'all');
  assert.equal(shortDisplay.gamesPlayed, 1);
  assert.equal(shortDisplay.marsWins, 2);
  assert.equal(shortDisplay.marsLosses, 1);
  assert.equal(shortDisplay.roundsPlayed, 9);
  assert.equal(allDisplay.gamesPlayed, 1);
  assert.equal(allDisplay.marsWins, 2);
  assert.equal(allDisplay.marsLosses, 1);
  assert.equal(allDisplay.roundsPlayed, 9);

  const key1 = buildMatchRatingReceiptKey('NRD-TEST', room.roundNumber, room.seriesNumber);
  assert.equal(key1, 'NRD-TEST_9');

  const rematch = startRematchInRoom(room);
  assert.equal(rematch.roundNumber, 1);
  assert.equal(rematch.seriesNumber, 2);
  assert.deepEqual(rematch.marsCount, { white: 0, black: 0 });
  const key2 = buildMatchRatingReceiptKey('NRD-TEST', 9, rematch.seriesNumber);
  assert.equal(key2, 'NRD-TEST_s2_9');
  assert.notEqual(key1, key2);
});

test('legacy rooms without marsCount fall back to lastRoundResult rank', () => {
  assert.deepEqual(
    resolveSeriesMarsCounts({
      lastRoundResult: { winner: 'black', rank: 'mars' },
    }),
    { white: 0, black: 1 }
  );
  assert.deepEqual(
    resolveSeriesMarsCounts({
      lastRoundResult: { winner: 'white', rank: 'oin' },
    }),
    { white: 0, black: 0 }
  );
});

test('bot matches do not change main rating, mars, or rounds via recordMatchOutcome', () => {
  const profile = createDefaultProfile();
  assert.equal(profile.rating, 1000);
  const afterBotWin = recordMatchOutcome(profile, {
    won: true,
    wonByMars: true,
    marsWinsDelta: 2,
    marsLossesDelta: 1,
    roundsPlayedDelta: 9,
    mode: 'short',
    isOnline: false,
  });
  assert.equal(afterBotWin.rating, 1000);
  assert.equal(afterBotWin.gamesPlayed, 0);
  assert.equal(afterBotWin.wins, 0);
  assert.equal(afterBotWin.stats.marsWins, 0);
  assert.equal(afterBotWin.stats.marsLosses ?? 0, 0);
  assert.equal(afterBotWin.stats.roundsPlayed ?? 0, 0);
});

test('resolveProfileDisplayStats supports all, short, and long tabs without resetting aggregated totals', () => {
  const base = createDefaultProfile();
  base.gamesPlayed = 5;
  base.wins = 3;
  base.losses = 2;
  base.currentWinStreak = 2;
  base.bestWinStreak = 3;
  base.stats.marsWins = 1;
  base.modeStats = {
    short: {
      gamesPlayed: 4,
      wins: 3,
      losses: 1,
      marsWins: 2,
      marsLosses: 1,
      roundsPlayed: 15,
      currentWinStreak: 2,
      bestWinStreak: 3,
    },
    long: {
      gamesPlayed: 1,
      wins: 0,
      losses: 1,
      marsWins: 0,
      marsLosses: 1,
      roundsPlayed: 4,
      currentWinStreak: 0,
      bestWinStreak: 0,
    },
  };

  assert.equal(resolveProfileDisplayStats(base, 'all').winRatePercent, 60);
  assert.equal(resolveProfileDisplayStats(base, 'all').marsWins, 2);
  assert.equal(resolveProfileDisplayStats(base, 'all').marsLosses, 2);
  assert.equal(resolveProfileDisplayStats(base, 'all').roundsPlayed, 19);
  assert.equal(resolveProfileDisplayStats(base, 'short').winRatePercent, 75);
  assert.equal(resolveProfileDisplayStats(base, 'short').roundsPlayed, 15);
  assert.equal(resolveProfileDisplayStats(base, 'long').winRatePercent, 0);
  assert.equal(resolveProfileDisplayStats(base, 'long').marsLosses, 1);
});

test('firestore.rules allows marsWins, marsLosses, roundsPlayed, and seriesNumber match keys cleanly', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /'marsLosses'/);
  assert.match(rules, /'roundsPlayed'/);
  assert.match(rules, /function expectedSeriesMarsCount\(/);
  assert.match(rules, /function expectedMatchRatingKey\(/);
  assert.match(rules, /function existingStatsInt\(/);
  assert.match(rules, /function existingRatingInt\(/);
  assert.match(rules, /function isCallerParticipantOfRoom\(/);
  assert.match(rules, /function isCallerParticipantOfMatchKey\(/);
  assert.match(rules, /function isValidOnlineMatchReceiptRoomBinding\(/);
  assert.match(rules, /function isModeEntryUnchanged\(/);
  assert.match(rules, /isSelf \|\| isCallerParticipantOfRoom\(room\)/);
  assert.match(rules, /!\('activeMatchId' in incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\)/);
  assert.match(rules, /isActorOwner\(userId\) \|\| isAdmin\(\) \|\| isCallerParticipantOfMatchKey\(matchKey\)/);
});

test('resolveScoringModeForTarget disables mars scoring for 1-game matches and enables it for To-5 series', () => {
  assert.equal(resolveScoringModeForTarget(1), 'wins');
  assert.equal(resolveScoringModeForTarget(5), 'points');
  assert.equal(calculateRoundPoints('mars', 'points', 1, false), 1);
  assert.equal(calculateRoundPoints('mars', 'wins', 1, false), 1);
  assert.equal(calculateRoundPoints('mars', 'points', 5, false), 2);
  assert.equal(calculateRoundPoints('oin', 'points', 5, false), 1);

  const profile = createDefaultProfile();
  const singleRoom = createMatchRoom({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: resolveScoringModeForTarget(1),
    profile,
    roomCode: 'NRD-ONE1',
  });
  const singleAfterMars = resolveRoundWin(
    singleRoom,
    { winner: 'white', rank: 'mars', loserBorneOff: 0, loserPipCount: 50 },
    false
  );
  assert.equal(singleAfterMars.scores.white, 1);
  assert.deepEqual(singleAfterMars.marsCount, { white: 0, black: 0 });

  const seriesRoom = createMatchRoom({
    mode: 'short',
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: 5,
    scoringMode: resolveScoringModeForTarget(5),
    profile,
    roomCode: 'NRD-FIVE',
  });
  const seriesAfterMars = resolveRoundWin(
    seriesRoom,
    { winner: 'white', rank: 'mars', loserBorneOff: 0, loserPipCount: 50 },
    false
  );
  assert.equal(seriesAfterMars.scores.white, 2);
  assert.deepEqual(seriesAfterMars.marsCount, { white: 1, black: 0 });
});

test('isBotMatchRoom and shouldRecordOnlineMatchInFirestore strictly separate bot matches from real online matches', () => {
  const sampleResult = { winner: 'white', rank: 'oin' };

  // Bot matches (any marker) must NEVER record rating in Firestore
  assert.equal(isBotMatchRoom({ opponent: 'ai' }), true);
  assert.equal(isBotMatchRoom({ mode: 'bot' }), true);
  assert.equal(isBotMatchRoom({ isBotMatch: true }), true);
  assert.equal(
    isBotMatchRoom({ opponent: 'online', players: { black: { isBot: true } } }),
    true
  );
  assert.equal(
    shouldRecordOnlineMatchInFirestore({
      opponent: 'ai',
      mode: 'short',
      status: 'match_over',
      roomCode: 'BOT-1',
      guestUid: 'ai_bot',
      lastRoundResult: sampleResult,
    }),
    false
  );
  assert.equal(
    shouldRecordOnlineMatchInFirestore({
      opponent: 'online',
      mode: 'bot',
      status: 'match_over',
      roomCode: 'NRD-BOT',
      guestUid: 'u2',
      lastRoundResult: sampleResult,
    }),
    false
  );
  assert.equal(
    shouldRecordOnlineMatchInFirestore({
      opponent: 'online',
      isBotMatch: true,
      status: 'match_over',
      roomCode: 'NRD-BOT2',
      guestUid: 'u2',
      lastRoundResult: sampleResult,
    }),
    false
  );

  // Real online matches (1-round and up-to-5 series) MUST record rating when match_over
  assert.equal(
    shouldRecordOnlineMatchInFirestore({
      opponent: 'online',
      mode: 'short',
      status: 'match_over',
      roomCode: 'NRD-ONE1',
      guestUid: 'real_guest_uid',
      lastRoundResult: sampleResult,
      players: { white: { isBot: false }, black: { isBot: false } },
    }),
    true
  );
  assert.equal(
    shouldRecordOnlineMatchInFirestore({
      opponent: 'online',
      mode: 'long',
      status: 'match_over',
      roomCode: 'NRD-FIVE',
      guestUid: 'real_guest_uid',
      lastRoundResult: sampleResult,
      players: { white: { isBot: false }, black: { isBot: false } },
    }),
    true
  );

  // Non-terminal or incomplete online rooms must NOT record
  assert.equal(
    shouldRecordOnlineMatchInFirestore({
      opponent: 'online',
      mode: 'short',
      status: 'round_over',
      roomCode: 'NRD-FIVE',
      guestUid: 'real_guest_uid',
      lastRoundResult: sampleResult,
    }),
    false
  );
  assert.equal(
    shouldRecordOnlineMatchInFirestore({
      opponent: 'online',
      mode: 'short',
      status: 'match_over',
      roomCode: 'NRD-WAIT',
      guestUid: null,
      lastRoundResult: sampleResult,
    }),
    false
  );

  const permMsg = formatRatingSyncErrorMessage(true);
  assert.match(permMsg, /permission-denied/i);
  assert.match(permMsg, /firestore\.rules/i);
  assert.match(permMsg, /Firebase Console/i);
});

