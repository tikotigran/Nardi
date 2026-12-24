import type { Player, RoomState } from './types';

export interface PlayerReaction {
  emoji: string;
  sentAtMs: number;
  expiresAtMs: number;
}

export type RoomReactionsMap = Partial<Record<Player, PlayerReaction | null>>;

export const REACTION_DURATION_MS = 1800;

export const REACTION_EMOJIS = [
  '👍',
  '😂',
  '😮',
  '😡',
  '🔥',
  '👏',
  '🤝',
  '🍀',
] as const;

export const REACTION_STICKER_URLS: Record<string, string> = {
  '👍': '/assets/reactions/thumbs_up.webp',
  '😂': '/assets/reactions/laugh.webp',
  '😮': '/assets/reactions/wow.webp',
  '😡': '/assets/reactions/angry.webp',
  '🔥': '/assets/reactions/fire.webp',
  '👏': '/assets/reactions/clap.webp',
  '🤝': '/assets/reactions/handshake.webp',
  '🍀': '/assets/reactions/luck.webp',
};

export function getReactionStickerUrl(emoji: string): string | null {
  return REACTION_STICKER_URLS[emoji] ?? null;
}

export function isAllowedReactionEmoji(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 16
  );
}

export function createPlayerReaction(
  emoji: string,
  nowMs: number = Date.now(),
  durationMs: number = REACTION_DURATION_MS
): PlayerReaction {
  const safeDuration = Math.max(800, Math.min(4000, Math.round(durationMs)));
  const safeNow = Math.max(0, Math.round(nowMs));
  return {
    emoji: emoji.trim().slice(0, 16),
    sentAtMs: safeNow,
    expiresAtMs: safeNow + safeDuration,
  };
}

export function sanitizePlayerReaction(raw: unknown): PlayerReaction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!isAllowedReactionEmoji(obj.emoji)) return null;
  const sentAtMs =
    typeof obj.sentAtMs === 'number' && Number.isFinite(obj.sentAtMs) && obj.sentAtMs > 0
      ? Math.round(obj.sentAtMs)
      : null;
  const expiresAtMs =
    typeof obj.expiresAtMs === 'number' && Number.isFinite(obj.expiresAtMs) && obj.expiresAtMs > 0
      ? Math.round(obj.expiresAtMs)
      : null;
  if (sentAtMs === null || expiresAtMs === null || expiresAtMs <= sentAtMs) {
    return null;
  }
  return {
    emoji: obj.emoji.trim(),
    sentAtMs,
    expiresAtMs,
  };
}

export function sanitizeRoomReactions(raw: unknown): RoomReactionsMap {
  if (!raw || typeof raw !== 'object') {
    return { white: null, black: null };
  }
  const obj = raw as Record<string, unknown>;
  return {
    white: sanitizePlayerReaction(obj.white),
    black: sanitizePlayerReaction(obj.black),
  };
}

export function getActiveReactionEmoji(
  room: Pick<RoomState, 'reactions'> | null | undefined,
  side: Player,
  nowMs: number = Date.now()
): string | null {
  const reaction = room?.reactions?.[side];
  if (!reaction || !isAllowedReactionEmoji(reaction.emoji)) return null;
  if (typeof reaction.expiresAtMs !== 'number' || !Number.isFinite(reaction.expiresAtMs)) {
    return null;
  }
  if (nowMs >= reaction.expiresAtMs) return null;
  return reaction.emoji;
}

export function getNextReactionExpiryMs(
  room: Pick<RoomState, 'reactions'> | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!room?.reactions) return null;
  let soonest: number | null = null;
  for (const side of ['white', 'black'] as const) {
    const r = room.reactions[side];
    if (!r || typeof r.expiresAtMs !== 'number' || r.expiresAtMs <= nowMs) continue;
    if (soonest === null || r.expiresAtMs < soonest) {
      soonest = r.expiresAtMs;
    }
  }
  return soonest;
}
