import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  DEFAULT_BOARD_THEME,
  sanitizeBoardThemeConfig,
  serializeBoardThemeForFirestore,
} from '../game/boardTheme';
import { BoardThemeConfig } from '../game/types';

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

function writeLocalBoardTheme(theme: BoardThemeConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_BOARD_THEME_KEY, JSON.stringify(theme));
  } catch {
    // Ignore storage quota issues
  }
}

export function subscribeToBoardTheme(
  isFirebase: boolean,
  onUpdate: (theme: BoardThemeConfig) => void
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

  const ref = doc(db, 'config', 'boardTheme');
  return onSnapshot(
    ref,
    (snap) => {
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
    () => {
      onUpdate(readLocalBoardTheme());
    }
  );
}

export async function saveBoardThemeConfig(params: {
  theme: Partial<BoardThemeConfig>;
  adminUid: string;
  isFirebase?: boolean;
}): Promise<BoardThemeConfig> {
  const sanitized = sanitizeBoardThemeConfig(params.theme);
  writeLocalBoardTheme(sanitized);

  if (params.isFirebase === false) {
    return {
      ...sanitized,
      updatedByUid: params.adminUid,
      updatedAtMs: Date.now(),
    };
  }

  const ref = doc(db, 'config', 'boardTheme');
  const path = 'config/boardTheme';
  const payload = serializeBoardThemeForFirestore(sanitized, params.adminUid);

  try {
    await setDoc(ref, {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    return {
      ...sanitized,
      updatedByUid: params.adminUid,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
