import { GameMode, PlayerAvatar, PlayerProfile, PresetAvatarId } from '../game/types';
import { isSupportedLanguage } from '../i18n/i18nLogic';
import {
  DEFAULT_PLAYER_RATING,
  computeNextOnlineMatchStats,
  createEmptyPlayerModeStats,
  sanitizePlayerModeStats,
} from './playerStatsLogic';
import {
  INITIAL_WALLET_BALANCE,
  computeInitial1000Migration,
} from './walletLogic';

const PROFILE_STORAGE_KEY = 'narde_player_profile_v1';

export const PRESET_AVATARS: { id: PresetAvatarId; label: string }[] = [
  { id: 'crown', label: 'Корона' },
  { id: 'knight', label: 'Конь' },
  { id: 'dice', label: 'Зары' },
  { id: 'owl', label: 'Сова' },
  { id: 'lion', label: 'Лев' },
  { id: 'falcon', label: 'Сокол' },
  { id: 'lotus', label: 'Лотос' },
  { id: 'compass', label: 'Компас' },
];

export function createDefaultProfile(): PlayerProfile {
  return {
    id: `player_${Math.random().toString(36).slice(2, 10)}`,
    name: 'Игрок',
    country: '',
    avatar: { type: 'preset', id: 'crown' },
    rating: DEFAULT_PLAYER_RATING,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      marsWins: 0,
      currentStreak: 0,
      bestStreak: 0,
    },
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
    modeStats: createEmptyPlayerModeStats(),
    lastRatedRoomCode: null,
    lastRatedMatchKey: null,
    coinsBalance: INITIAL_WALLET_BALANCE,
    initial1000Granted: true,
    initial1000GrantedAtMs: Date.now(),
    dailyBonusStreak: 0,
    lastDailyBonusClaimAtMs: null,
    lastRescueClaimAtMs: null,
    lastAdRewardClaimAtMs: null,
    adRewardDailyCount: 0,
    adRewardDailyKey: null,
  };
}

export function loadPlayerProfile(): PlayerProfile {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultProfile();
  }
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) {
      const fresh = createDefaultProfile();
      savePlayerProfile(fresh);
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const defaults = createDefaultProfile();
    const stats = {
      matchesPlayed: parsed.stats?.matchesPlayed ?? 0,
      wins: parsed.stats?.wins ?? 0,
      losses: parsed.stats?.losses ?? 0,
      marsWins: parsed.stats?.marsWins ?? 0,
      currentStreak: parsed.stats?.currentStreak ?? 0,
      bestStreak: parsed.stats?.bestStreak ?? 0,
    };
    return {
      id: typeof parsed.id === 'string' && parsed.id ? parsed.id : defaults.id,
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 24)
          : defaults.name,
      country:
        typeof parsed.country === 'string'
          ? parsed.country.trim().slice(0, 24)
          : '',
      preferredLanguage: isSupportedLanguage(parsed.preferredLanguage)
        ? parsed.preferredLanguage
        : undefined,
      avatar: isValidAvatar(parsed.avatar) ? parsed.avatar : defaults.avatar,
      rating:
        typeof parsed.rating === 'number' && Number.isFinite(parsed.rating)
          ? Math.max(0, Math.min(10000, Math.round(parsed.rating)))
          : DEFAULT_PLAYER_RATING,
      stats,
      gamesPlayed:
        typeof parsed.gamesPlayed === 'number' && Number.isFinite(parsed.gamesPlayed)
          ? Math.max(0, Math.floor(parsed.gamesPlayed))
          : stats.matchesPlayed,
      wins:
        typeof parsed.wins === 'number' && Number.isFinite(parsed.wins)
          ? Math.max(0, Math.floor(parsed.wins))
          : stats.wins,
      losses:
        typeof parsed.losses === 'number' && Number.isFinite(parsed.losses)
          ? Math.max(0, Math.floor(parsed.losses))
          : stats.losses,
      currentWinStreak:
        typeof parsed.currentWinStreak === 'number' && Number.isFinite(parsed.currentWinStreak)
          ? Math.max(0, Math.floor(parsed.currentWinStreak))
          : stats.currentStreak,
      bestWinStreak:
        typeof parsed.bestWinStreak === 'number' && Number.isFinite(parsed.bestWinStreak)
          ? Math.max(0, Math.floor(parsed.bestWinStreak))
          : stats.bestStreak,
      modeStats: sanitizePlayerModeStats(parsed.modeStats),
      lastRatedRoomCode:
        typeof parsed.lastRatedRoomCode === 'string' ? parsed.lastRatedRoomCode : null,
      lastRatedMatchKey:
        typeof parsed.lastRatedMatchKey === 'string' ? parsed.lastRatedMatchKey : null,
      coinsBalance: (() => {
        const rawBal =
          typeof parsed.coinsBalance === 'number' && Number.isFinite(parsed.coinsBalance)
            ? Math.max(0, Math.floor(parsed.coinsBalance))
            : INITIAL_WALLET_BALANCE;
        const plan = computeInitial1000Migration({
          currentBalance: rawBal,
          initial1000Granted: parsed.initial1000Granted === true,
        });
        return plan.nextBalance;
      })(),
      initial1000Granted: true,
      initial1000GrantedAtMs:
        typeof parsed.initial1000GrantedAtMs === 'number' &&
        Number.isFinite(parsed.initial1000GrantedAtMs) &&
        parsed.initial1000GrantedAtMs > 0
          ? parsed.initial1000GrantedAtMs
          : Date.now(),
      dailyBonusStreak:
        typeof parsed.dailyBonusStreak === 'number' && Number.isFinite(parsed.dailyBonusStreak)
          ? Math.max(0, Math.min(7, Math.floor(parsed.dailyBonusStreak)))
          : 0,
      lastDailyBonusClaimAtMs:
        typeof parsed.lastDailyBonusClaimAtMs === 'number' &&
        Number.isFinite(parsed.lastDailyBonusClaimAtMs) &&
        parsed.lastDailyBonusClaimAtMs > 0
          ? parsed.lastDailyBonusClaimAtMs
          : null,
      lastRescueClaimAtMs:
        typeof parsed.lastRescueClaimAtMs === 'number' &&
        Number.isFinite(parsed.lastRescueClaimAtMs) &&
        parsed.lastRescueClaimAtMs > 0
          ? parsed.lastRescueClaimAtMs
          : null,
      lastAdRewardClaimAtMs:
        typeof parsed.lastAdRewardClaimAtMs === 'number' &&
        Number.isFinite(parsed.lastAdRewardClaimAtMs) &&
        parsed.lastAdRewardClaimAtMs > 0
          ? parsed.lastAdRewardClaimAtMs
          : null,
      adRewardDailyCount:
        typeof parsed.adRewardDailyCount === 'number' &&
        Number.isFinite(parsed.adRewardDailyCount)
          ? Math.max(0, Math.floor(parsed.adRewardDailyCount))
          : 0,
      adRewardDailyKey:
        typeof parsed.adRewardDailyKey === 'string' && parsed.adRewardDailyKey.trim()
          ? parsed.adRewardDailyKey.trim().slice(0, 16)
          : null,
    };
  } catch {
    return createDefaultProfile();
  }
}

function isValidAvatar(avatar: unknown): avatar is PlayerAvatar {
  if (!avatar || typeof avatar !== 'object') return false;
  const a = avatar as Record<string, unknown>;
  if (a.type === 'preset' && typeof a.id === 'string') {
    return PRESET_AVATARS.some((p) => p.id === a.id);
  }
  if (a.type === 'custom' && typeof a.dataUrl === 'string') {
    return (
      a.dataUrl.startsWith('data:image/') ||
      (a.dataUrl.startsWith('https://') && a.dataUrl.length <= 2048)
    );
  }
  return false;
}

export function clearPlayerProfile(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(PROFILE_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors gracefully
  }
}

export function shouldDiscardCachedProfileForAuthUid(
  cachedProfile: Pick<PlayerProfile, 'id'> | null | undefined,
  authUid: string | null | undefined,
  isTelegramProfile = false
): boolean {
  if (isTelegramProfile) return false;
  if (!authUid) return false;
  if (!cachedProfile?.id) return true;
  return cachedProfile.id !== authUid;
}

export function resolveAuthUserCreateIdentity(params: {
  targetUid: string;
  isTelegramProfile: boolean;
  fallbackEmail?: string | null;
  authCurrentUser?: { uid: string; email?: string | null } | null;
}): { uid: string; email: string } {
  const { targetUid, isTelegramProfile, fallbackEmail, authCurrentUser } = params;
  if (!isTelegramProfile && authCurrentUser) {
    if (authCurrentUser.uid !== targetUid) {
      throw new Error(
        `Auth UID mismatch on profile create: target=${targetUid}, auth=${authCurrentUser.uid}`
      );
    }
    return {
      uid: authCurrentUser.uid,
      email: (authCurrentUser.email ?? '').trim().slice(0, 128),
    };
  }
  return {
    uid: targetUid,
    email: (fallbackEmail ?? '').trim().slice(0, 128),
  };
}

export function savePlayerProfile(profile: PlayerProfile): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function recordMatchOutcome(
  profile: PlayerProfile,
  outcome: {
    won: boolean;
    wonByMars: boolean;
    marsWinsDelta?: number;
    marsLossesDelta?: number;
    roundsPlayedDelta?: number;
    mode?: GameMode;
    isOnline?: boolean;
  }
): PlayerProfile {
  if (outcome.isOnline === false) {
    return profile;
  }

  const marsWinsDelta =
    typeof outcome.marsWinsDelta === 'number'
      ? outcome.marsWinsDelta
      : outcome.won && outcome.wonByMars
      ? 1
      : 0;
  const marsLossesDelta =
    typeof outcome.marsLossesDelta === 'number' ? outcome.marsLossesDelta : 0;
  const roundsPlayedDelta =
    typeof outcome.roundsPlayedDelta === 'number'
      ? outcome.roundsPlayedDelta
      : 1;

  const computed = computeNextOnlineMatchStats({
    rating: profile.rating,
    gamesPlayed: profile.gamesPlayed ?? profile.stats.matchesPlayed,
    wins: profile.wins ?? profile.stats.wins,
    losses: profile.losses ?? profile.stats.losses,
    currentWinStreak: profile.currentWinStreak ?? profile.stats.currentStreak,
    bestWinStreak: profile.bestWinStreak ?? profile.stats.bestStreak,
    stats: profile.stats,
    modeStats: sanitizePlayerModeStats(profile.modeStats),
    mode: outcome.mode ?? 'short',
    won: outcome.won,
    marsWinsDelta,
    marsLossesDelta,
    roundsPlayedDelta,
  });

  const updated: PlayerProfile = {
    ...profile,
    rating: computed.rating,
    gamesPlayed: computed.gamesPlayed,
    wins: computed.wins,
    losses: computed.losses,
    currentWinStreak: computed.currentWinStreak,
    bestWinStreak: computed.bestWinStreak,
    stats: computed.stats,
    modeStats: computed.modeStats,
  };

  savePlayerProfile(updated);
  return updated;
}

/**
 * Compresses and center-crops an uploaded image file to a 128x128 JPEG data URL
 * so it fits comfortably in localStorage and future online player payloads.
 */
export function compressAvatarImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Неподдерживаемый формат изображения'));
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas недоступен'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export interface BuildUserProfileCreateDocParams<TTimestamp> {
  uid: string;
  name: string;
  country: string;
  preferredLanguage?: string;
  avatar: PlayerAvatar;
  email: string;
  provider?: string | null;
  isTelegramProfile: boolean;
  telegramId?: number | string | null;
  authUid?: string | null;
  username?: string;
  firstName?: string;
  lastName?: string;
  languageCode?: string;
  touchSeen?: boolean;
  serverTimestamp: () => TTimestamp;
}

/**
 * Builds the exact initial Firestore document payload for `users/{uid}` `create`.
 * Never emits `deleteField()` or `undefined` values, and keeps Telegram-only
 * fields (`authUid`, `telegramId`, etc.) strictly isolated to `tg_*` documents.
 */
export function buildUserProfileCreateDoc<TTimestamp>(
  params: BuildUserProfileCreateDocParams<TTimestamp>
): Record<string, unknown> {
  const { isTelegramProfile } = params;
  const resolvedLanguage = isSupportedLanguage(params.preferredLanguage)
    ? params.preferredLanguage
    : undefined;
  const cleanEmail = params.email.trim().slice(0, 128);
  const resolvedProvider = isTelegramProfile ? 'telegram' : undefined;

  const doc: Record<string, unknown> = {
    uid: params.uid,
    name: params.name,
    country: params.country,
    ...(resolvedLanguage ? { preferredLanguage: resolvedLanguage } : {}),
    avatar: params.avatar,
    rating: DEFAULT_PLAYER_RATING,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      marsWins: 0,
      currentStreak: 0,
      bestStreak: 0,
    },
    email: cleanEmail || (isTelegramProfile ? '' : null),
    createdAt: params.serverTimestamp(),
    updatedAt: params.serverTimestamp(),
  };

  if (isTelegramProfile) {
    doc.provider = resolvedProvider;
    if (params.touchSeen) doc.lastSeenAt = params.serverTimestamp();
    if (params.telegramId !== undefined) doc.telegramId = params.telegramId;
    if (params.authUid !== undefined) doc.authUid = params.authUid;
    if (params.username !== undefined) doc.username = params.username;
    if (params.firstName !== undefined) doc.firstName = params.firstName;
    if (params.lastName !== undefined) doc.lastName = params.lastName;
    if (params.languageCode !== undefined) doc.languageCode = params.languageCode;
  }

  return doc;
}

