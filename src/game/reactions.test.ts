import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REACTION_DURATION_MS,
  REACTION_EMOJIS,
  createPlayerReaction,
  getActiveReactionEmoji,
  getNextReactionExpiryMs,
  getReactionStickerUrl,
  sanitizePlayerReaction,
  sanitizeRoomReactions,
} from './reactions';
import {
  canSurrenderRoundOnly,
  createMatchRoom,
  startNextRoundInRoom,
  surrenderCurrentRound,
} from '../services/matchService';
import { createDefaultProfile } from '../services/profileService';

test('createPlayerReaction creates bounded expiry window around 1.5-2.6s', () => {
  const now = 1_700_000_000_000;
  const r = createPlayerReaction('🔥', now);
  assert.equal(r.emoji, '🔥');
  assert.equal(r.sentAtMs, now);
  assert.equal(r.expiresAtMs, now + REACTION_DURATION_MS);
  assert.ok(REACTION_DURATION_MS >= 1500 && REACTION_DURATION_MS <= 2600);
  assert.equal(REACTION_EMOJIS.length, 24);
  for (const emoji of REACTION_EMOJIS) {
    assert.ok(getReactionStickerUrl(emoji)?.endsWith('.webp'), `Missing sticker for ${emoji}`);
  }
});

test('sanitizePlayerReaction rejects malformed or expired-before-sent payloads', () => {
  assert.equal(sanitizePlayerReaction(null), null);
  assert.equal(sanitizePlayerReaction({ emoji: '', sentAtMs: 10, expiresAtMs: 20 }), null);
  assert.equal(sanitizePlayerReaction({ emoji: '👍', sentAtMs: 20, expiresAtMs: 10 }), null);
  assert.equal(sanitizePlayerReaction({ emoji: '👍', sentAtMs: 10, expiresAtMs: 10 }), null);
  const valid = sanitizePlayerReaction({ emoji: '👍', sentAtMs: 1000, expiresAtMs: 2800 });
  assert.deepEqual(valid, { emoji: '👍', sentAtMs: 1000, expiresAtMs: 2800 });
});

test('getActiveReactionEmoji and getNextReactionExpiryMs respect expiry timestamps', () => {
  const now = 5_000;
  const reactions = sanitizeRoomReactions({
    white: { emoji: '😂', sentAtMs: 4_000, expiresAtMs: 5_800 },
    black: { emoji: '👏', sentAtMs: 2_000, expiresAtMs: 3_800 },
  });
  const room = { reactions };
  assert.equal(getActiveReactionEmoji(room, 'white', now), '😂');
  assert.equal(getActiveReactionEmoji(room, 'white', 5_800), null);
  assert.equal(getActiveReactionEmoji(room, 'black', now), null);
  assert.equal(getNextReactionExpiryMs(room, now), 5_800);
  assert.equal(getNextReactionExpiryMs(room, 6_000), null);
});

test('canSurrenderRoundOnly returns false for 1-game matches and decisive rounds, true otherwise', () => {
  const profile = createDefaultProfile();
  const single = createMatchRoom({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: 'points',
    profile,
  });
  assert.equal(canSurrenderRoundOnly(single, 'white'), false);

  const series = createMatchRoom({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
    targetScore: 5,
    scoringMode: 'points',
    profile,
  });
  assert.equal(canSurrenderRoundOnly(series, 'white'), true);

  const decisive = {
    ...series,
    scores: { white: 1, black: 4 },
  };
  assert.equal(canSurrenderRoundOnly(decisive, 'white'), false);

  const marsDecisive = {
    ...series,
    scores: { white: 1, black: 3 },
    boardState: {
      ...series.boardState,
      borneOff: { white: 0, black: 2 },
    },
  };
  assert.equal(canSurrenderRoundOnly(marsDecisive, 'white'), false);

  const roundRes = surrenderCurrentRound(series, 'white');
  assert.equal(roundRes.status, 'round_over');
  assert.equal(roundRes.scores.black, 1);
  const next = startNextRoundInRoom(roundRes, 10_000);
  assert.equal(next.status, 'playing');
  assert.equal(next.roundNumber, 2);
  assert.equal(next.winReason, null);
  assert.equal(next.lastRoundResult, null);
});
