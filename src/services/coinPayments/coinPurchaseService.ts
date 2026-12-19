import {
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { OperationType, db, logFirestoreError } from '../../firebase';
import {
  formatShopCoins,
  getRoomCreditsBalance,
  getShopCoinsBalance,
} from '../../game/skinShop';
import {
  LobbyTransportKind,
  WalletDoc,
  WalletTransactionDoc,
} from '../../game/types';
import { submitDepositRequest } from '../cashierService';
import { loadPlayerProfile, savePlayerProfile } from '../profileService';
import { COIN_PACKS } from '../walletLogic';
import {
  createInitialWalletDoc,
  readLocalTxMap,
  readLocalWalletMap,
  writeLocalTxMap,
  writeLocalWalletMap,
} from '../walletService';
import { getCoinPaymentAdapter } from './paymentAdapters';
import {
  CoinOrderStatus,
  CoinPaymentCheckoutContext,
  CoinPaymentMethodId,
  CoinPurchaseOrder,
  CoinPurchasePack,
} from './types';

const COIN_ORDERS_STORAGE_KEY = 'narde_coin_orders_v1';

/**
 * Single source of truth for yellow coin (`coins`) purchase packages.
 * Kept separate from the fixed `coins -> credits` exchange grid.
 */
export const COIN_PURCHASE_PACKS: readonly CoinPurchasePack[] = COIN_PACKS.map(
  (p) => ({
    id: p.id,
    label: p.label,
    coins: p.coins,
    usdtPrice: p.usdtPrice,
    starsPrice: p.starsPrice,
    badge: p.badge,
  })
);

function generateCoinOrderId(): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 7);
  return `ord_${ts}_${rand}`;
}

export function buildCoinPurchaseTxId(orderId: string): string {
  const safe = orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return `cpur_${safe}`;
}

function readLocalOrdersMap(): Record<string, CoinPurchaseOrder[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(COIN_ORDERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, CoinPurchaseOrder[]>;
  } catch {
    return {};
  }
}

function writeLocalOrdersMap(map: Record<string, CoinPurchaseOrder[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COIN_ORDERS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function listCoinPurchaseOrders(uid: string): CoinPurchaseOrder[] {
  const all = readLocalOrdersMap();
  return (all[uid] ?? []).slice(0, 20);
}

function saveLocalOrder(order: CoinPurchaseOrder): CoinPurchaseOrder[] {
  const all = readLocalOrdersMap();
  const existing = all[order.uid] ?? [];
  const next = [
    order,
    ...existing.filter((item) => item.orderId !== order.orderId),
  ].slice(0, 20);
  writeLocalOrdersMap({ ...all, [order.uid]: next });
  return next;
}

export interface CreateCoinOrderResult {
  order: CoinPurchaseOrder;
  wallet?: WalletDoc;
  tx?: WalletTransactionDoc | null;
  creditedNow: boolean;
  message: string;
}

/**
 * Starts a coin purchase checkout via the selected payment adapter.
 * - `bank_transfer` (`coming_soon`) always rejects with zero charge and zero credit.
 * - In Firebase mode, active orders are persisted to `depositRequests` with `status: 'pending'`
 *   so an unverified client can NEVER self-mint real-money `shopCoinsBalance`.
 * - In local mode, returns the active checkout order so the user can test the full
 *   status-check → atomic idempotent credit flow.
 */
export async function createCoinPurchaseOrder(params: {
  packId: string;
  methodId: CoinPaymentMethodId;
  context: CoinPaymentCheckoutContext;
}): Promise<CreateCoinOrderResult> {
  const { packId, methodId, context } = params;
  const pack = COIN_PURCHASE_PACKS.find((p) => p.id === packId);
  if (!pack) {
    throw new Error('Выбранный пакет монет не найден.');
  }

  const adapter = getCoinPaymentAdapter(methodId);
  if (!adapter) {
    throw new Error('Выбранный способ оплаты не поддерживается.');
  }
  if (adapter.availability === 'coming_soon') {
    throw new Error(
      adapter.isAvailable(context).reason ??
        'Этот способ оплаты пока в разработке. Списание и начисление монет недоступны.'
    );
  }

  const availability = adapter.isAvailable(context);
  if (!availability.available) {
    throw new Error(availability.reason ?? 'Способ оплаты временно недоступен.');
  }

  const nowMs = context.nowMs ?? Date.now();
  const orderId = generateCoinOrderId();
  const quote = adapter.formatPrice(pack);

  const startRes = await adapter.startCheckout(
    {
      orderId,
      uid: context.uid,
      packId: pack.id,
      packLabel: pack.label,
      coinsAmount: pack.coins,
      priceAmount: quote.amount,
      priceCurrency: quote.currency,
    },
    context
  );

  if (!startRes.accepted) {
    throw new Error(startRes.message);
  }

  const order: CoinPurchaseOrder = {
    orderId,
    uid: context.uid,
    playerName: context.playerName,
    packId: pack.id,
    packLabel: pack.label,
    coinsAmount: pack.coins,
    methodId: adapter.id,
    priceAmount: quote.amount,
    priceCurrency: quote.currency,
    status: startRes.status,
    mode: context.transport === 'firebase' ? 'live_pending' : 'demo',
    providerRef: startRes.providerRef ?? null,
    tonAddress: startRes.tonAddress ?? null,
    tonMemo: startRes.tonMemo ?? null,
    tonDeepLink: startRes.tonDeepLink ?? null,
    starsInvoiceUrl: startRes.starsInvoiceUrl ?? null,
    statusMessage: startRes.message,
    creditedTxId: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  if (context.transport === 'firebase') {
    const depMethod =
      adapter.id === 'telegram_stars' ? 'telegram_stars' : 'ton_direct';
    const depRail = adapter.id === 'telegram_stars' ? 'stars' : 'usdt';
    const req = await submitDepositRequest({
      transport: 'firebase',
      uid: context.uid,
      playerName: context.playerName,
      playerEmail: context.playerEmail ?? null,
      amountCoins: pack.coins,
      method: depMethod,
      settlementRail: depRail,
      stubOnly: true,
      overrideQuote: {
        settlementRail: depRail,
        fiatChargeUsd: pack.usdtPrice,
        gatewayFeeUsd: 0,
        estimatedAssetAmount: quote.amount,
        estimatedAssetSymbol: depRail === 'stars' ? 'STARS' : 'USDT',
      },
    });
    order.providerRef = req.requestId;
  }

  saveLocalOrder(order);

  // If a native adapter already confirmed payment in local mode, credit atomically & idempotently.
  if (context.transport !== 'firebase' && startRes.status === 'confirmed') {
    const settled = creditLocalCoinOrderAtomically(order, nowMs);
    return {
      order: settled.order,
      wallet: settled.wallet,
      tx: settled.tx,
      creditedNow: settled.creditedNow,
      message: startRes.message,
    };
  }

  return {
    order,
    creditedNow: false,
    message: startRes.message,
  };
}

/**
 * Idempotent local crediting helper: never double-credits the same orderId.
 */
export function creditLocalCoinOrderAtomically(
  order: CoinPurchaseOrder,
  nowMs: number = Date.now()
): {
  order: CoinPurchaseOrder;
  wallet: WalletDoc;
  tx: WalletTransactionDoc | null;
  creditedNow: boolean;
} {
  const txId = buildCoinPurchaseTxId(order.orderId);
  const wallets = readLocalWalletMap();
  const wallet = wallets[order.uid] ?? createInitialWalletDoc(order.uid, nowMs);
  const txMap = readLocalTxMap();
  const userTxs = txMap[order.uid] ?? [];

  const existingTx = userTxs.find((t) => t.txId === txId);
  if (existingTx || order.creditedTxId === txId) {
    const updatedOrder: CoinPurchaseOrder = {
      ...order,
      status: 'confirmed',
      creditedTxId: txId,
      statusMessage: `Монеты (+${formatShopCoins(order.coinsAmount)}) уже начислены.`,
      updatedAtMs: nowMs,
    };
    saveLocalOrder(updatedOrder);
    return { order: updatedOrder, wallet, tx: existingTx ?? null, creditedNow: false };
  }

  const currentShopCoins = getShopCoinsBalance(wallet);
  const roomCredits = getRoomCreditsBalance(wallet);
  const nextShopCoins = currentShopCoins + order.coinsAmount;
  const description = `Покупка монет: «${order.packLabel}» (${order.priceAmount} ${order.priceCurrency})`.slice(
    0,
    140
  );

  const nextWallet: WalletDoc = {
    ...wallet,
    balance: roomCredits,
    frozen: wallet.frozen,
    shopCoinsBalance: nextShopCoins,
    lastRoomCode: null,
    lastTxId: txId,
    lastAction: 'coin_purchase',
    updatedAtMs: nowMs,
  };

  const txDoc: WalletTransactionDoc = {
    txId,
    uid: order.uid,
    type: 'coin_purchase',
    currency: 'coins',
    amount: order.coinsAmount,
    signedDelta: order.coinsAmount,
    roomCode: null,
    stake: 0,
    pot: 0,
    rakeAmount: 0,
    balanceAfter: roomCredits,
    shopCoinsBalanceAfter: nextShopCoins,
    itemId: order.packId,
    description,
    createdAtMs: nowMs,
  };

  writeLocalWalletMap({ ...wallets, [order.uid]: nextWallet });
  writeLocalTxMap({
    ...txMap,
    [order.uid]: [txDoc, ...userTxs].slice(0, 100),
  });

  const localProfile = loadPlayerProfile();
  if (localProfile.id === order.uid) {
    savePlayerProfile({
      ...localProfile,
      shopCoinsBalance: nextShopCoins,
    });
  }

  const updatedOrder: CoinPurchaseOrder = {
    ...order,
    status: 'confirmed',
    creditedTxId: txId,
    statusMessage: `Оплата подтверждена! Начислено +${formatShopCoins(order.coinsAmount)}.`,
    updatedAtMs: nowMs,
  };
  saveLocalOrder(updatedOrder);

  return { order: updatedOrder, wallet: nextWallet, tx: txDoc, creditedNow: true };
}

export interface VerifyCoinOrderResult {
  order: CoinPurchaseOrder;
  wallet?: WalletDoc;
  tx?: WalletTransactionDoc | null;
  creditedNow: boolean;
  message: string;
}

/**
 * Checks order status via the adapter.
 * When confirmed in local mode, atomically credits `wallets[uid].shopCoinsBalance`
 * using an idempotent `txId = cpur_<orderId>`.
 * In Firebase mode, returns current verification status without client-side self-minting.
 */
export async function verifyAndCreditCoinOrder(params: {
  order: CoinPurchaseOrder;
  context: CoinPaymentCheckoutContext;
}): Promise<VerifyCoinOrderResult> {
  const { order, context } = params;
  const adapter = getCoinPaymentAdapter(order.methodId);
  if (!adapter || adapter.availability === 'coming_soon') {
    throw new Error('Провайдер оплаты недоступен.');
  }

  const nowMs = context.nowMs ?? Date.now();
  const statusRes = await adapter.checkStatus(order, context);

  if (statusRes.paid && context.transport !== 'firebase') {
    const settled = creditLocalCoinOrderAtomically(
      {
        ...order,
        providerRef: statusRes.providerRef ?? order.providerRef ?? null,
      },
      nowMs
    );
    return {
      order: settled.order,
      wallet: settled.wallet,
      tx: settled.tx,
      creditedNow: settled.creditedNow,
      message: settled.creditedNow
        ? `Оплата подтверждена! Начислено +${formatShopCoins(order.coinsAmount)}.`
        : statusRes.message,
    };
  }

  const nextStatus: CoinOrderStatus = statusRes.paid
    ? 'pending_verification'
    : statusRes.status;
  const updatedOrder: CoinPurchaseOrder = {
    ...order,
    status: nextStatus,
    providerRef: statusRes.providerRef ?? order.providerRef ?? null,
    statusMessage: statusRes.message,
    updatedAtMs: nowMs,
  };
  saveLocalOrder(updatedOrder);

  return {
    order: updatedOrder,
    creditedNow: false,
    message: statusRes.message,
  };
}

export function cancelCoinPurchaseOrder(
  uid: string,
  orderId: string
): CoinPurchaseOrder | null {
  const list = listCoinPurchaseOrders(uid);
  const found = list.find((o) => o.orderId === orderId);
  if (!found || found.status === 'confirmed') return found ?? null;
  const updated: CoinPurchaseOrder = {
    ...found,
    status: 'cancelled',
    statusMessage: 'Заказ отменён пользователем.',
    updatedAtMs: Date.now(),
  };
  saveLocalOrder(updated);
  return updated;
}

/**
 * Admin/server-only atomic settlement transaction for crediting a verified coin purchase
 * to `wallets/{uid}.shopCoinsBalance` in Firestore.
 * Matches `firestore.rules` `isValidWalletCoinPurchaseConfirmUpdate` (gated by `isAdmin()`).
 */
export async function settleCoinPurchaseOrderAsAdmin(params: {
  transport: LobbyTransportKind;
  targetUid: string;
  orderId: string;
  packId: string;
  coinsAmount: number;
  description: string;
}): Promise<{ txId: string; shopCoinsBalanceAfter: number }> {
  const { transport, targetUid, orderId, packId, coinsAmount, description } = params;
  const safeCoins = Math.floor(coinsAmount);
  if (!Number.isFinite(safeCoins) || safeCoins <= 0) {
    throw new Error('Некорректное количество монет для начисления.');
  }
  const txId = buildCoinPurchaseTxId(orderId);

  if (transport !== 'firebase') {
    const mockOrder: CoinPurchaseOrder = {
      orderId,
      uid: targetUid,
      playerName: '',
      packId,
      packLabel: packId,
      coinsAmount: safeCoins,
      methodId: 'usdt_ton',
      priceAmount: 0,
      priceCurrency: 'USDT',
      status: 'pending_verification',
      mode: 'demo',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    const res = creditLocalCoinOrderAtomically(mockOrder);
    return { txId, shopCoinsBalanceAfter: getShopCoinsBalance(res.wallet) };
  }

  const walletRef = doc(db, 'wallets', targetUid);
  const txRef = doc(db, 'wallets', targetUid, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, existingTxSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(txRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан.');
      }
      const walletData = walletSnap.data() as WalletDoc;
      const currentShopCoins = getShopCoinsBalance(walletData);
      if (existingTxSnap.exists()) {
        return { txId, shopCoinsBalanceAfter: currentShopCoins };
      }

      const roomCredits = getRoomCreditsBalance(walletData);
      const frozen = Math.max(0, Math.floor(Number(walletData.frozen) || 0));
      const nextShopCoins = currentShopCoins + safeCoins;

      tx.update(walletRef, {
        balance: roomCredits,
        frozen,
        shopCoinsBalance: nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'coin_purchase',
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        uid: targetUid,
        type: 'coin_purchase',
        currency: 'coins',
        amount: safeCoins,
        signedDelta: safeCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: roomCredits,
        shopCoinsBalanceAfter: nextShopCoins,
        itemId: packId,
        description: description.slice(0, 140),
        createdAt: serverTimestamp(),
      });

      return { txId, shopCoinsBalanceAfter: nextShopCoins };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `wallets/${targetUid}/transactions/${txId}`);
    throw error;
  }
}
