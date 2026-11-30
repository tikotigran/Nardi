import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  LobbyTransportKind,
  WalletDoc,
  WalletTransactionDoc,
  WalletTransactionType,
} from '../game/types';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  DEFAULT_RAKE_PERCENT,
  FAUCET_AMOUNT,
  FAUCET_THRESHOLD,
  INITIAL_WALLET_BALANCE,
  calculateMatchSettlement,
  formatCoins,
} from './walletLogic';

const LOCAL_WALLETS_KEY = 'narde_wallets_v1';
const LOCAL_WALLET_TXS_KEY = 'narde_wallet_txs_v1';
const WALLET_CHANNEL_NAME = 'narde_wallet_channel_v1';

const localWalletListeners = new Set<() => void>();
let walletChannel: BroadcastChannel | null = null;

function getWalletBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!walletChannel) {
    walletChannel = new BroadcastChannel(WALLET_CHANNEL_NAME);
    walletChannel.onmessage = () => {
      localWalletListeners.forEach((cb) => cb());
    };
  }
  return walletChannel;
}

export function notifyLocalWalletChanged(): void {
  getWalletBroadcastChannel()?.postMessage({ type: 'wallet_updated', ts: Date.now() });
  localWalletListeners.forEach((cb) => cb());
}

export function readLocalWalletMap(): Record<string, WalletDoc> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_WALLETS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, WalletDoc>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalWalletMap(map: Record<string, WalletDoc>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_WALLETS_KEY, JSON.stringify(map));
    notifyLocalWalletChanged();
  } catch {
    // Ignore storage quota errors
  }
}

export function readLocalTxMap(): Record<string, WalletTransactionDoc[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_WALLET_TXS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, WalletTransactionDoc[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalTxMap(map: Record<string, WalletTransactionDoc[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_WALLET_TXS_KEY, JSON.stringify(map));
    notifyLocalWalletChanged();
  } catch {
    // Ignore storage quota errors
  }
}

export function createInitialWalletDoc(uid: string, nowMs: number = Date.now()): WalletDoc {
  return {
    uid,
    balance: INITIAL_WALLET_BALANCE,
    frozen: 0,
    lastRoomCode: null,
    lastTxId: `init_${uid}`,
    lastAction: 'init',
    updatedAtMs: nowMs,
  };
}

export function createInitialBonusTx(
  uid: string,
  nowMs: number = Date.now()
): WalletTransactionDoc {
  return {
    txId: `init_${uid}`,
    uid,
    type: 'initial_bonus',
    amount: INITIAL_WALLET_BALANCE,
    signedDelta: INITIAL_WALLET_BALANCE,
    roomCode: null,
    stake: 0,
    pot: 0,
    rakeAmount: 0,
    balanceAfter: INITIAL_WALLET_BALANCE,
    description: 'Стартовый баланс игрока',
    createdAtMs: nowMs,
  };
}

function appendLocalTx(
  txMap: Record<string, WalletTransactionDoc[]>,
  uid: string,
  tx: WalletTransactionDoc
): Record<string, WalletTransactionDoc[]> {
  const existing = txMap[uid] ?? [];
  if (existing.some((item) => item.txId === tx.txId)) {
    return txMap;
  }
  return {
    ...txMap,
    [uid]: [tx, ...existing].slice(0, 100),
  };
}

export function ensureLocalWalletInStorage(
  uid: string,
  nowMs: number = Date.now()
): WalletDoc {
  const wallets = readLocalWalletMap();
  if (wallets[uid]) {
    return wallets[uid];
  }
  const initial = createInitialWalletDoc(uid, nowMs);
  const txs = readLocalTxMap();
  const nextTxs = appendLocalTx(txs, uid, createInitialBonusTx(uid, nowMs));
  writeLocalWalletMap({ ...wallets, [uid]: initial });
  writeLocalTxMap(nextTxs);
  return initial;
}

export function lockLocalWalletStake(params: {
  uid: string;
  stake: number;
  roomCode: string;
  role: 'host' | 'guest';
  nowMs?: number;
}): WalletDoc {
  const nowMs = params.nowMs ?? Date.now();
  const stake = Math.floor(params.stake);
  const current = ensureLocalWalletInStorage(params.uid, nowMs);
  if (stake <= 0) return current;
  if (current.balance < stake) {
    throw new Error(
      `Недостаточно монет на балансе. Нужно ${formatCoins(stake)}, доступно ${formatCoins(current.balance)}.`
    );
  }
  const txId = `${params.roomCode}_lock_${params.role}`;
  const nextWallet: WalletDoc = {
    ...current,
    balance: current.balance - stake,
    frozen: current.frozen + stake,
    lastRoomCode: params.roomCode,
    lastTxId: txId,
    lastAction: params.role === 'host' ? 'stake_lock_host' : 'stake_lock_guest',
    updatedAtMs: nowMs,
  };
  const wallets = readLocalWalletMap();
  writeLocalWalletMap({ ...wallets, [params.uid]: nextWallet });
  const txs = readLocalTxMap();
  writeLocalTxMap(
    appendLocalTx(txs, params.uid, {
      txId,
      uid: params.uid,
      type: 'stake_lock',
      amount: stake,
      signedDelta: -stake,
      roomCode: params.roomCode,
      stake,
      pot: params.role === 'host' ? stake : stake * 2,
      rakeAmount: 0,
      balanceAfter: nextWallet.balance,
      description: `Ставка за стол ${params.roomCode}`,
      createdAtMs: nowMs,
    })
  );
  return nextWallet;
}

export function refundLocalWalletStake(params: {
  uid: string;
  stake: number;
  roomCode: string;
  nowMs?: number;
}): void {
  const nowMs = params.nowMs ?? Date.now();
  const stake = Math.floor(params.stake);
  if (stake <= 0) return;
  const wallets = readLocalWalletMap();
  const current = wallets[params.uid] ?? ensureLocalWalletInStorage(params.uid, nowMs);
  const txId = `${params.roomCode}_refund`;
  const existingTxs = readLocalTxMap()[params.uid] ?? [];
  if (existingTxs.some((t) => t.txId === txId)) return;

  const refundAmount = Math.min(stake, Math.max(0, current.frozen));
  const nextWallet: WalletDoc = {
    ...current,
    balance: current.balance + refundAmount,
    frozen: Math.max(0, current.frozen - refundAmount),
    lastRoomCode: params.roomCode,
    lastTxId: txId,
    lastAction: 'stake_refund',
    updatedAtMs: nowMs,
  };
  writeLocalWalletMap({ ...wallets, [params.uid]: nextWallet });
  const txs = readLocalTxMap();
  writeLocalTxMap(
    appendLocalTx(txs, params.uid, {
      txId,
      uid: params.uid,
      type: 'stake_refund',
      amount: refundAmount,
      signedDelta: refundAmount,
      roomCode: params.roomCode,
      stake,
      pot: stake,
      rakeAmount: 0,
      balanceAfter: nextWallet.balance,
      description: `Возврат ставки (стол ${params.roomCode} отменён)`,
      createdAtMs: nowMs,
    })
  );
}

export function settleLocalMatchWallets(params: {
  roomCode: string;
  winnerUid: string;
  loserUid: string;
  stake: number;
  pot: number;
  rakePercent?: number;
  nowMs?: number;
}): { rake: number; winAmount: number } {
  const nowMs = params.nowMs ?? Date.now();
  const stake = Math.floor(params.stake);
  const pot = Math.floor(params.pot);
  const rakePercent = params.rakePercent ?? DEFAULT_RAKE_PERCENT;
  const { rake, winAmount } = calculateMatchSettlement(pot, rakePercent);

  if (stake <= 0 || pot <= 0) {
    return { rake: 0, winAmount: 0 };
  }

  const wallets = readLocalWalletMap();
  const txs = readLocalTxMap();

  const winTxId = `${params.roomCode}_win`;
  const rakeTxId = `${params.roomCode}_rake`;
  const lossTxId = `${params.roomCode}_loss`;

  let nextWallets = { ...wallets };
  let nextTxs = { ...txs };

  const winnerWallet =
    wallets[params.winnerUid] ?? ensureLocalWalletInStorage(params.winnerUid, nowMs);
  const winnerAlreadySettled = (nextTxs[params.winnerUid] ?? []).some(
    (t) => t.txId === winTxId
  );

  if (!winnerAlreadySettled) {
    const nextWinnerWallet: WalletDoc = {
      ...winnerWallet,
      balance: winnerWallet.balance + winAmount,
      frozen: Math.max(0, winnerWallet.frozen - stake),
      lastRoomCode: params.roomCode,
      lastTxId: winTxId,
      lastAction: 'settle_win',
      updatedAtMs: nowMs,
    };
    nextWallets[params.winnerUid] = nextWinnerWallet;
    nextTxs = appendLocalTx(nextTxs, params.winnerUid, {
      txId: winTxId,
      uid: params.winnerUid,
      type: 'win',
      amount: winAmount,
      signedDelta: winAmount,
      roomCode: params.roomCode,
      stake,
      pot,
      rakeAmount: rake,
      balanceAfter: nextWinnerWallet.balance,
      description: `Выигрыш за столом ${params.roomCode} (банк ${pot}, комиссия ${rake})`,
      createdAtMs: nowMs,
    });
    if (rake > 0) {
      nextTxs = appendLocalTx(nextTxs, params.winnerUid, {
        txId: rakeTxId,
        uid: params.winnerUid,
        type: 'rake',
        amount: rake,
        signedDelta: 0,
        roomCode: params.roomCode,
        stake,
        pot,
        rakeAmount: rake,
        balanceAfter: nextWinnerWallet.balance,
        description: `Комиссия платформы (${rakePercent}%) со стола ${params.roomCode}`,
        createdAtMs: nowMs,
      });
    }
  }

  const loserWallet =
    wallets[params.loserUid] ?? ensureLocalWalletInStorage(params.loserUid, nowMs);
  const loserAlreadySettled = (nextTxs[params.loserUid] ?? []).some(
    (t) => t.txId === lossTxId
  );

  if (!loserAlreadySettled) {
    const nextLoserWallet: WalletDoc = {
      ...loserWallet,
      balance: loserWallet.balance,
      frozen: Math.max(0, loserWallet.frozen - stake),
      lastRoomCode: params.roomCode,
      lastTxId: lossTxId,
      lastAction: 'settle_loss',
      updatedAtMs: nowMs,
    };
    nextWallets[params.loserUid] = nextLoserWallet;
    nextTxs = appendLocalTx(nextTxs, params.loserUid, {
      txId: lossTxId,
      uid: params.loserUid,
      type: 'loss',
      amount: stake,
      signedDelta: -stake,
      roomCode: params.roomCode,
      stake,
      pot,
      rakeAmount: 0,
      balanceAfter: nextLoserWallet.balance,
      description: `Поражение за столом ${params.roomCode}`,
      createdAtMs: nowMs,
    });
  }

  writeLocalWalletMap(nextWallets);
  writeLocalTxMap(nextTxs);
  return { rake, winAmount };
}

function buildFirebaseTxPayload(params: {
  txId: string;
  uid: string;
  type: WalletTransactionType;
  amount: number;
  signedDelta: number;
  roomCode: string | null;
  stake: number;
  pot: number;
  rakeAmount: number;
  balanceAfter: number;
  description: string;
}) {
  return {
    txId: params.txId,
    uid: params.uid,
    type: params.type,
    amount: Math.round(params.amount),
    signedDelta: Math.round(params.signedDelta),
    roomCode: params.roomCode,
    stake: Math.round(params.stake),
    pot: Math.round(params.pot),
    rakeAmount: Math.round(params.rakeAmount),
    balanceAfter: Math.round(params.balanceAfter),
    description: params.description.slice(0, 140),
    createdAt: serverTimestamp(),
  };
}

export async function ensureWalletInitialized(
  transport: LobbyTransportKind,
  uid: string
): Promise<WalletDoc> {
  if (transport !== 'firebase') {
    return ensureLocalWalletInStorage(uid);
  }

  const walletPath = `wallets/${uid}`;
  const walletRef = doc(db, 'wallets', uid);
  const initTxId = `init_${uid}`;
  const txRef = doc(db, 'wallets', uid, 'transactions', initTxId);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (snap.exists()) {
        return snap.data() as WalletDoc;
      }

      const walletPayload = {
        uid,
        balance: INITIAL_WALLET_BALANCE,
        frozen: 0,
        lastRoomCode: null,
        lastTxId: initTxId,
        lastAction: 'init' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const txPayload = buildFirebaseTxPayload({
        txId: initTxId,
        uid,
        type: 'initial_bonus',
        amount: INITIAL_WALLET_BALANCE,
        signedDelta: INITIAL_WALLET_BALANCE,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: INITIAL_WALLET_BALANCE,
        description: 'Стартовый баланс игрока',
      });

      tx.set(walletRef, walletPayload);
      tx.set(txRef, txPayload);

      return {
        uid,
        balance: INITIAL_WALLET_BALANCE,
        frozen: 0,
        lastRoomCode: null,
        lastTxId: initTxId,
        lastAction: 'init',
        updatedAtMs: Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, walletPath);
  }
}

export async function getWallet(
  transport: LobbyTransportKind,
  uid: string
): Promise<WalletDoc> {
  if (transport !== 'firebase') {
    return ensureLocalWalletInStorage(uid);
  }

  const walletPath = `wallets/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'wallets', uid));
    if (!snap.exists()) {
      return ensureWalletInitialized('firebase', uid);
    }
    return snap.data() as WalletDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, walletPath);
  }
}

export function subscribeToWallet(
  transport: LobbyTransportKind,
  uid: string,
  onUpdate: (wallet: WalletDoc) => void,
  onError?: (err: Error) => void
): () => void {
  if (transport !== 'firebase') {
    const emit = () => {
      onUpdate(ensureLocalWalletInStorage(uid));
    };
    emit();
    localWalletListeners.add(emit);
    getWalletBroadcastChannel();

    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_WALLETS_KEY || e.key === LOCAL_WALLET_TXS_KEY) {
        emit();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    return () => {
      localWalletListeners.delete(emit);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  const walletPath = `wallets/${uid}`;
  const walletRef = doc(db, 'wallets', uid);

  return onSnapshot(
    walletRef,
    (snap) => {
      if (snap.exists()) {
        onUpdate(snap.data() as WalletDoc);
      } else {
        void ensureWalletInitialized('firebase', uid)
          .then(onUpdate)
          .catch((err) => {
            if (onError) {
              onError(err instanceof Error ? err : new Error(String(err)));
            }
          });
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, walletPath);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export function subscribeToWalletTransactions(
  transport: LobbyTransportKind,
  uid: string,
  onUpdate: (txs: WalletTransactionDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (transport !== 'firebase') {
    const emit = () => {
      ensureLocalWalletInStorage(uid);
      const map = readLocalTxMap();
      onUpdate(map[uid] ?? []);
    };
    emit();
    localWalletListeners.add(emit);
    getWalletBroadcastChannel();

    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_WALLET_TXS_KEY || e.key === LOCAL_WALLETS_KEY) {
        emit();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    return () => {
      localWalletListeners.delete(emit);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  const txPath = `wallets/${uid}/transactions`;
  const q = query(
    collection(db, 'wallets', uid, 'transactions'),
    where('uid', '==', uid),
    limit(100)
  );

  const getTxMs = (tx: WalletTransactionDoc): number => {
    if (typeof tx.createdAtMs === 'number' && Number.isFinite(tx.createdAtMs)) {
      return tx.createdAtMs;
    }
    const raw = tx.createdAt as { toMillis?: () => number } | undefined;
    if (raw && typeof raw.toMillis === 'function') {
      return raw.toMillis();
    }
    return 0;
  };

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as WalletTransactionDoc)
        .sort((a, b) => getTxMs(b) - getTxMs(a))
        .slice(0, 50);
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, txPath);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export async function claimTestFaucet(
  transport: LobbyTransportKind,
  uid: string
): Promise<WalletDoc> {
  if (transport !== 'firebase') {
    const nowMs = Date.now();
    const current = ensureLocalWalletInStorage(uid, nowMs);
    if (current.balance >= FAUCET_THRESHOLD) {
      throw new Error(
        `Тестовое пополнение доступно только при балансе ниже ${FAUCET_THRESHOLD} монет.`
      );
    }
    const txId = `faucet_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    const nextWallet: WalletDoc = {
      ...current,
      balance: current.balance + FAUCET_AMOUNT,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'faucet',
      updatedAtMs: nowMs,
    };
    const wallets = readLocalWalletMap();
    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    const txs = readLocalTxMap();
    writeLocalTxMap(
      appendLocalTx(txs, uid, {
        txId,
        uid,
        type: 'faucet',
        amount: FAUCET_AMOUNT,
        signedDelta: FAUCET_AMOUNT,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextWallet.balance,
        description: 'Тестовое пополнение баланса (+500)',
        createdAtMs: nowMs,
      })
    );
    return nextWallet;
  }

  const walletPath = `wallets/${uid}`;
  const walletRef = doc(db, 'wallets', uid);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(walletRef);
      if (!snap.exists()) {
        throw new Error('Кошелёк ещё не создан.');
      }
      const current = snap.data() as WalletDoc;
      if (current.balance >= FAUCET_THRESHOLD) {
        throw new Error(
          `Тестовое пополнение доступно только при балансе ниже ${FAUCET_THRESHOLD} монет.`
        );
      }
      const nextBalance = current.balance + FAUCET_AMOUNT;
      const txId = `faucet_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const txRef = doc(db, 'wallets', uid, 'transactions', txId);

      tx.update(walletRef, {
        balance: nextBalance,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'faucet',
        updatedAt: serverTimestamp(),
      });

      tx.set(
        txRef,
        buildFirebaseTxPayload({
          txId,
          uid,
          type: 'faucet',
          amount: FAUCET_AMOUNT,
          signedDelta: FAUCET_AMOUNT,
          roomCode: null,
          stake: 0,
          pot: 0,
          rakeAmount: 0,
          balanceAfter: nextBalance,
          description: 'Тестовое пополнение баланса (+500)',
        })
      );

      return {
        ...current,
        balance: nextBalance,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'faucet',
        updatedAtMs: Date.now(),
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Тестовое пополнение')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, walletPath);
  }
}
