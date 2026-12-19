import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';
import firebaseConfig from '../firebase-applet-config.json';
import {
  getTelegramUserContext,
  isTelegramMiniApp,
} from './services/telegramAuth';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const functions = getFunctions(app, 'us-central1');

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  code?: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  failedPayload?: unknown
): FirestoreErrorInfo {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : undefined;
  const rawMessage = error instanceof Error ? error.message : String(error);
  const formattedError =
    code && !rawMessage.includes(code) ? `[${code}] ${rawMessage}` : rawMessage;
  const errInfo: FirestoreErrorInfo = {
    error: formattedError,
    ...(code ? { code } : {}),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  if (failedPayload !== undefined) {
    console.error('Firestore Failed Payload:', failedPayload);
    try {
      console.error('Firestore Failed Payload JSON:', JSON.stringify(failedPayload));
    } catch {
      // Ignore non-serializable values
    }
  }
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  failedPayload?: unknown
): never {
  const errInfo = logFirestoreError(error, operationType, path, failedPayload);
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
if (typeof window !== 'undefined') {
  void testConnection();
}

export function subscribeToAuth(
  callback: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function waitForAuthReadyWithToken(
  user?: User | null
): Promise<User | null> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const activeUser = user ?? auth.currentUser;
  if (activeUser && typeof activeUser.getIdToken === 'function') {
    await activeUser.getIdToken();
  }
  return activeUser ?? null;
}

export async function signInWithTelegramMiniApp(): Promise<User> {
  if (auth.currentUser) {
    return auth.currentUser;
  }
  const credential = await signInAnonymously(auth);
  const tgUser = getTelegramUserContext();
  if (tgUser) {
    await updateProfile(credential.user, {
      displayName: tgUser.displayName,
      ...(tgUser.photoUrl ? { photoURL: tgUser.photoUrl } : {}),
    }).catch(() => {});
  }
  return credential.user;
}

export async function signInWithGoogle(): Promise<User> {
  if (isTelegramMiniApp()) {
    return signInWithTelegramMiniApp();
  }
  try {
    const result = await signInWithPopup(auth, googleProvider);
    await waitForAuthReadyWithToken(result.user);
    return result.user;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        `Домен ${window.location.hostname} не добавлен в Firebase Authorized Domains. Добавьте его в настройках Firebase Authentication или откройте приложение через ссылку AI Studio.`
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Браузер заблокировал всплывающее окно входа. Разрешите всплывающие окна и попробуйте снова.'
      );
    }
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Вход через Google отменён.');
    }
    throw new Error(
      error instanceof Error ? error.message : 'Не удалось войти через Google'
    );
  }
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}
