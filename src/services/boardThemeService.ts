import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  writeBatch,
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
  sanitizeBoardThemeConfig,
  serializeBoardThemeForFirestore,
} from '../game/boardTheme';
import { BoardThemeConfig } from '../game/types';
import { createAdminAuditLogPayload } from './adminLogic';

const LOCAL_BOARD_THEME_KEY = 'narde_board_theme_v1';

export function readLocalBoardTheme(): BoardThemeConfig {
  if (typeof window === 'undefined') return DEFAULT_BOARD_THEME;
  try {
    const raw = window.localStorage.getItem(LOCAL_BOARD_THEME_KEY);
    if (!raw) return DEFAULT_BOARD_THEME;
    return sanitizeBoardThemeConfig(JSON.parse(raw) as Partial<BoardThemeConfig>);
  } catch {
    return DEFAULT_BOARD_THEME;
  }
}

export function writeLocalBoardTheme(theme: BoardThemeConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_BOARD_THEME_KEY, JSON.stringify(theme));
  } catch {
    // Ignore storage quota issues
  }
}

export async function fetchBoardThemeConfig(
  isFirebase = true
): Promise<BoardThemeConfig> {
  if (!isFirebase) {
    return readLocalBoardTheme();
  }

  const ref = doc(db, 'config', 'boardTheme');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return DEFAULT_BOARD_THEME;
    }
    const next = sanitizeBoardThemeConfig(
      snap.data() as Partial<BoardThemeConfig>
    );
    writeLocalBoardTheme(next);
    return next;
  } catch (error) {
    logFirestoreError(error, OperationType.GET, 'config/boardTheme');
    return readLocalBoardTheme();
  }
}

export function subscribeToBoardTheme(
  isFirebase: boolean,
  onUpdate: (theme: BoardThemeConfig) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirebase) {
    onUpdate(readLocalBoardTheme());
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_BOARD_THEME_KEY) {
        onUpdate(readLocalBoardTheme());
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

  // Immediate explicit getDoc read on boot / F5 reload
  void getDoc(ref)
    .then((snap) => {
      if (!active) return;
      if (!snap.exists()) {
        onUpdate(DEFAULT_BOARD_THEME);
        return;
      }
      const next = sanitizeBoardThemeConfig(
        snap.data() as Partial<BoardThemeConfig>
      );
      writeLocalBoardTheme(next);
      onUpdate(next);
    })
    .catch((error) => {
      logFirestoreError(error, OperationType.GET, 'config/boardTheme');
      if (active) {
        onError?.(error);
      }
    });

  // Real-time onSnapshot listener for live updates across all tabs & clients
  const unsub = onSnapshot(
    ref,
    (snap) => {
      if (!active) return;
      if (!snap.exists()) {
        onUpdate(DEFAULT_BOARD_THEME);
        return;
      }
      const next = sanitizeBoardThemeConfig(
        snap.data() as Partial<BoardThemeConfig>
      );
      writeLocalBoardTheme(next);
      onUpdate(next);
    },
    (error) => {
      logFirestoreError(error, OperationType.GET, 'config/boardTheme');
      if (active) {
        onError?.(error);
        onUpdate(readLocalBoardTheme());
      }
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export async function saveBoardThemeConfig(params: {
  theme: Partial<BoardThemeConfig>;
  adminUid: string;
  isFirebase?: boolean;
}): Promise<BoardThemeConfig> {
  const sanitized = sanitizeBoardThemeConfig(params.theme);

  if (params.isFirebase === false) {
    writeLocalBoardTheme(sanitized);
    return {
      ...sanitized,
      updatedBy: params.adminUid,
      updatedByUid: params.adminUid,
      updatedAtMs: Date.now(),
    };
  }

  const effectiveUid = auth.currentUser?.uid || params.adminUid;
  const ref = doc(db, 'config', 'boardTheme');
  const path = 'config/boardTheme';
  const payload = serializeBoardThemeForFirestore(sanitized, effectiveUid);
  const audit = createAdminAuditLogPayload({
    action: 'board_theme_update',
    adminUid: effectiveUid,
    adminEmail: auth.currentUser?.email ?? null,
    details: `Обновлён дизайн доски (шаг ${sanitized.checkerStepPercent}%, высота ${sanitized.maxStackHeightPercent}%, размер ${sanitized.checkerSizePercent}%)`,
    metadata: {
      checkerStepPercent: sanitized.checkerStepPercent,
      maxStackHeightPercent: sanitized.maxStackHeightPercent,
      checkerSizePercent: sanitized.checkerSizePercent,
      frameColor: sanitized.frameColor,
      fieldColor: sanitized.fieldColor,
    },
  });

  try {
    const batch = writeBatch(db);
    batch.set(
      ref,
      {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: effectiveUid,
      },
      { merge: true }
    );
    batch.set(doc(db, 'adminAuditLog', audit.logId), {
      ...audit,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    writeLocalBoardTheme(sanitized);
    return {
      ...sanitized,
      updatedBy: effectiveUid,
      updatedByUid: effectiveUid,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, payload);
  }
}
