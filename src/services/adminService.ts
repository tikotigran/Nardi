import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { getShopCoinsBalance } from '../game/skinShop';
import {
  AdminAuditLogEntry,
  AdminDiceRollMeta,
  AdminUserRecord,
  EconomyConfigDoc,
  GameState,
  PlatformLedgerEntry,
  Player,
  ShopCurrency,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import { OperationType, auth, db, handleFirestoreError, logFirestoreError } from '../firebase';
import {
  applyAdminForcedDiceToBoard,
  assertAdminDiceAccess,
  assertAdminDiceAllowedForStake,
  buildAdminDiceRollMeta,
  validateDieValue,
} from './adminDiceLogic';
import { packagesArrayToMap, sanitizeCoinToCreditPackages } from '../game/economyPackages';
import { extractFirestoreErrorCode } from './walletLogic';
import {
  DEFAULT_ECONOMY_CONFIG,
  createAdminAuditLogPayload,
  extractAnyTimestampMs,
  isOwnerAdminEmail,
  sanitizeEconomyConfig,
} from './adminLogic';
import { DEFAULT_TURN_DURATION_SEC } from './matchService';
import {
  FirestoreRoomDoc,
  normalizeRoomCode,
  sanitizeBoardStateForFirestore,
} from './onlineRoomService';

const LOCAL_ECONOMY_KEY = 'narde_economy_config_v1';

export async function checkUserIsAdmin(user: User | null): Promise<boolean> {
  if (!user) return false;
  if (isOwnerAdminEmail(user.email, user.emailVerified)) {
    // Bootstrap owner admin records if not yet created
    void ensureOwnerAdminDocs(user).catch(() => {});
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

async function ensureOwnerAdminDocs(user: User): Promise<void> {
  const adminRef = doc(db, 'admins', user.uid);
  const configAdminsRef = doc(db, 'config', 'admins');
  const email = (user.email ?? '').trim().toLowerCase();

  const [adminSnap, configSnap] = await Promise.all([
    getDoc(adminRef),
    getDoc(configAdminsRef),
  ]);

  if (!adminSnap.exists()) {
    await setDoc(adminRef, {
      uid: user.uid,
      email,
      updatedAt: serverTimestamp(),
    });
  }
  if (!configSnap.exists()) {
    await setDoc(configAdminsRef, {
      uid: user.uid,
      email,
      updatedAt: serverTimestamp(),
    });
  }
}

export async function fetchEconomyConfig(
  isFirebase: boolean
): Promise<EconomyConfigDoc> {
  if (!isFirebase) {
    if (typeof window === 'undefined') return DEFAULT_ECONOMY_CONFIG;
    try {
      const raw = window.localStorage.getItem(LOCAL_ECONOMY_KEY);
      return raw ? sanitizeEconomyConfig(JSON.parse(raw)) : DEFAULT_ECONOMY_CONFIG;
    } catch {
      return DEFAULT_ECONOMY_CONFIG;
    }
  }

  try {
    const snap = await getDoc(doc(db, 'config', 'economy'));
    if (!snap.exists()) return DEFAULT_ECONOMY_CONFIG;
    return sanitizeEconomyConfig(snap.data() as Partial<EconomyConfigDoc>);
  } catch {
    return DEFAULT_ECONOMY_CONFIG;
  }
}

export function subscribeToEconomyConfig(
  isFirebase: boolean,
  onUpdate: (config: EconomyConfigDoc) => void
): () => void {
  if (!isFirebase) {
    void fetchEconomyConfig(false).then(onUpdate);
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_ECONOMY_KEY) {
        void fetchEconomyConfig(false).then(onUpdate);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', handleStorage);
      return () => window.removeEventListener('storage', handleStorage);
    }
    return () => {};
  }

  const ref = doc(db, 'config', 'economy');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_ECONOMY_CONFIG);
        return;
      }
      onUpdate(sanitizeEconomyConfig(snap.data() as Partial<EconomyConfigDoc>));
    },
    () => {
      onUpdate(DEFAULT_ECONOMY_CONFIG);
    }
  );
}

export async function saveEconomyConfig(params: {
  config: Partial<EconomyConfigDoc>;
  adminUid: string;
  isFirebase?: boolean;
}): Promise<EconomyConfigDoc> {
  const sanitized = sanitizeEconomyConfig(params.config);
  const packagesList = sanitizeCoinToCreditPackages(sanitized.coinToCreditPackages);
  const packagesMap = packagesArrayToMap(packagesList);
  const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
  const shouldUseFirebase = params.isFirebase ?? Boolean(auth.currentUser);

  if (!shouldUseFirebase) {
    const localPayload: EconomyConfigDoc = {
      ...sanitized,
      coinToCreditPackages: packagesList,
      updatedByUid: effectiveAdminUid,
      updatedAtMs: Date.now(),
    };
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LOCAL_ECONOMY_KEY, JSON.stringify(localPayload));
      } catch {
        // Ignore storage quota issues
      }
    }
    return localPayload;
  }

  const ref = doc(db, 'config', 'economy');
  const path = 'config/economy';
  const audit = createAdminAuditLogPayload({
    action: 'economy_update',
    adminUid: effectiveAdminUid,
    adminEmail: auth.currentUser?.email ?? null,
    details: `Обновлена экономика: рейк ${sanitized.rakePercent}%, пакетов обмена ${packagesList.length}, реклама +${sanitized.adRewardCredits} (кулдаун ${sanitized.adRewardCooldownSec}с, лимит ${sanitized.adRewardDailyLimit}/день)`,
    metadata: {
      rakePercent: sanitized.rakePercent,
      initialBalance: sanitized.initialBalance,
      faucetThreshold: sanitized.faucetThreshold,
      faucetAmount: sanitized.faucetAmount,
      packagesCount: packagesList.length,
      adRewardCredits: sanitized.adRewardCredits,
      adRewardCooldownSec: sanitized.adRewardCooldownSec,
      adRewardDailyLimit: sanitized.adRewardDailyLimit,
    },
  });

  try {
    await setDoc(ref, {
      rakePercent: sanitized.rakePercent,
      initialBalance: sanitized.initialBalance,
      faucetThreshold: sanitized.faucetThreshold,
      faucetAmount: sanitized.faucetAmount,
      coinToCreditPackages: packagesMap,
      adRewardCredits: sanitized.adRewardCredits,
      adRewardCooldownSec: sanitized.adRewardCooldownSec,
      adRewardDailyLimit: sanitized.adRewardDailyLimit,
      updatedByUid: effectiveAdminUid,
      updatedAt: serverTimestamp(),
    });
    const auditPath = `adminAuditLog/${audit.logId}`;
    try {
      await setDoc(doc(db, 'adminAuditLog', audit.logId), {
        ...audit,
        createdAt: serverTimestamp(),
      });
    } catch (auditError) {
      logFirestoreError(auditError, OperationType.CREATE, auditPath);
    }
    return {
      ...sanitized,
      coinToCreditPackages: packagesList,
      updatedByUid: effectiveAdminUid,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToPlatformLedger(
  onUpdate: (entries: PlatformLedgerEntry[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'platformLedger';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as PlatformLedgerEntry)
        .sort(
          (a, b) =>
            extractAnyTimestampMs(b.createdAt, b.createdAtMs) -
            extractAnyTimestampMs(a.createdAt, a.createdAtMs)
        );
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToAdminAuditLog(
  onUpdate: (entries: AdminAuditLogEntry[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'adminAuditLog';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as AdminAuditLogEntry;
          return {
            ...data,
            createdAtMs: extractAnyTimestampMs(data.createdAt, data.createdAtMs),
          };
        })
        .sort(
          (a, b) =>
            extractAnyTimestampMs(b.createdAt, b.createdAtMs) -
            extractAnyTimestampMs(a.createdAt, a.createdAtMs)
        );
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToAllUsersAdmin(
  onUpdate: (users: AdminUserRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'users';
  // Query without orderBy('updatedAt') so docs missing updatedAt are still included
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const rows: AdminUserRecord[] = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const stats = (data.stats ?? {}) as Partial<AdminUserRecord['stats']>;
          return {
            uid: (data.uid as string) || d.id,
            name: (data.name as string) || 'Игрок',
            email: (data.email as string) || '',
            country: (data.country as string) || '',
            avatar: (data.avatar as AdminUserRecord['avatar']) ?? {
              type: 'preset',
              id: 'crown',
            },
            rating: typeof data.rating === 'number' ? data.rating : 1200,
            stats: {
              matchesPlayed: stats.matchesPlayed ?? 0,
              wins: stats.wins ?? 0,
              losses: stats.losses ?? 0,
              marsWins: stats.marsWins ?? 0,
              currentStreak: stats.currentStreak ?? 0,
              bestStreak: stats.bestStreak ?? 0,
            },
            isBanned: data.isBanned === true,
            bannedReason:
              typeof data.bannedReason === 'string' ? data.bannedReason : null,
            telegramId:
              typeof data.telegramId === 'number' || typeof data.telegramId === 'string'
                ? data.telegramId
                : null,
            authUid: typeof data.authUid === 'string' ? data.authUid : null,
            username: typeof data.username === 'string' ? data.username : null,
            firstName: typeof data.firstName === 'string' ? data.firstName : null,
            lastName: typeof data.lastName === 'string' ? data.lastName : null,
            languageCode:
              typeof data.languageCode === 'string' ? data.languageCode : null,
            provider: typeof data.provider === 'string' ? data.provider : null,
            createdAtMs: extractAnyTimestampMs(data.createdAt) || null,
            lastLoginAtMs: extractAnyTimestampMs(data.lastLoginAt) || null,
            lastSeenAtMs: extractAnyTimestampMs(data.lastSeenAt) || null,
            updatedAtMs: extractAnyTimestampMs(data.updatedAt) || null,
          };
        })
        .sort(
          (a, b) =>
            (b.updatedAtMs ?? b.lastLoginAtMs ?? b.createdAtMs ?? 0) -
            (a.updatedAtMs ?? a.lastLoginAtMs ?? a.createdAtMs ?? 0)
        );
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToAllWalletsAdmin(
  onUpdate: (wallets: WalletDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'wallets';
  // Query without orderBy('updatedAt') so docs missing updatedAt are still included
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as WalletDoc;
          return {
            ...data,
            uid: data.uid || d.id,
          };
        })
        .sort(
          (a, b) =>
            extractAnyTimestampMs(b.updatedAt, b.updatedAtMs) -
            extractAnyTimestampMs(a.updatedAt, a.updatedAtMs)
        );
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToAllRoomsAdmin(
  onUpdate: (rooms: FirestoreRoomDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'rooms';
  const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as FirestoreRoomDoc)
        .sort(
          (a, b) =>
            extractAnyTimestampMs(b.updatedAt, b.hostLastSeenMs) -
            extractAnyTimestampMs(a.updatedAt, a.hostLastSeenMs)
        );
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchPlayerTransactionsAdmin(
  uid: string
): Promise<WalletTransactionDoc[]> {
  const path = `wallets/${uid}/transactions`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'wallets', uid, 'transactions'),
        orderBy('createdAt', 'desc'),
        limit(100)
      )
    );
    return snap.docs
      .map((d) => d.data() as WalletTransactionDoc)
      .sort(
        (a, b) =>
          extractAnyTimestampMs(b.createdAt, b.createdAtMs) -
          extractAnyTimestampMs(a.createdAt, a.createdAtMs)
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminAdjustPlayerBalance(params: {
  targetUid: string;
  delta: number;
  comment: string;
  currency?: ShopCurrency;
}): Promise<WalletDoc> {
  const currency: ShopCurrency = params.currency === 'coins' ? 'coins' : 'credits';
  const delta = Math.round(params.delta);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('Укажите ненулевую сумму корректировки.');
  }
  const cleanComment = params.comment.trim().slice(0, 140);
  if (cleanComment.length < 3) {
    throw new Error('Укажите комментарий к корректировке (минимум 3 символа).');
  }

  const walletPath = `wallets/${params.targetUid}`;
  const walletRef = doc(db, 'wallets', params.targetUid);
  const userRef = doc(db, 'users', params.targetUid);
  const adminUid = auth.currentUser?.uid || 'admin';
  const adminEmail = auth.currentUser?.email ?? null;

  const WALLET_ALLOWED_KEYS = new Set([
    'uid',
    'balance',
    'frozen',
    'shopCoinsBalance',
    'lastRoomCode',
    'lastRequestId',
    'lastTxId',
    'lastAction',
    'createdAt',
    'updatedAt',
  ]);
  const WALLET_REQUIRED_KEYS = [
    'uid',
    'balance',
    'frozen',
    'lastAction',
    'createdAt',
    'updatedAt',
  ];
  const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
  const VALID_ROOM_CODE_RE = /^[A-Z0-9-]{4,16}$/;

  let diagWalletRaw: Record<string, unknown> | null = null;
  let diagMeta: Record<string, unknown> | null = null;

  try {
    return await runTransaction(db, async (tx) => {
      const [snap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      if (!snap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан.');
      }
      const rawWallet = snap.data() as Record<string, unknown>;
      diagWalletRaw = rawWallet;
      const wallet = rawWallet as unknown as WalletDoc;
      const currentBalance = Math.max(0, Math.floor(Number(wallet.balance) || 0));
      const txId = `adm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const txRef = doc(db, 'wallets', params.targetUid, 'transactions', txId);

      if (currency === 'coins') {
        const previousShopCoins = getShopCoinsBalance(wallet);
        const nextShopCoins = previousShopCoins + delta;
        if (nextShopCoins < 0) {
          throw new Error(
            `Недостаточно монет магазина для списания (доступно ${previousShopCoins} 🪙).`
          );
        }
        const audit = createAdminAuditLogPayload({
          action: 'balance_adjust',
          adminUid,
          adminEmail,
          targetUid: params.targetUid,
          details: `Монеты (coins) ${delta > 0 ? `+${delta}` : delta} 🪙 (было ${previousShopCoins}, стало ${nextShopCoins}): ${cleanComment}`,
          metadata: {
            currency: 'coins',
            delta,
            previousShopCoins,
            nextShopCoins,
            txId,
          },
        });

        const walletUpdate: Record<string, unknown> = {
          balance: currentBalance,
          shopCoinsBalance: nextShopCoins,
          lastRoomCode: null,
          lastTxId: txId,
          lastAction: 'admin_adjustment',
          updatedAt: serverTimestamp(),
        };
        if (rawWallet.frozen === undefined || rawWallet.frozen === null) {
          walletUpdate.frozen = 0;
        }

        diagMeta = {
          txId,
          walletUpdateKeys: Object.keys(walletUpdate),
          currentBalance,
          rawBalance: rawWallet.balance,
          rawFrozen: rawWallet.frozen,
          rawShopCoins: rawWallet.shopCoinsBalance,
          nextShopCoins,
          txDescLen: cleanComment.length,
          auditLogId: audit.logId,
          auditDetailsLen: audit.details.length,
        };

        tx.update(walletRef, walletUpdate);

        tx.set(txRef, {
          txId,
          uid: params.targetUid,
          type: 'admin_adjustment',
          currency: 'coins',
          amount: Math.abs(delta),
          signedDelta: delta,
          roomCode: null,
          stake: 0,
          pot: 0,
          rakeAmount: 0,
          balanceAfter: currentBalance,
          shopCoinsBalanceAfter: nextShopCoins,
          description: cleanComment,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(db, 'adminAuditLog', audit.logId), {
          ...audit,
          createdAt: serverTimestamp(),
        });

        return {
          ...wallet,
          balance: currentBalance,
          shopCoinsBalance: nextShopCoins,
          lastRoomCode: null,
          lastTxId: txId,
          lastAction: 'admin_adjustment',
          updatedAtMs: Date.now(),
        };
      }

      const nextBalance = currentBalance + delta;
      if (nextBalance < 0) {
        throw new Error(
          `Недостаточно доступных купюр для списания (доступно ${currentBalance} 💵).`
        );
      }
      const audit = createAdminAuditLogPayload({
        action: 'balance_adjust',
        adminUid,
        adminEmail,
        targetUid: params.targetUid,
        details: `Купюры (credits) ${delta > 0 ? `+${delta}` : delta} 💵 (было ${currentBalance}, стало ${nextBalance}): ${cleanComment}`,
        metadata: {
          currency: 'credits',
          delta,
          previousBalance: currentBalance,
          nextBalance,
          txId,
        },
      });

      const walletUpdate: Record<string, unknown> = {
        balance: nextBalance,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'admin_adjustment',
        updatedAt: serverTimestamp(),
      };
      if (rawWallet.frozen === undefined || rawWallet.frozen === null) {
        walletUpdate.frozen = 0;
      }

      diagMeta = {
        txId,
        walletUpdateKeys: Object.keys(walletUpdate),
        currentBalance,
        nextBalance,
        rawBalance: rawWallet.balance,
        rawFrozen: rawWallet.frozen,
        rawShopCoins: rawWallet.shopCoinsBalance,
        txDescLen: cleanComment.length,
        auditLogId: audit.logId,
        auditDetailsLen: audit.details.length,
        willUpdateUser: userSnap.exists(),
      };

      tx.update(walletRef, walletUpdate);

      // Keep legacy users/{uid}.coinsBalance synchronized strictly with betting credits (wallet.balance).
      if (userSnap.exists()) {
        tx.update(userRef, {
          coinsBalance: nextBalance,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(txRef, {
        txId,
        uid: params.targetUid,
        type: 'admin_adjustment',
        currency: 'credits',
        amount: Math.abs(delta),
        signedDelta: delta,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: cleanComment,
        createdAt: serverTimestamp(),
      });

      tx.set(doc(db, 'adminAuditLog', audit.logId), {
        ...audit,
        createdAt: serverTimestamp(),
      });

      return {
        ...wallet,
        balance: nextBalance,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'admin_adjustment',
        updatedAtMs: Date.now(),
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Недостаточно') ||
        error.message.includes('комментарий') ||
        error.message.includes('Кошелёк'))
    ) {
      throw error;
    }
    const code = extractFirestoreErrorCode(error);
    if (code === 'permission-denied') {
      const issues: string[] = [];
      let walletKeys: string[] = [];
      let unknownKeys: string[] = [];
      let missingKeys: string[] = [];
      let tokenEmail: unknown = null;
      let tokenEmailVerified: unknown = null;

      try {
        const tokenRes = await auth.currentUser?.getIdTokenResult();
        tokenEmail = tokenRes?.claims?.email ?? null;
        tokenEmailVerified = tokenRes?.claims?.email_verified ?? null;
      } catch {
        // ignore token inspection failure
      }

      if (tokenEmailVerified !== true) {
        issues.push(`token.email_verified=${String(tokenEmailVerified)}`);
      }
      if (!VALID_ID_RE.test(params.targetUid)) {
        issues.push(`invalid targetUid=${params.targetUid}`);
      }
      if (diagWalletRaw) {
        const raw = diagWalletRaw as Record<string, unknown>;
        walletKeys = Object.keys(raw);
        unknownKeys = walletKeys.filter((k) => !WALLET_ALLOWED_KEYS.has(k));
        missingKeys = WALLET_REQUIRED_KEYS.filter((k) => !(k in raw));
        if (unknownKeys.length > 0) {
          issues.push(`лишние поля в wallets/${params.targetUid}: ${unknownKeys.join(', ')}`);
        }
        if (missingKeys.length > 0) {
          issues.push(`нет полей в wallets/${params.targetUid}: ${missingKeys.join(', ')}`);
        }
        if (raw.uid !== params.targetUid) {
          issues.push(`wallet.uid (${String(raw.uid)}) != targetUid`);
        }
        if (typeof raw.balance !== 'number' || !Number.isInteger(raw.balance) || raw.balance < 0) {
          issues.push(`wallet.balance не int>=0 (${String(raw.balance)})`);
        }
        if (typeof raw.frozen !== 'number' || !Number.isInteger(raw.frozen) || raw.frozen < 0) {
          issues.push(`wallet.frozen не int>=0 (${String(raw.frozen)})`);
        }
        if (
          'shopCoinsBalance' in raw &&
          (typeof raw.shopCoinsBalance !== 'number' ||
            !Number.isInteger(raw.shopCoinsBalance) ||
            raw.shopCoinsBalance < 0)
        ) {
          issues.push(`wallet.shopCoinsBalance не int>=0 (${String(raw.shopCoinsBalance)})`);
        }
        if (
          'lastRoomCode' in raw &&
          raw.lastRoomCode !== null &&
          (typeof raw.lastRoomCode !== 'string' || !VALID_ROOM_CODE_RE.test(raw.lastRoomCode))
        ) {
          issues.push(`wallet.lastRoomCode invalid (${String(raw.lastRoomCode)})`);
        }
        if (
          'lastRequestId' in raw &&
          raw.lastRequestId !== null &&
          (typeof raw.lastRequestId !== 'string' || !VALID_ID_RE.test(raw.lastRequestId))
        ) {
          issues.push(`wallet.lastRequestId invalid (${String(raw.lastRequestId)})`);
        }
        if (
          'lastTxId' in raw &&
          raw.lastTxId !== null &&
          (typeof raw.lastTxId !== 'string' || !VALID_ID_RE.test(raw.lastTxId))
        ) {
          issues.push(`wallet.lastTxId invalid (${String(raw.lastTxId)})`);
        }
      }

      console.error('[adminAdjustPlayerBalance] permission-denied:', {
        targetUid: params.targetUid,
        currency,
        adminUid,
        adminEmail,
        tokenEmail,
        tokenEmailVerified,
        code,
        walletKeys,
        unknownKeys,
        missingKeys,
        issues,
        diagMeta,
      });

      if (issues.length > 0) {
        throw new Error(
          `Отказано Firestore (${currency}): обнаружена проблема данных/токена — ${issues.join('; ')}.`
        );
      }

      if (currency === 'coins') {
        throw new Error(
          `Отказано правилами Firestore при корректировке монет (coins). Документ wallets/${params.targetUid} соответствует схеме; проверьте в Firebase Console (inardi-df7fc → (default) → Rules), что опубликованы именно актуальные строки firestore.rules (612, 1517–1518, 1868) и нажата кнопка Publish.`
        );
      }
      throw new Error(
        `Отказано правилами Firestore при корректировке купюр (credits). Документ wallets/${params.targetUid} соответствует схеме; проверьте права администратора и публикацию актуальных правил firestore.rules.`
      );
    }
    handleFirestoreError(error, OperationType.UPDATE, walletPath);
  }
}

export async function adminSetPlayerBan(params: {
  targetUid: string;
  isBanned: boolean;
  reason?: string;
}): Promise<void> {
  const path = `users/${params.targetUid}`;
  const ref = doc(db, 'users', params.targetUid);
  const cleanReason = params.isBanned
    ? (params.reason ?? '').trim().slice(0, 200) || 'Нарушение правил платформы'
    : null;
  const adminUid = auth.currentUser?.uid || 'admin';
  const adminEmail = auth.currentUser?.email ?? null;
  const audit = createAdminAuditLogPayload({
    action: params.isBanned ? 'player_ban' : 'player_unban',
    adminUid,
    adminEmail,
    targetUid: params.targetUid,
    details: params.isBanned
      ? `Игрок заблокирован: ${cleanReason}`
      : 'Блокировка игрока снята',
    metadata: {
      isBanned: params.isBanned,
      reason: cleanReason,
    },
  });

  try {
    const batch = writeBatch(db);
    batch.update(ref, {
      isBanned: params.isBanned,
      bannedReason: cleanReason,
      bannedAt: params.isBanned ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'adminAuditLog', audit.logId), {
      ...audit,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminForceCloseRoom(roomCode: string): Promise<{
  refundedStake: boolean;
}> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const adminUid = auth.currentUser?.uid || 'admin';
  const adminEmail = auth.currentUser?.email ?? null;

  try {
    let refundedAny = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new Error('Комната не найдена или уже удалена.');
      }
      const existing = snap.data() as FirestoreRoomDoc;
      if (
        existing.status !== 'waiting' &&
        existing.status !== 'playing' &&
        existing.status !== 'round_over'
      ) {
        return;
      }

      const stake =
        typeof existing.stake === 'number' && Number.isFinite(existing.stake)
          ? Math.max(0, Math.floor(existing.stake))
          : 0;

      const hostUid = existing.hostUid;
      const guestUid = existing.guestUid;
      const hostWalletRef = hostUid ? doc(db, 'wallets', hostUid) : null;
      const guestWalletRef =
        guestUid && existing.status !== 'waiting'
          ? doc(db, 'wallets', guestUid)
          : null;

      let hostWallet: WalletDoc | null = null;
      let guestWallet: WalletDoc | null = null;

      if (stake > 0) {
        if (hostWalletRef) {
          const hostSnap = await tx.get(hostWalletRef);
          hostWallet = hostSnap.exists() ? (hostSnap.data() as WalletDoc) : null;
        }
        if (guestWalletRef) {
          const guestSnap = await tx.get(guestWalletRef);
          guestWallet = guestSnap.exists() ? (guestSnap.data() as WalletDoc) : null;
        }
      }

      tx.update(roomRef, {
        status: 'cancelled',
        closedByAdmin: true,
        payoutSettled: false,
        turnDeadline: null,
        turnStartedAt: null,
        turnStartedAtMs: null,
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (
        stake > 0 &&
        hostUid &&
        hostWalletRef &&
        hostWallet &&
        hostWallet.frozen >= stake
      ) {
        refundedAny = true;
        const hostRefundTxId = `${cleanCode}_refund_host`;
        const nextHostBalance = hostWallet.balance + stake;
        tx.update(hostWalletRef, {
          balance: nextHostBalance,
          frozen: hostWallet.frozen - stake,
          lastRoomCode: cleanCode,
          lastTxId: hostRefundTxId,
          lastAction: 'stake_refund',
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'wallets', hostUid, 'transactions', hostRefundTxId), {
          txId: hostRefundTxId,
          uid: hostUid,
          type: 'stake_refund',
          amount: stake,
          signedDelta: stake,
          roomCode: cleanCode,
          stake,
          pot: existing.pot ?? stake,
          rakeAmount: 0,
          balanceAfter: nextHostBalance,
          description: `Возврат ставки администратором (стол ${cleanCode})`,
          createdAt: serverTimestamp(),
        });
      }

      if (
        stake > 0 &&
        guestUid &&
        guestWalletRef &&
        guestWallet &&
        guestWallet.frozen >= stake
      ) {
        refundedAny = true;
        const guestRefundTxId = `${cleanCode}_refund_guest`;
        const nextGuestBalance = guestWallet.balance + stake;
        tx.update(guestWalletRef, {
          balance: nextGuestBalance,
          frozen: guestWallet.frozen - stake,
          lastRoomCode: cleanCode,
          lastTxId: guestRefundTxId,
          lastAction: 'stake_refund',
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'wallets', guestUid, 'transactions', guestRefundTxId), {
          txId: guestRefundTxId,
          uid: guestUid,
          type: 'stake_refund',
          amount: stake,
          signedDelta: stake,
          roomCode: cleanCode,
          stake,
          pot: existing.pot ?? stake * 2,
          rakeAmount: 0,
          balanceAfter: nextGuestBalance,
          description: `Возврат ставки администратором (стол ${cleanCode})`,
          createdAt: serverTimestamp(),
        });
      }

      const audit = createAdminAuditLogPayload({
        action: 'room_force_close',
        adminUid,
        adminEmail,
        roomCode: cleanCode,
        details: `Принудительное закрытие стола ${cleanCode} (ставка ${stake} 💵, возврат: ${refundedAny ? 'да' : 'нет'})`,
        metadata: {
          previousStatus: existing.status,
          stake,
          refundedStake: refundedAny,
        },
      });
      tx.set(doc(db, 'adminAuditLog', audit.logId), {
        ...audit,
        createdAt: serverTimestamp(),
      });
    });

    return { refundedStake: refundedAny };
  } catch (error) {
    if (error instanceof Error && error.message.includes('уже удалена')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, roomPath);
  }
}

export async function adminCleanupStaleRooms(roomCodes: string[]): Promise<{
  closed: number;
  refundedCount: number;
  errors: string[];
}> {
  let closed = 0;
  let refundedCount = 0;
  const errors: string[] = [];

  for (const code of roomCodes) {
    try {
      const res = await adminForceCloseRoom(code);
      closed += 1;
      if (res.refundedStake) refundedCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${code}: ${msg}`);
    }
  }

  return { closed, refundedCount, errors };
}

export async function adminForceRoomDice(params: {
  roomCode: string;
  die1: number;
  die2: number;
  adminUid: string;
  isAdmin: boolean;
  openingWinnerSide?: Player;
}): Promise<{
  boardState: GameState;
  adminDiceRoll: AdminDiceRollMeta;
}> {
  assertAdminDiceAccess(params.isAdmin);
  const d1 = validateDieValue(params.die1);
  const d2 = validateDieValue(params.die2);

  const cleanCode = normalizeRoomCode(params.roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
  const adminEmail = auth.currentUser?.email ?? null;

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new Error('Комната не найдена или уже удалена.');
      }

      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing') {
        throw new Error(
          'Задавать кубики можно только во время активного матча.'
        );
      }

      assertAdminDiceAllowedForStake(existing.stake ?? 0);

      const nextBoard = applyAdminForcedDiceToBoard(existing.boardState, d1, d2, {
        isAdmin: params.isAdmin,
        stake: existing.stake ?? 0,
        openingWinnerSide: params.openingWinnerSide,
      });

      const nowMs = Date.now();
      const meta = buildAdminDiceRollMeta(d1, d2, effectiveAdminUid, nowMs);
      const turnDurationSec =
        typeof existing.turnDurationSec === 'number' &&
        Number.isFinite(existing.turnDurationSec) &&
        existing.turnDurationSec > 0
          ? existing.turnDurationSec
          : DEFAULT_TURN_DURATION_SEC;

      const payload = {
        boardState: sanitizeBoardStateForFirestore(nextBoard),
        adminDiceRoll: meta,
        turnDeadline: Math.round(nowMs + turnDurationSec * 1000),
        turnStartedAt: serverTimestamp(),
        turnStartedAtMs: nowMs,
        lastMoveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const audit = createAdminAuditLogPayload({
        action: 'force_dice',
        adminUid: effectiveAdminUid,
        adminEmail,
        roomCode: cleanCode,
        details: `Выставлены кубики [${d1}, ${d2}] за бесплатным столом ${cleanCode} (${nextBoard.currentPlayer})`,
        metadata: {
          dice: [d1, d2],
          isDouble: d1 === d2,
          activePlayer: nextBoard.currentPlayer,
          turnNumber: nextBoard.turnNumber,
        },
        nowMs,
      });

      tx.update(roomRef, payload);
      tx.set(doc(db, 'adminAuditLog', audit.logId), {
        ...audit,
        createdAt: serverTimestamp(),
      });

      return {
        boardState: nextBoard,
        adminDiceRoll: meta,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Доступ запрещён') ||
        error.message.includes('платных столах') ||
        error.message.includes('Комната') ||
        error.message.includes('активного матча') ||
        error.message.includes('Раунд уже завершён') ||
        error.message.includes('Значение каждого кубика'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, roomPath);
  }
}
