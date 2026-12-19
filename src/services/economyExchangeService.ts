import {
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  logFirestoreError,
} from '../firebase';
import {
  CoinToCreditPackage,
  buildCoinsToCreditsTxDescription,
  computeAdRewardStatus,
  planCoinsToCreditsExchange,
  sanitizeAdRewardSettings,
  sanitizeCoinToCreditPackages,
} from '../game/economyPackages';
import {
  formatCredits,
  formatShopCoins,
  getRoomCreditsBalance,
  getShopCoinsBalance,
} from '../game/skinShop';
import {
  EconomyConfigDoc,
  LobbyTransportKind,
  PlayerProfile,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import {
  createInitialWalletDoc,
  readLocalEconomyConfig,
  readLocalTxMap,
  readLocalWalletMap,
  writeLocalTxMap,
  writeLocalWalletMap,
} from './walletService';
import {
  extractFirestoreErrorCode,
  formatCountdownMs,
} from './walletLogic';
import { loadPlayerProfile, savePlayerProfile } from './profileService';

function extractTsMs(value: unknown): number | null {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis?: () => number }).toMillis === 'function'
  ) {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  return null;
}

function formatExchangeFirestoreError(error: unknown, fallback: string): string {
  const code = extractFirestoreErrorCode(error);
  if (code === 'permission-denied') {
    return 'Нет прав доступа для операции обмена/награды. Убедитесь, что актуальные правила firestore.rules опубликованы в Firebase Console для базы (default).';
  }
  if (code === 'unauthenticated') {
    return 'Сессия входа истекла. Перезапустите приложение и попробуйте снова.';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'Ошибка сети. Проверьте интернет-соединение и попробуйте снова.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export interface ExchangeCoinsToCreditsResult {
  wallet: WalletDoc;
  packageItem: CoinToCreditPackage;
  coinsSpent: number;
  creditsReceived: number;
  tx: WalletTransactionDoc;
}

/**
 * Atomic transaction: exchanges a fixed package of yellow coins (`shopCoinsBalance`)
 * into green room credits (`balance`).
 * In Firebase mode, always reads live `config/economy` inside `runTransaction`
 * so tampered client prices are impossible.
 */
export async function exchangeCoinsToCreditsPackage(params: {
  transport: LobbyTransportKind;
  uid: string;
  packageId: string;
  fallbackPackages?: readonly CoinToCreditPackage[];
}): Promise<ExchangeCoinsToCreditsResult> {
  const { transport, uid, packageId } = params;
  const nowMs = Date.now();
  const txId = `c2cr_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const localCfg = readLocalEconomyConfig();
    const packages = sanitizeCoinToCreditPackages(
      localCfg.coinToCreditPackages ?? params.fallbackPackages
    );
    const wallets = readLocalWalletMap();
    const wallet = wallets[uid] ?? createInitialWalletDoc(uid, nowMs);
    const plan = planCoinsToCreditsExchange({
      packageId,
      packages,
      currentShopCoins: getShopCoinsBalance(wallet),
      currentRoomCredits: getRoomCreditsBalance(wallet),
    });

    if (!plan.valid || !plan.packageItem) {
      throw new Error(plan.error ?? 'Невозможно выполнить обмен.');
    }

    const description = buildCoinsToCreditsTxDescription(plan.packageItem);
    const nextWallet: WalletDoc = {
      ...wallet,
      balance: plan.nextRoomCredits,
      frozen: wallet.frozen,
      shopCoinsBalance: plan.nextShopCoins,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'exchange_to_credits',
      updatedAtMs: nowMs,
    };

    const txDoc: WalletTransactionDoc = {
      txId,
      uid,
      type: 'coins_to_credits_exchange',
      currency: 'coins',
      amount: plan.coinsToSpend,
      signedDelta: -plan.coinsToSpend,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: plan.nextRoomCredits,
      shopCoinsBalanceAfter: plan.nextShopCoins,
      itemId: plan.packageItem.id,
      description,
      createdAtMs: nowMs,
    };

    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    const txMap = readLocalTxMap();
    writeLocalTxMap({
      ...txMap,
      [uid]: [txDoc, ...(txMap[uid] ?? [])].slice(0, 100),
    });

    const localProfile = loadPlayerProfile();
    if (localProfile.id === uid) {
      savePlayerProfile({
        ...localProfile,
        coinsBalance: plan.nextRoomCredits,
        shopCoinsBalance: plan.nextShopCoins,
      });
    }

    return {
      wallet: nextWallet,
      packageItem: plan.packageItem,
      coinsSpent: plan.coinsToSpend,
      creditsReceived: plan.creditsToReceive,
      tx: txDoc,
    };
  }

  const walletRef = doc(db, 'wallets', uid);
  const userRef = doc(db, 'users', uid);
  const econRef = doc(db, 'config', 'economy');
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, userSnap, econSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
        tx.get(econRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан.');
      }
      if (!userSnap.exists()) {
        throw new Error('Профиль игрока не найден.');
      }

      const econData = econSnap.exists()
        ? (econSnap.data() as Record<string, unknown>)
        : null;
      const livePackages = sanitizeCoinToCreditPackages(
        econData?.coinToCreditPackages
      );

      const walletData = walletSnap.data() as WalletDoc;
      const frozen = Math.max(0, Math.floor(Number(walletData.frozen) || 0));
      const plan = planCoinsToCreditsExchange({
        packageId,
        packages: livePackages,
        currentShopCoins: getShopCoinsBalance(walletData),
        currentRoomCredits: getRoomCreditsBalance(walletData),
      });

      if (!plan.valid || !plan.packageItem) {
        throw new Error(plan.error ?? 'Невозможно выполнить обмен.');
      }

      const description = buildCoinsToCreditsTxDescription(plan.packageItem);

      tx.update(walletRef, {
        balance: plan.nextRoomCredits,
        frozen,
        shopCoinsBalance: plan.nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'exchange_to_credits',
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        coinsBalance: plan.nextRoomCredits,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        uid,
        type: 'coins_to_credits_exchange',
        currency: 'coins',
        amount: plan.coinsToSpend,
        signedDelta: -plan.coinsToSpend,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: plan.nextRoomCredits,
        shopCoinsBalanceAfter: plan.nextShopCoins,
        itemId: plan.packageItem.id,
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
        lastAction: 'exchange_to_credits',
        updatedAtMs: nowMs,
      };
      const txDoc: WalletTransactionDoc = {
        txId,
        uid,
        type: 'coins_to_credits_exchange',
        currency: 'coins',
        amount: plan.coinsToSpend,
        signedDelta: -plan.coinsToSpend,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: plan.nextRoomCredits,
        shopCoinsBalanceAfter: plan.nextShopCoins,
        itemId: plan.packageItem.id,
        description,
        createdAtMs: nowMs,
      };

      return {
        wallet: nextWallet,
        packageItem: plan.packageItem,
        coinsSpent: plan.coinsToSpend,
        creditsReceived: plan.creditsToReceive,
        tx: txDoc,
      };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `wallets/${uid}+users/${uid}+config/economy`);
    throw new Error(
      formatExchangeFirestoreError(error, 'Не удалось обменять монеты на кредиты.')
    );
  }
}

export interface ClaimAdRewardResult {
  wallet: WalletDoc;
  creditsRewarded: number;
  claimedAtMs: number;
  dailyCount: number;
  dayKey: string;
  tx: WalletTransactionDoc;
}

/**
 * Atomic transaction: grants rewarded ad green credits (`balance`, default 1 450 credits)
 * after enforcing server-side/local cooldown and daily claim cap.
 */
export async function claimAdRewardCredits(params: {
  transport: LobbyTransportKind;
  uid: string;
  fallbackConfig?: Partial<EconomyConfigDoc>;
  fallbackProfile?: PlayerProfile;
}): Promise<ClaimAdRewardResult> {
  const { transport, uid } = params;
  const nowMs = Date.now();
  const txId = `ad_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const localCfg = readLocalEconomyConfig();
    const adSettings = sanitizeAdRewardSettings({
      adRewardCredits: localCfg.adRewardCredits ?? params.fallbackConfig?.adRewardCredits,
      adRewardCooldownSec:
        localCfg.adRewardCooldownSec ?? params.fallbackConfig?.adRewardCooldownSec,
      adRewardDailyLimit:
        localCfg.adRewardDailyLimit ?? params.fallbackConfig?.adRewardDailyLimit,
    });
    const baseProfile = params.fallbackProfile ?? loadPlayerProfile();
    const status = computeAdRewardStatus({
      lastAdRewardClaimAtMs: baseProfile.lastAdRewardClaimAtMs ?? null,
      adRewardDailyCount: baseProfile.adRewardDailyCount ?? 0,
      adRewardDailyKey: baseProfile.adRewardDailyKey ?? null,
      rewardCredits: adSettings.adRewardCredits,
      cooldownSec: adSettings.adRewardCooldownSec,
      dailyLimit: adSettings.adRewardDailyLimit,
      nowMs,
    });

    if (status.isDailyLimitReached) {
      throw new Error(
        `Достигнут дневной лимит просмотров рекламы (${status.dailyLimit}/${status.dailyLimit}). Попробуйте завтра.`
      );
    }
    if (status.isOnCooldown) {
      throw new Error(
        `Награда за рекламу будет доступна через ${formatCountdownMs(status.cooldownRemainingMs)}.`
      );
    }

    const wallets = readLocalWalletMap();
    const wallet = wallets[uid] ?? createInitialWalletDoc(uid, nowMs);
    const currentCredits = getRoomCreditsBalance(wallet);
    const shopCoins = getShopCoinsBalance(wallet);
    const nextCredits = currentCredits + status.rewardCredits;
    const nextDailyCount = status.dailyClaimed + 1;
    const description = `Награда за просмотр рекламы: +${formatCredits(status.rewardCredits)}`.slice(0, 140);

    const nextWallet: WalletDoc = {
      ...wallet,
      balance: nextCredits,
      frozen: wallet.frozen,
      shopCoinsBalance: shopCoins,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'ad_reward',
      updatedAtMs: nowMs,
    };

    const txDoc: WalletTransactionDoc = {
      txId,
      uid,
      type: 'ad_reward',
      currency: 'credits',
      amount: status.rewardCredits,
      signedDelta: status.rewardCredits,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: nextCredits,
      shopCoinsBalanceAfter: shopCoins,
      itemId: null,
      description,
      createdAtMs: nowMs,
    };

    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    const txMap = readLocalTxMap();
    writeLocalTxMap({
      ...txMap,
      [uid]: [txDoc, ...(txMap[uid] ?? [])].slice(0, 100),
    });

    if (baseProfile.id === uid) {
      savePlayerProfile({
        ...baseProfile,
        coinsBalance: nextCredits,
        lastAdRewardClaimAtMs: nowMs,
        adRewardDailyCount: nextDailyCount,
        adRewardDailyKey: status.dayKey,
      });
    }

    return {
      wallet: nextWallet,
      creditsRewarded: status.rewardCredits,
      claimedAtMs: nowMs,
      dailyCount: nextDailyCount,
      dayKey: status.dayKey,
      tx: txDoc,
    };
  }

  const walletRef = doc(db, 'wallets', uid);
  const userRef = doc(db, 'users', uid);
  const econRef = doc(db, 'config', 'economy');
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, userSnap, econSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
        tx.get(econRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан.');
      }
      if (!userSnap.exists()) {
        throw new Error('Профиль игрока не найден.');
      }

      const econData = econSnap.exists()
        ? (econSnap.data() as Record<string, unknown>)
        : null;
      const adSettings = sanitizeAdRewardSettings(econData);

      const userData = userSnap.data() as Record<string, unknown>;
      const status = computeAdRewardStatus({
        lastAdRewardClaimAtMs: extractTsMs(userData.lastAdRewardClaimAt),
        adRewardDailyCount:
          typeof userData.adRewardDailyCount === 'number'
            ? userData.adRewardDailyCount
            : 0,
        adRewardDailyKey:
          typeof userData.adRewardDailyKey === 'string'
            ? userData.adRewardDailyKey
            : null,
        rewardCredits: adSettings.adRewardCredits,
        cooldownSec: adSettings.adRewardCooldownSec,
        dailyLimit: adSettings.adRewardDailyLimit,
        nowMs,
      });

      if (status.isDailyLimitReached) {
        throw new Error(
          `Достигнут дневной лимит просмотров рекламы (${status.dailyLimit}/${status.dailyLimit}). Попробуйте завтра.`
        );
      }
      if (status.isOnCooldown) {
        throw new Error(
          `Награда за рекламу будет доступна через ${formatCountdownMs(status.cooldownRemainingMs)}.`
        );
      }

      const walletData = walletSnap.data() as WalletDoc;
      const frozen = Math.max(0, Math.floor(Number(walletData.frozen) || 0));
      const currentCredits = getRoomCreditsBalance(walletData);
      const shopCoins = getShopCoinsBalance(walletData);
      const nextCredits = currentCredits + status.rewardCredits;
      const nextDailyCount = status.dailyClaimed + 1;
      const description = `Награда за просмотр рекламы: +${formatCredits(status.rewardCredits)}`.slice(0, 140);

      tx.update(walletRef, {
        balance: nextCredits,
        frozen,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'ad_reward',
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        coinsBalance: nextCredits,
        lastAdRewardClaimAt: serverTimestamp(),
        adRewardDailyCount: nextDailyCount,
        adRewardDailyKey: status.dayKey,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        uid,
        type: 'ad_reward',
        currency: 'credits',
        amount: status.rewardCredits,
        signedDelta: status.rewardCredits,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextCredits,
        shopCoinsBalanceAfter: shopCoins,
        itemId: null,
        description,
        createdAt: serverTimestamp(),
      });

      const nextWallet: WalletDoc = {
        ...walletData,
        balance: nextCredits,
        frozen,
        shopCoinsBalance: shopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'ad_reward',
        updatedAtMs: nowMs,
      };
      const txDoc: WalletTransactionDoc = {
        txId,
        uid,
        type: 'ad_reward',
        currency: 'credits',
        amount: status.rewardCredits,
        signedDelta: status.rewardCredits,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: nextCredits,
        shopCoinsBalanceAfter: shopCoins,
        itemId: null,
        description,
        createdAtMs: nowMs,
      };

      return {
        wallet: nextWallet,
        creditsRewarded: status.rewardCredits,
        claimedAtMs: nowMs,
        dailyCount: nextDailyCount,
        dayKey: status.dayKey,
        tx: txDoc,
      };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `wallets/${uid}+users/${uid}+config/economy`);
    throw new Error(
      formatExchangeFirestoreError(error, 'Не удалось начислить награду за рекламу.')
    );
  }
}

export { formatCredits, formatShopCoins };
