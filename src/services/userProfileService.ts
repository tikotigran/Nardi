import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { GameMode, PlayerAvatar, PlayerProfile } from '../game/types';
import { PRESET_AVATARS } from './profileService';

interface FirestoreUserDoc {
  uid: string;
  name: string;
  country: string;
  preferredMode: GameMode;
  avatar: PlayerAvatar;
  rating: number;
  stats: PlayerProfile['stats'];
}

function sanitizeAvatar(avatar: PlayerAvatar): PlayerAvatar {
  if (avatar.type === 'custom') {
    if (avatar.dataUrl.length > 0 && avatar.dataUrl.length <= 32768) {
      return { type: 'custom', dataUrl: avatar.dataUrl };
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
  const cleanMode: GameMode = profile.preferredMode === 'long' ? 'long' : 'short';
  const cleanRating = Math.max(
    0,
    Math.min(10000, Math.round(Number.isFinite(profile.rating) ? profile.rating : 1200))
  );

  return {
    uid,
    name: cleanName,
    country: cleanCountry,
    preferredMode: cleanMode,
    avatar: sanitizeAvatar(profile.avatar),
    rating: cleanRating,
    stats: sanitizeStats(profile.stats),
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
    country: data.country || '',
    preferredMode: data.preferredMode === 'long' ? 'long' : 'short',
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
  };
}

export async function saveCloudUserProfile(
  uid: string,
  profile: PlayerProfile
): Promise<PlayerProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload = sanitizeUserPayload(uid, profile);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (!exists) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: payload.name,
        country: payload.country,
        preferredMode: payload.preferredMode,
        avatar: payload.avatar,
        rating: payload.rating,
        stats: payload.stats,
        updatedAt: serverTimestamp(),
      });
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
    name: payload.name,
    country: payload.country,
    preferredMode: payload.preferredMode,
    avatar: payload.avatar,
    rating: payload.rating,
    stats: payload.stats,
  };
}
