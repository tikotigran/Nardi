import { User } from 'firebase/auth';
import {
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  waitForAuthReadyWithToken,
} from '../firebase';
import {
  AppLanguage,
  GameMode,
  PlayerAvatar,
  PlayerModeStats,
  PlayerProfile,
  PlayerStats,
} from '../game/types';
import { isSupportedLanguage } from '../i18n/i18nLogic';
import {
  PRESET_AVATARS,
  buildUserProfileCreateDoc,
  createDefaultProfile,
  resolveAuthUserCreateIdentity,
} from './profileService';
import {
  DEFAULT_PLAYER_RATING,
  buildMatchRatingReceiptKey,
  computeNextOnlineMatchStats,
  createEmptyPlayerModeStats,
  normalizeSeriesNumber,
  resolveSeriesMarsCounts,
  sanitizePlayerModeStats,
} from './playerStatsLogic';
import {
  TelegramEnvironmentSource,
  TelegramUserContext,
  buildTelegramProfileSeed,
  detectTelegramEnvironment,
  getTelegramActorId,
  isPlaceholderPlayerName,
  isTelegramActorId,
  isTelegramMiniApp,
  resolvePlayerDisplayName,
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
  activeMatchId?: string | null;
  isBanned?: boolean;
  bannedReason?: string | null;
  coinsBalance?: number;
  initial1000Granted?: boolean;
  initial1000GrantedAt?: { toMillis?: () => number } | null;
  dailyBonusStreak?: number;
  lastDailyBonusClaimAt?: { toMillis?: () => number } | null;
  lastRescueClaimAt?: { toMillis?: () => number } | null;
  lastAdRewardClaimAt?: { toMillis?: () => number } | null;
  adRewardDailyCount?: number;
  adRewardDailyKey?: string | null;
  telegramId?: number | string | null;
  authUid?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  languageCode?: string | null;
  provider?: string | null;
  createdAt?: { toMillis?: () => number } | null;
  lastLoginAt?: { toMillis?: () => number } | null;
  lastSeenAt?: { toMillis?: () => number } | null;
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

function sanitizeStats(stats: Partial<PlayerProfile['stats']> | undefined | null): PlayerProfile['stats'] {
  const clamp = (n: unknown) =>
    Math.max(
      0,
      Math.min(100000, Math.round(typeof n === 'number' && Number.isFinite(n) ? n : 0))
    );
  return {
    matchesPlayed: clamp(stats?.matchesPlayed),
    wins: clamp(stats?.wins),
    losses: clamp(stats?.losses),
    marsWins: clamp(stats?.marsWins),
    marsLosses: clamp(stats?.marsLosses),
    roundsPlayed: clamp(stats?.roundsPlayed),
    currentStreak: clamp(stats?.currentStreak),
    bestStreak: clamp(stats?.bestStreak),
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

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object' && 'code' in error) {
    const code = String((error as { code?: unknown }).code).toLowerCase();
    if (code.includes('permission-denied') || code.includes('permission_denied')) {
      return true;
    }
  }
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  return lower.includes('permission-denied') || lower.includes('permission_denied');
}

export function buildDefaultProfileFromGoogleUser(
  user: User,
  fallback?: PlayerProfile
): PlayerProfile {
  const canUseFallback = Boolean(fallback && fallback.id === user.uid);
  const base = canUseFallback && fallback ? fallback : createDefaultProfile();
  const displayName = user.displayName?.trim() || '';
  const emailName = user.email ? user.email.split('@')[0]?.trim() ?? '' : '';
  const resolvedName =
    displayName.slice(0, 24) ||
    emailName.slice(0, 24) ||
    (canUseFallback && base.name && base.name !== 'Игрок' ? base.name : 'Игрок');

  const photoUrl = user.photoURL?.trim() ?? '';
  const resolvedAvatar: PlayerAvatar =
    photoUrl.startsWith('https://') && photoUrl.length <= 2048
      ? { type: 'custom', dataUrl: photoUrl }
      : canUseFallback
      ? base.avatar
      : { type: 'preset', id: 'crown' };

  return {
    ...base,
    id: user.uid,
    email: user.email?.trim() || '',
    name: resolvedName,
    avatar: resolvedAvatar,
    telegramId: null,
    authUid: null,
    username: null,
    firstName: null,
    lastName: null,
    languageCode: null,
    provider: 'google',
  };
}

export function buildDefaultProfileFromTelegramUser(
  user: User,
  tgUser: TelegramUserContext | null,
  fallback?: PlayerProfile
): PlayerProfile {
  const seeded = buildTelegramProfileSeed(tgUser, fallback);
  const stableId = tgUser ? getTelegramActorId(tgUser.id) : user.uid;
  const fallbackName = resolvePlayerDisplayName({
    profile: {
      ...seeded,
      name: !isPlaceholderPlayerName(seeded.name)
        ? seeded.name
        : user.displayName?.trim() || seeded.name,
    },
    uid: stableId,
    liveTgUser: tgUser,
    maxLength: 24,
  });
  const photoUrl = user.photoURL?.trim() ?? '';
  const resolvedAvatar: PlayerAvatar =
    seeded.avatar.type === 'custom'
      ? seeded.avatar
      : photoUrl.startsWith('https://') && photoUrl.length <= 2048
      ? { type: 'custom', dataUrl: photoUrl }
      : seeded.avatar;
  return {
    ...seeded,
    id: stableId,
    name: fallbackName,
    avatar: resolvedAvatar,
    email: user.email?.trim() || '',
    telegramId: tgUser?.id ?? seeded.telegramId ?? null,
    authUid: user.uid,
    username: tgUser?.username ?? seeded.username ?? '',
    firstName: tgUser?.firstName ?? seeded.firstName ?? '',
    lastName: tgUser?.lastName ?? seeded.lastName ?? '',
    languageCode: tgUser?.rawLanguageCode ?? tgUser?.languageCode ?? seeded.languageCode ?? '',
    provider: 'telegram',
  };
}

function mapFirestoreUserDocToProfile(
  uid: string,
  data: FirestoreUserDoc
): PlayerProfile {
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
    activeMatchId:
      typeof data.activeMatchId === 'string' && data.activeMatchId.trim()
        ? data.activeMatchId.trim().toUpperCase()
        : null,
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
    lastAdRewardClaimAtMs: data.lastAdRewardClaimAt?.toMillis
      ? data.lastAdRewardClaimAt.toMillis()
      : null,
    adRewardDailyCount:
      typeof data.adRewardDailyCount === 'number' && Number.isFinite(data.adRewardDailyCount)
        ? Math.max(0, Math.floor(data.adRewardDailyCount))
        : 0,
    adRewardDailyKey:
      typeof data.adRewardDailyKey === 'string' && data.adRewardDailyKey.trim()
        ? data.adRewardDailyKey.trim().slice(0, 16)
        : null,
    telegramId:
      typeof data.telegramId === 'number' && Number.isFinite(data.telegramId)
        ? data.telegramId
        : typeof data.telegramId === 'string' && data.telegramId.trim()
        ? data.telegramId.trim()
        : null,
    authUid:
      typeof data.authUid === 'string' && data.authUid.trim()
        ? data.authUid.trim()
        : null,
    username:
      typeof data.username === 'string' && data.username.trim()
        ? data.username.trim().slice(0, 64)
        : null,
    firstName:
      typeof data.firstName === 'string'
        ? data.firstName.trim().slice(0, 64)
        : null,
    lastName:
      typeof data.lastName === 'string'
        ? data.lastName.trim().slice(0, 64)
        : null,
    languageCode:
      typeof data.languageCode === 'string'
        ? data.languageCode.trim().slice(0, 16)
        : null,
    provider:
      typeof data.provider === 'string'
        ? data.provider.trim().slice(0, 32)
        : null,
    createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : undefined,
    lastLoginAtMs: data.lastLoginAt?.toMillis ? data.lastLoginAt.toMillis() : undefined,
    lastSeenAtMs: data.lastSeenAt?.toMillis ? data.lastSeenAt.toMillis() : null,
  };
}

function sanitizeOptionalShortText(
  value: string | null | undefined,
  maxLen: number
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || null;
}

function sanitizeTelegramIdValue(
  value: number | string | null | undefined
): number | string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().slice(0, 32);
    if (/^[0-9]+$/.test(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

export async function fetchCloudUserProfile(
  uid: string
): Promise<PlayerProfile | null> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  let snap;
  try {
    await waitForAuthReadyWithToken();
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    return null;
  }

  return mapFirestoreUserDocToProfile(uid, snap.data() as FirestoreUserDoc);
}

/**
 * Subscribes to live Firestore updates on `users/{uid}` so rating and match
 * statistics stay synchronized in real time across lobby, account, and profile views.
 */
export function subscribeToCloudUserProfile(
  uid: string,
  onNext: (profile: PlayerProfile | null) => void,
  onError?: (error: unknown) => void
): () => void {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return () => {};
  const path = `users/${cleanUid}`;
  const ref = doc(db, 'users', cleanUid);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onNext(null);
        return;
      }
      onNext(mapFirestoreUserDocToProfile(cleanUid, snap.data() as FirestoreUserDoc));
    },
    (error) => {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : isPermissionDeniedError(error)
          ? 'permission-denied'
          : 'unknown';
      console.error('[subscribeToCloudUserProfile] listener error:', {
        path,
        uid: cleanUid,
        authUid: auth.currentUser?.uid ?? null,
        code,
        message: error instanceof Error ? error.message : String(error),
      });
      onError?.(error);
    }
  );
}

/**
 * Links an anonymous Firebase Auth session to a stable Telegram profile document
 * at `users/tg_${telegramId}`.
 * - If the document already exists: preserves balance, rating, stats, initial1000Granted,
 *   and daily bonus state, and updates only `authUid`, `lastSeenAt`, `lastLoginAt`,
 *   and Telegram metadata (`telegramId`, `username`, `firstName`).
 * - If the document does not exist: creates it with 1000 coins, 1000 rating,
 *   and `initial1000Granted: true`.
 */
export async function linkTelegramCloudSession(params: {
  profileId: string;
  authUid: string;
  tgUser: TelegramUserContext;
  fallbackProfile?: PlayerProfile;
  email?: string | null;
}): Promise<PlayerProfile> {
  const { profileId, authUid, tgUser } = params;
  const path = `users/${profileId}`;
  const ref = doc(db, 'users', profileId);

  const tgEnv =
    typeof window !== 'undefined'
      ? detectTelegramEnvironment(window as unknown as TelegramEnvironmentSource)
      : { isMiniApp: false, initData: '' };
  const logTgStageError = (
    stage: 'auth' | 'get' | 'update' | 'create',
    operationType: OperationType,
    error: unknown,
    docAuthUid: string | null,
    activeAuthUid: string | null
  ) => {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : 'unknown';
    console.error('[telegramAuth] linkTelegramCloudSession failed:', {
      stage,
      operationType,
      path,
      code,
      authUid: activeAuthUid ?? auth.currentUser?.uid ?? null,
      passedAuthUid: authUid,
      docAuthUid,
      isTelegramMiniApp: isTelegramMiniApp(),
      hasInitData: tgEnv.initData.length > 0,
      initDataLength: tgEnv.initData.length,
      message: error instanceof Error ? error.message : String(error),
    });
  };

  let activeAuthUser;
  try {
    activeAuthUser = await waitForAuthReadyWithToken();
  } catch (error) {
    logTgStageError('auth', OperationType.GET, error, null, null);
    throw error;
  }
  const activeAuthUid = activeAuthUser?.uid?.trim() || '';
  if (!activeAuthUid) {
    const authErr = new Error('[unauthenticated] Firebase Auth currentUser is null before Telegram Firestore access');
    (authErr as Error & { code?: string }).code = 'unauthenticated';
    logTgStageError('auth', OperationType.GET, authErr, null, null);
    throw authErr;
  }

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    logTgStageError('get', OperationType.GET, error, null, activeAuthUid);
    handleFirestoreError(error, OperationType.GET, path);
  }

  const cleanTelegramId = Math.trunc(tgUser.id);
  const cleanFirstName = (tgUser.firstName ?? '').trim().slice(0, 64);
  const cleanLastName = (tgUser.lastName ?? '').trim().slice(0, 64);
  const cleanUsername = (tgUser.username ?? '').trim().slice(0, 64);
  const cleanLanguageCode = (
    tgUser.rawLanguageCode ??
    tgUser.languageCode ??
    ''
  )
    .trim()
    .slice(0, 16);
  const cleanAuthUid = activeAuthUid.slice(0, 128);

  if (snap.exists()) {
    const rawExisting = snap.data() as Record<string, unknown>;
    const existingDocAuthUid =
      typeof rawExisting.authUid === 'string' && rawExisting.authUid.trim()
        ? rawExisting.authUid.trim()
        : null;
    const existingEmail =
      typeof rawExisting.email === 'string' ? rawExisting.email.trim() : '';
    const updatePayload: Record<string, unknown> = {
      telegramId: cleanTelegramId,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      username: cleanUsername,
      languageCode: cleanLanguageCode,
      authUid: cleanAuthUid,
      provider: 'telegram',
      lastSeenAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    // Preserve user-entered email; initialize to "" only when empty/missing
    if (!existingEmail) {
      updatePayload.email = '';
    }
    const existingRawName =
      typeof rawExisting.name === 'string' ? rawExisting.name.trim() : '';
    const upgradedName = isPlaceholderPlayerName(existingRawName)
      ? resolvePlayerDisplayName({
          profile: {
            firstName: cleanFirstName,
            lastName: cleanLastName,
            username: cleanUsername,
            telegramId: cleanTelegramId,
            provider: 'telegram',
          },
          uid: profileId,
          liveTgUser: tgUser,
          maxLength: 24,
        })
      : '';
    if (upgradedName && !isPlaceholderPlayerName(upgradedName)) {
      updatePayload.name = upgradedName;
    }
    if (!rawExisting.uid) {
      updatePayload.uid = profileId;
    }
    if (!rawExisting.createdAt) {
      updatePayload.createdAt = serverTimestamp();
    }
    if ('preferredMode' in rawExisting) {
      updatePayload.preferredMode = deleteField();
    }
    if ('id' in rawExisting) {
      updatePayload.id = deleteField();
    }
    if ('phone' in rawExisting) {
      updatePayload.phone = deleteField();
    }

    try {
      await setDoc(ref, updatePayload, { merge: true });
    } catch (error) {
      logTgStageError('update', OperationType.UPDATE, error, existingDocAuthUid, activeAuthUid);
      handleFirestoreError(error, OperationType.UPDATE, path, updatePayload);
    }

    const mapped = mapFirestoreUserDocToProfile(
      profileId,
      rawExisting as unknown as FirestoreUserDoc
    );
    const resolvedFinalName =
      upgradedName && !isPlaceholderPlayerName(upgradedName)
        ? upgradedName
        : mapped.name;
    const nowMs = Date.now();
    return {
      ...mapped,
      id: profileId,
      name: resolvedFinalName,
      email: existingEmail ? mapped.email : '',
      telegramId: cleanTelegramId,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      username: cleanUsername,
      languageCode: cleanLanguageCode,
      authUid: cleanAuthUid,
      provider: 'telegram',
      lastLoginAtMs: nowMs,
      lastSeenAtMs: nowMs,
    };
  }

  const seeded = buildTelegramProfileSeed(tgUser, params.fallbackProfile);
  return saveCloudUserProfile(
    profileId,
    {
      ...seeded,
      id: profileId,
      email: '',
      telegramId: cleanTelegramId,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      username: cleanUsername,
      languageCode: cleanLanguageCode,
      authUid: cleanAuthUid,
      provider: 'telegram',
    },
    {
      email: '',
      touchLogin: true,
      touchSeen: true,
      knownExists: false,
      authUid: cleanAuthUid,
      telegramId: cleanTelegramId,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      username: cleanUsername,
      languageCode: cleanLanguageCode,
      provider: 'telegram',
    }
  );
}

export async function saveCloudUserProfile(
  uid: string,
  profile: PlayerProfile,
  options?: {
    email?: string | null;
    touchLogin?: boolean;
    touchSeen?: boolean;
    knownExists?: boolean;
    authUid?: string | null;
    telegramId?: number | string | null;
    username?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    languageCode?: string | null;
    provider?: string | null;
  }
): Promise<PlayerProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const isTgProfile = isTelegramActorId(uid);
  const payload = sanitizeUserPayload(uid, profile);
  const hasExplicitEmail = options?.email !== undefined;
  const rawEmail = (hasExplicitEmail ? options?.email : profile.email) ?? '';
  const cleanEmail = rawEmail.trim().slice(0, 128);
  const cleanAuthUid = sanitizeOptionalShortText(
    options?.authUid !== undefined ? options.authUid : profile.authUid,
    128
  );
  const cleanTelegramId = sanitizeTelegramIdValue(
    options?.telegramId !== undefined ? options.telegramId : profile.telegramId
  );
  const cleanUsername =
    options?.username !== undefined
      ? (options.username ?? '').trim().slice(0, 64)
      : profile.username !== undefined && profile.username !== null
      ? profile.username.trim().slice(0, 64)
      : undefined;
  const cleanFirstName =
    options?.firstName !== undefined
      ? (options.firstName ?? '').trim().slice(0, 64)
      : profile.firstName !== undefined && profile.firstName !== null
      ? profile.firstName.trim().slice(0, 64)
      : undefined;
  const cleanLastName =
    options?.lastName !== undefined
      ? (options.lastName ?? '').trim().slice(0, 64)
      : profile.lastName !== undefined && profile.lastName !== null
      ? profile.lastName.trim().slice(0, 64)
      : undefined;
  const cleanLanguageCode =
    options?.languageCode !== undefined
      ? (options.languageCode ?? '').trim().slice(0, 16)
      : profile.languageCode !== undefined && profile.languageCode !== null
      ? profile.languageCode.trim().slice(0, 16)
      : undefined;
  const cleanProvider = sanitizeOptionalShortText(
    options?.provider !== undefined ? options.provider : profile.provider,
    32
  );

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

  let failedPayload: Record<string, unknown> | undefined;
  try {
    const activeAuthUser = await waitForAuthReadyWithToken();
    const activeAuthUid = activeAuthUser?.uid?.trim() || null;
    if (!activeAuthUid) {
      const authErr = new Error('[unauthenticated] Firebase Auth currentUser is null before saving profile');
      (authErr as Error & { code?: string }).code = 'unauthenticated';
      throw authErr;
    }
    const effectiveTgAuthUid = isTgProfile ? activeAuthUid.slice(0, 128) : cleanAuthUid;
    if (!exists) {
      const authIdentity = resolveAuthUserCreateIdentity({
        targetUid: uid,
        isTelegramProfile: isTgProfile,
        fallbackEmail: cleanEmail,
        authCurrentUser: activeAuthUser,
      });
      const createPayload = buildUserProfileCreateDoc({
        uid: authIdentity.uid,
        name: payload.name,
        country: payload.country,
        preferredLanguage: resolvedLanguage,
        avatar: payload.avatar,
        email: authIdentity.email,
        provider: isTgProfile ? 'telegram' : undefined,
        isTelegramProfile: isTgProfile,
        telegramId: cleanTelegramId,
        authUid: effectiveTgAuthUid,
        username: cleanUsername,
        firstName: cleanFirstName,
        lastName: cleanLastName,
        languageCode: cleanLanguageCode,
        touchSeen: options?.touchSeen,
        serverTimestamp,
      });
      failedPayload = createPayload;
      await setDoc(ref, createPayload);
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
      if (rawExisting && 'phone' in rawExisting) {
        updatePayload.phone = deleteField();
      }
      if (cleanEmail) {
        updatePayload.email = cleanEmail;
      }
      if (isTgProfile && cleanTelegramId !== undefined && cleanTelegramId !== null) {
        updatePayload.telegramId = cleanTelegramId;
      }
      if (isTgProfile && effectiveTgAuthUid !== undefined && effectiveTgAuthUid !== null) {
        updatePayload.authUid = effectiveTgAuthUid;
      }
      if (isTgProfile && cleanUsername !== undefined) {
        updatePayload.username = cleanUsername;
      }
      if (isTgProfile && cleanFirstName !== undefined) {
        updatePayload.firstName = cleanFirstName;
      }
      if (isTgProfile && cleanLastName !== undefined) {
        updatePayload.lastName = cleanLastName;
      }
      if (isTgProfile && cleanLanguageCode !== undefined) {
        updatePayload.languageCode = cleanLanguageCode;
      }
      if (isTgProfile) {
        updatePayload.provider = 'telegram';
      } else if (
        rawExisting &&
        'provider' in rawExisting &&
        cleanProvider !== undefined &&
        cleanProvider !== null &&
        cleanProvider !== 'telegram'
      ) {
        updatePayload.provider = cleanProvider;
      }
      if (options?.touchLogin) {
        updatePayload.lastLoginAt = serverTimestamp();
      }
      if (options?.touchSeen && (isTgProfile || (rawExisting && 'lastSeenAt' in rawExisting))) {
        updatePayload.lastSeenAt = serverTimestamp();
      }
      failedPayload = updatePayload;
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    if (isTgProfile) {
      const tgEnv =
        typeof window !== 'undefined'
          ? detectTelegramEnvironment(window as unknown as TelegramEnvironmentSource)
          : { isMiniApp: false, initData: '' };
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : 'unknown';
      console.error('[telegramAuth] saveCloudUserProfile failed:', {
        stage: exists ? 'update' : 'create',
        operationType: exists ? OperationType.UPDATE : OperationType.CREATE,
        path,
        code,
        authUid: auth.currentUser?.uid ?? null,
        docAuthUid:
          typeof existingData?.authUid === 'string' ? existingData.authUid : null,
        isTelegramMiniApp: isTelegramMiniApp(),
        hasInitData: tgEnv.initData.length > 0,
        initDataLength: tgEnv.initData.length,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    handleFirestoreError(
      error,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      path,
      failedPayload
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
    email:
      (!isTgProfile && auth.currentUser && auth.currentUser.uid === uid
        ? (auth.currentUser.email ?? '').trim()
        : cleanEmail) ||
      (typeof existingData?.email === 'string'
        ? existingData.email
        : isTgProfile
        ? ''
        : undefined),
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
    activeMatchId:
      exists &&
      typeof existingData?.activeMatchId === 'string' &&
      existingData.activeMatchId.trim()
        ? existingData.activeMatchId.trim().toUpperCase()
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
    lastAdRewardClaimAtMs: existingData?.lastAdRewardClaimAt?.toMillis
      ? existingData.lastAdRewardClaimAt.toMillis()
      : null,
    adRewardDailyCount:
      exists && typeof existingData?.adRewardDailyCount === 'number'
        ? Math.max(0, Math.floor(existingData.adRewardDailyCount))
        : 0,
    adRewardDailyKey:
      exists && typeof existingData?.adRewardDailyKey === 'string'
        ? existingData.adRewardDailyKey
        : null,
    telegramId: isTgProfile
      ? cleanTelegramId !== undefined
        ? cleanTelegramId
        : existingData?.telegramId ?? null
      : null,
    authUid: isTgProfile
      ? cleanAuthUid !== undefined
        ? cleanAuthUid
        : typeof existingData?.authUid === 'string'
        ? existingData.authUid
        : null
      : null,
    username: isTgProfile
      ? cleanUsername !== undefined
        ? cleanUsername
        : typeof existingData?.username === 'string'
        ? existingData.username
        : null
      : null,
    firstName: isTgProfile
      ? cleanFirstName !== undefined
        ? cleanFirstName
        : typeof existingData?.firstName === 'string'
        ? existingData.firstName
        : null
      : null,
    lastName: isTgProfile
      ? cleanLastName !== undefined
        ? cleanLastName
        : typeof existingData?.lastName === 'string'
        ? existingData.lastName
        : null
      : null,
    languageCode: isTgProfile
      ? cleanLanguageCode !== undefined
        ? cleanLanguageCode
        : typeof existingData?.languageCode === 'string'
        ? existingData.languageCode
        : null
      : null,
    provider: isTgProfile
      ? 'telegram'
      : cleanProvider && cleanProvider !== 'telegram'
      ? cleanProvider
      : typeof existingData?.provider === 'string' && existingData.provider !== 'telegram'
      ? existingData.provider
      : 'google',
    lastSeenAtMs: options?.touchSeen
      ? Date.now()
      : existingData?.lastSeenAt?.toMillis
      ? existingData.lastSeenAt.toMillis()
      : null,
  };
}

export interface OnlineMatchResultUpdate {
  recorded: boolean;
  won: boolean;
  ratingDelta: number;
  marsWinsDelta: number;
  marsLossesDelta: number;
  roundsPlayedDelta: number;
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
  seriesNumber?: number;
  marsCount?: { white?: number; black?: number } | null;
  scores?: { white?: number; black?: number };
  payoutWinnerUid?: string | null;
  lastRoundResult?: { winner?: string; rank?: string } | null;
}

/**
 * Atomically updates the signed-in player's rating and match statistics after
 * an online match reaches match_over, guarded by a per-match receipt document
 * under users/{uid}/ratedMatches/{matchKey} to prevent double counting.
 */
export async function recordOnlineMatchOutcomeInFirestore(
  uid: string,
  roomCode: string,
  options?: { clearActiveMatchId?: boolean }
): Promise<OnlineMatchResultUpdate | null> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (!uid || !cleanCode) return null;
  const shouldClearActiveMatchId = options?.clearActiveMatchId !== false;

  const userPath = `users/${uid}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const userRef = doc(db, 'users', uid);

  let diagContext: Record<string, unknown> = {
    stage: 'tx_start',
    path: userPath,
    roomCode: cleanCode,
    authUid: auth.currentUser?.uid ?? null,
    targetUid: uid,
    clearActiveMatchId: shouldClearActiveMatchId,
  };

  try {
    await waitForAuthReadyWithToken();
    diagContext = { ...diagContext, authUid: auth.currentUser?.uid ?? null };
    return await runTransaction(db, async (tx) => {
      diagContext = { ...diagContext, stage: 'read_room_and_user' };
      const [roomSnap, userSnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(userRef),
      ]);
      if (!roomSnap.exists() || !userSnap.exists()) {
        console.warn('[recordOnlineMatchOutcomeInFirestore] skipped (missing doc):', {
          ...diagContext,
          roomExists: roomSnap.exists(),
          userExists: userSnap.exists(),
        });
        return null;
      }

      const roomData = roomSnap.data() as RoomRatingSnapshot;
      const isParticipant =
        roomData.hostUid === uid || roomData.guestUid === uid;
      if (
        roomData.status !== 'match_over' ||
        !roomData.guestUid ||
        !isParticipant
      ) {
        console.warn('[recordOnlineMatchOutcomeInFirestore] skipped (room state):', {
          ...diagContext,
          roomStatus: roomData.status ?? null,
          hasGuestUid: Boolean(roomData.guestUid),
          isParticipant,
          hostUid: roomData.hostUid ?? null,
          guestUid: roomData.guestUid ?? null,
        });
        return null;
      }

      const roundNumber =
        typeof roomData.roundNumber === 'number' && Number.isFinite(roomData.roundNumber)
          ? Math.max(1, Math.floor(roomData.roundNumber))
          : 1;
      const seriesNumber = normalizeSeriesNumber(roomData.seriesNumber);
      const matchKey = buildMatchRatingReceiptKey(cleanCode, roundNumber, seriesNumber);
      const receiptRef = doc(db, 'users', uid, 'ratedMatches', matchKey);
      diagContext = {
        ...diagContext,
        stage: 'read_receipt',
        matchKey,
        seriesNumber,
        roundNumber,
      };
      const receiptSnap = await tx.get(receiptRef);

      const userData = userSnap.data() as FirestoreUserDoc;
      const existingStats = sanitizeStats(
        userData.stats ?? {
          matchesPlayed: 0,
          wins: 0,
          losses: 0,
          marsWins: 0,
          marsLosses: 0,
          roundsPlayed: 0,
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
          marsWinsDelta: 0,
          marsLossesDelta: 0,
          roundsPlayedDelta: 0,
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
      const oppSide = userSide === 'white' ? 'black' : 'white';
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
      const marsCounts = resolveSeriesMarsCounts(roomData);
      const marsWinsDelta = marsCounts[userSide];
      const marsLossesDelta = marsCounts[oppSide];
      const roundsPlayedDelta = roundNumber;

      const next = computeNextOnlineMatchStats({
        rating: existingRating,
        gamesPlayed: existingGames,
        wins: existingWins,
        losses: existingLosses,
        currentWinStreak: existingStreak,
        bestWinStreak: existingBestStreak,
        stats: existingStats,
        modeStats: existingModeStats,
        mode,
        won,
        marsWinsDelta,
        marsLossesDelta,
        roundsPlayedDelta,
      });

      const updatePayload: Record<string, unknown> = {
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
      };
      if (shouldClearActiveMatchId) {
        updatePayload.activeMatchId = null;
      }

      diagContext = {
        ...diagContext,
        stage: 'write_user_and_receipt',
        won,
        mode,
        userSide,
        payoutWinnerUid: roomData.payoutWinnerUid ?? null,
        scores: roomData.scores ?? null,
        marsCount: roomData.marsCount ?? null,
        lastRoundResult: roomData.lastRoundResult ?? null,
        marsWinsDelta,
        marsLossesDelta,
        roundsPlayedDelta,
        ratingBefore: existingRating,
        ratingAfter: next.rating,
        existingStatsKeys: userData.stats ? Object.keys(userData.stats) : [],
        existingModeStatsKeys: userData.modeStats ? Object.keys(userData.modeStats) : [],
        affectedKeys: Object.keys(updatePayload),
      };

      tx.update(userRef, updatePayload);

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
        marsWinsDelta,
        marsLossesDelta,
        roundsPlayedDelta,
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
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : isPermissionDeniedError(error)
        ? 'permission-denied'
        : 'unknown';
    console.error('[recordOnlineMatchOutcomeInFirestore] failed diagnostics:', {
      ...diagContext,
      code,
      message: error instanceof Error ? error.message : String(error),
    });
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

/**
 * Sets or clears `activeMatchId` on the user's own Firestore profile document.
 * Non-fatal when older live rules don't include `activeMatchId` yet — reconnect
 * still works through the `rooms` fallback query.
 */
export async function setCloudUserActiveMatchId(
  uid: string,
  roomCode: string | null
): Promise<boolean> {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return false;
  const cleanCode = roomCode ? roomCode.trim().toUpperCase() : null;
  if (cleanCode && !/^[A-Z0-9-]{4,16}$/.test(cleanCode)) {
    return false;
  }
  const userPath = `users/${cleanUid}`;
  try {
    await updateDoc(doc(db, 'users', cleanUid), {
      activeMatchId: cleanCode,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    console.warn('[reconnect] Failed to update activeMatchId:', {
      path: userPath,
      activeMatchId: cleanCode,
      code:
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : isPermissionDeniedError(error)
          ? 'permission-denied'
          : 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
