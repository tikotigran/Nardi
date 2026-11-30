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
import { PlayerAvatar, PlayerProfile } from '../game/types';
import { PRESET_AVATARS, createDefaultProfile } from './profileService';

interface FirestoreUserDoc {
  uid: string;
  name: string;
  email?: string | null;
  country: string;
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
  options?: { email?: string | null; touchLogin?: boolean }
): Promise<PlayerProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload = sanitizeUserPayload(uid, profile);
  const cleanEmail = (options?.email ?? profile.email ?? '').trim().slice(0, 128) || null;

  let exists = false;
  let existingData: FirestoreUserDoc | null = null;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
    existingData = exists ? (snap.data() as FirestoreUserDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (!exists) {
      await setDoc(ref, {
        ...payload,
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
        rating: payload.rating,
        stats: payload.stats,
        updatedAt: serverTimestamp(),
      };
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

  return {
    ...profile,
    id: uid,
    email: cleanEmail ?? (typeof existingData?.email === 'string' ? existingData.email : undefined),
    name: payload.name,
    country: payload.country,
    avatar: payload.avatar,
    rating: payload.rating,
    stats: payload.stats,
    isBanned: existingData?.isBanned === true,
    bannedReason:
      typeof existingData?.bannedReason === 'string'
        ? existingData.bannedReason
        : null,
  };
}
