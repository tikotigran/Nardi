import {
  GameMode,
  ModeWinLossStats,
  PlayerModeStats,
  PlayerProfile,
  PlayerStats,
} from '../game/types';

export const DEFAULT_PLAYER_RATING = 1000;
export const ONLINE_WIN_RATING_DELTA = 20;
export const ONLINE_LOSS_RATING_DELTA = -15;
export const MIN_PLAYER_RATING = 0;
export const MAX_PLAYER_RATING = 10000;

export type PlayerRankId = 'novice' | 'player' | 'master' | 'legend';
export type ProfileStatsTab = 'all' | 'short' | 'long';

export interface PlayerRankInfo {
  id: PlayerRankId;
  label: string;
  minRating: number;
  nextRating: number | null;
  pointsToNext: number;
  progressPercent: number;
}

export function getPlayerRank(rawRating: number): PlayerRankInfo {
  const rating = Math.max(
    MIN_PLAYER_RATING,
    Math.round(Number.isFinite(rawRating) ? rawRating : DEFAULT_PLAYER_RATING)
  );

  if (rating >= 1600) {
    return {
      id: 'legend',
      label: 'Легенда',
      minRating: 1600,
      nextRating: null,
      pointsToNext: 0,
      progressPercent: 100,
    };
  }
  if (rating >= 1300) {
    const progressPercent = Math.max(
      0,
      Math.min(100, Math.round(((rating - 1300) / 300) * 100))
    );
    return {
      id: 'master',
      label: 'Мастер',
      minRating: 1300,
      nextRating: 1600,
      pointsToNext: 1600 - rating,
      progressPercent,
    };
  }
  if (rating >= 1100) {
    const progressPercent = Math.max(
      0,
      Math.min(100, Math.round(((rating - 1100) / 200) * 100))
    );
    return {
      id: 'player',
      label: 'Игрок',
      minRating: 1100,
      nextRating: 1300,
      pointsToNext: 1300 - rating,
      progressPercent,
    };
  }

  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round((rating / 1100) * 100))
  );
  return {
    id: 'novice',
    label: 'Новичок',
    minRating: 0,
    nextRating: 1100,
    pointsToNext: 1100 - rating,
    progressPercent,
  };
}

/**
 * Produces a stable numeric ID for display & copying without requiring a
 * mutable global counter collection in Firestore.
 */
export function deriveNumericPlayerId(uid: string): string {
  const clean = (uid || '').trim();
  if (!clean) return '10000000';

  if (/^\d{4,16}$/.test(clean)) {
    return clean;
  }

  const tgMatch = clean.match(/^tg_(\d{4,16})$/);
  if (tgMatch) {
    return tgMatch[1];
  }

  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  const eightDigit = 10_000_000 + (unsigned % 90_000_000);
  return String(eightDigit);
}

function clampCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100_000, Math.floor(value)));
}

export function createEmptyModeStats(): ModeWinLossStats {
  return {
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    marsWins: 0,
    marsLosses: 0,
    roundsPlayed: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
  };
}

export function createEmptyPlayerModeStats(): PlayerModeStats {
  return {
    short: createEmptyModeStats(),
    long: createEmptyModeStats(),
  };
}

export function sanitizeModeStats(raw: unknown): ModeWinLossStats {
  if (!raw || typeof raw !== 'object') return createEmptyModeStats();
  const obj = raw as Record<string, unknown>;
  return {
    gamesPlayed: clampCount(obj.gamesPlayed),
    wins: clampCount(obj.wins),
    losses: clampCount(obj.losses),
    marsWins: clampCount(obj.marsWins),
    marsLosses: clampCount(obj.marsLosses),
    roundsPlayed: clampCount(obj.roundsPlayed),
    currentWinStreak: clampCount(obj.currentWinStreak),
    bestWinStreak: clampCount(obj.bestWinStreak),
  };
}

export function sanitizePlayerModeStats(raw: unknown): PlayerModeStats {
  if (!raw || typeof raw !== 'object') return createEmptyPlayerModeStats();
  const obj = raw as Record<string, unknown>;
  return {
    short: sanitizeModeStats(obj.short),
    long: sanitizeModeStats(obj.long),
  };
}

export function computeWinRatePercent(wins: number, gamesPlayed: number): number {
  if (!Number.isFinite(gamesPlayed) || gamesPlayed <= 0) return 0;
  const safeWins = Math.max(0, Math.min(gamesPlayed, wins));
  return Math.round((safeWins / gamesPlayed) * 100);
}

export function computeNextRatingAfterOnlineMatch(
  currentRating: number,
  won: boolean
): number {
  const safeCurrent = Math.max(
    MIN_PLAYER_RATING,
    Math.min(
      MAX_PLAYER_RATING,
      Math.round(Number.isFinite(currentRating) ? currentRating : DEFAULT_PLAYER_RATING)
    )
  );
  const delta = won ? ONLINE_WIN_RATING_DELTA : ONLINE_LOSS_RATING_DELTA;
  return Math.max(MIN_PLAYER_RATING, Math.min(MAX_PLAYER_RATING, safeCurrent + delta));
}

export interface OnlineMatchStatsComputationInput {
  rating: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  currentWinStreak: number;
  bestWinStreak: number;
  stats: PlayerStats;
  modeStats: PlayerModeStats;
  mode: GameMode;
  won: boolean;
  marsWinsDelta?: number;
  marsLossesDelta?: number;
  roundsPlayedDelta?: number;
}

export interface OnlineMatchStatsComputationOutput {
  rating: number;
  ratingDelta: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  currentWinStreak: number;
  bestWinStreak: number;
  stats: PlayerStats;
  modeStats: PlayerModeStats;
}

export function computeNextOnlineMatchStats(
  input: OnlineMatchStatsComputationInput
): OnlineMatchStatsComputationOutput {
  const prevRating = Math.max(
    MIN_PLAYER_RATING,
    Math.min(
      MAX_PLAYER_RATING,
      Math.round(Number.isFinite(input.rating) ? input.rating : DEFAULT_PLAYER_RATING)
    )
  );
  const nextRating = computeNextRatingAfterOnlineMatch(prevRating, input.won);
  const nextGamesPlayed = clampCount(input.gamesPlayed) + 1;
  const nextWins = clampCount(input.wins) + (input.won ? 1 : 0);
  const nextLosses = clampCount(input.losses) + (input.won ? 0 : 1);
  const nextStreak = input.won ? clampCount(input.currentWinStreak) + 1 : 0;
  const nextBestStreak = Math.max(clampCount(input.bestWinStreak), nextStreak);

  const marsWonAdd = clampCount(input.marsWinsDelta ?? 0);
  const marsLostAdd = clampCount(input.marsLossesDelta ?? 0);
  const roundsAdd = clampCount(input.roundsPlayedDelta ?? 0);

  const prevMarsWins = clampCount(input.stats.marsWins);
  const prevMarsLosses = clampCount(input.stats.marsLosses);
  const prevRoundsPlayed = clampCount(input.stats.roundsPlayed);

  const prevMode = sanitizeModeStats(input.modeStats[input.mode]);
  const nextModeStreak = input.won ? prevMode.currentWinStreak + 1 : 0;
  const updatedModeEntry: ModeWinLossStats = {
    gamesPlayed: prevMode.gamesPlayed + 1,
    wins: prevMode.wins + (input.won ? 1 : 0),
    losses: prevMode.losses + (input.won ? 0 : 1),
    marsWins: clampCount(prevMode.marsWins) + marsWonAdd,
    marsLosses: clampCount(prevMode.marsLosses) + marsLostAdd,
    roundsPlayed: clampCount(prevMode.roundsPlayed) + roundsAdd,
    currentWinStreak: nextModeStreak,
    bestWinStreak: Math.max(prevMode.bestWinStreak, nextModeStreak),
  };

  const nextModeStats: PlayerModeStats = {
    short:
      input.mode === 'short'
        ? updatedModeEntry
        : sanitizeModeStats(input.modeStats.short),
    long:
      input.mode === 'long'
        ? updatedModeEntry
        : sanitizeModeStats(input.modeStats.long),
  };

  const nextStats: PlayerStats = {
    matchesPlayed: nextGamesPlayed,
    wins: nextWins,
    losses: nextLosses,
    marsWins: prevMarsWins + marsWonAdd,
    marsLosses: prevMarsLosses + marsLostAdd,
    roundsPlayed: prevRoundsPlayed + roundsAdd,
    currentStreak: nextStreak,
    bestStreak: nextBestStreak,
  };

  return {
    rating: nextRating,
    ratingDelta: nextRating - prevRating,
    gamesPlayed: nextGamesPlayed,
    wins: nextWins,
    losses: nextLosses,
    currentWinStreak: nextStreak,
    bestWinStreak: nextBestStreak,
    stats: nextStats,
    modeStats: nextModeStats,
  };
}

export interface ProfileDisplayStats {
  gamesPlayed: number;
  wins: number;
  losses: number;
  marsWins: number;
  marsLosses: number;
  roundsPlayed: number;
  currentWinStreak: number;
  bestWinStreak: number;
  winRatePercent: number;
}

export function resolveProfileDisplayStats(
  profile: PlayerProfile,
  tab: ProfileStatsTab
): ProfileDisplayStats {
  if (tab === 'short' || tab === 'long') {
    const modeEntry = sanitizeModeStats(profile.modeStats?.[tab]);
    return {
      gamesPlayed: modeEntry.gamesPlayed,
      wins: modeEntry.wins,
      losses: modeEntry.losses,
      marsWins: clampCount(modeEntry.marsWins),
      marsLosses: clampCount(modeEntry.marsLosses),
      roundsPlayed: clampCount(modeEntry.roundsPlayed),
      currentWinStreak: modeEntry.currentWinStreak,
      bestWinStreak: modeEntry.bestWinStreak,
      winRatePercent: computeWinRatePercent(modeEntry.wins, modeEntry.gamesPlayed),
    };
  }

  const shortMode = sanitizeModeStats(profile.modeStats?.short);
  const longMode = sanitizeModeStats(profile.modeStats?.long);
  const gamesPlayed = clampCount(
    typeof profile.gamesPlayed === 'number'
      ? profile.gamesPlayed
      : profile.stats?.matchesPlayed ?? 0
  );
  const wins = clampCount(
    typeof profile.wins === 'number' ? profile.wins : profile.stats?.wins ?? 0
  );
  const losses = clampCount(
    typeof profile.losses === 'number'
      ? profile.losses
      : profile.stats?.losses ?? 0
  );
  const marsWins = Math.max(
    clampCount(profile.stats?.marsWins),
    clampCount(shortMode.marsWins) + clampCount(longMode.marsWins)
  );
  const marsLosses = Math.max(
    clampCount(profile.stats?.marsLosses),
    clampCount(shortMode.marsLosses) + clampCount(longMode.marsLosses)
  );
  const roundsPlayed = Math.max(
    clampCount(profile.stats?.roundsPlayed),
    clampCount(shortMode.roundsPlayed) + clampCount(longMode.roundsPlayed)
  );
  const currentWinStreak = clampCount(
    typeof profile.currentWinStreak === 'number'
      ? profile.currentWinStreak
      : profile.stats?.currentStreak ?? 0
  );
  const bestWinStreak = clampCount(
    typeof profile.bestWinStreak === 'number'
      ? profile.bestWinStreak
      : profile.stats?.bestStreak ?? 0
  );

  return {
    gamesPlayed,
    wins,
    losses,
    marsWins,
    marsLosses,
    roundsPlayed,
    currentWinStreak,
    bestWinStreak,
    winRatePercent: computeWinRatePercent(wins, gamesPlayed),
  };
}

export function normalizeSeriesNumber(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  return Math.max(1, Math.min(1000, Math.floor(raw)));
}

export function sanitizeMarsCount(
  raw: unknown
): Record<'white' | 'black', number> {
  if (!raw || typeof raw !== 'object') return { white: 0, black: 0 };
  const obj = raw as Record<string, unknown>;
  return {
    white: Math.max(0, Math.min(100, Math.floor(typeof obj.white === 'number' && Number.isFinite(obj.white) ? obj.white : 0))),
    black: Math.max(0, Math.min(100, Math.floor(typeof obj.black === 'number' && Number.isFinite(obj.black) ? obj.black : 0))),
  };
}

export function resolveSeriesMarsCounts(room: {
  marsCount?: { white?: unknown; black?: unknown } | null;
  lastRoundResult?: { winner?: string; rank?: string } | null;
}): Record<'white' | 'black', number> {
  if (
    room.marsCount &&
    typeof room.marsCount === 'object' &&
    (typeof room.marsCount.white === 'number' || typeof room.marsCount.black === 'number')
  ) {
    return sanitizeMarsCount(room.marsCount);
  }
  const white =
    room.lastRoundResult?.winner === 'white' && room.lastRoundResult?.rank === 'mars' ? 1 : 0;
  const black =
    room.lastRoundResult?.winner === 'black' && room.lastRoundResult?.rank === 'mars' ? 1 : 0;
  return { white, black };
}

export function buildMatchRatingReceiptKey(
  roomCode: string,
  roundNumber: number,
  seriesNumber: number = 1
): string {
  const cleanCode = roomCode.trim().toUpperCase();
  const safeRound = Math.max(1, Math.floor(Number.isFinite(roundNumber) ? roundNumber : 1));
  const safeSeries = normalizeSeriesNumber(seriesNumber);
  return safeSeries > 1
    ? `${cleanCode}_s${safeSeries}_${safeRound}`
    : `${cleanCode}_${safeRound}`;
}

export interface RatingEligibilityRoomInput {
  opponent?: string | null;
  mode?: string | null;
  status?: string | null;
  roomCode?: string | null;
  guestUid?: string | null;
  lastRoundResult?: unknown;
  isBotMatch?: boolean | null;
  players?: {
    white?: { isBot?: boolean | null } | null;
    black?: { isBot?: boolean | null } | null;
  } | null;
}

/**
 * Returns true for any match played against a bot (AI) or marked with bot mode.
 * Bot matches must never write rating/stats to Firestore or display Firestore
 * permission-denied banners on the match summary screen.
 */
export function isBotMatchRoom(room: RatingEligibilityRoomInput | null | undefined): boolean {
  if (!room) return false;
  if (room.isBotMatch === true) return true;
  if (room.opponent === 'ai') return true;
  if (room.mode === 'bot') return true;
  if (room.players?.white?.isBot === true || room.players?.black?.isBot === true) {
    return true;
  }
  return false;
}

/**
 * Returns true strictly when a finished online match against a real opponent
 * (both 1-round matches and multi-round series up to 5) must record rating
 * and statistics in Firestore.
 */
export function shouldRecordOnlineMatchInFirestore(
  room: RatingEligibilityRoomInput | null | undefined
): boolean {
  if (!room) return false;
  if (isBotMatchRoom(room)) return false;
  if (room.opponent !== 'online') return false;
  if (room.status !== 'match_over') return false;
  if (!room.lastRoundResult) return false;
  const cleanCode = typeof room.roomCode === 'string' ? room.roomCode.trim() : '';
  const cleanGuestUid = typeof room.guestUid === 'string' ? room.guestUid.trim() : '';
  if (!cleanCode || !cleanGuestUid) return false;
  return true;
}

export function formatRatingSyncErrorMessage(isPermissionDenied: boolean): string {
  if (isPermissionDenied) {
    return 'Нет прав Firestore для записи рейтинга и статистики (permission-denied). Опубликуйте обновлённые firestore.rules в Firebase Console (Админ-панель → Магазин → «Скопировать firestore.rules»).';
  }
  return 'Ошибка сохранения рейтинга и статистики матча в Firestore. Нажмите «Повторить» или проверьте соединение.';
}

