#!/usr/bin/env node
/**
 * Безопасный скрипт очистки «зависших» документов в коллекции `rooms` (Firestore).
 * По умолчанию работает в режиме DRY-RUN (ничего не меняет и не удаляет).
 *
 * Требования:
 *   npm install --no-save firebase-admin
 *   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
 *
 * Примеры запуска:
 *   node scripts/cleanup-stale-rooms.mjs
 *   node scripts/cleanup-stale-rooms.mjs --execute
 *   node scripts/cleanup-stale-rooms.mjs --execute --refund-paid --waiting-ttl-min=2 --active-ttl-min=30
 */

import fs from 'node:fs';
import path from 'node:path';

const args = new Set(process.argv.slice(2));
const execute = args.has('--execute');
const refundPaid = args.has('--refund-paid');
const deleteFreeFinished = !args.has('--keep-finished');

function readNumArg(prefix, fallback) {
  const found = process.argv.slice(2).find((a) => a.startsWith(`${prefix}=`));
  if (!found) return fallback;
  const parsed = Number(found.slice(prefix.length + 1));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const waitingTtlMs = readNumArg('--waiting-ttl-min', 2) * 60 * 1000;
const activeTtlMs = readNumArg('--active-ttl-min', 30) * 60 * 1000;
const archiveAgeMs = readNumArg('--archive-age-hours', 24) * 60 * 60 * 1000;

function readProjectId() {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return {
      projectId: cfg.projectId || process.env.GCLOUD_PROJECT,
      databaseId: cfg.firestoreDatabaseId || '(default)',
    };
  }
  return {
    projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID,
    databaseId: '(default)',
  };
}

function toMs(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (value && typeof value === 'object') {
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (typeof value.seconds === 'number') return value.seconds * 1000;
  }
  return 0;
}

function getLastActivityMs(data) {
  const values = [
    toMs(data.updatedAt),
    toMs(data.lastHeartbeatAt),
    toMs(data.lastHeartbeatAtMs),
    toMs(data.lastMoveAt),
    toMs(data.turnStartedAt),
    toMs(data.turnStartedAtMs),
    toMs(data.hostLastSeenMs),
    toMs(data.updatedAtMs),
    toMs(data.createdAt),
    toMs(data.createdAtMs),
  ].filter((n) => n > 0);
  return values.length > 0 ? Math.max(...values) : 0;
}

async function main() {
  let adminApp;
  let adminFirestore;
  try {
    adminApp = await import('firebase-admin/app');
    adminFirestore = await import('firebase-admin/firestore');
  } catch {
    console.error(
      'Не найден пакет firebase-admin.\n' +
        'Установите временно для запуска скрипта:\n' +
        '  npm install --no-save firebase-admin\n' +
        'и задайте GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json'
    );
    process.exit(1);
  }

  const { projectId, databaseId } = readProjectId();
  if (!projectId) {
    console.error('Не удалось определить projectId. Проверьте firebase-applet-config.json.');
    process.exit(1);
  }

  const app = adminApp.initializeApp({
    credential: adminApp.applicationDefault(),
    projectId,
  });
  const db =
    databaseId && databaseId !== '(default)'
      ? adminFirestore.getFirestore(app, databaseId)
      : adminFirestore.getFirestore(app);
  const { FieldValue, Timestamp } = adminFirestore;

  const nowMs = Date.now();
  const snap = await db.collection('rooms').get();

  const stats = {
    scanned: snap.size,
    deleteFreeWaiting: [],
    refundAndDeletePaidWaiting: [],
    closeFreeActive: [],
    refundAndClosePaidActive: [],
    deleteOldArchivedOrFreeMatchOver: [],
    skippedPaidActive: [],
    keptLive: 0,
    keptPaidMatchOver: 0,
  };

  for (const docSnap of snap.docs) {
    const code = docSnap.id;
    const d = docSnap.data() || {};
    const status = d.status || 'unknown';
    const stake = typeof d.stake === 'number' && Number.isFinite(d.stake) ? Math.max(0, Math.round(d.stake)) : 0;
    const expiresMs = toMs(d.expiresAt) || toMs(d.expiresAtMs);
    const lastMs = getLastActivityMs(d);
    const ageMs = lastMs > 0 ? nowMs - lastMs : Infinity;
    const isExpired = expiresMs > 0 && nowMs >= expiresMs;

    if (status === 'waiting') {
      if (isExpired || ageMs > waitingTtlMs) {
        if (stake > 0) {
          stats.refundAndDeletePaidWaiting.push({ code, ref: docSnap.ref, data: d, stake });
        } else {
          stats.deleteFreeWaiting.push({ code, ref: docSnap.ref, data: d });
        }
      } else {
        stats.keptLive += 1;
      }
      continue;
    }

    if (status === 'playing' || status === 'round_over') {
      if (isExpired || ageMs > activeTtlMs) {
        if (stake > 0) {
          if (refundPaid) {
            stats.refundAndClosePaidActive.push({ code, ref: docSnap.ref, data: d, stake });
          } else {
            stats.skippedPaidActive.push({ code, stake, ageMin: Math.round(ageMs / 60000) });
          }
        } else {
          stats.closeFreeActive.push({ code, ref: docSnap.ref, data: d });
        }
      } else {
        stats.keptLive += 1;
      }
      continue;
    }

    if (status === 'match_over' && stake > 0) {
      stats.keptPaidMatchOver += 1;
      continue;
    }

    if (
      deleteFreeFinished &&
      (status === 'abandoned' || status === 'cancelled' || (status === 'match_over' && stake === 0)) &&
      (isExpired || ageMs > archiveAgeMs)
    ) {
      stats.deleteOldArchivedOrFreeMatchOver.push({ code, ref: docSnap.ref, status });
      continue;
    }

    stats.keptLive += 1;
  }

  console.log(
    JSON.stringify(
      {
        mode: execute ? 'EXECUTE' : 'DRY_RUN',
        projectId,
        databaseId,
        scanned: stats.scanned,
        deleteFreeWaiting: stats.deleteFreeWaiting.map((x) => x.code),
        refundAndDeletePaidWaiting: stats.refundAndDeletePaidWaiting.map((x) => `${x.code} (stake=${x.stake})`),
        closeFreeActive: stats.closeFreeActive.map((x) => x.code),
        refundAndClosePaidActive: stats.refundAndClosePaidActive.map((x) => `${x.code} (stake=${x.stake})`),
        skippedPaidActive: stats.skippedPaidActive,
        deleteOldArchivedOrFreeMatchOver: stats.deleteOldArchivedOrFreeMatchOver.map((x) => `${x.code} (${x.status})`),
        keptLive: stats.keptLive,
        keptPaidMatchOver: stats.keptPaidMatchOver,
      },
      null,
      2
    )
  );

  if (!execute) {
    console.log('\nDRY-RUN завершён. Для применения добавьте флаг --execute (и --refund-paid для возврата ставок зависших платных столов).');
    return;
  }

  for (const item of stats.deleteFreeWaiting) {
    await item.ref.delete();
  }

  for (const item of stats.closeFreeActive) {
    await item.ref.update({
      status: 'abandoned',
      turnDeadline: null,
      expiresAt: Timestamp.fromMillis(nowMs),
      expiresAtMs: nowMs,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  for (const item of stats.deleteOldArchivedOrFreeMatchOver) {
    await item.ref.delete();
  }

  if (refundPaid) {
    for (const item of [...stats.refundAndDeletePaidWaiting, ...stats.refundAndClosePaidActive]) {
      await db.runTransaction(async (tx) => {
        const snapNow = await tx.get(item.ref);
        if (!snapNow.exists) return;
        const cur = snapNow.data() || {};
        if (cur.payoutSettled === true) return;
        const curStake = typeof cur.stake === 'number' ? Math.round(cur.stake) : 0;
        const hostUid = cur.hostUid;
        const guestUid = cur.guestUid;
        const isWaiting = cur.status === 'waiting';

        const refundOne = async (uid, txSuffix) => {
          if (!uid || curStake <= 0) return;
          const wRef = db.collection('wallets').doc(uid);
          const wSnap = await tx.get(wRef);
          if (!wSnap.exists) return;
          const w = wSnap.data() || {};
          if (typeof w.frozen !== 'number' || w.frozen < curStake) return;
          const txId = `${item.code}_${txSuffix}`;
          const nextBal = (typeof w.balance === 'number' ? w.balance : 0) + curStake;
          tx.update(wRef, {
            balance: nextBal,
            frozen: w.frozen - curStake,
            lastRoomCode: item.code,
            lastTxId: txId,
            lastAction: 'stake_refund',
            updatedAt: FieldValue.serverTimestamp(),
          });
          tx.set(wRef.collection('transactions').doc(txId), {
            txId,
            uid,
            type: 'stake_refund',
            amount: curStake,
            signedDelta: curStake,
            roomCode: item.code,
            stake: curStake,
            pot: cur.pot ?? curStake,
            rakeAmount: 0,
            balanceAfter: nextBal,
            description: `Автовозврат зависшего стола ${item.code}`,
            createdAt: FieldValue.serverTimestamp(),
          });
        };

        await refundOne(hostUid, isWaiting ? 'refund' : 'refund_host');
        if (!isWaiting && guestUid) {
          await refundOne(guestUid, 'refund_guest');
        }

        if (isWaiting) {
          tx.delete(item.ref);
        } else {
          tx.update(item.ref, {
            status: 'cancelled',
            closedByAdmin: true,
            payoutSettled: false,
            turnDeadline: null,
            endedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    }
  }

  console.log('\nОчистка выполнена.');
}

main().catch((err) => {
  console.error('Ошибка очистки комнат:', err);
  process.exit(1);
});
