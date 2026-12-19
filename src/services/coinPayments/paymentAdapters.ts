import {
  PLATFORM_TON_DEPOSIT_ADDRESS,
  generateTonDepositMemo,
} from '../cashierLogic';
import {
  CoinPaymentAdapter,
  CoinPaymentMethodId,
  CoinPurchasePack,
} from './types';

interface TelegramInvoiceWebApp {
  openInvoice?: (
    url: string,
    callback?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void
  ) => void;
}

function getTelegramInvoiceWebApp(): TelegramInvoiceWebApp | null {
  if (typeof window === 'undefined') return null;
  const tg = (
    window as unknown as {
      Telegram?: { WebApp?: TelegramInvoiceWebApp };
    }
  ).Telegram?.WebApp;
  return tg ?? null;
}

export function buildTonTransferDeepLink(params: {
  address: string;
  memo: string;
  usdtAmount: number;
}): string {
  const query = new URLSearchParams({
    text: params.memo,
  });
  return `ton://transfer/${encodeURIComponent(params.address)}?${query.toString()}`;
}

export const usdtTonAdapter: CoinPaymentAdapter = {
  id: 'usdt_ton',
  label: 'USDT (TON / TON Connect)',
  shortLabel: 'USDT (TON)',
  description: 'Перевод USDT в сети TON с уникальным memo и проверкой статуса',
  availability: 'active',
  currencyLabel: 'USDT',
  formatPrice(pack: CoinPurchasePack) {
    return {
      amount: pack.usdtPrice,
      currency: 'USDT',
      formatted: `${pack.usdtPrice.toFixed(2)} USDT`,
    };
  },
  isAvailable() {
    return { available: true };
  },
  async startCheckout(order, ctx) {
    const baseMemo = generateTonDepositMemo(ctx.uid);
    const shortOrder = order.orderId.slice(-5).toUpperCase();
    const memo = `${baseMemo}-${shortOrder}`;
    const deepLink = buildTonTransferDeepLink({
      address: PLATFORM_TON_DEPOSIT_ADDRESS,
      memo,
      usdtAmount: order.priceAmount,
    });

    return {
      accepted: true,
      status: 'awaiting_payment',
      providerRef: `ton_${memo}`,
      tonAddress: PLATFORM_TON_DEPOSIT_ADDRESS,
      tonMemo: memo,
      tonDeepLink: deepLink,
      message:
        ctx.transport === 'firebase'
          ? 'Переведите точную сумму USDT в сети TON с указанным memo, затем нажмите «Проверить оплату». В облачном режиме начисление подтверждается сервером/администратором.'
          : 'Счёт USDT (TON) сформирован. Отправьте перевод с memo (или нажмите «Подтвердить тест» в локальном превью) и проверьте статус.',
    };
  },
  async checkStatus(order, ctx) {
    if (order.status === 'confirmed') {
      return {
        status: 'confirmed',
        paid: true,
        providerRef: order.providerRef ?? null,
        message: 'Платёж уже подтверждён, монеты начислены.',
      };
    }
    if (order.status === 'cancelled') {
      return {
        status: 'cancelled',
        paid: false,
        providerRef: order.providerRef ?? null,
        message: 'Заказ отменён.',
      };
    }

    // In local preview mode allow explicit simulated verification.
    if (ctx.transport !== 'firebase' && ctx.simulatePaidInLocal) {
      return {
        status: 'confirmed',
        paid: true,
        providerRef: order.providerRef ?? `ton_sim_${order.orderId}`,
        message: 'Демо-проверка пройдена: перевод подтверждён, монеты начислены.',
      };
    }

    // In Firebase mode never auto-confirm client-side without server/admin verification.
    const hasTxHash = Boolean(ctx.txHash && ctx.txHash.trim().length >= 8);
    return {
      status: 'pending_verification',
      paid: false,
      providerRef: hasTxHash ? ctx.txHash!.trim() : order.providerRef ?? null,
      message:
        ctx.transport === 'firebase'
          ? hasTxHash
            ? 'Хэш транзакции сохранён. Ожидается серверное подтверждение TON API / администратором.'
            : 'Ожидается поступление USDT в сети TON и подтверждение платежа на сервере.'
          : 'Оплата ещё не подтверждена. Для проверки полного цикла в демо-режиме нажмите «Подтвердить (демо)».',
    };
  },
};

export const telegramStarsAdapter: CoinPaymentAdapter = {
  id: 'telegram_stars',
  label: 'Telegram Stars',
  shortLabel: 'Telegram Stars',
  description: 'Оплата звёздами Telegram внутри Mini App / WebView',
  availability: 'active',
  currencyLabel: 'STARS',
  formatPrice(pack: CoinPurchasePack) {
    return {
      amount: pack.starsPrice,
      currency: 'STARS',
      formatted: `${pack.starsPrice} ★`,
    };
  },
  isAvailable(ctx) {
    if (!ctx.isTelegramMiniApp) {
      return {
        available: true,
        reason:
          'Оптимально внутри Telegram Mini App. В обычном браузере счёт создаётся в режиме ожидания.',
      };
    }
    return { available: true };
  },
  async startCheckout(order, ctx) {
    const webApp = ctx.isTelegramMiniApp ? getTelegramInvoiceWebApp() : null;
    if (webApp?.openInvoice && ctx.invoiceUrl) {
      const outcome = await new Promise<'paid' | 'cancelled' | 'failed' | 'pending'>(
        (resolve) => {
          try {
            webApp.openInvoice?.(ctx.invoiceUrl!, (status) => {
              resolve(status);
            });
          } catch {
            resolve('failed');
          }
        }
      );

      if (outcome === 'paid') {
        return {
          accepted: true,
          status:
            ctx.transport === 'firebase' ? 'pending_verification' : 'confirmed',
          providerRef: `tgstars_${order.orderId}`,
          starsInvoiceUrl: ctx.invoiceUrl,
          message:
            ctx.transport === 'firebase'
              ? 'Счёт оплачен в Telegram. Ожидается серверное подтверждение Telegram Bot API для начисления монет.'
              : 'Оплата Telegram Stars подтверждена!',
        };
      }
      if (outcome === 'cancelled') {
        return {
          accepted: false,
          status: 'cancelled',
          providerRef: `tgstars_${order.orderId}`,
          message: 'Оплата Telegram Stars отменена пользователем.',
        };
      }
      if (outcome === 'failed') {
        return {
          accepted: false,
          status: 'failed',
          providerRef: `tgstars_${order.orderId}`,
          message: 'Не удалось провести счёт Telegram Stars. Попробуйте снова.',
        };
      }
    }

    return {
      accepted: true,
      status: ctx.isTelegramMiniApp ? 'awaiting_payment' : 'pending_verification',
      providerRef: `tgstars_${order.orderId}`,
      starsInvoiceUrl: ctx.invoiceUrl ?? null,
      message: ctx.isTelegramMiniApp
        ? ctx.transport === 'firebase'
          ? 'Счёт Telegram Stars создан. Для авто-оплаты подключите Telegram Bot API webhook (invoice URL). Заявка ожидает подтверждения.'
          : 'Счёт Telegram Stars готов (демо-режим без Bot Token). Нажмите «Подтвердить (демо)» для проверки начисления.'
        : 'Вы открыли приложение вне Telegram. Запустите игру в Telegram Mini App для нативной оплаты Stars или выберите USDT (TON).',
    };
  },
  async checkStatus(order, ctx) {
    if (order.status === 'confirmed') {
      return {
        status: 'confirmed',
        paid: true,
        providerRef: order.providerRef ?? null,
        message: 'Оплата Telegram Stars подтверждена, монеты начислены.',
      };
    }
    if (order.status === 'cancelled') {
      return {
        status: 'cancelled',
        paid: false,
        providerRef: order.providerRef ?? null,
        message: 'Заказ отменён.',
      };
    }

    if (ctx.transport !== 'firebase' && ctx.simulatePaidInLocal) {
      return {
        status: 'confirmed',
        paid: true,
        providerRef: order.providerRef ?? `tgstars_sim_${order.orderId}`,
        message: 'Демо-подтверждение Telegram Stars: монеты начислены.',
      };
    }

    return {
      status: 'pending_verification',
      paid: false,
      providerRef: order.providerRef ?? null,
      message:
        ctx.transport === 'firebase'
          ? 'Ожидается подтверждение оплаты Telegram Stars через серверный webhook / администратора.'
          : 'Счёт Telegram Stars ожидает подтверждения. В локальном превью используйте «Подтвердить (демо)».',
    };
  },
};

export const bankTransferAdapter: CoinPaymentAdapter = {
  id: 'bank_transfer',
  label: 'Банковский перевод',
  shortLabel: 'Банк',
  description:
    'Реальный банковский эквайринг (карты / SEPA / перевод) будет подключён позже.',
  availability: 'coming_soon',
  badgeText: 'Скоро',
  currencyLabel: 'USD',
  formatPrice(pack: CoinPurchasePack) {
    return {
      amount: pack.usdtPrice,
      currency: 'USD',
      formatted: `$${pack.usdtPrice.toFixed(2)}`,
    };
  },
  isAvailable() {
    return {
      available: false,
      reason:
        'В разработке: реальный банковский эквайринг будет подключён позже. Списание и начисление монет недоступны.',
    };
  },
  async startCheckout() {
    return {
      accepted: false,
      status: 'failed',
      message:
        'Банковский перевод пока в разработке. Списание средств не выполняется и монеты не начисляются.',
    };
  },
  async checkStatus(order) {
    return {
      status: order.status,
      paid: false,
      providerRef: null,
      message:
        'Банковский перевод неактивен — реальный эквайринг будет подключён позже.',
    };
  },
};

const adapterRegistry = new Map<CoinPaymentMethodId, CoinPaymentAdapter>([
  [usdtTonAdapter.id, usdtTonAdapter],
  [telegramStarsAdapter.id, telegramStarsAdapter],
  [bankTransferAdapter.id, bankTransferAdapter],
]);

export function registerCoinPaymentAdapter(adapter: CoinPaymentAdapter): void {
  adapterRegistry.set(adapter.id, adapter);
}

export function unregisterCoinPaymentAdapter(id: CoinPaymentMethodId): void {
  adapterRegistry.delete(id);
}

export function getCoinPaymentAdapters(): CoinPaymentAdapter[] {
  return Array.from(adapterRegistry.values());
}

export function getCoinPaymentAdapter(
  id: CoinPaymentMethodId
): CoinPaymentAdapter | null {
  return adapterRegistry.get(id) ?? null;
}
