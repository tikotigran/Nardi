import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  COIN_PURCHASE_PACKS,
  buildCoinPurchaseTxId,
  createCoinPurchaseOrder,
  creditLocalCoinOrderAtomically,
  verifyAndCreditCoinOrder,
} from './coinPurchaseService';
import {
  bankTransferAdapter,
  getCoinPaymentAdapter,
  getCoinPaymentAdapters,
  registerCoinPaymentAdapter,
  telegramStarsAdapter,
  unregisterCoinPaymentAdapter,
  usdtTonAdapter,
} from './paymentAdapters';
import { CoinPaymentAdapter } from './types';

function createMemoryLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

test('adapter registry exposes USDT TON, Telegram Stars, and coming_soon Bank Transfer stub', () => {
  const adapters = getCoinPaymentAdapters();
  const ids = adapters.map((a) => a.id);
  assert.ok(ids.includes('usdt_ton'));
  assert.ok(ids.includes('telegram_stars'));
  assert.ok(ids.includes('bank_transfer'));
  assert.equal(usdtTonAdapter.availability, 'active');
  assert.equal(telegramStarsAdapter.availability, 'active');
  assert.equal(bankTransferAdapter.availability, 'coming_soon');
});

test('adapter registry supports plugging in future acquiring providers without rewriting UI', () => {
  const dummyAdapter: CoinPaymentAdapter = {
    id: 'sepa_instant',
    label: 'SEPA Instant',
    shortLabel: 'SEPA',
    description: 'Future EU bank transfer',
    availability: 'active',
    currencyLabel: 'EUR',
    formatPrice: (pack) => ({
      amount: pack.usdtPrice,
      currency: 'USD',
      formatted: `${pack.usdtPrice.toFixed(2)} EUR`,
    }),
    isAvailable: () => ({ available: true }),
    startCheckout: async () => ({
      accepted: true,
      status: 'awaiting_payment',
      message: 'SEPA invoice ready',
    }),
    checkStatus: async (order) => ({
      status: order.status,
      paid: false,
      message: 'Pending',
    }),
  };

  registerCoinPaymentAdapter(dummyAdapter);
  try {
    const found = getCoinPaymentAdapter('sepa_instant');
    assert.ok(found);
    assert.equal(found?.shortLabel, 'SEPA');
  } finally {
    unregisterCoinPaymentAdapter('sepa_instant');
  }
  assert.equal(getCoinPaymentAdapter('sepa_instant'), null);
});

test('bank_transfer stub never starts checkout, never charges, and never credits coins', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: createMemoryLocalStorage(),
  };
  try {
    await assert.rejects(
      () =>
        createCoinPurchaseOrder({
          packId: COIN_PURCHASE_PACKS[0].id,
          methodId: 'bank_transfer',
          context: {
            uid: 'u_bank_test',
            playerName: 'Tester',
            transport: 'local-tabs',
            isTelegramMiniApp: false,
          },
        }),
      /в разработке|недоступны/i
    );

    const status = await bankTransferAdapter.checkStatus(
      {
        orderId: 'ord_stub_1',
        uid: 'u_bank_test',
        playerName: 'Tester',
        packId: COIN_PURCHASE_PACKS[0].id,
        packLabel: 'Старт',
        coinsAmount: 2000,
        methodId: 'bank_transfer',
        priceAmount: 0.5,
        priceCurrency: 'USD',
        status: 'failed',
        mode: 'demo',
        createdAtMs: 1,
        updatedAtMs: 1,
      },
      {
        uid: 'u_bank_test',
        playerName: 'Tester',
        transport: 'local-tabs',
        isTelegramMiniApp: false,
      }
    );
    assert.equal(status.paid, false);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('USDT (TON) checkout generates memo & deep link and credits shopCoinsBalance idempotently in local mode', async () => {
  const storage = createMemoryLocalStorage();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: storage };

  try {
    const pack = COIN_PURCHASE_PACKS[0];
    const created = await createCoinPurchaseOrder({
      packId: pack.id,
      methodId: 'usdt_ton',
      context: {
        uid: 'u_ton_1',
        playerName: 'Player One',
        transport: 'local-tabs',
        isTelegramMiniApp: false,
      },
    });

    assert.equal(created.creditedNow, false);
    assert.equal(created.order.status, 'awaiting_payment');
    assert.ok(created.order.tonAddress);
    assert.ok(created.order.tonMemo?.startsWith('NRD-'));
    assert.ok(created.order.tonDeepLink?.startsWith('ton://transfer/'));

    // First simulated confirmation credits shopCoinsBalance atomically without touching room credits.
    const verified1 = await verifyAndCreditCoinOrder({
      order: created.order,
      context: {
        uid: 'u_ton_1',
        playerName: 'Player One',
        transport: 'local-tabs',
        isTelegramMiniApp: false,
        simulatePaidInLocal: true,
      },
    });
    assert.equal(verified1.creditedNow, true);
    assert.equal(verified1.order.status, 'confirmed');
    assert.equal(verified1.order.creditedTxId, buildCoinPurchaseTxId(created.order.orderId));
    assert.equal(verified1.wallet?.shopCoinsBalance, pack.coins);
    assert.equal(verified1.wallet?.balance, 1000); // room credits untouched!

    // Second attempt for the same order must NOT double-credit.
    const verified2 = creditLocalCoinOrderAtomically(verified1.order);
    assert.equal(verified2.creditedNow, false);
    assert.equal(verified2.wallet.shopCoinsBalance, pack.coins);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Telegram Stars adapter adapts message for Mini App vs browser', async () => {
  const miniAppRes = await telegramStarsAdapter.startCheckout(
    {
      orderId: 'ord_tma_1',
      uid: 'tg_123',
      packId: 'pack_start',
      packLabel: 'Старт',
      coinsAmount: 2000,
      priceAmount: 25,
      priceCurrency: 'STARS',
    },
    {
      uid: 'tg_123',
      playerName: 'TG User',
      transport: 'local-tabs',
      isTelegramMiniApp: true,
    }
  );
  assert.equal(miniAppRes.accepted, true);
  assert.equal(miniAppRes.status, 'awaiting_payment');

  const browserRes = await telegramStarsAdapter.startCheckout(
    {
      orderId: 'ord_web_1',
      uid: 'u_web',
      packId: 'pack_start',
      packLabel: 'Старт',
      coinsAmount: 2000,
      priceAmount: 25,
      priceCurrency: 'STARS',
    },
    {
      uid: 'u_web',
      playerName: 'Web User',
      transport: 'local-tabs',
      isTelegramMiniApp: false,
    }
  );
  assert.equal(browserRes.accepted, true);
  assert.equal(browserRes.status, 'pending_verification');
  assert.match(browserRes.message, /Telegram/);
});

test('firestore.rules gates coin_purchase shopCoinsBalance credit strictly to isAdmin()', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /function isValidWalletCoinPurchaseConfirmUpdate\(userId\)/);
  assert.match(rules, /incoming\(\)\.lastAction == 'coin_purchase'/);
  assert.match(rules, /isValidWalletCoinPurchaseConfirmUpdate\(userId\)/);
  assert.match(rules, /isAdmin\(\)\s*&&\s*incoming\(\)\.type == 'coin_purchase'/);
});
