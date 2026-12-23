import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  logFirestoreError,
} from '../firebase';
import {
  DEFAULT_BOARD_THEME,
  extractBoardThemeProfiles,
  sanitizeBoardThemeConfig,
  serializeBoardThemeProfilesForFirestore,
} from '../game/boardTheme';
import {
  BoardThemeConfig,
  BoardThemeDevice,
  BoardThemeProfiles,
} from '../game/types';
import { createAdminAuditLogPayload } from './adminLogic';

const LOCAL_BOARD_THEME_KEY = 'narde_board_theme_v1';
export const LOCAL_BOARD_THEME_PROFILES_KEY = 'narde_board_theme_profiles_v2';

type RawBoardThemeDoc = Partial<BoardThemeConfig> & {
  desktop?: Partial<BoardThemeConfig> | null;
  mobile?: Partial<BoardThemeConfig> | null;
};

const DEFAULT_PROFILES: BoardThemeProfiles = {
  desktop: DEFAULT_BOARD_THEME,
  mobile: DEFAULT_BOARD_THEME,
};

function describePayloadTypes(obj: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null) out[k] = 'null';
    else if (Array.isArray(v)) out[k] = `array(${v.length})`;
    else if (typeof v === 'object') out[k] = `map(${Object.keys(v as object).length})`;
    else if (typeof v === 'number') out[k] = Number.isInteger(v) ? `int(${v})` : `float(${v})`;
    else if (typeof v === 'string') out[k] = v.length > 64 ? `string(len=${v.length})` : `string(${JSON.stringify(v)})`;
    else out[k] = `${typeof v}(${String(v)})`;
  }
  return out;
}

export function readLocalBoardThemeProfiles(): BoardThemeProfiles {
  if (typeof window === 'undefined') return DEFAULT_PROFILES;
  try {
    const rawProfiles = window.localStorage.getItem(LOCAL_BOARD_THEME_PROFILES_KEY);
    if (rawProfiles) {
      return extractBoardThemeProfiles(JSON.parse(rawProfiles) as RawBoardThemeDoc);
    }
    const legacy = window.localStorage.getItem(LOCAL_BOARD_THEME_KEY);
    if (!legacy) return DEFAULT_PROFILES;
    return extractBoardThemeProfiles(JSON.parse(legacy) as RawBoardThemeDoc);
  } catch {
    return DEFAULT_PROFILES;
  }
}

export function writeLocalBoardThemeProfiles(profiles: BoardThemeProfiles): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized: BoardThemeProfiles = {
      desktop: sanitizeBoardThemeConfig(profiles.desktop),
      mobile: sanitizeBoardThemeConfig(profiles.mobile),
    };
    window.localStorage.setItem(
      LOCAL_BOARD_THEME_PROFILES_KEY,
      JSON.stringify(normalized)
    );
    window.localStorage.setItem(
      LOCAL_BOARD_THEME_KEY,
      JSON.stringify(normalized.desktop)
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function readLocalBoardTheme(
  device: BoardThemeDevice = 'desktop'
): BoardThemeConfig {
  const profiles = readLocalBoardThemeProfiles();
  return device === 'mobile' ? profiles.mobile : profiles.desktop;
}

export function writeLocalBoardTheme(theme: BoardThemeConfig): void {
  const current = readLocalBoardThemeProfiles();
  writeLocalBoardThemeProfiles({
    ...current,
    desktop: sanitizeBoardThemeConfig(theme),
  });
}

export async function fetchBoardThemeProfiles(
  isFirebase = true
): Promise<BoardThemeProfiles> {
  if (!isFirebase) {
    return readLocalBoardThemeProfiles();
  }

  const ref = doc(db, 'config', 'boardTheme');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return DEFAULT_PROFILES;
    }
    const next = extractBoardThemeProfiles(snap.data() as RawBoardThemeDoc);
    writeLocalBoardThemeProfiles(next);
    return next;
  } catch (error) {
    logFirestoreError(error, OperationType.GET, 'config/boardTheme');
    return readLocalBoardThemeProfiles();
  }
}

export async function fetchBoardThemeConfig(
  isFirebase = true
): Promise<BoardThemeConfig> {
  const profiles = await fetchBoardThemeProfiles(isFirebase);
  return profiles.desktop;
}

export function subscribeToBoardThemeProfiles(
  isFirebase: boolean,
  onUpdate: (profiles: BoardThemeProfiles) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirebase) {
    onUpdate(readLocalBoardThemeProfiles());
    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === LOCAL_BOARD_THEME_PROFILES_KEY ||
        e.key === LOCAL_BOARD_THEME_KEY
      ) {
        onUpdate(readLocalBoardThemeProfiles());
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', handleStorage);
      return () => window.removeEventListener('storage', handleStorage);
    }
    return () => {};
  }

  let active = true;
  const ref = doc(db, 'config', 'boardTheme');

  const unsub = onSnapshot(
    ref,
    (snap) => {
      if (!active) return;
      if (!snap.exists()) {
        onUpdate(DEFAULT_PROFILES);
        return;
      }
      const next = extractBoardThemeProfiles(snap.data() as RawBoardThemeDoc);
      writeLocalBoardThemeProfiles(next);
      onUpdate(next);
    },
    (error) => {
      logFirestoreError(error, OperationType.GET, 'config/boardTheme');
      if (active) {
        onError?.(error);
        onUpdate(readLocalBoardThemeProfiles());
      }
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export function subscribeToBoardTheme(
  isFirebase: boolean,
  onUpdate: (theme: BoardThemeConfig) => void,
  onError?: (err: unknown) => void
): () => void {
  return subscribeToBoardThemeProfiles(
    isFirebase,
    (profiles) => onUpdate(profiles.desktop),
    onError
  );
}

export async function saveBoardThemeProfiles(params: {
  profiles: BoardThemeProfiles;
  adminUid: string;
  isFirebase?: boolean;
  updatedScopeLabel?: string;
}): Promise<BoardThemeProfiles> {
  const desktop = sanitizeBoardThemeConfig(params.profiles.desktop);
  const mobile = sanitizeBoardThemeConfig({
    ...params.profiles.mobile,
    // Shared audio stays stored once at top-level so Firestore doc stays < 1 MB
    diceSoundUrl: desktop.diceSoundUrl,
    checkerSoundUrl: desktop.checkerSoundUrl,
  });
  const normalized: BoardThemeProfiles = { desktop, mobile };

  if (params.isFirebase === false) {
    writeLocalBoardThemeProfiles(normalized);
    const nowMs = Date.now();
    return {
      desktop: {
        ...desktop,
        updatedBy: params.adminUid,
        updatedByUid: params.adminUid,
        updatedAtMs: nowMs,
      },
      mobile: {
        ...mobile,
        updatedBy: params.adminUid,
        updatedByUid: params.adminUid,
        updatedAtMs: nowMs,
      },
    };
  }

  const effectiveUid = auth.currentUser?.uid || params.adminUid;
  const ref = doc(db, 'config', 'boardTheme');
  const path = 'config/boardTheme';
  const payload = serializeBoardThemeProfilesForFirestore(normalized, effectiveUid);
  const scopeLabel = params.updatedScopeLabel || 'ПК + Mobile';
  const writeData = {
    ...payload,
    updatedAt: serverTimestamp(),
    updatedBy: effectiveUid,
  };

  console.info('[boardTheme] setDoc config/boardTheme payload:', {
    scope: scopeLabel,
    authUid: auth.currentUser?.uid ?? null,
    authEmail: auth.currentUser?.email ?? null,
    emailVerified: auth.currentUser?.emailVerified ?? null,
    topKeys: Object.keys(writeData),
    top: describePayloadTypes(writeData as Record<string, unknown>),
    desktop: describePayloadTypes(payload.desktop as unknown as Record<string, unknown>),
    mobile: describePayloadTypes(payload.mobile as unknown as Record<string, unknown>),
  });

  const audit = createAdminAuditLogPayload({
    action: 'board_theme_update',
    adminUid: effectiveUid,
    adminEmail: auth.currentUser?.email ?? null,
    details: `Обновлён дизайн доски [${scopeLabel}] (бар ПК ${desktop.barWidthPx}px / Mobile ${mobile.barWidthPx}px)`,
    metadata: {
      scope: scopeLabel,
      desktopBarWidthPx: desktop.barWidthPx,
      desktopCheckerStepPercent: desktop.checkerStepPercent,
      desktopMaxStackHeightPercent: desktop.maxStackHeightPercent,
      mobileBarWidthPx: mobile.barWidthPx,
      mobileCheckerStepPercent: mobile.checkerStepPercent,
      mobileMaxStackHeightPercent: mobile.maxStackHeightPercent,
      hasCustomDiceSound: Boolean(desktop.diceSoundUrl),
      hasCustomCheckerSound: Boolean(desktop.checkerSoundUrl),
      frameColor: desktop.frameColor,
      fieldColor: desktop.fieldColor,
    },
  });

  try {
    await setDoc(ref, writeData);
    const auditPath = `adminAuditLog/${audit.logId}`;
    try {
      await setDoc(doc(db, 'adminAuditLog', audit.logId), {
        ...audit,
        createdAt: serverTimestamp(),
      });
    } catch (auditError) {
      // Do not roll back or misreport config/boardTheme when only the audit log write is denied.
      logFirestoreError(auditError, OperationType.CREATE, auditPath);
    }
    writeLocalBoardThemeProfiles(normalized);
    const nowMs = Date.now();
    return {
      desktop: {
        ...desktop,
        updatedBy: effectiveUid,
        updatedByUid: effectiveUid,
        updatedAtMs: nowMs,
      },
      mobile: {
        ...mobile,
        updatedBy: effectiveUid,
        updatedByUid: effectiveUid,
        updatedAtMs: nowMs,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, payload);
  }
}

export async function saveBoardThemeProfile(params: {
  profile: BoardThemeDevice;
  theme: Partial<BoardThemeConfig>;
  currentProfiles: BoardThemeProfiles;
  adminUid: string;
  isFirebase?: boolean;
  mergeWithLatest?: boolean;
  syncSharedAudio?: boolean;
}): Promise<BoardThemeProfiles> {
  const sanitizedActive = sanitizeBoardThemeConfig(params.theme);
  const baseProfiles = params.mergeWithLatest
    ? await fetchBoardThemeProfiles(params.isFirebase !== false)
    : params.currentProfiles;
  const siblingKey: BoardThemeDevice =
    params.profile === 'mobile' ? 'desktop' : 'mobile';
  const sibling = baseProfiles[siblingKey];
  const preserveSiblingAudio = params.syncSharedAudio === false;
  const nextActive: BoardThemeConfig = preserveSiblingAudio
    ? sanitizeBoardThemeConfig({
        ...sanitizedActive,
        diceSoundUrl: sibling.diceSoundUrl,
        checkerSoundUrl: sibling.checkerSoundUrl,
      })
    : sanitizedActive;
  const nextSibling: BoardThemeConfig = sanitizeBoardThemeConfig({
    ...sibling,
    diceSoundUrl: nextActive.diceSoundUrl,
    checkerSoundUrl: nextActive.checkerSoundUrl,
  });

  const nextProfiles: BoardThemeProfiles =
    params.profile === 'mobile'
      ? { desktop: nextSibling, mobile: nextActive }
      : { desktop: nextActive, mobile: nextSibling };

  return saveBoardThemeProfiles({
    profiles: nextProfiles,
    adminUid: params.adminUid,
    isFirebase: params.isFirebase,
    updatedScopeLabel: params.profile === 'mobile' ? 'Mobile' : 'ПК',
  });
}

export async function saveBoardThemeConfig(params: {
  theme: Partial<BoardThemeConfig>;
  adminUid: string;
  isFirebase?: boolean;
}): Promise<BoardThemeConfig> {
  const currentProfiles = readLocalBoardThemeProfiles();
  const saved = await saveBoardThemeProfile({
    profile: 'desktop',
    theme: params.theme,
    currentProfiles,
    adminUid: params.adminUid,
    isFirebase: params.isFirebase,
  });
  return saved.desktop;
}
