import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const OWNER_ADMIN_EMAIL = 'tikjan1983@gmail.com';
const VALID_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const BATCH_DELETE_LIMIT = 450;

function readAppletConfig() {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const configPath = path.resolve(dir, '../firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
  } catch {
    // Fallback to runtime environment defaults when deployed standalone
  }
  return {};
}

const appletConfig = readAppletConfig();
const projectId = process.env.GCLOUD_PROJECT || appletConfig.projectId || undefined;
const app = getApps().length
  ? getApp()
  : initializeApp(projectId ? { projectId } : undefined);

const databaseId = appletConfig.firestoreDatabaseId;
const db =
  databaseId && databaseId !== '(default)'
    ? getFirestore(app, databaseId)
    : getFirestore(app);
const adminAuth = getAuth(app);

function isTelegramUid(uid) {
  return uid.startsWith('tg_');
}

async function assertCallerIsAdmin(authContext) {
  if (!authContext || !authContext.uid) {
    throw new HttpsError('unauthenticated', 'Требуется авторизация.');
  }

  const email = String(authContext.token?.email ?? '').trim().toLowerCase();
  const emailVerified = authContext.token?.email_verified === true;
  if (emailVerified && email === OWNER_ADMIN_EMAIL) {
    return;
  }

  const adminDoc = await db.collection('admins').doc(authContext.uid).get();
  if (!adminDoc.exists) {
    throw new HttpsError(
      'permission-denied',
      'Недостаточно прав: операция доступна только администраторам.'
    );
  }
}

async function deleteDocRefsInBatches(docRefs) {
  const uniqueByPath = new Map();
  for (const ref of docRefs) {
    uniqueByPath.set(ref.path, ref);
  }
  const refs = [...uniqueByPath.values()];
  for (let i = 0; i < refs.length; i += BATCH_DELETE_LIMIT) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + BATCH_DELETE_LIMIT)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
  return refs.length;
}

export const deleteUserCompletely = onCall(
  { region: 'us-central1', cors: true, timeoutSeconds: 120, memory: '256MiB' },
  async (request) => {
    let step = 'auth';
    let targetUid = '';
    try {
      await assertCallerIsAdmin(request.auth);

      step = 'validate_uid';
      targetUid =
        typeof request.data?.uid === 'string' ? request.data.uid.trim() : '';
      if (!VALID_UID_RE.test(targetUid)) {
        throw new HttpsError('invalid-argument', 'Некорректный UID пользователя.');
      }
      if (targetUid === request.auth.uid) {
        throw new HttpsError(
          'failed-precondition',
          'Нельзя удалить собственный аккаунт администратора.'
        );
      }

      // Protect root owner account from accidental deletion
      step = 'check_owner_protection';
      if (!isTelegramUid(targetUid)) {
        try {
          const authUser = await adminAuth.getUser(targetUid);
          if (String(authUser.email ?? '').trim().toLowerCase() === OWNER_ADMIN_EMAIL) {
            throw new HttpsError(
              'failed-precondition',
              'Нельзя удалить корневой аккаунт владельца.'
            );
          }
        } catch (err) {
          if (err instanceof HttpsError) throw err;
          if (err?.code !== 'auth/user-not-found') {
            throw err;
          }
        }
      }

      const userRef = db.collection('users').doc(targetUid);
      const walletRef = db.collection('wallets').doc(targetUid);

      step = 'query_records';
      const [
        userSnap,
        walletSnap,
        depositSnap,
        payoutSnap,
        hostRoomsSnap,
        guestRoomsSnap,
      ] = await Promise.all([
        userRef.get(),
        walletRef.get(),
        db.collection('depositRequests').where('uid', '==', targetUid).get(),
        db.collection('payoutRequests').where('uid', '==', targetUid).get(),
        db.collection('rooms').where('hostUid', '==', targetUid).get(),
        db.collection('rooms').where('guestUid', '==', targetUid).get(),
      ]);

      step = 'recursive_delete';
      await Promise.all([
        db.recursiveDelete(userRef),
        db.recursiveDelete(walletRef),
      ]);

      step = 'batch_delete_related';
      const [deletedDeposits, deletedPayouts, deletedRooms] = await Promise.all([
        deleteDocRefsInBatches(depositSnap.docs.map((d) => d.ref)),
        deleteDocRefsInBatches(payoutSnap.docs.map((d) => d.ref)),
        deleteDocRefsInBatches([
          ...hostRoomsSnap.docs.map((d) => d.ref),
          ...guestRoomsSnap.docs.map((d) => d.ref),
        ]),
      ]);

      step = 'delete_auth_user';
      let deletedAuthUser = false;
      if (!isTelegramUid(targetUid)) {
        try {
          await adminAuth.deleteUser(targetUid);
          deletedAuthUser = true;
        } catch (err) {
          if (err?.code !== 'auth/user-not-found') {
            throw err;
          }
        }
      }

      return {
        uid: targetUid,
        deletedUserDoc: userSnap.exists,
        deletedWalletDoc: walletSnap.exists,
        deletedDeposits,
        deletedPayouts,
        deletedRooms,
        deletedAuthUser,
      };
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      const errCode = typeof err?.code === 'string' ? err.code : undefined;
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('deleteUserCompletely failed', {
        step,
        targetUid,
        code: errCode,
        message: errMsg,
      });
      throw new HttpsError(
        'internal',
        `Ошибка на шаге "${step}" (${errCode || 'unknown'}): ${errMsg}`
      );
    }
  }
);
