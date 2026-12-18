import { User } from 'firebase/auth';
import {
  deleteField,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  AppLanguage,
  GameMode,
  PlayerAvatar,
  PlayerModeStats,
  PlayerProfile,
  PlayerStats,
} from '../game/types';
import { isSupportedLanguage } from '../i18n/i18nLogic';
import { PRESET_AVATARS, createDefaultProfile } from './profileService';
import {
  DEFAULT_PLAYER_RATING,
  buildMatchRatingReceiptKey,
  computeNextOnlineMatchStats,
  createEmptyPlayerModeStats,
  sanitizePlayerModeStats,
} from './playerStatsLogic';
import {
  TelegramUserContext,
  buildTelegramProfileSeed,
} from './telegramAuth';
import { REAL_INITIAL_WALLET_BALANCE } from './walletLogic';

interface FirestoreUserDoc {
  uid: string;
  name: string;
  email?: string | null;
  country: string;
  preferredLanguage?: AppLanguage | null;
  avatar: PlayerAvatar;
  rating: number;
  stats: PlayerProfile['stats'];
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
  currentWinStreak?: number;
  bestWinStreak?: number;
  modeStats?: PlayerModeStats;
  lastRatedRoomCode?: string | null;
  lastRatedMatchKey?: string | null;
  isBanned?: boolean;
  bannedReason?: string | null;
  coinsBalance?: number;
  initial1000Granted?: boolean;
  initial1000GrantedAt?: { toMillis?: () => number } | null;
  dailyBonusStreak?: number;
  lastDailyBonusClaimAt?: { toMillis?: () => number } | null;
  lastRescueClaimAt?: { toMillis?: () => number } | null;
  createdAt?: { toMillis?: () => number } | null;
  lastLoginAt?: { toMillis?: () => number } | null;
}

function sanitizeAvatar(avatar: PlayerAvatar): PlayerAvatar {
  if (avatar.type === 'custom') {
    const url = avatar.dataUrl?.trim() ?? '';
    if (
      (url.startsWith('data:image/') && url.length <= 32768) ||
      (url.startsWith('https://') && url.length <= 2048)
    ) {
      return { type: 'custom', dataUrl: url };
    }
    return { type: 'preset', id: 'crown' };
  }
  const validPreset = PRESET_AVATARS.some((p) => p.id === avatar.id);
  return { type: 'preset', id: validPreset ? avatar.id : 'crown' };
}

function sanitizeStats(stats: PlayerProfile['stats']): PlayerProfile['stats'] {
  const clamp = (n: number) =>
    Math.max(0, Math.min(100000, Math.round(Number.isFinite(n) ? n : 0)));
  return {
    matchesPlayed: clamp(stats.matchesPlayed),
    wins: clamp(stats.wins),
    losses: clamp(stats.losses),
    marsWins: clamp(stats.marsWins),
    currentStreak: clamp(stats.currentStreak),
    bestStreak: clamp(stats.bestStreak),
  };
}

function clampNonNegativeInt(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(100000, Math.floor(val)));
}

function sanitizeUserPayload(uid: string, profile: PlayerProfile): FirestoreUserDoc {
  const cleanName = (profile.name || 'Игрок').trim().slice(0, 24) || 'Игрок';
  const cleanCountry = (profile.country || '').trim().slice(0, 24);
  const cleanRating = Math.max(
    0,
    Math.min(
      10000,
      Math.round(Number.isFinite(profile.rating) ? profile.rating : DEFAULT_PLAYER_RATING)
    )
  );

  return {
    uid,
    name: cleanName,
    country: cleanCountry,
    avatar: sanitizeAvatar(profile.avatar),
    rating: cleanRating,
    stats: sanitizeStats(profile.stats),
  };
}

export function buildDefaultProfileFromGoogleUser(
  user: User,
  fallback?: PlayerProfile
): PlayerProfile {
  const base = fallback ?? createDefaultProfile();
  const displayName = user.displayName?.trim() || '';
  const emailName = user.email ? user.email.split('@')[0]?.trim() ?? '' : '';
  const resolvedName =
    displayName.slice(0, 24) ||
    emailName.slice(0, 24) ||
    (base.name && base.name !== 'Игрок' ? base.name : 'Игрок');

  const photoUrl = user.photoURL?.trim() ?? '';
  const resolvedAvatar: PlayerAvatar =
    photoUrl.startsWith('https://') && photoUrl.length <= 2048
      ? { type: 'custom', dataUrl: photoUrl }
      : base.avatar;

  return {
    ...base,
    id: user.uid,
    email: user.email?.trim() || base.email,
    name: resolvedName,
    avatar: resolvedAvatar,
  };
}

export function buildDefaultProfileFromTelegramUser(
  user: User,
  tgUser: TelegramUserContext | null,
  fallback?: PlayerProfile
): PlayerProfile {
  const seeded = buildTelegramProfileSeed(tgUser, fallback);
  return {
    ...buildDefaultProfileFromGoogleUser(user, seeded),
    id: user.uid,
  };
}

export async function fetchCloudUserProfile(
  uid: string
): Promise<PlayerProfile | null> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    return null;
  }

  const data = snap.data() as FirestoreUserDoc;
  const stats = sanitizeStats(
    data.stats ?? {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      marsWins: 0,
      currentStreak: 0,
      bestStreak: 0,
    }
  );
  return {
    id: uid,
    name: data.name || 'Игрок',
    email: typeof data.email === 'string' ? data.email : undefined,
    country: data.country || '',
    preferredLanguage: isSupportedLanguage(data.preferredLanguage)
      ? data.preferredLanguage
      : undefined,
    avatar: sanitizeAvatar(data.avatar),
    rating:
      typeof data.rating === 'number' && Number.isFinite(data.rating)
        ? Math.max(0, Math.min(10000, Math.round(data.rating)))
        : DEFAULT_PLAYER_RATING,
    stats,
    gamesPlayed: clampNonNegativeInt(data.gamesPlayed, stats.matchesPlayed),
    wins: clampNonNegativeInt(data.wins, stats.wins),
    losses: clampNonNegativeInt(data.losses, stats.losses),
    currentWinStreak: clampNonNegativeInt(data.currentWinStreak, stats.currentStreak),
    bestWinStreak: clampNonNegativeInt(data.bestWinStreak, stats.bestStreak),
    modeStats: sanitizePlayerModeStats(data.modeStats),
    lastRatedRoomCode:
      typeof data.lastRatedRoomCode === 'string' ? data.lastRatedRoomCode : null,
    lastRatedMatchKey:
      typeof data.lastRatedMatchKey === 'string' ? data.lastRatedMatchKey : null,
    isBanned: data.isBanned === true,
    bannedReason: typeof data.bannedReason === 'string' ? data.bannedReason : null,
    coinsBalance:
      typeof data.coinsBalance === 'number' && Number.isFinite(data.coinsBalance)
        ? Math.max(0, Math.floor(data.coinsBalance))
        : undefined,
    initial1000Granted: data.initial1000Granted === true,
    initial1000GrantedAtMs: data.initial1000GrantedAt?.toMillis
      ? data.initial1000GrantedAt.toMillis()
      : null,
    dailyBonusStreak:
      typeof data.dailyBonusStreak === 'number' && Number.isFinite(data.dailyBonusStreak)
        ? Math.max(0, Math.min(7, Math.floor(data.dailyBonusStreak)))
        : 0,
    lastDailyBonusClaimAtMs: data.lastDailyBonusClaimAt?.toMillis
      ? data.lastDailyBonusClaimAt.toMillis()
      : null,
    lastRescueClaimAtMs: data.lastRescueClaimAt?.toMillis
      ? data.lastRescueClaimAt.toMillis()
      : null,
    createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : undefined,
    lastLoginAtMs: data.lastLoginAt?.toMillis ? data.lastLoginAt.toMillis() : undefined,
  };
}

export async function saveCloudUserProfile(
  uid: string,
  profile: PlayerProfile,
  options?: { email?: string | null; touchLogin?: boolean; knownExists?: boolean }
): Promise<PlayerProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload = sanitizeUserPayload(uid, profile);
  const cleanEmail = (options?.email ?? profile.email ?? '').trim().slice(0, 128) || null;

  let exists = false;
  let existingData: FirestoreUserDoc | null = null;
  if (options?.knownExists !== false) {
    try {
      const snap = await getDoc(ref);
      exists = snap.exists();
      existingData = exists ? (snap.data() as FirestoreUserDoc) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  const initialStats: PlayerProfile['stats'] = {
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    marsWins: 0,
    currentStreak: 0,
    bestStreak: 0,
  };

  const resolvedLanguage = isSupportedLanguage(profile.preferredLanguage)
    ? profile.preferredLanguage
    : isSupportedLanguage(existingData?.preferredLanguage)
    ? existingData.preferredLanguage
    : undefined;

  try {
    if (!exists) {
      await setDoc(ref, {
        uid,
        name: payload.name,
        country: payload.country,
        ...(resolvedLanguage ? { preferredLanguage: resolvedLanguage } : {}),
        avatar: payload.avatar,
        rating: DEFAULT_PLAYER_RATING,
        stats: initialStats,
        gamesPlayed: 0,
        wins: 0,
        losses: 0,
        currentWinStreak: 0,
        bestWinStreak: 0,
        modeStats: createEmptyPlayerModeStats(),
        lastRatedRoomCode: null,
        lastRatedMatchKey: null,
        coinsBalance: REAL_INITIAL_WALLET_BALANCE,
        initial1000Granted: true,
        initial1000GrantedAt: serverTimestamp(),
        dailyBonusStreak: 0,
        lastDailyBonusClaimAt: null,
        lastRescueClaimAt: null,
        email: cleanEmail,
        isBanned: false,
        bannedReason: null,
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const rawExisting = existingData as Record<string, unknown> | null;
      const updatePayload: Record<string, unknown> = {
        name: payload.name,
        country: payload.country,
        avatar: payload.avatar,
        updatedAt: serverTimestamp(),
      };
      if (resolvedLanguage) {
        updatePayload.preferredLanguage = resolvedLanguage;
      }
      if (!rawExisting?.uid) {
        updatePayload.uid = uid;
      }
      if (!rawExisting?.createdAt) {
        updatePayload.createdAt = serverTimestamp();
      }
      if (rawExisting && 'preferredMode' in rawExisting) {
        updatePayload.preferredMode = deleteField();
      }
      if (rawExisting && 'id' in rawExisting) {
        updatePayload.id = deleteField();
      }
      if (cleanEmail) {
        updatePayload.email = cleanEmail;
      }
      if (options?.touchLogin) {
        updatePayload.lastLoginAt = serverTimestamp();
      }
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(
      error,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }

  const resolvedRating =
    exists && typeof existingData?.rating === 'number'
      ? Math.max(0, Math.min(10000, Math.round(existingData.rating)))
      : DEFAULT_PLAYER_RATING;
  const resolvedStats =
    exists && existingData?.stats
      ? sanitizeStats(existingData.stats)
      : initialStats;

  return {
    ...profile,
    id: uid,
    email: cleanEmail ?? (typeof existingData?.email === 'string' ? existingData.email : undefined),
    name: payload.name,
    country: payload.country,
    preferredLanguage: resolvedLanguage,
    avatar: payload.avatar,
    rating: resolvedRating,
    stats: resolvedStats,
    gamesPlayed: exists
      ? clampNonNegativeInt(existingData?.gamesPlayed, resolvedStats.matchesPlayed)
      : 0,
    wins: exists ? clampNonNegativeInt(existingData?.wins, resolvedStats.wins) : 0,
    losses: exists
      ? clampNonNegativeInt(existingData?.losses, resolvedStats.losses)
      : 0,
    currentWinStreak: exists
      ? clampNonNegativeInt(existingData?.currentWinStreak, resolvedStats.currentStreak)
      : 0,
    bestWinStreak: exists
      ? clampNonNegativeInt(existingData?.bestWinStreak, resolvedStats.bestStreak)
      : 0,
    modeStats: exists
      ? sanitizePlayerModeStats(existingData?.modeStats)
      : createEmptyPlayerModeStats(),
    lastRatedRoomCode:
      exists && typeof existingData?.lastRatedRoomCode === 'string'
        ? existingData.lastRatedRoomCode
        : null,
    lastRatedMatchKey:
      exists && typeof existingData?.lastRatedMatchKey === 'string'
        ? existingData.lastRatedMatchKey
        : null,
    isBanned: existingData?.isBanned === true,
    bannedReason:
      typeof existingData?.bannedReason === 'string'
        ? existingData.bannedReason
        : null,
    coinsBalance:
      exists && typeof existingData?.coinsBalance === 'number'
        ? Math.max(0, Math.floor(existingData.coinsBalance))
        : exists
        ? profile.coinsBalance
        : REAL_INITIAL_WALLET_BALANCE,
    initial1000Granted: exists ? existingData?.initial1000Granted === true : true,
    initial1000GrantedAtMs: existingData?.initial1000GrantedAt?.toMillis
      ? existingData.initial1000GrantedAt.toMillis()
      : null,
    dailyBonusStreak:
      exists && typeof existingData?.dailyBonusStreak === 'number'
        ? Math.max(0, Math.min(7, Math.floor(existingData.dailyBonusStreak)))
        : 0,
    lastDailyBonusClaimAtMs: existingData?.lastDailyBonusClaimAt?.toMillis
      ? existingData.lastDailyBonusClaimAt.toMillis()
      : null,
    lastRescueClaimAtMs: existingData?.lastRescueClaimAt?.toMillis
      ? existingData.lastRescueClaimAt.toMillis()
      : null,
  };
}

export interface OnlineMatchResultUpdate {
  recorded: boolean;
  won: boolean;
  ratingDelta: number;
  rating: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  currentWinStreak: number;
  bestWinStreak: number;
  stats: PlayerStats;
  modeStats: PlayerModeStats;
  matchKey: string;
}

interface RoomRatingSnapshot {
  status?: string;
  hostUid?: string;
  guestUid?: string | null;
  hostSide?: 'white' | 'black';
  mode?: GameMode;
  roundNumber?: number;
  scores?: { white?: number; black?: number };
  payoutWinnerUid?: string | null;
  lastRoundResult?: { rank?: string } | null;
}

/**
 * Atomically updates the signed-in player's rating and match statistics after
 * an online match reaches match_over, guarded by a per-match receipt document
 * under users/{uid}/ratedMatches/{matchKey} to prevent double counting.
 */
export async function recordOnlineMatchOutcomeInFirestore(
  uid: string,
  roomCode: string
): Promise<OnlineMatchResultUpdate | null> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (!uid || !cleanCode) return null;

  const userPath = `users/${uid}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const userRef = doc(db, 'users', uid);

  try {
    return await runTransaction(db, async (tx) => {
      const [roomSnap, userSnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(userRef),
      ]);
      if (!roomSnap.exists() || !userSnap.exists()) {
        return null;
      }

      const roomData = roomSnap.data() as RoomRatingSnapshot;
      if (
        roomData.status !== 'match_over' ||
        !roomData.guestUid ||
        (roomData.hostUid !== uid && roomData.guestUid !== uid)
      ) {
        return null;
      }

      const roundNumber =
        typeof roomData.roundNumber === 'number' && Number.isFinite(roomData.roundNumber)
          ? Math.max(1, Math.floor(roomData.roundNumber))
          : 1;
      const matchKey = buildMatchRatingReceiptKey(cleanCode, roundNumber);
      const receiptRef = doc(db, 'users', uid, 'ratedMatches', matchKey);
      const receiptSnap = await tx.get(receiptRef);

      const userData = userSnap.data() as FirestoreUserDoc;
      const existingStats = sanitizeStats(
        userData.stats ?? {
          matchesPlayed: 0,
          wins: 0,
          losses: 0,
          marsWins: 0,
          currentStreak: 0,
          bestStreak: 0,
        }
      );
      const existingRating =
        typeof userData.rating === 'number' && Number.isFinite(userData.rating)
          ? Math.max(0, Math.min(10000, Math.round(userData.rating)))
          : DEFAULT_PLAYER_RATING;
      const existingGames = clampNonNegativeInt(
        userData.gamesPlayed,
        existingStats.matchesPlayed
      );
      const existingWins = clampNonNegativeInt(userData.wins, existingStats.wins);
      const existingLosses = clampNonNegativeInt(
        userData.losses,
        existingStats.losses
      );
      const existingStreak = clampNonNegativeInt(
        userData.currentWinStreak,
        existingStats.currentStreak
      );
      const existingBestStreak = clampNonNegativeInt(
        userData.bestWinStreak,
        existingStats.bestStreak
      );
      const existingModeStats = sanitizePlayerModeStats(userData.modeStats);

      if (receiptSnap.exists()) {
        return {
          recorded: false,
          won: false,
          ratingDelta: 0,
          rating: existingRating,
          gamesPlayed: existingGames,
          wins: existingWins,
          losses: existingLosses,
          currentWinStreak: existingStreak,
          bestWinStreak: existingBestStreak,
          stats: existingStats,
          modeStats: existingModeStats,
          matchKey,
        };
      }

      const hostSide = roomData.hostSide === 'black' ? 'black' : 'white';
      const userSide =
        roomData.hostUid === uid
          ? hostSide
          : hostSide === 'white'
          ? 'black'
          : 'white';
      const whiteScore =
        typeof roomData.scores?.white === 'number' ? roomData.scores.white : 0;
      const blackScore =
        typeof roomData.scores?.black === 'number' ? roomData.scores.black : 0;
      const won =
        typeof roomData.payoutWinnerUid === 'string' && roomData.payoutWinnerUid
          ? roomData.payoutWinnerUid === uid
          : userSide === 'white'
          ? whiteScore >= blackScore
          : blackScore > whiteScore;

      const mode: GameMode = roomData.mode === 'long' ? 'long' : 'short';
      const wonByMars = won && roomData.lastRoundResult?.rank === 'mars';

      const next = computeNextOnlineMatchStats({
        rating: existingRating,
        gamesPlayed: existingGames,
        wins: existingWins,
        losses: existingLosses,
        currentWinStreak: existingStreak,
        bestWinStreak: existingBestStreak,
        stats: {
          ...existingStats,
          marsWins: existingStats.marsWins + (wonByMars ? 1 : 0),
        },
        modeStats: existingModeStats,
        mode,
        won,
      });

      tx.update(userRef, {
        rating: next.rating,
        gamesPlayed: next.gamesPlayed,
        wins: next.wins,
        losses: next.losses,
        currentWinStreak: next.currentWinStreak,
        bestWinStreak: next.bestWinStreak,
        stats: next.stats,
        modeStats: next.modeStats,
        lastRatedRoomCode: cleanCode,
        lastRatedMatchKey: matchKey,
        updatedAt: serverTimestamp(),
      });

      tx.set(receiptRef, {
        matchKey,
        roomCode: cleanCode,
        mode,
        roundNumber,
        won,
        ratingBefore: existingRating,
        ratingAfter: next.rating,
        ratingDelta: next.ratingDelta,
        createdAt: serverTimestamp(),
      });

      return {
        recorded: true,
        won,
        ratingDelta: next.ratingDelta,
        rating: next.rating,
        gamesPlayed: next.gamesPlayed,
        wins: next.wins,
        losses: next.losses,
        currentWinStreak: next.currentWinStreak,
        bestWinStreak: next.bestWinStreak,
        stats: next.stats,
        modeStats: next.modeStats,
        matchKey,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}
