# Очистка «зависших» столов в Firestore (`rooms`)

В приложении добавлены `lastHeartbeatAt` / `lastHeartbeatAtMs` и `expiresAt` / `expiresAtMs`:
- **Стол в ожидании (`waiting`)**: heartbeat каждые 12 сек, короткий TTL = **2 минуты**. Если создатель закрыл вкладку или потерял связь, стол скрывается из лобби через 90 сек и автоматически удаляется (с возвратом ставки, если стол платный).
- **Активный матч (`playing` / `round_over`)**: heartbeat каждые 60 сек (и при каждом ходе), TTL = **30 минут**.
- **Завершение матча / отказ от реванша / таймер**: бесплатные комнаты переводятся в `abandoned` и удаляются (создателем), `activeMatchId` очищается; платные завершённые матчи (`match_over` со `stake > 0`) сохраняются для аудита `platformLedger`.

## Способ 1: Встроенная Админ-панель (самый безопасный для текущих зависших комнат)
1. Откройте **Админ-панель → Столы**.
2. Нажмите **«Очистить все зависшие столы»** (комната закрывается с атомарным возвратом замороженных ставок обоим игрокам и записью в `adminAuditLog`).

## Способ 2: Включить нативный Firestore TTL (автоматическое удаление)
В Firebase Console проекта `inardi-df7fc`:
1. Перейдите в **Firestore Database → TTL → Create policy**.
2. Collection group: `rooms`.
3. Timestamp field: `expiresAt`.
4. Нажмите **Create**.

> Важно: нативный TTL Firestore удаляет документы без возврата монет, поэтому для **платных** столов (`stake > 0`) клиентское автозакрытие и Админ-панель всегда выполняют атомарный возврат в первую очередь.

## Способ 3: Скрипт очистки `scripts/cleanup-stale-rooms.mjs`
Скрипт по умолчанию работает в режиме **dry-run** (ничего не удаляет):

```bash
npm install --no-save firebase-admin
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json

# 1. Просмотр списка зависших комнат без изменений:
node scripts/cleanup-stale-rooms.mjs

# 2. Удалить бесплатные зависшие столы и старый архив:
node scripts/cleanup-stale-rooms.mjs --execute

# 3. Также закрыть и вернуть ставки по зависшим платным столам:
node scripts/cleanup-stale-rooms.mjs --execute --refund-paid
```

Опциональные параметры: `--waiting-ttl-min=2`, `--active-ttl-min=30`, `--archive-age-hours=24`, `--keep-finished`.

## Способ 4: Плановая Cloud Function (опционально)
```js
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

export const expireStaleRooms = onSchedule('every 5 minutes', async () => {
  const db = getFirestore();
  const now = Timestamp.now();
  const snap = await db
    .collection('rooms')
    .where('status', '==', 'waiting')
    .where('expiresAt', '<=', now)
    .limit(100)
    .get();
  // Для платных столов (stake > 0) используйте транзакцию возврата из scripts/cleanup-stale-rooms.mjs.
  const batch = db.batch();
  for (const doc of snap.docs) {
    if ((doc.data().stake ?? 0) === 0) batch.delete(doc.ref);
  }
  await batch.commit();
});
```
