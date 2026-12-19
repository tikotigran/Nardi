import { LobbyTransportKind } from '../../game/types';

export type BuiltInCoinPaymentMethodId =
  | 'usdt_ton'
  | 'telegram_stars'
  | 'bank_transfer';

/**
 * Extensible payment method identifier.
 * Future real providers (e.g. 'card', 'sepa', 'stripe', 'sbp') can be plugged in
 * via registerCoinPaymentAdapter() without rewriting CoinsModal or crediting logic.
 */
export type CoinPaymentMethodId = BuiltInCoinPaymentMethodId | (string & {});

export type CoinPaymentAvailability = 'active' | 'coming_soon';

export type CoinOrderStatus =
  | 'created'
  | 'awaiting_payment'
  | 'pending_verification'
  | 'confirmed'
  | 'failed'
  | 'cancelled';

export interface CoinPurchasePack {
  id: string;
  label: string;
  coins: number;
  usdtPrice: number;
  starsPrice: number;
  badge?: 'popular' | 'best';
  description?: string;
}

export interface CoinPurchaseOrder {
  orderId: string;
  uid: string;
  playerName: string;
  packId: string;
  packLabel: string;
  coinsAmount: number;
  methodId: CoinPaymentMethodId;
  priceAmount: number;
  priceCurrency: 'USDT' | 'STARS' | 'USD';
  status: CoinOrderStatus;
  mode: 'demo' | 'live_pending';
  /** Payment instructions / metadata returned by the active adapter */
  providerRef?: string | null;
  tonAddress?: string | null;
  tonMemo?: string | null;
  tonDeepLink?: string | null;
  starsInvoiceUrl?: string | null;
  statusMessage?: string | null;
  creditedTxId?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CoinPaymentCheckoutContext {
  uid: string;
  playerName: string;
  playerEmail?: string | null;
  transport: LobbyTransportKind;
  isTelegramMiniApp: boolean;
  /** Optional hook if a live backend issues a Telegram Stars invoice URL. */
  invoiceUrl?: string | null;
  /** Optional user-submitted transaction hash for TON transfer verification. */
  txHash?: string | null;
  /** Internal flag for local preview simulation only (ignored for real Firebase billing). */
  simulatePaidInLocal?: boolean;
  nowMs?: number;
}

export interface CoinPaymentPriceQuote {
  amount: number;
  currency: 'USDT' | 'STARS' | 'USD';
  formatted: string;
}

export interface CoinPaymentStartResult {
  accepted: boolean;
  status: CoinOrderStatus;
  providerRef?: string | null;
  tonAddress?: string | null;
  tonMemo?: string | null;
  tonDeepLink?: string | null;
  starsInvoiceUrl?: string | null;
  message: string;
}

export interface CoinPaymentStatusResult {
  status: CoinOrderStatus;
  paid: boolean;
  providerRef?: string | null;
  message: string;
}

/**
 * Unified adapter interface for purchasing yellow shop coins (`coins`).
 * Plugging in a new acquiring provider requires only implementing this interface
 * and registering it in the adapter registry.
 */
export interface CoinPaymentAdapter {
  readonly id: CoinPaymentMethodId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly availability: CoinPaymentAvailability;
  readonly badgeText?: string;
  readonly currencyLabel: string;
  formatPrice(pack: CoinPurchasePack): CoinPaymentPriceQuote;
  isAvailable(ctx: Pick<CoinPaymentCheckoutContext, 'isTelegramMiniApp'>): {
    available: boolean;
    reason?: string;
  };
  startCheckout(
    order: Pick<
      CoinPurchaseOrder,
      'orderId' | 'uid' | 'packId' | 'packLabel' | 'coinsAmount' | 'priceAmount' | 'priceCurrency'
    >,
    ctx: CoinPaymentCheckoutContext
  ): Promise<CoinPaymentStartResult>;
  checkStatus(
    order: CoinPurchaseOrder,
    ctx: CoinPaymentCheckoutContext
  ): Promise<CoinPaymentStatusResult>;
}
