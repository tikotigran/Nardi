import { User } from 'firebase/auth';
import {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { AppLanguage, PlayerAvatar, PlayerProfile } from '../game/types';
import { isSupportedLanguage } from '../i18n/i18nLogic';
import { PRESET_AVATARS, createDefaultProfile } from './profileService';
import {
  TelegramUserContext,
  buildTelegramProfileSeed,
} from './telegramAuth';

interface FirestoreUserDoc {
  uid: string;
  name: string;
  email?: string | null;
  country: string;
  preferredLanguage?: AppLanguage | null;
  avatar: PlayerAvatar;
  rating: number;
  stats: PlayerProfile['stats'];
  isBanned?: boolean;
  bannedReason?: string | null;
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

function sanitizeUserPayload(uid: string, profile: PlayerProfile): FirestoreUserDoc {
  const cleanName = (profile.name || 'Игрок').trim().slice(0, 24) || 'Игрок';
  const cleanCountry = (profile.country || '').trim().slice(0, 24);
  const cleanRating = Math.max(
    0,
    Math.min(10000, Math.round(Number.isFinite(profile.rating) ? profile.rating : 1200))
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
  return {
    id: uid,
    name: data.name || 'Игрок',
    email: typeof data.email === 'string' ? data.email : undefined,
    country: data.country || '',
    preferredLanguage: isSupportedLanguage(data.preferredLanguage)
      ? data.preferredLanguage
      : undefined,
    avatar: sanitizeAvatar(data.avatar),
    rating: typeof data.rating === 'number' ? data.rating : 1200,
    stats: sanitizeStats(
      data.stats ?? {
        matchesPlayed: 0,
        wins: 0,
        losses: 0,
        marsWins: 0,
        currentStreak: 0,
        bestStreak: 0,
      }
    ),
    isBanned: data.isBanned === true,
    bannedReason: typeof data.bannedReason === 'string' ? data.bannedReason : null,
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
        rating: 1200,
        stats: initialStats,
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
    exists && typeof existingData?.rating === 'number' ? existingData.rating : 1200;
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
    isBanned: existingData?.isBanned === true,
    bannedReason:
      typeof existingData?.bannedReason === 'string'
        ? existingData.bannedReason
        : null,
  };
}
