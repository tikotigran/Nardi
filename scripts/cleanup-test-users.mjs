/**
 * Одноразовый скрипт для полного удаления тестовых аккаунтов из Firebase (Firestore + Authentication).
 *
 * Запуск (использует Application Default Credentials, без хранения ключей в репозитории):
 *   1. Один раз авторизуйтесь: gcloud auth application-default login
 *      (или укажите GOOGLE_APPLICATION_CREDENTIALS=/путь/к/ключу.json локально вне git)
 *   2. Установите зависимости functions/ (или firebase-admin): cd functions && npm install
 *   3. Заполните TEST_UIDS / TEST_EMAILS ниже ИЛИ передайте аргументы:
 *        node scripts/cleanup-test-users.mjs --dry-run
 *        node scripts/cleanup-test-users.mjs --uids=uid1,uid2 --emails=test1@gmail.com
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// Заполните один из массивов (или оба) перед запуском:
const TEST_UIDS = [
  // 'ByHHGEk5u0aOwrRiNjFzz7fajuB3',
  // 'Jkac0b24eGeUkHWAyxGPUAk3ZT12',
];

const TEST_EMAILS = [
  // 'blackproduction999@gmail.com',
  // 'alendelonyan@gmail.com',
];

const OWNER_ADMIN_EMAIL = 'tikjan1983@gmail.com';
const VALID_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const BATCH_DELETE_LIMIT = 450;

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

function loadFirebaseAdmin() {
  const candidates = [
    path.join(repoRoot, 'functions', 'node_modules'),
    path.join(repoRoot, 'node_modules'),
  ];
  for (const base of candidates) {
    try {
      const appMod = require(path.join(base, 'firebase-admin/app'));
      const authMod = require(path.join(base, 'firebase-admin/auth'));
      const fsMod = require(path.join(base, 'firebase-admin/firestore'));
      return { appMod, authMod, fsMod };
    } catch {
      // Try next path
    }
  }
  throw new Error(
    'Не найден пакет firebase-admin. Выполните: npm --prefix functions install'
  );
}

function parseCliArgs(argv) {
  const dryRun = argv.includes('--dry-run');
  const readCsv = (prefix) => {
    const found = argv.find((arg) => arg.startsWith(prefix));
    if (!found) return [];
    return found
      .slice(prefix.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  };
  return {
    dryRun,
    uids: readCsv('--uids='),
    emails: readCsv('--emails='),
  };
}

function isTelegramUid(uid) {
  return uid.startsWith('tg_');
}

async function deleteDocRefsInBatches(db, docRefs, dryRun) {
  const uniqueByPath = new Map();
  for (const ref of docRefs) {
    uniqueByPath.set(ref.path, ref);
  }
  const refs = [...uniqueByPath.values()];
  if (dryRun || refs.length === 0) return refs.length;
  for (let i = 0; i < refs.length; i += BATCH_DELETE_LIMIT) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + BATCH_DELETE_LIMIT)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
  return refs.length;
}

async function resolveTargetUids(db, adminAuth, rawUids, rawEmails) {
  const uidSet = new Set(
    rawUids.map((u) => u.trim()).filter(Boolean)
  );

  for (const rawEmail of rawEmails) {
    const email = rawEmail.trim().toLowerCase();
    if (!email) continue;
    if (email === OWNER_ADMIN_EMAIL) {
      console.warn(`Пропускаю защищённый email владельца: ${email}`);
      continue;
    }

    try {
      const authUser = await adminAuth.getUserByEmail(email);
      uidSet.add(authUser.uid);
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') {
        console.warn(`Не удалось найти ${email} в Auth:`, err?.message || err);
      }
    }

    const userSnap = await db.collection('users').where('email', '==', email).get();
    for (const docSnap of userSnap.docs) {
      uidSet.add(docSnap.id);
    }
  }

  return [...uidSet];
}

async function deleteSingleUser(db, adminAuth, uid, dryRun) {
  if (!VALID_UID_RE.test(uid)) {
    console.warn(`Пропускаю некорректный UID: ${uid}`);
    return;
  }

  if (!isTelegramUid(uid)) {
    try {
      const authUser = await adminAuth.getUser(uid);
      if (String(authUser.email ?? '').trim().toLowerCase() === OWNER_ADMIN_EMAIL) {
        console.warn(`Пропускаю защищённый аккаунт владельца: ${uid} (${OWNER_ADMIN_EMAIL})`);
        return;
      }
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') {
        throw err;
      }
    }
  }

  const userRef = db.collection('users').doc(uid);
  const walletRef = db.collection('wallets').doc(uid);

  const [userSnap, walletSnap, depositSnap, payoutSnap, hostRoomsSnap, guestRoomsSnap] =
    await Promise.all([
      userRef.get(),
      walletRef.get(),
      db.collection('depositRequests').where('uid', '==', uid).get(),
      db.collection('payoutRequests').where('uid', '==', uid).get(),
      db.collection('rooms').where('hostUid', '==', uid).get(),
      db.collection('rooms').where('guestUid', '==', uid).get(),
    ]);

  if (!dryRun) {
    await Promise.all([
      db.recursiveDelete(userRef),
      db.recursiveDelete(walletRef),
    ]);
  }

  const deletedDeposits = await deleteDocRefsInBatches(
    db,
    depositSnap.docs.map((d) => d.ref),
    dryRun
  );
  const deletedPayouts = await deleteDocRefsInBatches(
    db,
    payoutSnap.docs.map((d) => d.ref),
    dryRun
  );
  const deletedRooms = await deleteDocRefsInBatches(
    db,
    [...hostRoomsSnap.docs.map((d) => d.ref), ...guestRoomsSnap.docs.map((d) => d.ref)],
    dryRun
  );

  let authStatus = isTelegramUid(uid) ? 'skipped (tg_*)' : 'not_found';
  if (!isTelegramUid(uid)) {
    if (dryRun) {
      authStatus = 'would_delete';
    } else {
      try {
        await adminAuth.deleteUser(uid);
        authStatus = 'deleted';
      } catch (err) {
        if (err?.code !== 'auth/user-not-found') {
          throw err;
        }
      }
    }
  }

  console.log(
    `${dryRun ? '[DRY-RUN] ' : ''}${uid}: userDoc=${userSnap.exists}, walletDoc=${walletSnap.exists}, deposits=${deletedDeposits}, payouts=${deletedPayouts}, rooms=${deletedRooms}, auth=${authStatus}`
  );
}

async function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const rawUids = [...TEST_UIDS, ...cli.uids];
  const rawEmails = [...TEST_EMAILS, ...cli.emails];

  if (rawUids.length === 0 && rawEmails.length === 0) {
    console.log(
      'Список пуст. Заполните TEST_UIDS / TEST_EMAILS в scripts/cleanup-test-users.mjs или передайте --uids=... / --emails=...'
    );
    return;
  }

  const configPath = path.join(repoRoot, 'firebase-applet-config.json');
  const appletConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const { appMod, authMod, fsMod } = loadFirebaseAdmin();

  const app = appMod.getApps().length
    ? appMod.getApp()
    : appMod.initializeApp({ projectId: appletConfig.projectId });
  const db =
    appletConfig.firestoreDatabaseId && appletConfig.firestoreDatabaseId !== '(default)'
      ? fsMod.getFirestore(app, appletConfig.firestoreDatabaseId)
      : fsMod.getFirestore(app);
  const adminAuth = authMod.getAuth(app);

  const targets = await resolveTargetUids(db, adminAuth, rawUids, rawEmails);
  if (targets.length === 0) {
    console.log('Подходящих аккаунтов для удаления не найдено.');
    return;
  }

  console.log(
    `${cli.dryRun ? '[DRY-RUN] ' : ''}Найдено аккаунтов (${targets.length}): ${targets.join(', ')}`
  );
  for (const uid of targets) {
    await deleteSingleUser(db, adminAuth, uid, cli.dryRun);
  }
  console.log(cli.dryRun ? 'Проверка завершена (ничего не удалено).' : 'Очистка завершена.');
}

main().catch((err) => {
  console.error('Ошибка очистки:', err);
  process.exit(1);
});
