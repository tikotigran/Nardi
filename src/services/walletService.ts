import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  EconomyConfigDoc,
  LobbyTransportKind,
  PlayerProfile,
  WalletDoc,
  WalletTransactionDoc,
  WalletTransactionType,
} from '../game/types';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  logFirestoreError,
  signInWithTelegramMiniApp,
  waitForAuthReadyWithToken,
} from '../firebase';
import {
  DAILY_BONUS_COOLDOWN_MS,
  DAILY_BONUS_RESET_MS,
  DEFAULT_RAKE_PERCENT,
  FAUCET_AMOUNT,
  FAUCET_THRESHOLD,
  INITIAL_WALLET_BALANCE,
  PLATFORM_FEE_ENABLED,
  REAL_INITIAL_WALLET_BALANCE,
  RESCUE_AMOUNT,
  RESCUE_INTERVAL_MS,
  RESCUE_THRESHOLD,
  calculateMatchSettlement,
  computeDailyBonusStatus,
  computeInitial1000Migration,
  computeRescueStatus,
  extractFirestoreErrorCode,
  formatCoins,
  formatCountdownMs,
  formatWalletClaimErrorMessage,
  getDailyBonusReward,
  planProfilePreparationForClaim,
} from './walletLogic';
import {
  createDefaultProfile,
  loadPlayerProfile,
  savePlayerProfile,
} from './profileService';
import {
  getTelegramUserContext,
  isTelegramActorId,
  isTelegramMiniApp,
} from './telegramAuth';
import {
  fetchCloudUserProfile,
  linkTelegramCloudSession,
  saveCloudUserProfile,
} from './userProfileService';

const LOCAL_ECONOMY_KEY = 'narde_economy_config_v1';

export function readLocalEconomyConfig(): EconomyConfigDoc {
  const fallback: EconomyConfigDoc = {
    rakePercent: DEFAULT_RAKE_PERCENT,
    initialBalance: INITIAL_WALLET_BALANCE,
    faucetThreshold: FAUCET_THRESHOLD,
    faucetAmount: FAUCET_AMOUNT,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(LOCAL_ECONOMY_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<EconomyConfigDoc>;
    return {
      rakePercent: PLATFORM_FEE_ENABLED
        ? typeof parsed.rakePercent === 'number' && Number.isFinite(parsed.rakePercent)
          ? Math.max(0, Math.min(30, Math.round(parsed.rakePercent)))
          : fallback.rakePercent
        : 0,
      initialBalance:
        typeof parsed.initialBalance === 'number' && Number.isFinite(parsed.initialBalance)
          ? Math.max(0, Math.min(100_000, Math.round(parsed.initialBalance)))
          : fallback.initialBalance,
      faucetThreshold:
        typeof parsed.faucetThreshold === 'number' && Number.isFinite(parsed.faucetThreshold)
          ? Math.max(0, Math.min(10_000, Math.round(parsed.faucetThreshold)))
          : fallback.faucetThreshold,
      faucetAmount:
        typeof parsed.faucetAmount === 'number' && Number.isFinite(parsed.faucetAmount)
          ? Math.max(0, Math.min(50_000, Math.round(parsed.faucetAmount)))
          : fallback.faucetAmount,
      coinToCreditPackages: parsed.coinToCreditPackages,
      adRewardCredits: parsed.adRewardCredits,
      adRewardCooldownSec: parsed.adRewardCooldownSec,
      adRewardDailyLimit: parsed.adRewardDailyLimit,
    };
  } catch {
    return fallback;
  }
}

async function resolveEconomyConfigForWallet(
  transport: LobbyTransportKind,
  override?: EconomyConfigDoc
): Promise<EconomyConfigDoc> {
  if (override) return override;
  if (transport !== 'firebase') {
    return readLocalEconomyConfig();
  }
  try {
    const snap = await getDoc(doc(db, 'config', 'economy'));
    if (snap.exists()) {
      const data = snap.data() as Partial<EconomyConfigDoc>;
      return {
        rakePercent: PLATFORM_FEE_ENABLED
          ? typeof data.rakePercent === 'number'
            ? data.rakePercent
            : DEFAULT_RAKE_PERCENT
          : 0,
        initialBalance:
          typeof data.initialBalance === 'number'
            ? data.initialBalance
            : INITIAL_WALLET_BALANCE,
        faucetThreshold:
          typeof data.faucetThreshold === 'number'
            ? data.faucetThreshold
            : FAUCET_THRESHOLD,
        faucetAmount:
          typeof data.faucetAmount === 'number' ? data.faucetAmount : FAUCET_AMOUNT,
      };
    }
  } catch {
    // Fallback to defaults if config doc missing
  }
  return {
    rakePercent: DEFAULT_RAKE_PERCENT,
    initialBalance: INITIAL_WALLET_BALANCE,
    faucetThreshold: FAUCET_THRESHOLD,
    faucetAmount: FAUCET_AMOUNT,
  };
}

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

export function createInitialWalletDoc(
  uid: string,
  nowMs: number = Date.now(),
  initialBalance: number = INITIAL_WALLET_BALANCE
): WalletDoc {
  return {
    uid,
    balance: initialBalance,
    frozen: 0,
    lastRoomCode: null,
    lastTxId: `init_${uid}`,
    lastAction: 'init',
    updatedAtMs: nowMs,
  };
}

export function createInitialBonusTx(
  uid: string,
  nowMs: number = Date.now(),
  initialBalance: number = INITIAL_WALLET_BALANCE
): WalletTransactionDoc {
  return {
    txId: `init_${uid}`,
    uid,
    type: 'initial_bonus',
    amount: initialBalance,
    signedDelta: initialBalance,
    roomCode: null,
    stake: 0,
    pot: 0,
    rakeAmount: 0,
    balanceAfter: initialBalance,
    description: `Стартовый баланс игрока (+${initialBalance} демо-очков)`,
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
  nowMs: number = Date.now(),
  initialBalance?: number
): WalletDoc {
  const wallets = readLocalWalletMap();
  if (wallets[uid]) {
    const existing = wallets[uid];
    const profile = loadPlayerProfile();
    if (profile.id === uid) {
      const plan = computeInitial1000Migration({
        currentBalance: existing.balance,
        initial1000Granted: profile.initial1000Granted === true,
      });
      if (plan.shouldMigrate) {
        const nextWallet: WalletDoc =
          plan.delta > 0
            ? {
                ...existing,
                balance: plan.nextBalance,
                lastRoomCode: null,
                lastTxId: `migrate_1000_${uid}`,
                lastAction: 'initial_1000_migration',
                updatedAtMs: nowMs,
              }
            : existing;
        if (plan.delta > 0) {
          writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
          const txs = readLocalTxMap();
          writeLocalTxMap(
            appendLocalTx(txs, uid, {
              txId: `migrate_1000_${uid}`,
              uid,
              type: 'initial_1000_migration',
              amount: plan.delta,
              signedDelta: plan.delta,
              roomCode: null,
              stake: 0,
              pot: 0,
              rakeAmount: 0,
              balanceAfter: plan.nextBalance,
              description: `Разовое начисление до 1 000 демо-очков (+${plan.delta})`,
              createdAtMs: nowMs,
            })
          );
        }
        savePlayerProfile({
          ...profile,
          coinsBalance: plan.nextBalance,
          initial1000Granted: true,
          initial1000GrantedAtMs: nowMs,
        });
        return nextWallet;
      }
    }
    return existing;
  }
  const startBal = initialBalance ?? readLocalEconomyConfig().initialBalance;
  const initial = createInitialWalletDoc(uid, nowMs, startBal);
  const txs = readLocalTxMap();
  const nextTxs = appendLocalTx(
    txs,
    uid,
    createInitialBonusTx(uid, nowMs, startBal)
  );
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
  const rakePercent = PLATFORM_FEE_ENABLED
    ? params.rakePercent ?? DEFAULT_RAKE_PERCENT
    : 0;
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
      description:
        rake > 0
          ? `Выигрыш за столом ${params.roomCode} (банк ${pot}, комиссия ${rake})`
          : `Выигрыш за столом ${params.roomCode} (банк ${pot})`,
      createdAtMs: nowMs,
    });
    if (PLATFORM_FEE_ENABLED && rake > 0) {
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
  currency?: 'credits' | 'coins';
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
    ...(params.currency ? { currency: params.currency } : {}),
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
  uid: string,
  economyConfig?: EconomyConfigDoc,
  onUserSyncError?: (
    err: unknown,
    context?: { operationType: OperationType; path: string }
  ) => void,
  options?: { skipUserSync?: boolean }
): Promise<WalletDoc> {
  if (transport !== 'firebase') {
    const resolvedConfig = await resolveEconomyConfigForWallet(transport, economyConfig);
    return ensureLocalWalletInStorage(uid, Date.now(), resolvedConfig.initialBalance);
  }

  const startBalance = REAL_INITIAL_WALLET_BALANCE;
  const walletPath = `wallets/${uid}`;
  const walletRef = doc(db, 'wallets', uid);
  const userRef = doc(db, 'users', uid);
  const initTxId = `init_${uid}`;
  const txRef = doc(db, 'wallets', uid, 'transactions', initTxId);

  let failedPayload: unknown;
  let activePath = walletPath;
  let createdWallet: WalletDoc | null = null;
  let shouldSyncUserProfile = false;
  let userMigrationMode: 'none' | 'initial1000' | 'legacy' | 'coinsOnly' = 'none';
  let syncBalanceTarget = startBalance;

  try {
    createdWallet = await runTransaction(db, async (tx) => {
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);

      const userData = userSnap.exists()
        ? (userSnap.data() as Record<string, unknown>)
        : null;

      if (walletSnap.exists()) {
        const existingWallet = walletSnap.data() as WalletDoc;
        const walletBalance = Math.max(0, Math.floor(existingWallet.balance));

        if (userData && userData.initial1000Granted !== true) {
          if (options?.skipUserSync) {
            return existingWallet;
          }
          const plan = computeInitial1000Migration({
            currentBalance: walletBalance,
            initial1000Granted: false,
          });
          if (plan.delta > 0) {
            const migrateTxId = `migrate_1000_${uid}`;
            const migrateTxRef = doc(db, 'wallets', uid, 'transactions', migrateTxId);
            tx.update(walletRef, {
              balance: plan.nextBalance,
              lastRoomCode: null,
              lastTxId: migrateTxId,
              lastAction: 'initial_1000_migration',
              updatedAt: serverTimestamp(),
            });
            tx.set(
              migrateTxRef,
              buildFirebaseTxPayload({
                txId: migrateTxId,
                uid,
                type: 'initial_1000_migration',
                amount: plan.delta,
                signedDelta: plan.delta,
                roomCode: null,
                stake: 0,
                pot: 0,
                rakeAmount: 0,
                balanceAfter: plan.nextBalance,
                description: `Разовое начисление до 1 000 демо-очков (+${plan.delta})`,
              })
            );
            const userUpdatePayload: Record<string, unknown> = {
              coinsBalance: plan.nextBalance,
              initial1000Granted: true,
              initial1000GrantedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (typeof userData.coinsBalance !== 'number') {
              userUpdatePayload.dailyBonusStreak = 0;
              userUpdatePayload.lastDailyBonusClaimAt = null;
              userUpdatePayload.lastRescueClaimAt = null;
            }
            tx.update(userRef, userUpdatePayload);
            return {
              ...existingWallet,
              balance: plan.nextBalance,
              lastRoomCode: null,
              lastTxId: migrateTxId,
              lastAction: 'initial_1000_migration',
              updatedAtMs: Date.now(),
            };
          }

          shouldSyncUserProfile = true;
          userMigrationMode = 'initial1000';
          syncBalanceTarget = plan.nextBalance;
          return existingWallet;
        }

        if (!options?.skipUserSync) {
          if (userData && typeof userData.coinsBalance !== 'number') {
            shouldSyncUserProfile = true;
            userMigrationMode = 'legacy';
            syncBalanceTarget = walletBalance;
          } else if (
            userData &&
            typeof userData.coinsBalance === 'number' &&
            Math.floor(userData.coinsBalance) !== walletBalance
          ) {
            shouldSyncUserProfile = true;
            userMigrationMode = 'coinsOnly';
            syncBalanceTarget = walletBalance;
          }
        }
        return existingWallet;
      }

      const walletPayload = {
        uid,
        balance: startBalance,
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
        amount: startBalance,
        signedDelta: startBalance,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: startBalance,
        description: 'Стартовый баланс игрока (+1 000 демо-очков)',
      });

      activePath = `${walletPath}+transactions/${initTxId}`;
      failedPayload = { walletPayload, txPayload };
      tx.set(walletRef, walletPayload);
      tx.set(txRef, txPayload);

      if (userData) {
        if (userData.initial1000Granted !== true) {
          shouldSyncUserProfile = true;
          userMigrationMode = 'initial1000';
          syncBalanceTarget = startBalance;
        } else if (typeof userData.coinsBalance !== 'number') {
          shouldSyncUserProfile = true;
          userMigrationMode = 'legacy';
          syncBalanceTarget = startBalance;
        } else if (Math.floor(userData.coinsBalance) !== startBalance) {
          shouldSyncUserProfile = true;
          userMigrationMode = 'coinsOnly';
          syncBalanceTarget = startBalance;
        }
      }

      return {
        uid,
        balance: startBalance,
        frozen: 0,
        lastRoomCode: null,
        lastTxId: initTxId,
        lastAction: 'init',
        updatedAtMs: Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, activePath, failedPayload);
  }

  if (shouldSyncUserProfile && createdWallet && !options?.skipUserSync) {
    const userPath = `users/${uid}`;
    let userUpdatePayload: Record<string, unknown> | undefined;
    try {
      await runTransaction(db, async (tx) => {
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) return;
        const userData = userSnap.data() as Record<string, unknown>;
        if (userMigrationMode === 'initial1000' && userData.initial1000Granted !== true) {
          userUpdatePayload = {
            coinsBalance: syncBalanceTarget,
            initial1000Granted: true,
            initial1000GrantedAt: serverTimestamp(),
            ...(typeof userData.coinsBalance !== 'number'
              ? {
                  dailyBonusStreak: 0,
                  lastDailyBonusClaimAt: null,
                  lastRescueClaimAt: null,
                }
              : {}),
            updatedAt: serverTimestamp(),
          };
          tx.update(userRef, userUpdatePayload);
        } else if (
          (userMigrationMode === 'legacy' || typeof userData.coinsBalance !== 'number') &&
          typeof userData.coinsBalance !== 'number'
        ) {
          userUpdatePayload = {
            coinsBalance: syncBalanceTarget,
            dailyBonusStreak: 0,
            lastDailyBonusClaimAt: null,
            lastRescueClaimAt: null,
            updatedAt: serverTimestamp(),
          };
          tx.update(userRef, userUpdatePayload);
        } else if (
          userMigrationMode === 'coinsOnly' &&
          typeof userData.coinsBalance === 'number' &&
          Math.floor(userData.coinsBalance) !== syncBalanceTarget
        ) {
          userUpdatePayload = {
            coinsBalance: syncBalanceTarget,
            updatedAt: serverTimestamp(),
          };
          tx.update(userRef, userUpdatePayload);
        }
      });
    } catch (syncError) {
      console.error('[walletInit] User profile economy sync failed:', {
        operationType: OperationType.UPDATE,
        path: userPath,
        mode: userMigrationMode,
        code: extractFirestoreErrorCode(syncError) ?? 'unknown',
        payloadKeys: userUpdatePayload ? Object.keys(userUpdatePayload) : [],
        message: syncError instanceof Error ? syncError.message : String(syncError),
      });
      onUserSyncError?.(syncError, {
        operationType: OperationType.UPDATE,
        path: userPath,
      });
      logFirestoreError(syncError, OperationType.UPDATE, userPath, userUpdatePayload);
    }
  }

  return createdWallet;
}

export async function syncUserCoinsBalanceFromWallet(
  uid: string,
  expectedBalance: number
): Promise<void> {
  const safeBal = Math.max(0, Math.floor(expectedBalance));
  const userRef = doc(db, 'users', uid);
  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, walletSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(doc(db, 'wallets', uid)),
      ]);
      if (!userSnap.exists() || !walletSnap.exists()) return;
      const walletBal = Math.max(0, Math.floor((walletSnap.data() as WalletDoc).balance));
      const userData = userSnap.data() as Record<string, unknown>;
      if (typeof userData.coinsBalance !== 'number') {
        tx.update(userRef, {
          coinsBalance: walletBal,
          dailyBonusStreak: 0,
          lastDailyBonusClaimAt: null,
          lastRescueClaimAt: null,
          updatedAt: serverTimestamp(),
        });
        return;
      }
      if (Math.floor(userData.coinsBalance) !== walletBal && walletBal === safeBal) {
        tx.update(userRef, {
          coinsBalance: walletBal,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch {
    // Non-fatal background sync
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
    orderBy('createdAt', 'desc'),
    limit(50)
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

export interface DailyBonusClaimResult {
  wallet: WalletDoc;
  streak: number;
  reward: number;
  claimedAtMs: number;
}

export interface RescueRefillClaimResult {
  wallet: WalletDoc;
  amount: number;
  claimedAtMs: number;
}

function extractTsMs(value: unknown): number | null {
  if (value && typeof value === 'object' && 'toMillis' in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') {
      const ms = fn.call(value);
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
  }
  return null;
}

export interface BonusClaimOptions {
  fallbackProfile?: PlayerProfile;
  email?: string | null;
}

async function ensureProfileAndWalletReadyForClaim(
  uid: string,
  options?: BonusClaimOptions,
  onStep?: (stepPath: string) => void,
  onUserSyncError?: (
    err: unknown,
    context?: { operationType: OperationType; path: string }
  ) => void,
  claimBehavior?: { deferUserEconomySync?: boolean }
): Promise<{ walletExisted: boolean; needsPostClaimUserSync: boolean }> {
  const userPath = `users/${uid}`;
  const walletPath = `wallets/${uid}`;
  const userRef = doc(db, 'users', uid);
  const walletRef = doc(db, 'wallets', uid);

  onStep?.(`auth:${uid}`);
  let currentAuthUser = await waitForAuthReadyWithToken(auth.currentUser);
  if (!currentAuthUser && isTelegramMiniApp()) {
    try {
      currentAuthUser = await signInWithTelegramMiniApp();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }
  const activeAuthUid = currentAuthUser?.uid ?? null;
  if (!activeAuthUid) {
    const authErr = new Error('User is not authenticated');
    (authErr as Error & { code?: string }).code = 'unauthenticated';
    throw authErr;
  }

  const isTgActor = isTelegramActorId(uid);
  const tgUser = isTgActor ? getTelegramUserContext() : null;

  // Read user profile FIRST so a stale/missing authUid on users/tg_${id}
  // can be repaired before reading wallets/tg_${id} (which checks isActorOwner).
  onStep?.(`get:${userPath}`);
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  let userData = userSnap.exists()
    ? (userSnap.data() as Record<string, unknown>)
    : null;

  const initialPlan = planProfilePreparationForClaim({
    isTelegramActor: isTgActor,
    authUid: activeAuthUid,
    userExists: userSnap.exists(),
    userData,
    walletExists: true,
  });

  if (initialPlan.needsCreate || initialPlan.needsProfileRepair) {
    if (isTgActor && tgUser) {
      onStep?.(`link:${userPath}`);
      await linkTelegramCloudSession({
        profileId: uid,
        authUid: activeAuthUid,
        tgUser,
        fallbackProfile: options?.fallbackProfile,
        email: options?.email ?? null,
      });
    } else if (initialPlan.needsCreate) {
      onStep?.(`create:${userPath}`);
      const candidateFallback =
        options?.fallbackProfile && options.fallbackProfile.id === uid
          ? options.fallbackProfile
          : createDefaultProfile();
      const authEmail =
        !isTgActor && auth.currentUser && auth.currentUser.uid === uid
          ? auth.currentUser.email ?? ''
          : options?.email ?? null;
      await saveCloudUserProfile(
        uid,
        {
          ...candidateFallback,
          id: uid,
          ...(isTgActor ? { authUid: activeAuthUid, provider: 'telegram' } : { email: authEmail ?? '' }),
        },
        {
          email: authEmail,
          ...(isTgActor ? { authUid: activeAuthUid, provider: 'telegram', touchSeen: true } : {}),
          touchLogin: true,
          knownExists: false,
        }
      );
    } else {
      onStep?.(`repair:${userPath}`);
      const existingProfile = await fetchCloudUserProfile(uid);
      if (existingProfile) {
        await saveCloudUserProfile(
          uid,
          {
            ...existingProfile,
            id: uid,
            ...(isTgActor ? { authUid: activeAuthUid, provider: 'telegram' } : {}),
          },
          {
            email: options?.email ?? existingProfile.email ?? null,
            ...(isTgActor ? { authUid: activeAuthUid, provider: 'telegram', touchSeen: true } : {}),
          }
        );
      }
    }

    onStep?.(`refresh:${userPath}`);
    try {
      const refreshedUserSnap = await getDoc(userRef);
      userData = refreshedUserSnap.exists()
        ? (refreshedUserSnap.data() as Record<string, unknown>)
        : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }
  }

  onStep?.(`get:${walletPath}`);
  let walletSnap;
  try {
    walletSnap = await getDoc(walletRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, walletPath);
  }

  const walletPlan = planProfilePreparationForClaim({
    isTelegramActor: isTgActor,
    authUid: activeAuthUid,
    userExists: Boolean(userData),
    userData,
    walletExists: walletSnap.exists(),
  });

  const walletExisted = walletSnap.exists();
  const needsPostClaimUserSync = Boolean(
    userData &&
      (userData.initial1000Granted !== true ||
        typeof userData.coinsBalance !== 'number')
  );

  if (claimBehavior?.deferUserEconomySync) {
    // Only create the wallet document if it does not exist yet.
    // Never run the separate users/{uid} initial1000/legacy sync before the claim transaction.
    if (!walletExisted) {
      onStep?.(`init:${walletPath}`);
      await ensureWalletInitialized(
        'firebase',
        uid,
        undefined,
        onUserSyncError,
        { skipUserSync: true }
      );
    }
    return { walletExisted, needsPostClaimUserSync };
  }

  if (walletPlan.needsWalletInit) {
    onStep?.(`init:${walletPath}`);
    await ensureWalletInitialized('firebase', uid, undefined, onUserSyncError);
  }
  return { walletExisted, needsPostClaimUserSync };
}

export async function claimDailyBonus(
  transport: LobbyTransportKind,
  uid: string,
  options?: BonusClaimOptions
): Promise<DailyBonusClaimResult> {
  const nowMs = Date.now();
  const txId = `daily_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const wallet = ensureLocalWalletInStorage(uid, nowMs);
    const localProfile = loadPlayerProfile();
    const baseProfile =
      options?.fallbackProfile && localProfile.id !== options.fallbackProfile.id
        ? options.fallbackProfile
        : localProfile;
    const status = computeDailyBonusStatus({
      dailyBonusStreak: baseProfile.dailyBonusStreak ?? 0,
      lastDailyBonusClaimAtMs: baseProfile.lastDailyBonusClaimAtMs ?? null,
      nowMs,
    });
    if (!status.canClaim) {
      throw new Error(
        `Ежедневный бонус уже получен. Следующий будет доступен через ${formatCountdownMs(status.remainingMs)}.`
      );
    }
    const reward = status.nextReward;
    const nextStreak = status.nextStreakDay;
    const nextBalance = wallet.balance + reward;
    const nextWallet: WalletDoc = {
      ...wallet,
      balance: nextBalance,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'daily_bonus',
      updatedAtMs: nowMs,
    };
    const wallets = readLocalWalletMap();
    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    writeLocalTxMap(
      appendLocalTx(readLocalTxMap(), uid, {
        txId,
        uid,
        type: 'daily_bonus',
        currency: 'credits',
        amount: reward,
        signedDelta: reward,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: `Ежедневный бонус (День ${nextStreak}, credits): +${reward} 💵`,
        createdAtMs: nowMs,
      })
    );
    savePlayerProfile({
      ...baseProfile,
      coinsBalance: nextBalance,
      dailyBonusStreak: nextStreak,
      lastDailyBonusClaimAtMs: nowMs,
    });
    return { wallet: nextWallet, streak: nextStreak, reward, claimedAtMs: nowMs };
  }

  const walletPath = `wallets/${uid}`;
  const userPath = `users/${uid}`;
  const txPath = `wallets/${uid}/transactions/${txId}`;
  const walletRef = doc(db, 'wallets', uid);
  const userRef = doc(db, 'users', uid);
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);
  const isTgActor = isTelegramActorId(uid);

  let activePath = walletPath;
  let lastDiagnostic: Record<string, unknown> | null = null;
  let lastObservedDocAuthUid: string | null = null;
  let lastSchemaDiag = '';
  let lastInitSyncErr = '';
  let lastInitSyncErrInfo: {
    code: string;
    operationType: OperationType;
    path: string;
  } | null = null;
  let lastTxSteps: {
    step: number;
    operationType: OperationType;
    path: string;
    payloadKeys: string[];
  }[] = [];
  let shouldRunPostClaimUserSync = false;

  const USER_ALLOWED_KEYS = new Set([
    'uid', 'name', 'email', 'country', 'preferredLanguage', 'avatar', 'rating', 'stats',
    'gamesPlayed', 'wins', 'losses', 'currentWinStreak', 'bestWinStreak', 'modeStats',
    'lastRatedRoomCode', 'lastRatedMatchKey',
    'coinsBalance', 'initial1000Granted', 'initial1000GrantedAt', 'dailyBonusStreak', 'lastDailyBonusClaimAt', 'lastRescueClaimAt',
    'lastAdRewardClaimAt', 'adRewardDailyCount', 'adRewardDailyKey',
    'equippedBoardSkinId', 'equippedCheckerSkinId', 'equippedDiceSkinId',
    'telegramId', 'authUid', 'username', 'firstName', 'lastName', 'languageCode', 'provider', 'lastSeenAt',
    'isBanned', 'bannedReason', 'bannedAt', 'lastLoginAt', 'createdAt', 'updatedAt',
  ]);
  const WALLET_ALLOWED_KEYS = new Set([
    'uid', 'balance', 'frozen', 'shopCoinsBalance', 'lastRoomCode', 'lastRequestId', 'lastTxId', 'lastAction', 'createdAt', 'updatedAt',
  ]);

  const formatClaimErrorWithDetails = (
    err: unknown,
    code: string | null
  ): string => {
    const base = formatWalletClaimErrorMessage(
      err,
      'Не удалось получить ежедневный бонус.'
    );
    const activeAuth = auth.currentUser?.uid ?? 'none';
    const docAuth = lastObservedDocAuthUid ?? 'none';
    const extra = lastSchemaDiag ? ` | ${lastSchemaDiag}` : '';
    const stepsDiag =
      lastTxSteps.length > 0
        ? ` | steps=${lastTxSteps.map((s) => `${s.step}:${s.operationType}:${s.path}`).join(';')}`
        : '';
    return `${base} [${activePath} | uid=${uid} | auth=${activeAuth} | docAuth=${docAuth} | code=${code ?? 'unknown'}${extra}${stepsDiag}]`;
  };

  const relinkTelegramIfNeeded = async (
    reason: string,
    force = false
  ): Promise<{ activeAuthUid: string | null; docAuthUid: string | null }> => {
    activePath = `relink:${userPath}`;
    const activeUser = await waitForAuthReadyWithToken(auth.currentUser);
    const activeAuthUid = activeUser?.uid ?? null;
    if (!isTgActor || !activeAuthUid) {
      return { activeAuthUid, docAuthUid: null };
    }

    const snap = await getDoc(userRef);
    const data = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const docAuthUid =
      typeof data?.authUid === 'string' && data.authUid.trim()
        ? data.authUid.trim()
        : null;
    lastObservedDocAuthUid = docAuthUid;

    if (force || !snap.exists() || docAuthUid !== activeAuthUid) {
      const tgUser = getTelegramUserContext();
      console.warn('[dailyBonus] Telegram authUid relink triggered:', {
        reason,
        targetUserId: uid,
        authUid: activeAuthUid,
        docAuthUid,
        hasTgUser: Boolean(tgUser),
      });
      if (tgUser) {
        await linkTelegramCloudSession({
          profileId: uid,
          authUid: activeAuthUid,
          tgUser,
          fallbackProfile: options?.fallbackProfile,
          email: options?.email ?? null,
        });
      } else {
        const existingProfile = snap.exists()
          ? await fetchCloudUserProfile(uid)
          : null;
        const baseProfile =
          existingProfile ??
          (options?.fallbackProfile?.id === uid
            ? options.fallbackProfile
            : createDefaultProfile());
        await saveCloudUserProfile(
          uid,
          {
            ...baseProfile,
            id: uid,
            authUid: activeAuthUid,
            provider: 'telegram',
          },
          {
            email: options?.email ?? baseProfile.email ?? '',
            authUid: activeAuthUid,
            provider: 'telegram',
            touchSeen: true,
            ...(snap.exists() ? {} : { knownExists: false }),
          }
        );
      }

      const refreshedSnap = await getDoc(userRef);
      const refreshedData = refreshedSnap.exists()
        ? (refreshedSnap.data() as Record<string, unknown>)
        : null;
      const refreshedAuthUid =
        typeof refreshedData?.authUid === 'string' && refreshedData.authUid.trim()
          ? refreshedData.authUid.trim()
          : null;
      lastObservedDocAuthUid = refreshedAuthUid;
      return { activeAuthUid, docAuthUid: refreshedAuthUid };
    }

    return { activeAuthUid, docAuthUid };
  };

  const executeClaimTransaction = async (): Promise<DailyBonusClaimResult> => {
    activePath = `tx:${walletPath}+${userPath}+${txPath}`;
    return runTransaction(db, async (tx) => {
      const [userSnap, walletSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(walletRef),
      ]);
      if (!userSnap.exists()) {
        throw new Error('Профиль игрока не найден. Попробуйте перезайти в аккаунт.');
      }
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан. Подождите пару секунд и повторите.');
      }

      const userData = userSnap.data() as Record<string, unknown>;
      if (userData.isBanned === true) {
        throw new Error('Аккаунт заблокирован — получение бонусов недоступно.');
      }

      const authUid = auth.currentUser?.uid ?? null;
      const docAuthUid =
        typeof userData.authUid === 'string' && userData.authUid.trim()
          ? userData.authUid.trim()
          : null;
      lastObservedDocAuthUid = docAuthUid;

      if (isTgActor && (!authUid || docAuthUid !== authUid)) {
        const mismatchErr = new Error(
          `Telegram authUid mismatch: doc.authUid=${docAuthUid ?? 'null'}, auth.uid=${authUid ?? 'null'}`
        );
        (mismatchErr as Error & { code?: string }).code = 'tg-auth-mismatch';
        throw mismatchErr;
      }

      const wallet = walletSnap.data() as WalletDoc & Record<string, unknown>;
      const currentBalance = Math.max(0, Math.floor(Number(wallet.balance) || 0));
      const prevStreak =
        typeof userData.dailyBonusStreak === 'number' && Number.isFinite(userData.dailyBonusStreak)
          ? Math.max(0, Math.min(7, Math.floor(userData.dailyBonusStreak)))
          : 0;
      const lastClaimMs = extractTsMs(userData.lastDailyBonusClaimAt);

      const status = computeDailyBonusStatus({
        dailyBonusStreak: prevStreak,
        lastDailyBonusClaimAtMs: lastClaimMs,
        nowMs,
      });

      if (!status.canClaim) {
        throw new Error(
          `Ежедневный бонус уже получен. Следующий будет доступен через ${formatCountdownMs(
            Math.max(1000, status.remainingMs || DAILY_BONUS_COOLDOWN_MS)
          )}.`
        );
      }

      // Guard against edge-case clock skew relative to 48h reset boundary
      const nextStreak =
        lastClaimMs !== null && nowMs - lastClaimMs > DAILY_BONUS_RESET_MS
          ? 1
          : status.nextStreakDay;
      const expectedReward = getDailyBonusReward(nextStreak);
      const nextBalance = currentBalance + expectedReward;

      const uExtra = Object.keys(userData).filter((k) => !USER_ALLOWED_KEYS.has(k));
      const wExtra = Object.keys(wallet).filter((k) => !WALLET_ALLOWED_KEYS.has(k));
      const hasInit = 'initial1000Granted' in userData ? String(userData.initial1000Granted) : 'missing';
      const hasCoin = 'coinsBalance' in userData ? String(userData.coinsBalance) : 'missing';
      const hasStrk = 'dailyBonusStreak' in userData ? String(userData.dailyBonusStreak) : 'missing';
      const hasLastClm = 'lastDailyBonusClaimAt' in userData ? String(Boolean(userData.lastDailyBonusClaimAt)) : 'missing';
      lastSchemaDiag =
        `bal=${String(wallet.balance)}(${typeof wallet.balance}) frz=${String(wallet.frozen)}(${typeof wallet.frozen}) ` +
        `wAct=${String(wallet.lastAction)} wTx=${String(wallet.lastTxId)} ` +
        `uInit=${hasInit} uCoin=${hasCoin} uStrk=${hasStrk}->${nextStreak} uClm=${hasLastClm} ` +
        `uBan=${String(userData.isBanned)} rwd=${expectedReward} ` +
        `uExtra=${uExtra.join(',') || '-'} wExtra=${wExtra.join(',') || '-'} ` +
        `syncErr=${lastInitSyncErr || '-'}`;

      const userUpdatePayload = {
        coinsBalance: nextBalance,
        dailyBonusStreak: nextStreak,
        lastDailyBonusClaimAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const walletUpdatePayload = {
        balance: nextBalance,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'daily_bonus' as const,
        updatedAt: serverTimestamp(),
      };
      const txCreatePayload = buildFirebaseTxPayload({
        txId,
        uid,
        type: 'daily_bonus',
        currency: 'credits',
        amount: expectedReward,
        signedDelta: expectedReward,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: `Ежедневный бонус (День ${nextStreak}, credits): +${expectedReward} 💵`,
      });

      lastTxSteps = [
        {
          step: 1,
          operationType: OperationType.UPDATE,
          path: walletPath,
          payloadKeys: Object.keys(walletUpdatePayload),
        },
        {
          step: 2,
          operationType: OperationType.UPDATE,
          path: userPath,
          payloadKeys: Object.keys(userUpdatePayload),
        },
        {
          step: 3,
          operationType: OperationType.CREATE,
          path: txPath,
          payloadKeys: Object.keys(txCreatePayload),
        },
      ];

      lastDiagnostic = {
        authUid,
        targetUserId: uid,
        docAuthUid,
        txId,
        currentBalance,
        expectedReward,
        nextBalance,
        nextStreak,
        lastAction: 'daily_bonus',
        lastRoomCode: null,
        isTelegramActor: isTgActor,
        txIdMatchesMask: /^daily_[a-zA-Z0-9_\-]+$/.test(txId),
        txSteps: lastTxSteps,
        syncErr: lastInitSyncErrInfo ?? null,
        schema: lastSchemaDiag,
      };
      console.info('[dailyBonus] Executing runTransaction:', lastDiagnostic);
      for (const s of lastTxSteps) {
        console.info('[dailyBonus] Transaction step:', s);
      }

      tx.update(walletRef, walletUpdatePayload);
      tx.update(userRef, userUpdatePayload);
      tx.set(txRef, txCreatePayload);

      return {
        wallet: {
          ...wallet,
          balance: nextBalance,
          lastRoomCode: null,
          lastTxId: txId,
          lastAction: 'daily_bonus' as const,
          updatedAtMs: nowMs,
        },
        streak: nextStreak,
        reward: expectedReward,
        claimedAtMs: nowMs,
      };
    });
  };

  const runPostClaimUserSyncIfNeeded = () => {
    if (!shouldRunPostClaimUserSync) return;
    void ensureWalletInitialized('firebase', uid, undefined, (syncErr, ctx) => {
      const sCode = extractFirestoreErrorCode(syncErr) ?? 'unknown';
      const opType = ctx?.operationType ?? OperationType.UPDATE;
      const opPath = ctx?.path ?? userPath;
      lastInitSyncErrInfo = { code: sCode, operationType: opType, path: opPath };
      lastInitSyncErr = `${sCode}@${opType}:${opPath}`;
      console.error('[dailyBonus] Post-claim user syncErr:', {
        code: sCode,
        operationType: opType,
        path: opPath,
        message: syncErr instanceof Error ? syncErr.message : String(syncErr),
      });
    });
  };

  try {
    activePath = `prepare:${uid}`;
    const prep = await ensureProfileAndWalletReadyForClaim(
      uid,
      options,
      (stepPath) => {
        activePath = stepPath;
      },
      (syncErr, ctx) => {
        const sCode = extractFirestoreErrorCode(syncErr) ?? 'unknown';
        const opType = ctx?.operationType ?? OperationType.UPDATE;
        const opPath = ctx?.path ?? userPath;
        lastInitSyncErrInfo = { code: sCode, operationType: opType, path: opPath };
        lastInitSyncErr = `${sCode}@${opType}:${opPath}`;
        console.error('[dailyBonus] syncErr captured:', lastInitSyncErrInfo);
      },
      { deferUserEconomySync: true }
    );
    shouldRunPostClaimUserSync = prep.needsPostClaimUserSync;
    if (isTgActor) {
      await relinkTelegramIfNeeded('pre_claim');
    }
    const result = await executeClaimTransaction();
    runPostClaimUserSyncIfNeeded();
    return result;
  } catch (error) {
    const errCode = extractFirestoreErrorCode(error) ?? (
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : null
    );

    if (isTgActor && (errCode === 'tg-auth-mismatch' || errCode === 'permission-denied')) {
      console.error('[dailyBonus] First attempt failed, attempting Telegram relink & retry:', {
        code: errCode,
        operationType: OperationType.WRITE,
        path: activePath,
        txSteps: lastTxSteps,
        syncErr: lastInitSyncErrInfo ?? null,
        diagnostic: lastDiagnostic,
        message: error instanceof Error ? error.message : String(error),
      });
      try {
        const relinkResult = await relinkTelegramIfNeeded(`retry_after_${errCode}`, true);
        if (relinkResult.activeAuthUid && relinkResult.docAuthUid === relinkResult.activeAuthUid) {
          const retryResult = await executeClaimTransaction();
          console.info('[dailyBonus] Retry after Telegram relink succeeded:', {
            targetUserId: uid,
            authUid: relinkResult.activeAuthUid,
            docAuthUid: relinkResult.docAuthUid,
            txId,
            txSteps: lastTxSteps,
          });
          runPostClaimUserSyncIfNeeded();
          return retryResult;
        }
      } catch (retryError) {
        const retryCode = extractFirestoreErrorCode(retryError);
        console.error('[dailyBonus] Retry after Telegram relink failed:', {
          code: retryCode,
          operationType: OperationType.WRITE,
          path: activePath,
          txSteps: lastTxSteps,
          syncErr: lastInitSyncErrInfo ?? null,
          diagnostic: lastDiagnostic,
          message: retryError instanceof Error ? retryError.message : String(retryError),
        });
        logFirestoreError(retryError, OperationType.WRITE, activePath);
        throw new Error(formatClaimErrorWithDetails(retryError, retryCode));
      }
    }

    if (
      error instanceof Error &&
      (error.message.includes('уже получен') ||
        error.message.includes('заблокирован') ||
        error.message.includes('не найден') ||
        error.message.includes('не создан'))
    ) {
      throw error;
    }
    console.error('[dailyBonus] Transaction failed:', {
      code: errCode,
      operationType: OperationType.WRITE,
      path: activePath,
      txSteps: lastTxSteps,
      syncErr: lastInitSyncErrInfo ?? null,
      diagnostic: lastDiagnostic,
      message: error instanceof Error ? error.message : String(error),
    });
    logFirestoreError(error, OperationType.WRITE, activePath);
    throw new Error(formatClaimErrorWithDetails(error, errCode));
  }
}

export async function claimRescueRefill(
  transport: LobbyTransportKind,
  uid: string,
  options?: BonusClaimOptions
): Promise<RescueRefillClaimResult> {
  const nowMs = Date.now();
  const txId = `rescue_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const wallet = ensureLocalWalletInStorage(uid, nowMs);
    const localProfile = loadPlayerProfile();
    const baseProfile =
      options?.fallbackProfile && localProfile.id !== options.fallbackProfile.id
        ? options.fallbackProfile
        : localProfile;
    const status = computeRescueStatus({
      coinsBalance: wallet.balance,
      lastRescueClaimAtMs: baseProfile.lastRescueClaimAtMs ?? null,
      nowMs,
    });
    if (!status.isBelowThreshold) {
      throw new Error(
        `Спасательный круг доступен только при балансе ниже ${RESCUE_THRESHOLD} очков.`
      );
    }
    if (!status.canClaim) {
      throw new Error(
        `Следующее бесплатное пополнение будет доступно через ${formatCountdownMs(status.remainingMs)}.`
      );
    }
    const nextBalance = wallet.balance + RESCUE_AMOUNT;
    const nextWallet: WalletDoc = {
      ...wallet,
      balance: nextBalance,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'rescue_refill',
      updatedAtMs: nowMs,
    };
    const wallets = readLocalWalletMap();
    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    writeLocalTxMap(
      appendLocalTx(readLocalTxMap(), uid, {
        txId,
        uid,
        type: 'rescue_refill',
        amount: RESCUE_AMOUNT,
        signedDelta: RESCUE_AMOUNT,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: `Спасательный круг: +${RESCUE_AMOUNT} очков`,
        createdAtMs: nowMs,
      })
    );
    savePlayerProfile({
      ...baseProfile,
      coinsBalance: nextBalance,
      lastRescueClaimAtMs: nowMs,
    });
    return { wallet: nextWallet, amount: RESCUE_AMOUNT, claimedAtMs: nowMs };
  }

  const walletPath = `wallets/${uid}`;
  const walletRef = doc(db, 'wallets', uid);
  const userRef = doc(db, 'users', uid);
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);

  let activePath = walletPath;

  try {
    activePath = `prepare:${uid}`;
    await ensureProfileAndWalletReadyForClaim(uid, options);
    activePath = `${walletPath}+users/${uid}+transactions/${txId}`;

    return await runTransaction(db, async (tx) => {
      const [userSnap, walletSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(walletRef),
      ]);
      if (!userSnap.exists()) {
        throw new Error('Профиль игрока не найден. Попробуйте перезайти в аккаунт.');
      }
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан. Подождите пару секунд и повторите.');
      }

      const userData = userSnap.data() as Record<string, unknown>;
      if (userData.isBanned === true) {
        throw new Error('Аккаунт заблокирован — пополнение недоступно.');
      }

      const wallet = walletSnap.data() as WalletDoc;
      if (wallet.balance >= RESCUE_THRESHOLD) {
        throw new Error(
          `Спасательный круг доступен только при балансе ниже ${RESCUE_THRESHOLD} очков.`
        );
      }

      const lastRescueMs = extractTsMs(userData.lastRescueClaimAt);
      const status = computeRescueStatus({
        coinsBalance: wallet.balance,
        lastRescueClaimAtMs: lastRescueMs,
        nowMs,
      });
      if (!status.canClaim) {
        throw new Error(
          `Следующее бесплатное пополнение будет доступно через ${formatCountdownMs(
            Math.max(1000, status.remainingMs || RESCUE_INTERVAL_MS)
          )}.`
        );
      }

      const nextBalance = wallet.balance + RESCUE_AMOUNT;

      tx.update(userRef, {
        coinsBalance: nextBalance,
        lastRescueClaimAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(walletRef, {
        balance: nextBalance,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'rescue_refill',
        updatedAt: serverTimestamp(),
      });

      tx.set(
        txRef,
        buildFirebaseTxPayload({
          txId,
          uid,
          type: 'rescue_refill',
          amount: RESCUE_AMOUNT,
          signedDelta: RESCUE_AMOUNT,
          roomCode: null,
          stake: 0,
          pot: 0,
          rakeAmount: 0,
          balanceAfter: nextBalance,
          description: `Спасательный круг: +${RESCUE_AMOUNT} очков`,
        })
      );

      return {
        wallet: {
          ...wallet,
          balance: nextBalance,
          lastRoomCode: null,
          lastTxId: txId,
          lastAction: 'rescue_refill' as const,
          updatedAtMs: nowMs,
        },
        amount: RESCUE_AMOUNT,
        claimedAtMs: nowMs,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('доступен') ||
        error.message.includes('доступно') ||
        error.message.includes('заблокирован') ||
        error.message.includes('не найден') ||
        error.message.includes('не создан'))
    ) {
      throw error;
    }
    logFirestoreError(error, OperationType.WRITE, activePath);
    throw new Error(
      formatWalletClaimErrorMessage(
        error,
        'Не удалось получить бесплатное пополнение.'
      )
    );
  }
}

export async function claimTestFaucet(
  transport: LobbyTransportKind,
  uid: string,
  economyConfig?: EconomyConfigDoc
): Promise<WalletDoc> {
  if (transport === 'firebase') {
    const res = await claimRescueRefill(transport, uid);
    return res.wallet;
  }

  const cfg = await resolveEconomyConfigForWallet(transport, economyConfig);
  const threshold = cfg.faucetThreshold;
  const amount = cfg.faucetAmount;

  const nowMs = Date.now();
  const current = ensureLocalWalletInStorage(uid, nowMs, cfg.initialBalance);
  if (current.balance >= threshold) {
    throw new Error(
      `Бесплатное пополнение доступно только при балансе ниже ${threshold} очков.`
    );
  }
  const txId = `faucet_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
  const nextWallet: WalletDoc = {
    ...current,
    balance: current.balance + amount,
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
      amount,
      signedDelta: amount,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: nextWallet.balance,
      description: `Спасательный круг (+${amount})`,
      createdAtMs: nowMs,
    })
  );
  return nextWallet;
}
