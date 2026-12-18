import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  CashierDepositMethod,
  CashierSettlementRail,
  DepositRequestDoc,
  LobbyTransportKind,
  PayoutDestinationType,
  PayoutRequestDoc,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import { OperationType, auth, db, handleFirestoreError } from '../firebase';
import { createAdminAuditLogPayload, extractAnyTimestampMs } from './adminLogic';
import {
  PLATFORM_TON_DEPOSIT_ADDRESS,
  canTransitionPayoutStatus,
  generateCashierRequestId,
  generateTonDepositMemo,
  maskPayoutDestination,
  quoteDepositConversion,
  quoteWithdrawalPayout,
  validateDepositAmount,
  validateWithdrawalInput,
} from './cashierLogic';
import {
  ensureLocalWalletInStorage,
  notifyLocalWalletChanged,
  readLocalTxMap,
  readLocalWalletMap,
  writeLocalTxMap,
  writeLocalWalletMap,
} from './walletService';

const LOCAL_DEPOSITS_KEY = 'narde_deposits_v1';
const LOCAL_PAYOUTS_KEY = 'narde_payouts_v1';
const CASHIER_CHANNEL_NAME = 'narde_cashier_channel_v1';

const localCashierListeners = new Set<() => void>();
let cashierChannel: BroadcastChannel | null = null;

function getCashierBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!cashierChannel) {
    cashierChannel = new BroadcastChannel(CASHIER_CHANNEL_NAME);
    cashierChannel.onmessage = () => {
      localCashierListeners.forEach((cb) => cb());
    };
  }
  return cashierChannel;
}

function notifyLocalCashierChanged(): void {
  getCashierBroadcastChannel()?.postMessage({ type: 'cashier_updated', ts: Date.now() });
  localCashierListeners.forEach((cb) => cb());
}

function readLocalDeposits(): DepositRequestDoc[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_DEPOSITS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DepositRequestDoc[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalDeposits(rows: DepositRequestDoc[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_DEPOSITS_KEY, JSON.stringify(rows.slice(0, 200)));
    notifyLocalCashierChanged();
  } catch {
    // Ignore storage quota errors
  }
}

function readLocalPayouts(): PayoutRequestDoc[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_PAYOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PayoutRequestDoc[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPayouts(rows: PayoutRequestDoc[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_PAYOUTS_KEY, JSON.stringify(rows.slice(0, 200)));
    notifyLocalCashierChanged();
  } catch {
    // Ignore storage quota errors
  }
}

function appendLocalWalletTx(uid: string, tx: WalletTransactionDoc): void {
  const map = readLocalTxMap();
  const existing = map[uid] ?? [];
  if (existing.some((item) => item.txId === tx.txId)) return;
  writeLocalTxMap({
    ...map,
    [uid]: [tx, ...existing].slice(0, 100),
  });
}

function throwDepositValidationMessage(code: string): never {
  switch (code) {
    case 'invalid_integer':
      throw new Error('Введите целое число монет.');
    case 'min_deposit':
      throw new Error('Минимальная сумма пополнения — 5 🪙.');
    case 'max_deposit':
      throw new Error('Максимальная сумма одной заявки — 100 000 🪙.');
    default:
      throw new Error('Некорректная сумма пополнения.');
  }
}

function throwWithdrawValidationMessage(
  code: string,
  availableBalance: number
): never {
  switch (code) {
    case 'invalid_integer':
      throw new Error('Введите целое число монет.');
    case 'min_withdraw':
      throw new Error('Минимальная сумма вывода — 10 🪙.');
    case 'max_withdraw':
      throw new Error('Максимальная сумма одной заявки — 100 000 🪙.');
    case 'insufficient_available':
      throw new Error(
        `Недостаточно доступных монет для вывода (доступно ${Math.max(0, Math.floor(availableBalance))} 🪙).`
      );
    case 'invalid_destination':
      throw new Error('Укажите корректные реквизиты получателя (от 6 символов).');
    default:
      throw new Error('Некорректные параметры заявки на вывод.');
  }
}

export async function submitDepositRequest(params: {
  transport: LobbyTransportKind;
  uid: string;
  playerName: string;
  playerEmail?: string | null;
  amountCoins: number;
  method: CashierDepositMethod;
  settlementRail: CashierSettlementRail;
  stubOnly?: boolean;
  overrideQuote?: {
    settlementRail: CashierSettlementRail;
    fiatChargeUsd: number;
    gatewayFeeUsd: number;
    estimatedAssetAmount: number;
    estimatedAssetSymbol: 'TON' | 'USDT' | 'STARS';
  };
}): Promise<DepositRequestDoc> {
  const errCode = validateDepositAmount(params.amountCoins);
  if (errCode) {
    throwDepositValidationMessage(errCode);
  }

  const baseQuote = quoteDepositConversion({
    amountCoins: params.amountCoins,
    method: params.method,
    settlementRail: params.settlementRail,
  });
  const quote = params.overrideQuote
    ? {
        ...baseQuote,
        settlementRail: params.overrideQuote.settlementRail,
        totalChargeUsd: params.overrideQuote.fiatChargeUsd,
        gatewayFeeUsd: params.overrideQuote.gatewayFeeUsd,
        convertedAssetAmount: params.overrideQuote.estimatedAssetAmount,
        convertedAssetSymbol: params.overrideQuote.estimatedAssetSymbol,
      }
    : baseQuote;
  const requestId = generateCashierRequestId('dep');
  const cleanName = (params.playerName || 'Игрок').trim().slice(0, 32) || 'Игрок';
  const cleanEmail = params.playerEmail?.trim().slice(0, 128) || null;
  const isTonDirect = params.method === 'ton_direct';
  const tonAddress = isTonDirect ? PLATFORM_TON_DEPOSIT_ADDRESS : null;
  const memo = isTonDirect ? generateTonDepositMemo(params.uid) : null;
  const nowMs = Date.now();

  if (params.transport !== 'firebase') {
    if (params.stubOnly) {
      const stubDoc: DepositRequestDoc = {
        requestId,
        uid: params.uid,
        playerName: cleanName,
        playerEmail: cleanEmail,
        method: quote.method,
        settlementRail: quote.settlementRail,
        amountCoins: quote.amountCoins,
        fiatCurrency: 'USD',
        fiatChargeUsd: quote.totalChargeUsd,
        gatewayFeeUsd: quote.gatewayFeeUsd,
        estimatedAssetAmount: quote.convertedAssetAmount,
        estimatedAssetSymbol: quote.convertedAssetSymbol,
        tonAddress,
        memo,
        mode: 'preparatory',
        status: 'pending',
        adminNote: null,
        processedByUid: null,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };
      writeLocalDeposits([stubDoc, ...readLocalDeposits()]);
      return stubDoc;
    }

    const wallet = ensureLocalWalletInStorage(params.uid, nowMs);
    const nextBalance = wallet.balance + quote.amountCoins;
    const txId = `${requestId}_dep`;
    const nextWallet: WalletDoc = {
      ...wallet,
      balance: nextBalance,
      lastRoomCode: null,
      lastRequestId: requestId,
      lastTxId: txId,
      lastAction: 'deposit_confirm',
      updatedAtMs: nowMs,
    };
    const wallets = readLocalWalletMap();
    writeLocalWalletMap({ ...wallets, [params.uid]: nextWallet });
    appendLocalWalletTx(params.uid, {
      txId,
      uid: params.uid,
      type: 'deposit_confirm',
      amount: quote.amountCoins,
      signedDelta: quote.amountCoins,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: nextBalance,
      description: `Тестовое пополнение (${quote.method} → ${quote.convertedAssetAmount} ${quote.convertedAssetSymbol})`.slice(0, 140),
      createdAtMs: nowMs,
    });
    notifyLocalWalletChanged();

    const docData: DepositRequestDoc = {
      requestId,
      uid: params.uid,
      playerName: cleanName,
      playerEmail: cleanEmail,
      method: quote.method,
      settlementRail: quote.settlementRail,
      amountCoins: quote.amountCoins,
      fiatCurrency: 'USD',
      fiatChargeUsd: quote.totalChargeUsd,
      gatewayFeeUsd: quote.gatewayFeeUsd,
      estimatedAssetAmount: quote.convertedAssetAmount,
      estimatedAssetSymbol: quote.convertedAssetSymbol,
      tonAddress,
      memo,
      mode: 'demo',
      status: 'confirmed',
      adminNote: null,
      processedByUid: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    writeLocalDeposits([docData, ...readLocalDeposits()]);
    return docData;
  }

  const reqPath = `depositRequests/${requestId}`;
  const reqRef = doc(db, 'depositRequests', requestId);

  try {
    await runTransaction(db, async (tx) => {
      tx.set(reqRef, {
        requestId,
        uid: params.uid,
        playerName: cleanName,
        playerEmail: cleanEmail,
        method: quote.method,
        settlementRail: quote.settlementRail,
        amountCoins: quote.amountCoins,
        fiatCurrency: 'USD',
        fiatChargeUsd: quote.totalChargeUsd,
        gatewayFeeUsd: quote.gatewayFeeUsd,
        estimatedAssetAmount: quote.convertedAssetAmount,
        estimatedAssetSymbol: quote.convertedAssetSymbol,
        tonAddress,
        memo,
        mode: 'preparatory',
        status: 'pending',
        adminNote: null,
        processedByUid: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return {
      requestId,
      uid: params.uid,
      playerName: cleanName,
      playerEmail: cleanEmail,
      method: quote.method,
      settlementRail: quote.settlementRail,
      amountCoins: quote.amountCoins,
      fiatCurrency: 'USD',
      fiatChargeUsd: quote.totalChargeUsd,
      gatewayFeeUsd: quote.gatewayFeeUsd,
      estimatedAssetAmount: quote.convertedAssetAmount,
      estimatedAssetSymbol: quote.convertedAssetSymbol,
      tonAddress,
      memo,
      mode: 'preparatory',
      status: 'pending',
      adminNote: null,
      processedByUid: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, reqPath);
  }
}

export async function submitWithdrawalRequest(params: {
  transport: LobbyTransportKind;
  uid: string;
  playerName: string;
  playerEmail?: string | null;
  amountCoins: number;
  destinationType: PayoutDestinationType;
  destination: string;
}): Promise<PayoutRequestDoc> {
  const cleanDest = params.destination.trim().slice(0, 120);
  const requestId = generateCashierRequestId('wd');
  const txId = `${requestId}_hold`;
  const cleanName = (params.playerName || 'Игрок').trim().slice(0, 32) || 'Игрок';
  const cleanEmail = params.playerEmail?.trim().slice(0, 128) || null;
  const quote = quoteWithdrawalPayout({
    amountCoins: params.amountCoins,
    destinationType: params.destinationType,
  });
  const masked = maskPayoutDestination(cleanDest, params.destinationType);
  const nowMs = Date.now();

  if (params.transport !== 'firebase') {
    const currentWallet = ensureLocalWalletInStorage(params.uid, nowMs);
    const errCode = validateWithdrawalInput({
      amountCoins: params.amountCoins,
      availableBalance: currentWallet.balance,
      destinationType: params.destinationType,
      destination: cleanDest,
    });
    if (errCode) {
      throwWithdrawValidationMessage(errCode, currentWallet.balance);
    }

    const nextBalance = currentWallet.balance - quote.amountCoins;
    const nextFrozen = currentWallet.frozen + quote.amountCoins;
    const nextWallet: WalletDoc = {
      ...currentWallet,
      balance: nextBalance,
      frozen: nextFrozen,
      lastRoomCode: null,
      lastRequestId: requestId,
      lastTxId: txId,
      lastAction: 'withdraw_hold',
      updatedAtMs: nowMs,
    };
    const wallets = readLocalWalletMap();
    writeLocalWalletMap({ ...wallets, [params.uid]: nextWallet });
    appendLocalWalletTx(params.uid, {
      txId,
      uid: params.uid,
      type: 'withdraw_hold',
      amount: quote.amountCoins,
      signedDelta: -quote.amountCoins,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: nextBalance,
      description: `Заявка на вывод ${quote.amountCoins} 🪙 (${masked})`.slice(0, 140),
      createdAtMs: nowMs,
    });
    notifyLocalWalletChanged();

    const docData: PayoutRequestDoc = {
      requestId,
      uid: params.uid,
      playerName: cleanName,
      playerEmail: cleanEmail,
      method: params.destinationType,
      destination: cleanDest,
      destinationMasked: masked,
      amountCoins: quote.amountCoins,
      feeCoins: quote.feeCoins,
      netCoins: quote.netCoins,
      estimatedAssetAmount: quote.estimatedAssetAmount,
      estimatedAssetSymbol: quote.estimatedAssetSymbol,
      mode: 'demo',
      status: 'pending',
      adminNote: null,
      processedByUid: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    writeLocalPayouts([docData, ...readLocalPayouts()]);
    return docData;
  }

  const walletRef = doc(db, 'wallets', params.uid);
  const userRef = doc(db, 'users', params.uid);
  const payoutRef = doc(db, 'payoutRequests', requestId);
  const txRef = doc(db, 'wallets', params.uid, 'transactions', txId);
  const payoutPath = `payoutRequests/${requestId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      if (!walletSnap.exists()) {
        throwWithdrawValidationMessage('insufficient_available', 0);
      }
      const wallet = walletSnap.data() as WalletDoc;
      const errCode = validateWithdrawalInput({
        amountCoins: params.amountCoins,
        availableBalance: wallet.balance,
        destinationType: params.destinationType,
        destination: cleanDest,
      });
      if (errCode) {
        throwWithdrawValidationMessage(errCode, wallet.balance);
      }

      const nextBalance = wallet.balance - quote.amountCoins;
      const nextFrozen = wallet.frozen + quote.amountCoins;

      tx.set(payoutRef, {
        requestId,
        uid: params.uid,
        playerName: cleanName,
        playerEmail: cleanEmail,
        method: params.destinationType,
        destination: cleanDest,
        destinationMasked: masked,
        amountCoins: quote.amountCoins,
        feeCoins: quote.feeCoins,
        netCoins: quote.netCoins,
        estimatedAssetAmount: quote.estimatedAssetAmount,
        estimatedAssetSymbol: quote.estimatedAssetSymbol,
        mode: 'preparatory',
        status: 'pending',
        adminNote: null,
        processedByUid: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(walletRef, {
        balance: nextBalance,
        frozen: nextFrozen,
        lastRoomCode: null,
        lastRequestId: requestId,
        lastTxId: txId,
        lastAction: 'withdraw_hold',
        updatedAt: serverTimestamp(),
      });

      if (userSnap.exists()) {
        tx.update(userRef, {
          coinsBalance: nextBalance,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(txRef, {
        txId,
        uid: params.uid,
        type: 'withdraw_hold',
        amount: quote.amountCoins,
        signedDelta: -quote.amountCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: `Заморозка на вывод ${quote.amountCoins} 🪙 (${masked})`.slice(0, 140),
        createdAt: serverTimestamp(),
      });

      return {
        requestId,
        uid: params.uid,
        playerName: cleanName,
        playerEmail: cleanEmail,
        method: params.destinationType,
        destination: cleanDest,
        destinationMasked: masked,
        amountCoins: quote.amountCoins,
        feeCoins: quote.feeCoins,
        netCoins: quote.netCoins,
        estimatedAssetAmount: quote.estimatedAssetAmount,
        estimatedAssetSymbol: quote.estimatedAssetSymbol,
        mode: 'preparatory',
        status: 'pending',
        adminNote: null,
        processedByUid: null,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Минимальная') ||
        error.message.includes('Максимальная') ||
        error.message.includes('Недостаточно') ||
        error.message.includes('Введите') ||
        error.message.includes('Укажите'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, payoutPath);
  }
}

export function subscribeToUserDeposits(
  transport: LobbyTransportKind,
  uid: string,
  onUpdate: (rows: DepositRequestDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (transport !== 'firebase') {
    const emit = () => {
      const rows = readLocalDeposits()
        .filter((r) => r.uid === uid)
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
      onUpdate(rows);
    };
    emit();
    localCashierListeners.add(emit);
    getCashierBroadcastChannel();
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_DEPOSITS_KEY) emit();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }
    return () => {
      localCashierListeners.delete(emit);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  const path = 'depositRequests';
  const q = query(collection(db, path), where('uid', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as DepositRequestDoc;
          return {
            ...data,
            createdAtMs: extractAnyTimestampMs(data.createdAt, data.createdAtMs),
            updatedAtMs: extractAnyTimestampMs(data.updatedAt, data.updatedAtMs),
          };
        })
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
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

export function subscribeToUserPayouts(
  transport: LobbyTransportKind,
  uid: string,
  onUpdate: (rows: PayoutRequestDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (transport !== 'firebase') {
    const emit = () => {
      const rows = readLocalPayouts()
        .filter((r) => r.uid === uid)
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
      onUpdate(rows);
    };
    emit();
    localCashierListeners.add(emit);
    getCashierBroadcastChannel();
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_PAYOUTS_KEY) emit();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }
    return () => {
      localCashierListeners.delete(emit);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  const path = 'payoutRequests';
  const q = query(collection(db, path), where('uid', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as PayoutRequestDoc;
          return {
            ...data,
            createdAtMs: extractAnyTimestampMs(data.createdAt, data.createdAtMs),
            updatedAtMs: extractAnyTimestampMs(data.updatedAt, data.updatedAtMs),
          };
        })
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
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

export function subscribeToAllPayoutsAdmin(
  onUpdate: (rows: PayoutRequestDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'payoutRequests';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as PayoutRequestDoc;
          return {
            ...data,
            createdAtMs: extractAnyTimestampMs(data.createdAt, data.createdAtMs),
            updatedAtMs: extractAnyTimestampMs(data.updatedAt, data.updatedAtMs),
          };
        })
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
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

export function subscribeToAllDepositsAdmin(
  onUpdate: (rows: DepositRequestDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'depositRequests';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as DepositRequestDoc;
          return {
            ...data,
            createdAtMs: extractAnyTimestampMs(data.createdAt, data.createdAtMs),
            updatedAtMs: extractAnyTimestampMs(data.updatedAt, data.updatedAtMs),
          };
        })
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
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

export async function adminProcessPayoutRequest(params: {
  requestId: string;
  nextStatus: 'approved' | 'paid' | 'rejected';
  adminNote?: string;
}): Promise<void> {
  const reqPath = `payoutRequests/${params.requestId}`;
  const reqRef = doc(db, 'payoutRequests', params.requestId);
  const adminUid = auth.currentUser?.uid || 'admin';
  const adminEmail = auth.currentUser?.email ?? null;
  const cleanNote = params.adminNote?.trim().slice(0, 200) || null;

  try {
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('Заявка на вывод не найдена.');
      }
      const existing = reqSnap.data() as PayoutRequestDoc;
      if (!canTransitionPayoutStatus(existing.status, params.nextStatus)) {
        throw new Error(
          `Невозможно перевести заявку из статуса "${existing.status}" в "${params.nextStatus}".`
        );
      }

      if (params.nextStatus === 'approved') {
        tx.update(reqRef, {
          status: 'approved',
          adminNote: cleanNote,
          processedByUid: adminUid,
          updatedAt: serverTimestamp(),
        });
        const audit = createAdminAuditLogPayload({
          action: 'payout_approve',
          adminUid,
          adminEmail,
          targetUid: existing.uid,
          details: `Одобрена заявка на вывод ${existing.amountCoins} 🪙 (${existing.destinationMasked})${cleanNote ? `: ${cleanNote}` : ''}`,
          metadata: {
            requestId: existing.requestId,
            amountCoins: existing.amountCoins,
            method: existing.method,
          },
        });
        tx.set(doc(db, 'adminAuditLog', audit.logId), {
          ...audit,
          createdAt: serverTimestamp(),
        });
        return;
      }

      const walletRef = doc(db, 'wallets', existing.uid);
      const userRef = doc(db, 'users', existing.uid);
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк пользователя не найден.');
      }
      const wallet = walletSnap.data() as WalletDoc;
      if (wallet.frozen < existing.amountCoins) {
        throw new Error(
          `В резерве кошелька недостаточно средств (${wallet.frozen} < ${existing.amountCoins}).`
        );
      }

      if (params.nextStatus === 'paid') {
        const txId = `${existing.requestId}_paid`;
        const nextFrozen = wallet.frozen - existing.amountCoins;

        tx.update(reqRef, {
          status: 'paid',
          adminNote: cleanNote,
          processedByUid: adminUid,
          updatedAt: serverTimestamp(),
        });
        tx.update(walletRef, {
          balance: wallet.balance,
          frozen: nextFrozen,
          lastRoomCode: null,
          lastRequestId: existing.requestId,
          lastTxId: txId,
          lastAction: 'withdraw_paid',
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'wallets', existing.uid, 'transactions', txId), {
          txId,
          uid: existing.uid,
          type: 'withdraw_paid',
          amount: existing.amountCoins,
          signedDelta: 0,
          roomCode: null,
          stake: 0,
          pot: 0,
          rakeAmount: 0,
          balanceAfter: wallet.balance,
          description: `Выплата выполнена (${existing.netCoins} 🪙 → ${existing.estimatedAssetAmount} ${existing.estimatedAssetSymbol})`.slice(0, 140),
          createdAt: serverTimestamp(),
        });
        const audit = createAdminAuditLogPayload({
          action: 'payout_paid',
          adminUid,
          adminEmail,
          targetUid: existing.uid,
          details: `Выплачена заявка ${existing.amountCoins} 🪙 (чистыми ${existing.netCoins} 🪙 → ${existing.estimatedAssetAmount} ${existing.estimatedAssetSymbol})`,
          metadata: {
            requestId: existing.requestId,
            amountCoins: existing.amountCoins,
            netCoins: existing.netCoins,
          },
        });
        tx.set(doc(db, 'adminAuditLog', audit.logId), {
          ...audit,
          createdAt: serverTimestamp(),
        });
        return;
      }

      // rejected -> refund coins from frozen back to available balance
      const txId = `${existing.requestId}_refund`;
      const nextBalance = wallet.balance + existing.amountCoins;
      const nextFrozen = wallet.frozen - existing.amountCoins;

      tx.update(reqRef, {
        status: 'rejected',
        adminNote: cleanNote,
        processedByUid: adminUid,
        updatedAt: serverTimestamp(),
      });
      tx.update(walletRef, {
        balance: nextBalance,
        frozen: nextFrozen,
        lastRoomCode: null,
        lastRequestId: existing.requestId,
        lastTxId: txId,
        lastAction: 'withdraw_refund',
        updatedAt: serverTimestamp(),
      });
      if (userSnap.exists()) {
        tx.update(userRef, {
          coinsBalance: nextBalance,
          updatedAt: serverTimestamp(),
        });
      }
      tx.set(doc(db, 'wallets', existing.uid, 'transactions', txId), {
        txId,
        uid: existing.uid,
        type: 'withdraw_refund',
        amount: existing.amountCoins,
        signedDelta: existing.amountCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: `Возврат отклонённого вывода ${existing.amountCoins} 🪙${cleanNote ? `: ${cleanNote}` : ''}`.slice(0, 140),
        createdAt: serverTimestamp(),
      });
      const audit = createAdminAuditLogPayload({
        action: 'payout_reject',
        adminUid,
        adminEmail,
        targetUid: existing.uid,
        details: `Отклонён вывод ${existing.amountCoins} 🪙, средства возвращены игроку${cleanNote ? `: ${cleanNote}` : ''}`,
        metadata: {
          requestId: existing.requestId,
          amountCoins: existing.amountCoins,
        },
      });
      tx.set(doc(db, 'adminAuditLog', audit.logId), {
        ...audit,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('не найдена') ||
        error.message.includes('не найден') ||
        error.message.includes('Невозможно') ||
        error.message.includes('резерве'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, reqPath);
  }
}

export async function adminProcessDepositRequest(params: {
  requestId: string;
  nextStatus: 'confirmed' | 'rejected';
  adminNote?: string;
}): Promise<void> {
  const reqPath = `depositRequests/${params.requestId}`;
  const reqRef = doc(db, 'depositRequests', params.requestId);
  const adminUid = auth.currentUser?.uid || 'admin';
  const adminEmail = auth.currentUser?.email ?? null;
  const cleanNote = params.adminNote?.trim().slice(0, 200) || null;

  try {
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('Заявка на пополнение не найдена.');
      }
      const existing = reqSnap.data() as DepositRequestDoc;
      if (existing.status !== 'pending') {
        throw new Error('Заявка на пополнение уже обработана.');
      }

      if (params.nextStatus === 'rejected') {
        tx.update(reqRef, {
          status: 'rejected',
          adminNote: cleanNote,
          processedByUid: adminUid,
          updatedAt: serverTimestamp(),
        });
        const audit = createAdminAuditLogPayload({
          action: 'deposit_reject',
          adminUid,
          adminEmail,
          targetUid: existing.uid,
          details: `Отклонена заявка на пополнение ${existing.amountCoins} 🪙 (${existing.method})${cleanNote ? `: ${cleanNote}` : ''}`,
          metadata: {
            requestId: existing.requestId,
            amountCoins: existing.amountCoins,
          },
        });
        tx.set(doc(db, 'adminAuditLog', audit.logId), {
          ...audit,
          createdAt: serverTimestamp(),
        });
        return;
      }

      const walletRef = doc(db, 'wallets', existing.uid);
      const userRef = doc(db, 'users', existing.uid);
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк пользователя ещё не инициализирован.');
      }
      const wallet = walletSnap.data() as WalletDoc;
      const nextBalance = wallet.balance + existing.amountCoins;
      const txId = `${existing.requestId}_dep`;

      tx.update(reqRef, {
        status: 'confirmed',
        adminNote: cleanNote,
        processedByUid: adminUid,
        updatedAt: serverTimestamp(),
      });
      tx.update(walletRef, {
        balance: nextBalance,
        frozen: wallet.frozen,
        lastRoomCode: null,
        lastRequestId: existing.requestId,
        lastTxId: txId,
        lastAction: 'deposit_confirm',
        updatedAt: serverTimestamp(),
      });
      if (userSnap.exists()) {
        tx.update(userRef, {
          coinsBalance: nextBalance,
          updatedAt: serverTimestamp(),
        });
      }
      tx.set(doc(db, 'wallets', existing.uid, 'transactions', txId), {
        txId,
        uid: existing.uid,
        type: 'deposit_confirm',
        amount: existing.amountCoins,
        signedDelta: existing.amountCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: `Зачисление кассы +${existing.amountCoins} 🪙 (${existing.method} → ${existing.estimatedAssetAmount} ${existing.estimatedAssetSymbol})`.slice(0, 140),
        createdAt: serverTimestamp(),
      });
      const audit = createAdminAuditLogPayload({
        action: 'deposit_confirm',
        adminUid,
        adminEmail,
        targetUid: existing.uid,
        details: `Зачислено пополнение +${existing.amountCoins} 🪙 (${existing.method}, ${existing.estimatedAssetAmount} ${existing.estimatedAssetSymbol})`,
        metadata: {
          requestId: existing.requestId,
          amountCoins: existing.amountCoins,
          method: existing.method,
        },
      });
      tx.set(doc(db, 'adminAuditLog', audit.logId), {
        ...audit,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('не найдена') ||
        error.message.includes('обработана') ||
        error.message.includes('инициализирован'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, reqPath);
  }
}
