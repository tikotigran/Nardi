import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  logFirestoreError,
} from '../firebase';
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

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, ownedSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(ownedSkinRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан. Подождите пару секунд и повторите.');
      }

      const walletData = walletSnap.data() as WalletDoc;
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
