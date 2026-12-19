import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  Info,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { formatShopCoins } from '../game/skinShop';
import { LobbyTransportKind } from '../game/types';
import {
  COIN_PURCHASE_PACKS,
} from '../services/coinPayments/coinPurchaseService';
import { getCoinPaymentAdapters } from '../services/coinPayments/paymentAdapters';
import {
  CoinOrderStatus,
  CoinPaymentAdapter,
  CoinPaymentMethodId,
  CoinPurchaseOrder,
} from '../services/coinPayments/types';

interface CoinsModalProps {
  isOpen: boolean;
  shopCoinsBalance: number;
  transport: LobbyTransportKind;
  isTelegramMiniApp: boolean;
  orders: CoinPurchaseOrder[];
  activeOrder: CoinPurchaseOrder | null;
  busy: boolean;
  error: string | null;
  notice: string | null;
  onStartPurchase: (packId: string, methodId: CoinPaymentMethodId) => Promise<void>;
  onCheckOrderStatus: (
    order: CoinPurchaseOrder,
    options?: { txHash?: string; simulatePaidInLocal?: boolean }
  ) => Promise<void>;
  onCancelOrder: (orderId: string) => void;
  onSelectActiveOrder: (order: CoinPurchaseOrder | null) => void;
  onClose: () => void;
}

function getAdapterIcon(methodId: CoinPaymentMethodId) {
  if (methodId === 'telegram_stars') return Star;
  if (methodId === 'bank_transfer') return Building2;
  return Wallet;
}

function getOrderStatusMeta(status: CoinOrderStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'confirmed':
      return {
        label: 'Начислено',
        className: 'border-emerald-500/45 bg-emerald-950/50 text-emerald-200',
      };
    case 'awaiting_payment':
      return {
        label: 'Ожидает оплаты',
        className: 'border-amber-500/45 bg-amber-950/45 text-amber-200',
      };
    case 'pending_verification':
      return {
        label: 'Проверка платежа',
        className: 'border-sky-500/45 bg-sky-950/45 text-sky-200',
      };
    case 'cancelled':
      return {
        label: 'Отменён',
        className: 'border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-muted)]',
      };
    case 'failed':
      return {
        label: 'Ошибка',
        className: 'border-rose-500/45 bg-rose-950/45 text-rose-200',
      };
    default:
      return {
        label: 'Создан',
        className: 'border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)]',
      };
  }
}

export const CoinsModal: React.FC<CoinsModalProps> = ({
  isOpen,
  shopCoinsBalance,
  transport,
  isTelegramMiniApp,
  orders,
  activeOrder,
  busy,
  error,
  notice,
  onStartPurchase,
  onCheckOrderStatus,
  onCancelOrder,
  onSelectActiveOrder,
  onClose,
}) => {
  const adapters = useMemo(() => getCoinPaymentAdapters(), []);
  const defaultMethodId = useMemo<CoinPaymentMethodId>(() => {
    if (isTelegramMiniApp && adapters.some((a) => a.id === 'telegram_stars')) {
      return 'telegram_stars';
    }
    return adapters.find((a) => a.availability === 'active')?.id ?? 'usdt_ton';
  }, [adapters, isTelegramMiniApp]);

  const [selectedMethodId, setSelectedMethodId] =
    useState<CoinPaymentMethodId>(defaultMethodId);
  const [copiedField, setCopiedField] = useState<'address' | 'memo' | null>(null);
  const [txHashInput, setTxHashInput] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSelectedMethodId(defaultMethodId);
      setCopiedField(null);
      setTxHashInput('');
    }
  }, [defaultMethodId, isOpen]);

  const selectedAdapter: CoinPaymentAdapter | undefined = useMemo(
    () => adapters.find((a) => a.id === selectedMethodId) ?? adapters[0],
    [adapters, selectedMethodId]
  );

  if (!isOpen || !selectedAdapter) return null;

  const isComingSoon = selectedAdapter.availability === 'coming_soon';
  const availability = selectedAdapter.isAvailable({ isTelegramMiniApp });

  const handleCopy = async (value: string, field: 'address' | 'memo') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1800);
    } catch {
      // Clipboard API may be blocked in restricted WebViews
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coins-modal-title"
      data-testid="coins-modal"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--color-border-strong)] bg-gradient-to-b from-[var(--color-surface-elevated)] via-[var(--color-surface)] to-[var(--color-bg-deep)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border-subtle)] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/55 bg-amber-500/15 text-amber-300">
              <Coins className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="coins-modal-title"
                className="font-serif text-xl font-bold tracking-wide text-[var(--color-text)] sm:text-2xl"
              >
                Монеты
              </h2>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                Покупка жёлтых монет (coins) для магазина скинов и обмена на кредиты
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно монет"
            data-testid="coins-modal-close-btn"
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1.5 text-[var(--color-text-secondary)] transition hover:border-amber-400/70 hover:text-[var(--color-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-4 theme-scrollbar">
          {/* Current Coins Balance */}
          <div
            className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/45 bg-amber-950/20 px-4 py-3"
            data-testid="coins-modal-balance-card"
          >
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/85">
                Текущий баланс монет
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                Скины доски, шашек, заров и пакеты обмена на кредиты
              </div>
            </div>
            <div
              className="font-mono text-2xl font-bold text-amber-200 tabular-nums shrink-0"
              data-testid="coins-modal-balance-value"
            >
              {formatShopCoins(shopCoinsBalance)}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              data-testid="coins-modal-error"
              className="rounded-xl border border-rose-500/45 bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-100"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              data-testid="coins-modal-notice"
              className="rounded-xl border border-emerald-500/45 bg-emerald-950/35 px-3.5 py-2.5 text-xs font-medium text-emerald-100"
            >
              {notice}
            </div>
          )}

          {/* Active Checkout Order View */}
          {activeOrder && activeOrder.status !== 'cancelled' && (
            <section
              data-testid="coins-active-order-panel"
              className="rounded-2xl border border-amber-400/60 bg-[var(--color-surface-elevated)] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[var(--color-text)]">
                      Заказ #{activeOrder.orderId.slice(-6)}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                        getOrderStatusMeta(activeOrder.status).className
                      }`}
                    >
                      {getOrderStatusMeta(activeOrder.status).label}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
                    Пакет «{activeOrder.packLabel}» ·{' '}
                    <span className="font-mono font-bold text-amber-200">
                      +{formatShopCoins(activeOrder.coinsAmount)}
                    </span>{' '}
                    · {activeOrder.priceAmount} {activeOrder.priceCurrency}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectActiveOrder(null)}
                  className="text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                >
                  Скрыть
                </button>
              </div>

              {activeOrder.tonAddress && activeOrder.tonMemo && (
                <div className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 text-xs">
                  <div className="space-y-1">
                    <div className="text-[11px] text-[var(--color-text-muted)]">Адрес USDT (TON)</div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-2.5 py-1.5">
                      <span className="font-mono text-[11px] text-[var(--color-text)] break-all">
                        {activeOrder.tonAddress}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(activeOrder.tonAddress!, 'address')
                        }
                        className="shrink-0 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1 text-amber-200 hover:bg-[var(--color-surface-hover)] cursor-pointer"
                        aria-label="Скопировать адрес TON"
                      >
                        {copiedField === 'address' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-300" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] text-[var(--color-text-muted)]">
                      Обязательный комментарий (memo)
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-[var(--color-surface)] px-2.5 py-1.5">
                      <span
                        className="font-mono text-xs font-bold text-amber-200"
                        data-testid="coins-order-memo"
                      >
                        {activeOrder.tonMemo}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(activeOrder.tonMemo!, 'memo')
                        }
                        className="shrink-0 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1 text-amber-200 hover:bg-[var(--color-surface-hover)] cursor-pointer"
                        aria-label="Скопировать memo"
                      >
                        {copiedField === 'memo' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-300" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {activeOrder.tonDeepLink && (
                      <a
                        href={activeOrder.tonDeepLink}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-900/50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Открыть в TON-кошельке</span>
                      </a>
                    )}
                    <input
                      type="text"
                      value={txHashInput}
                      onChange={(e) => setTxHashInput(e.target.value)}
                      placeholder="Хэш транзакции (необязательно)"
                      className="min-w-[180px] flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-[11px] text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:border-amber-400/60 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {activeOrder.statusMessage && (
                <p className="text-[11px] leading-snug text-[var(--color-text-secondary)]">
                  {activeOrder.statusMessage}
                </p>
              )}

              {activeOrder.status !== 'confirmed' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void onCheckOrderStatus(activeOrder, {
                        txHash: txHashInput.trim() || undefined,
                      })
                    }
                    data-testid="coins-order-check-status-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/60 bg-amber-900/40 px-3.5 py-2 text-xs font-bold text-amber-100 hover:bg-amber-900/65 disabled:opacity-55 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                    <span>Проверить оплату</span>
                  </button>

                  {transport !== 'firebase' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onCheckOrderStatus(activeOrder, {
                          txHash: txHashInput.trim() || undefined,
                          simulatePaidInLocal: true,
                        })
                      }
                      data-testid="coins-order-demo-confirm-btn"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/60 bg-gradient-to-b from-emerald-500 to-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:brightness-105 disabled:opacity-55 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Подтвердить (демо)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCancelOrder(activeOrder.orderId)}
                    data-testid="coins-order-cancel-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:text-rose-200 hover:border-rose-500/45 disabled:opacity-55 cursor-pointer"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Отменить</span>
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Step 1: Payment Method Selector (Adapter Registry) */}
          <section className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              1. Способ оплаты
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {adapters.map((adapter) => {
                const Icon = getAdapterIcon(adapter.id);
                const active = adapter.id === selectedAdapter.id;
                const stub = adapter.availability === 'coming_soon';

                return (
                  <button
                    key={adapter.id}
                    type="button"
                    onClick={() => setSelectedMethodId(adapter.id)}
                    data-testid={`coins-method-${adapter.id}`}
                    className={[
                      'relative flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition cursor-pointer',
                      active
                        ? stub
                          ? 'border-[var(--color-border-strong)] bg-[var(--color-surface-active)]'
                          : 'border-amber-400/80 bg-[var(--color-surface-active)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] hover:border-[var(--color-border-strong)]',
                    ].join(' ')}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                          stub
                            ? 'text-[var(--color-text-secondary)]'
                            : active
                            ? 'text-amber-200'
                            : 'text-[var(--color-text)]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{adapter.shortLabel}</span>
                      </span>
                      {stub && adapter.badgeText && (
                        <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                          {adapter.badgeText}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] leading-snug text-[var(--color-text-muted)]">
                      {stub
                        ? 'В разработке'
                        : adapter.id === 'telegram_stars'
                        ? isTelegramMiniApp
                          ? 'Mini App готов'
                          : 'Через Telegram'
                        : 'Перевод + memo'}
                    </span>
                  </button>
                );
              })}
            </div>

            {isComingSoon ? (
              <div
                data-testid="coins-bank-stub-banner"
                className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-[var(--color-surface-subtle)] px-3.5 py-3 text-xs text-amber-100"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div className="space-y-0.5">
                  <div className="font-bold">Банковский перевод — скоро (в разработке)</div>
                  <p className="text-[11px] leading-snug text-[var(--color-text-secondary)]">
                    Реальный банковский эквайринг (карты, SEPA, перевод) будет подключён позже. Сейчас этот способ работает как заглушка: списание средств и начисление монет не выполняются.
                  </p>
                </div>
              </div>
            ) : availability.reason ? (
              <div className="flex items-start gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-[11px] text-[var(--color-text-muted)]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span>{availability.reason}</span>
              </div>
            ) : null}
          </section>

          {/* Step 2: Coin Purchase Packages */}
          <section className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              2. Пакеты жёлтых монет (coins)
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {COIN_PURCHASE_PACKS.map((pack) => {
                const quote = selectedAdapter.formatPrice(pack);

                return (
                  <article
                    key={pack.id}
                    data-testid={`coins-pack-${pack.id}`}
                    className={[
                      'flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition',
                      pack.badge === 'best'
                        ? 'border-amber-400/75 bg-gradient-to-b from-amber-500/15 to-[var(--color-surface-subtle)]'
                        : pack.badge === 'popular'
                        ? 'border-[var(--color-accent-border)] bg-gradient-to-b from-[var(--color-accent-soft)] to-[var(--color-surface-subtle)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-elevated)]',
                    ].join(' ')}
                  >
                    <div className="space-y-1.5">
                      <div className="flex min-h-[20px] items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
                          {pack.label}
                        </span>
                        {pack.badge && (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              pack.badge === 'best'
                                ? 'bg-amber-500/25 text-amber-100'
                                : 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
                            }`}
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                            <span>{pack.badge === 'best' ? 'Топ' : 'Хит'}</span>
                          </span>
                        )}
                      </div>

                      <div className="font-mono text-xl font-bold text-amber-200 tabular-nums">
                        +{formatShopCoins(pack.coins)}
                      </div>
                      <div className="text-[11px] text-[var(--color-text-muted)]">
                        На баланс магазина
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busy || isComingSoon || !availability.available}
                      onClick={() =>
                        void onStartPurchase(pack.id, selectedAdapter.id)
                      }
                      data-testid={`coins-buy-btn-${pack.id}`}
                      className={`w-full rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        isComingSoon || !availability.available
                          ? 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-dim)] cursor-not-allowed'
                          : 'border-amber-400/75 bg-gradient-to-b from-amber-500 to-amber-700 text-[#1a1008] shadow hover:brightness-105 disabled:opacity-55 cursor-pointer'
                      }`}
                    >
                      {isComingSoon
                        ? 'Скоро'
                        : busy
                        ? 'Создаём счёт...'
                        : `Купить · ${quote.formatted}`}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Compact Orders History */}
          {orders.length > 0 && (
            <section className="space-y-2 border-t border-[var(--color-border-subtle)] pt-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                <Clock className="h-3.5 w-3.5 text-amber-300" />
                <span>Последние заказы монет</span>
              </div>
              <div className="space-y-1.5">
                {orders.slice(0, 4).map((ord) => {
                  const meta = getOrderStatusMeta(ord.status);
                  return (
                    <button
                      key={ord.orderId}
                      type="button"
                      onClick={() => onSelectActiveOrder(ord)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-left text-xs hover:border-[var(--color-border-strong)] cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[var(--color-text-secondary)]">
                          #{ord.orderId.slice(-6)}
                        </span>{' '}
                        <span className="text-amber-200 font-semibold">
                          +{formatShopCoins(ord.coinsAmount)}
                        </span>{' '}
                        <span className="text-[var(--color-text-dim)]">
                          · {ord.priceAmount} {ord.priceCurrency}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <p className="text-[10px] leading-snug text-[var(--color-text-dim)]">
            {transport === 'firebase'
              ? 'Облачный режим: заявки создаются со статусом ожидания и начисляют монеты только после подтверждения сервером (TON API / Telegram Bot API) или администратором.'
              : 'Локальный режим превью: доступно демо-подтверждение заказа для проверки атомарного начисления монет и защиты от повторного списания.'}
          </p>
        </div>
      </div>
    </div>
  );
};
