import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  logFirestoreError,
} from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_EQUIPPED_SKINS,
  evaluateSkinPurchase,
  formatCredits,
  formatShopCoins,
  getRoomCreditsBalance,
  getShopCoinsBalance,
  getSkinCatalogItem,
  planCreditsToCoinsExchange,
} from '../game/skinShop';
import {
  EquippedSkinsState,
  LobbyTransportKind,
  OwnedSkinDoc,
  ShopCurrency,
  SkinCategory,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import {
  createInitialWalletDoc,
  readLocalTxMap,
  readLocalWalletMap,
  writeLocalTxMap,
  writeLocalWalletMap,
} from './walletService';
import { extractFirestoreErrorCode } from './walletLogic';

const LOCAL_OWNED_SKINS_KEY = 'narde_owned_skins_v1';
const LOCAL_EQUIPPED_SKINS_KEY = 'narde_equipped_skins_v1';

function readLocalOwnedSkinsMap(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_OWNED_SKINS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalOwnedSkinsMap(map: Record<string, string[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_OWNED_SKINS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

function readLocalEquippedSkinsMap(): Record<string, EquippedSkinsState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_EQUIPPED_SKINS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, EquippedSkinsState>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalEquippedSkinsMap(map: Record<string, EquippedSkinsState>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_EQUIPPED_SKINS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadLocalOwnedSkinIds(uid: string): string[] {
  const map = readLocalOwnedSkinsMap();
  const list = map[uid];
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
}

export function loadLocalEquippedSkins(uid: string): EquippedSkinsState {
  const map = readLocalEquippedSkinsMap();
  const raw = map[uid];
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_EQUIPPED_SKINS };
  return {
    board: typeof raw.board === 'string' && raw.board ? raw.board : DEFAULT_EQUIPPED_SKINS.board,
    checkers:
      typeof raw.checkers === 'string' && raw.checkers
        ? raw.checkers
        : DEFAULT_EQUIPPED_SKINS.checkers,
    dice: typeof raw.dice === 'string' && raw.dice ? raw.dice : DEFAULT_EQUIPPED_SKINS.dice,
  };
}

export function saveLocalEquippedSkins(uid: string, next: EquippedSkinsState): void {
  const map = readLocalEquippedSkinsMap();
  writeLocalEquippedSkinsMap({
    ...map,
    [uid]: {
      board: next.board,
      checkers: next.checkers,
      dice: next.dice,
    },
  });
}

function formatShopFirestoreError(error: unknown, fallback: string): string {
  const code = extractFirestoreErrorCode(error);
  if (code === 'permission-denied') {
    return 'Нет прав доступа для операции в магазине. Убедитесь, что актуальные правила firestore.rules опубликованы в Firebase Console для базы (default).';
  }
  if (code === 'unauthenticated') {
    return 'Сессия входа истекла. Перезапустите приложение и попробуйте снова.';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'Ошибка сети при обращении к магазину. Проверьте интернет и повторите попытку.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export async function fetchOwnedSkinIds(
  transport: LobbyTransportKind,
  uid: string,
  options?: { onPermissionDenied?: () => void; onSuccess?: () => void }
): Promise<string[]> {
  if (transport !== 'firebase') {
    options?.onSuccess?.();
    return loadLocalOwnedSkinIds(uid);
  }
  const path = `users/${uid}/ownedSkins`;
  try {
    const q = query(collection(db, 'users', uid, 'ownedSkins'), limit(100));
    const snap = await getDocs(q);
    const ids = snap.docs
      .map((d) => {
        const data = d.data() as Partial<OwnedSkinDoc>;
        return typeof data.skinId === 'string' && data.skinId ? data.skinId : d.id;
      })
      .filter((id) => Boolean(getSkinCatalogItem(id)));
    const localMap = readLocalOwnedSkinsMap();
    const deduped = Array.from(new Set(ids));
    writeLocalOwnedSkinsMap({ ...localMap, [uid]: deduped });
    options?.onSuccess?.();
    return deduped;
  } catch (error) {
    if (extractFirestoreErrorCode(error) === 'permission-denied') {
      options?.onPermissionDenied?.();
      console.warn(
        `[skinShop] Skipping cloud ownedSkins sync (${path}): permission-denied. Publish updated firestore.rules for database (default) to enable cloud skins.`
      );
      return loadLocalOwnedSkinIds(uid);
    }
    logFirestoreError(error, OperationType.LIST, path);
    return loadLocalOwnedSkinIds(uid);
  }
}

export interface PurchaseSkinResult {
  wallet: WalletDoc;
  skinId: string;
  priceCoins: number;
  ownedSkinIds: string[];
  tx: WalletTransactionDoc;
}

/**
 * Purchases a board/checker/dice skin strictly with yellow coins (`shopCoinsBalance`).
 * - Rejects `selectedCurrency !== 'coins'` immediately on the client and in Firestore rules.
 * - Never deducts or mutates `wallets/{uid}.balance` or `wallets/{uid}.frozen` (room stakes balance).
 */
export async function purchaseSkin(params: {
  transport: LobbyTransportKind;
  uid: string;
  skinId: string;
  selectedCurrency: ShopCurrency;
  ownedSkinIds: readonly string[];
}): Promise<PurchaseSkinResult> {
  const { transport, uid, skinId, selectedCurrency } = params;
  const item = getSkinCatalogItem(skinId);
  if (!item) {
    throw new Error('Товар не найден в каталоге магазина.');
  }

  // Hard currency gate BEFORE touching storage or Firestore
  if (selectedCurrency !== 'coins') {
    throw new Error(
      'Оплата скинов зелёными купюрами (credits) запрещена. Покупка тем оформления, шашек и заров доступна только за жёлтые монеты (coins).'
    );
  }

  const nowMs = Date.now();
  const txId = `skin_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const wallets = readLocalWalletMap();
    const wallet = wallets[uid] ?? createInitialWalletDoc(uid, nowMs);
    const roomCredits = getRoomCreditsBalance(wallet);
    const shopCoins = getShopCoinsBalance(wallet);

    const check = evaluateSkinPurchase({
      skinId,
      selectedCurrency,
      shopCoinsBalance: shopCoins,
      roomCreditsBalance: roomCredits,
      ownedSkinIds: params.ownedSkinIds,
    });
    if (!check.allowed) {
      throw new Error(check.message ?? 'Невозможно выполнить покупку.');
    }

    const nextShopCoins = shopCoins - item.priceCoins;
    const nextWallet: WalletDoc = {
      ...wallet,
      // STRICT INVARIANT: room/table credits balance and frozen are untouched
      balance: roomCredits,
      frozen: wallet.frozen,
      shopCoinsBalance: nextShopCoins,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'skin_purchase',
      updatedAtMs: nowMs,
    };

    const txDoc: WalletTransactionDoc = {
      txId,
      uid,
      type: 'skin_purchase',
      currency: 'coins',
      amount: item.priceCoins,
      signedDelta: -item.priceCoins,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: roomCredits, // Room balance unchanged!
      shopCoinsBalanceAfter: nextShopCoins,
      itemId: item.id,
      description: `Покупка скина «${item.name}»: -${formatShopCoins(item.priceCoins)}`.slice(0, 140),
      createdAtMs: nowMs,
    };

    const nextOwned = Array.from(new Set([...loadLocalOwnedSkinIds(uid), ...params.ownedSkinIds, item.id]));
    const ownedMap = readLocalOwnedSkinsMap();
    writeLocalOwnedSkinsMap({ ...ownedMap, [uid]: nextOwned });
    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    const txMap = readLocalTxMap();
    writeLocalTxMap({
      ...txMap,
      [uid]: [txDoc, ...(txMap[uid] ?? [])].slice(0, 100),
    });

    return {
      wallet: nextWallet,
      skinId: item.id,
      priceCoins: item.priceCoins,
      ownedSkinIds: nextOwned,
      tx: txDoc,
    };
  }

  const walletRef = doc(db, 'wallets', uid);
  const ownedSkinRef = doc(db, 'users', uid, 'ownedSkins', item.id);
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);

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
  let diagOwnedExists: boolean | null = null;
  let diagTxPayload: Record<string, unknown> | null = null;

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, ownedSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(ownedSkinRef),
      ]);
      diagOwnedExists = ownedSnap.exists();
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан. Подождите пару секунд и повторите.');
      }

      const rawWallet = walletSnap.data() as Record<string, unknown>;
      diagWalletRaw = rawWallet;
      const walletData = rawWallet as unknown as WalletDoc;
      const roomCredits = getRoomCreditsBalance(walletData);
      const shopCoins = getShopCoinsBalance(walletData);
      const frozen = Math.max(0, Math.floor(Number(walletData.frozen) || 0));

      const ownedSet = new Set(params.ownedSkinIds);
      if (ownedSnap.exists()) {
        ownedSet.add(item.id);
      }

      const check = evaluateSkinPurchase({
        skinId,
        selectedCurrency: 'coins',
        shopCoinsBalance: shopCoins,
        roomCreditsBalance: roomCredits,
        ownedSkinIds: ownedSet,
      });
      if (!check.allowed) {
        throw new Error(check.message ?? 'Невозможно выполнить покупку.');
      }

      const nextShopCoins = shopCoins - item.priceCoins;
      const description = `Покупка скина «${item.name}»: -${formatShopCoins(item.priceCoins)}`.slice(0, 140);

      diagTxPayload = {
        txId,
        skinId: item.id,
        category: item.category,
        priceCoins: item.priceCoins,
        roomCredits,
        frozen,
        shopCoinsBefore: shopCoins,
        nextShopCoins,
        descriptionLen: description.length,
      };

      // STRICT INVARIANT: `balance` and `frozen` are NEVER changed on skin purchase!
      tx.update(walletRef, {
        balance: roomCredits,
        frozen,
        shopCoinsBalance: nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'skin_purchase',
        updatedAt: serverTimestamp(),
      });

      tx.set(ownedSkinRef, {
        skinId: item.id,
        uid,
        category: item.category,
        currency: 'coins',
        priceCoins: item.priceCoins,
        txId,
        purchasedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        uid,
        type: 'skin_purchase',
        currency: 'coins',
        amount: item.priceCoins,
        signedDelta: -item.priceCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: roomCredits,
        shopCoinsBalanceAfter: nextShopCoins,
        itemId: item.id,
        description,
        createdAt: serverTimestamp(),
      });

      const nextOwned = Array.from(new Set([...ownedSet, item.id]));
      const nextWallet: WalletDoc = {
        ...walletData,
        balance: roomCredits,
        frozen,
        shopCoinsBalance: nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'skin_purchase',
        updatedAtMs: nowMs,
      };
      const txDoc: WalletTransactionDoc = {
        txId,
        uid,
        type: 'skin_purchase',
        currency: 'coins',
        amount: item.priceCoins,
        signedDelta: -item.priceCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: roomCredits,
        shopCoinsBalanceAfter: nextShopCoins,
        itemId: item.id,
        description,
        createdAtMs: nowMs,
      };

      const ownedMap = readLocalOwnedSkinsMap();
      writeLocalOwnedSkinsMap({ ...ownedMap, [uid]: nextOwned });

      return {
        wallet: nextWallet,
        skinId: item.id,
        priceCoins: item.priceCoins,
        ownedSkinIds: nextOwned,
        tx: txDoc,
      };
    });
  } catch (error) {
    const code = extractFirestoreErrorCode(error);
    if (!code && error instanceof Error) {
      throw error;
    }

    if (code === 'permission-denied') {
      const issues: string[] = [];
      let walletKeys: string[] = [];
      let unknownKeys: string[] = [];
      let missingKeys: string[] = [];
      let userIsBanned: unknown = null;

      if (diagOwnedExists === true) {
        issues.push(`ownedSkins/${item.id} уже существует`);
      }
      if (diagWalletRaw) {
        const raw = diagWalletRaw as Record<string, unknown>;
        walletKeys = Object.keys(raw);
        unknownKeys = walletKeys.filter((k) => !WALLET_ALLOWED_KEYS.has(k));
        missingKeys = WALLET_REQUIRED_KEYS.filter((k) => !(k in raw));
        if (unknownKeys.length > 0) {
          issues.push(`лишние поля в wallets/${uid}: ${unknownKeys.join(', ')}`);
        }
        if (missingKeys.length > 0) {
          issues.push(`нет полей в wallets/${uid}: ${missingKeys.join(', ')}`);
        }
        if (raw.uid !== uid) {
          issues.push(`wallet.uid (${String(raw.uid)}) != ${uid}`);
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

      let walletWireTypes: Record<string, string> | null = null;
      let ownedSkinsInCloud: Array<Record<string, unknown>> | null = null;
      let recentTxsInCloud: Array<Record<string, unknown>> | null = null;
      let walletSnapshotMeta: Record<string, unknown> | null = null;
      if (diagWalletRaw) {
        const raw = diagWalletRaw as Record<string, unknown>;
        walletSnapshotMeta = {
          lastAction: raw.lastAction ?? null,
          lastRoomCode: raw.lastRoomCode ?? null,
          lastRequestId: raw.lastRequestId ?? null,
          lastTxId: raw.lastTxId ?? null,
          createdAtType:
            raw.createdAt && typeof raw.createdAt === 'object' && 'seconds' in (raw.createdAt as object)
              ? 'timestamp'
              : typeof raw.createdAt,
          updatedAtType:
            raw.updatedAt && typeof raw.updatedAt === 'object' && 'seconds' in (raw.updatedAt as object)
              ? 'timestamp'
              : typeof raw.updatedAt,
        };
      }

      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (idToken) {
          const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;
          const headers = { Authorization: `Bearer ${idToken}` };
          const [walletResp, ownedResp, txsResp] = await Promise.all([
            fetch(`${base}/wallets/${encodeURIComponent(uid)}`, { headers }),
            fetch(`${base}/users/${encodeURIComponent(uid)}/ownedSkins?pageSize=20`, { headers }),
            fetch(`${base}/wallets/${encodeURIComponent(uid)}/transactions?pageSize=10`, { headers }),
          ]);
          if (walletResp.ok) {
            const json = (await walletResp.json()) as { fields?: Record<string, Record<string, unknown>> };
            if (json.fields && typeof json.fields === 'object') {
              walletWireTypes = {};
              for (const [k, v] of Object.entries(json.fields)) {
                const valueType = Object.keys(v)[0] ?? 'unknown';
                walletWireTypes[k] = valueType;
                if (
                  (k === 'shopCoinsBalance' || k === 'balance' || k === 'frozen') &&
                  valueType !== 'integerValue'
                ) {
                  issues.push(`wallets/${uid}.${k} имеет тип ${valueType} вместо integerValue`);
                }
                if (
                  (k === 'createdAt' || k === 'updatedAt') &&
                  valueType !== 'timestampValue'
                ) {
                  issues.push(`wallets/${uid}.${k} имеет тип ${valueType} вместо timestampValue`);
                }
              }
            }
          }
          if (ownedResp.ok) {
            const json = (await ownedResp.json()) as {
              documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
            };
            ownedSkinsInCloud = (json.documents ?? []).map((d) => {
              const id = d.name?.split('/').pop() ?? '';
              const f = d.fields ?? {};
              return {
                id,
                category: f.category?.stringValue ?? null,
                priceCoins: f.priceCoins?.integerValue ?? f.priceCoins?.doubleValue ?? null,
                currency: f.currency?.stringValue ?? null,
              };
            });
          }
          if (txsResp.ok) {
            const json = (await txsResp.json()) as {
              documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
            };
            recentTxsInCloud = (json.documents ?? []).map((d) => {
              const id = d.name?.split('/').pop() ?? '';
              const f = d.fields ?? {};
              return {
                id,
                type: f.type?.stringValue ?? null,
                itemId: f.itemId?.stringValue ?? null,
                currency: f.currency?.stringValue ?? null,
                amount: f.amount?.integerValue ?? f.amount?.doubleValue ?? null,
              };
            });
          }
        }
      } catch {
        // ignore secondary REST diagnostic failure
      }

      try {
        const userSnap = await getDoc(doc(db, 'users', uid));
        if (userSnap.exists()) {
          userIsBanned = userSnap.data()?.isBanned ?? false;
          if (userIsBanned === true) {
            issues.push(`users/${uid}.isBanned == true`);
          }
        }
      } catch {
        // ignore secondary diagnostic read failure
      }

      const diag = {
        uid,
        skinId: item.id,
        code,
        walletKeys,
        unknownKeys,
        missingKeys,
        walletWireTypes,
        walletSnapshotMeta,
        ownedSkinsInCloud,
        recentTxsInCloud,
        diagOwnedExists,
        userIsBanned,
        diagTxPayload,
        issues,
      };
      logFirestoreError(
        error,
        OperationType.WRITE,
        `wallets/${uid}+users/${uid}/ownedSkins/${item.id}`,
        diag
      );
      if (issues.length > 0) {
        throw new Error(
          `Отказано Firestore при покупке скина: ${issues.join('; ')}.`
        );
      }
      throw new Error(
        `Нет прав Firestore для покупки «${item.name}» (${item.id}). Все поля и типы кошелька валидны — замените файл правил целиком (от rules_version = '2'; до последней }) в Firebase Console (inardi-df7fc → (default) → Rules), включая skinPriceCoins/skinCategory, и нажмите Publish.`
      );
    }

    logFirestoreError(error, OperationType.WRITE, `wallets/${uid}+users/${uid}/ownedSkins/${item.id}`);
    throw new Error(formatShopFirestoreError(error, 'Не удалось завершить покупку скина.'));
  }
}

export interface ExchangeCreditsToCoinsResult {
  wallet: WalletDoc;
  creditsSpent: number;
  coinsReceived: number;
  tx: WalletTransactionDoc;
}

/**
 * Explicit user-initiated atomic exchange: green credits (`balance`) -> yellow coins (`shopCoinsBalance`).
 * This is NEVER invoked implicitly during a skin purchase.
 */
export async function exchangeCreditsToCoins(params: {
  transport: LobbyTransportKind;
  uid: string;
  amount: number;
}): Promise<ExchangeCreditsToCoinsResult> {
  const { transport, uid, amount } = params;
  const nowMs = Date.now();
  const txId = `exch_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const wallets = readLocalWalletMap();
    const wallet = wallets[uid] ?? createInitialWalletDoc(uid, nowMs);
    const plan = planCreditsToCoinsExchange({
      rawAmount: amount,
      currentRoomCredits: getRoomCreditsBalance(wallet),
      currentShopCoins: getShopCoinsBalance(wallet),
    });
    if (!plan.valid) {
      throw new Error(plan.error ?? 'Некорректная сумма обмена.');
    }

    const nextWallet: WalletDoc = {
      ...wallet,
      balance: plan.nextRoomCredits,
      frozen: wallet.frozen,
      shopCoinsBalance: plan.nextShopCoins,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'exchange_to_coins',
      updatedAtMs: nowMs,
    };

    const txDoc: WalletTransactionDoc = {
      txId,
      uid,
      type: 'currency_exchange',
      currency: 'credits',
      amount: plan.creditsToSpend,
      signedDelta: -plan.creditsToSpend,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: plan.nextRoomCredits,
      shopCoinsBalanceAfter: plan.nextShopCoins,
      itemId: null,
      description: `Обмен ${formatCredits(plan.creditsToSpend)} → ${formatShopCoins(plan.coinsToReceive)}`.slice(0, 140),
      createdAtMs: nowMs,
    };

    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    const txMap = readLocalTxMap();
    writeLocalTxMap({
      ...txMap,
      [uid]: [txDoc, ...(txMap[uid] ?? [])].slice(0, 100),
    });

    return {
      wallet: nextWallet,
      creditsSpent: plan.creditsToSpend,
      coinsReceived: plan.coinsToReceive,
      tx: txDoc,
    };
  }

  const walletRef = doc(db, 'wallets', uid);
  const userRef = doc(db, 'users', uid);
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан.');
      }
      if (!userSnap.exists()) {
        throw new Error('Профиль игрока не найден.');
      }

      const walletData = walletSnap.data() as WalletDoc;
      const frozen = Math.max(0, Math.floor(Number(walletData.frozen) || 0));
      const plan = planCreditsToCoinsExchange({
        rawAmount: amount,
        currentRoomCredits: getRoomCreditsBalance(walletData),
        currentShopCoins: getShopCoinsBalance(walletData),
      });
      if (!plan.valid) {
        throw new Error(plan.error ?? 'Некорректная сумма обмена.');
      }

      const description = `Обмен ${formatCredits(plan.creditsToSpend)} → ${formatShopCoins(plan.coinsToReceive)}`.slice(0, 140);

      tx.update(walletRef, {
        balance: plan.nextRoomCredits,
        frozen,
        shopCoinsBalance: plan.nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'exchange_to_coins',
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        coinsBalance: plan.nextRoomCredits,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        uid,
        type: 'currency_exchange',
        currency: 'credits',
        amount: plan.creditsToSpend,
        signedDelta: -plan.creditsToSpend,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: plan.nextRoomCredits,
        shopCoinsBalanceAfter: plan.nextShopCoins,
        itemId: null,
        description,
        createdAt: serverTimestamp(),
      });

      const nextWallet: WalletDoc = {
        ...walletData,
        balance: plan.nextRoomCredits,
        frozen,
        shopCoinsBalance: plan.nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'exchange_to_coins',
        updatedAtMs: nowMs,
      };
      const txDoc: WalletTransactionDoc = {
        txId,
        uid,
        type: 'currency_exchange',
        currency: 'credits',
        amount: plan.creditsToSpend,
        signedDelta: -plan.creditsToSpend,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: plan.nextRoomCredits,
        shopCoinsBalanceAfter: plan.nextShopCoins,
        itemId: null,
        description,
        createdAtMs: nowMs,
      };

      return {
        wallet: nextWallet,
        creditsSpent: plan.creditsToSpend,
        coinsReceived: plan.coinsToReceive,
        tx: txDoc,
      };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `wallets/${uid}+users/${uid}`);
    throw new Error(formatShopFirestoreError(error, 'Не удалось обменять купюры на монеты.'));
  }
}

export async function equipSkin(params: {
  transport: LobbyTransportKind;
  uid: string;
  category: SkinCategory;
  skinId: string;
  currentEquipped: EquippedSkinsState;
  ownedSkinIds: readonly string[];
}): Promise<EquippedSkinsState> {
  const item = getSkinCatalogItem(params.skinId);
  if (!item || item.category !== params.category) {
    throw new Error('Выбранный скин не найден в этой категории.');
  }
  const ownedSet = new Set(params.ownedSkinIds);
  if (!item.isDefault && !ownedSet.has(item.id)) {
    throw new Error('Сначала купите этот скин за жёлтые монеты (coins).');
  }

  const next: EquippedSkinsState = {
    ...params.currentEquipped,
    [params.category]: item.id,
  };
  saveLocalEquippedSkins(params.uid, next);

  if (params.transport === 'firebase') {
    const fieldName =
      params.category === 'board'
        ? 'equippedBoardSkinId'
        : params.category === 'checkers'
        ? 'equippedCheckerSkinId'
        : 'equippedDiceSkinId';
    try {
      await updateDoc(doc(db, 'users', params.uid), {
        [fieldName]: item.id,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      // Non-fatal: equipped choice stays applied locally even if remote rules haven't been published yet.
      if (extractFirestoreErrorCode(error) === 'permission-denied') {
        console.warn(
          `[skinShop] Equipped skin saved locally; cloud sync on users/${params.uid} awaits updated firestore.rules.`
        );
      } else {
        logFirestoreError(error, OperationType.UPDATE, `users/${params.uid}`);
      }
    }
  }

  return next;
}
