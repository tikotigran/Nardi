import React from 'react';
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Banknote,
  Check,
  Clapperboard,
  Coins,
  Gift,
  History,
  Info,
  LifeBuoy,
  Lock,
  Percent,
  RotateCcw,
  ShoppingBag,
  SlidersHorizontal,
  Trophy,
} from 'lucide-react';
import { AdRewardStatus } from '../game/economyPackages';
import {
  WalletDoc,
  WalletTransactionDoc,
  WalletTransactionType,
} from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import { TranslationKey } from '../i18n/translations';
import { extractTimestampMs } from '../services/onlineRoomService';
import {
  CoinPack,
  CoinPackPaymentMethod,
  MIN_TABLE_STAKE,
  RescueRefillStatus,
} from '../services/walletLogic';
import {
  formatCredits,
  formatCreditsAmount,
  formatShopCoins,
  getShopCoinsBalance,
} from '../game/skinShop';
import {
  AdRewardCard,
  CoinPacksSection,
  RescueRefillCard,
} from './ClubEconomySections';

interface WalletPanelProps {
  wallet: WalletDoc;
  transactions: WalletTransactionDoc[];
  rescueStatus: RescueRefillStatus;
  rescueBusy: boolean;
  rescueError: string | null;
  rescueNotice: string | null;
  adRewardStatus?: AdRewardStatus;
  adRewardBusy?: boolean;
  adRewardError?: string | null;
  adRewardNotice?: string | null;
  packBusyId: string | null;
  packError: string | null;
  packNotice: string | null;
  onClaimRescue: () => void;
  onClaimAdReward?: () => Promise<void> | void;
  onRequestCoinPack: (pack: CoinPack, method: CoinPackPaymentMethod) => void;
  onOpenShop?: () => void;
}

function getTxMeta(
  type: WalletTransactionType,
  t: (key: TranslationKey) => string
): {
  label: string;
  accentClass: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (type) {
    case 'initial_bonus':
      return {
        label: t('txInitialBonus'),
        accentClass: 'text-[var(--color-accent)] bg-[var(--color-accent-soft)] border-[var(--color-accent-border)]',
        Icon: Gift,
      };
    case 'initial_1000_migration':
      return {
        label: 'Дотягивание до 1 000 демо-очков',
        accentClass: 'text-[var(--color-accent)] bg-[var(--color-accent-soft)] border-[var(--color-accent-border)]',
        Icon: Gift,
      };
    case 'faucet':
      return {
        label: t('txFaucet'),
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: ArrowDownLeft,
      };
    case 'daily_bonus':
      return {
        label: 'Ежедневный бонус (credits)',
        accentClass: 'text-emerald-300 bg-emerald-950/35 border-emerald-500/45',
        Icon: Banknote,
      };
    case 'rescue_refill':
      return {
        label: 'Спасательный круг',
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: LifeBuoy,
      };
    case 'stake_lock':
      return {
        label: t('txStakeLock'),
        accentClass: 'text-[#fbbf24] bg-amber-950/35 border-amber-500/45',
        Icon: Lock,
      };
    case 'stake_refund':
      return {
        label: t('txStakeRefund'),
        accentClass: 'text-[#60a5fa] bg-[#141f2e] border-[#2b4464]',
        Icon: RotateCcw,
      };
    case 'win':
      return {
        label: t('txWin'),
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: Trophy,
      };
    case 'loss':
      return {
        label: t('txLoss'),
        accentClass: 'text-[#f87171] bg-[#2a1514] border-[#5a2c29]',
        Icon: ArrowUpRight,
      };
    case 'rake':
      return {
        label: t('txRake'),
        accentClass: 'text-[var(--color-text-secondary)] bg-[var(--color-surface-elevated)] border-[var(--color-border)]',
        Icon: Percent,
      };
    case 'admin_adjustment':
      return {
        label: t('txAdminAdj'),
        accentClass: 'text-[var(--color-accent)] bg-[var(--color-accent-soft)] border-[var(--color-accent-border)]',
        Icon: SlidersHorizontal,
      };
    case 'deposit_confirm':
      return {
        label: t('txDepositConfirm'),
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: ArrowDownLeft,
      };
    case 'withdraw_hold':
      return {
        label: t('txWithdrawHold'),
        accentClass: 'text-[#fbbf24] bg-amber-950/35 border-amber-500/45',
        Icon: Lock,
      };
    case 'withdraw_paid':
      return {
        label: t('txWithdrawPaid'),
        accentClass: 'text-[#60a5fa] bg-[#141f2e] border-[#2b4464]',
        Icon: Check,
      };
    case 'withdraw_refund':
      return {
        label: t('txWithdrawRefund'),
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: RotateCcw,
      };
    case 'skin_purchase':
      return {
        label: 'Покупка скина (coins)',
        accentClass: 'text-amber-300 bg-amber-950/35 border-amber-500/45',
        Icon: ShoppingBag,
      };
    case 'currency_exchange':
      return {
        label: 'Обмен купюр → монеты',
        accentClass: 'text-sky-300 bg-sky-950/35 border-sky-500/45',
        Icon: ArrowRightLeft,
      };
    case 'coins_to_credits_exchange':
      return {
        label: 'Обмен монеты → кредиты',
        accentClass: 'text-emerald-300 bg-emerald-950/35 border-emerald-500/45',
        Icon: ArrowRightLeft,
      };
    case 'ad_reward':
      return {
        label: 'Награда за рекламу',
        accentClass: 'text-emerald-300 bg-emerald-950/35 border-emerald-500/45',
        Icon: Clapperboard,
      };
    case 'coin_purchase':
      return {
        label: 'Покупка монет (coins)',
        accentClass: 'text-amber-300 bg-amber-950/35 border-amber-500/45',
        Icon: Coins,
      };
  }
}

function formatAnyTime(
  msValue: number | null | undefined,
  intlLocale: string
): string {
  if (!msValue) return '—';
  try {
    return new Date(msValue).toLocaleString(intlLocale, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const WalletPanel: React.FC<WalletPanelProps> = ({
  wallet,
  transactions,
  rescueStatus,
  rescueBusy,
  rescueError,
  rescueNotice,
  adRewardStatus,
  adRewardBusy = false,
  adRewardError = null,
  adRewardNotice = null,
  packBusyId,
  packError,
  packNotice,
  onClaimRescue,
  onClaimAdReward,
  onRequestCoinPack,
  onOpenShop,
}) => {
  const { t, intlLocale } = useI18n();
  const shopCoins = getShopCoinsBalance(wallet);

  return (
    <div className="space-y-4" data-testid="wallet-panel">
      {/* Dual-Currency Balance Summary */}
      <section className="rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)]/95 p-4 sm:p-5 shadow-lg space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-200/90">
              <Banknote className="h-4 w-4 text-emerald-300" />
              <span>Купюры для комнат (credits)</span>
            </div>
            <div
              className="mt-1.5 font-mono-tabular text-2xl font-bold text-emerald-100"
              data-testid="wallet-available-balance"
            >
              {formatCreditsAmount(wallet.balance)}
            </div>
            <div className="mt-1 text-[11px] text-[#9ebea9]">
              Используются только для ставок за столами (не списываются на скины).
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/45 bg-amber-950/20 p-3.5 flex flex-col justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-200/90">
                <Coins className="h-4 w-4 text-amber-300" />
                <span>Монеты магазина (coins)</span>
              </div>
              <div
                className="mt-1.5 font-mono-tabular text-2xl font-bold text-amber-100"
                data-testid="wallet-shop-coins-balance"
              >
                {formatShopCoins(shopCoins)}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--color-text-muted)]">
                Только для скинов доски, шашек и заров.
              </span>
              {onOpenShop && (
                <button
                  type="button"
                  onClick={onOpenShop}
                  data-testid="wallet-open-shop-btn"
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-900/35 px-2.5 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-900/60 cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span>Магазин / Обмен</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
          <span>
            Валюты разделены: минимальная ставка за столом — {MIN_TABLE_STAKE} 💵, скины покупаются только за 🪙, вывода нет.
          </span>
        </div>
      </section>

      {/* Rescue Refill Card */}
      <RescueRefillCard
        rescueStatus={rescueStatus}
        rescueBusy={rescueBusy}
        rescueError={rescueError}
        rescueNotice={rescueNotice}
        onClaimRescue={onClaimRescue}
      />

      {/* Rewarded Ad Credits Card */}
      {adRewardStatus && onClaimAdReward && (
        <AdRewardCard
          status={adRewardStatus}
          busy={adRewardBusy}
          error={adRewardError}
          notice={adRewardNotice}
          onClaimAdReward={onClaimAdReward}
        />
      )}

      {/* Current Coin Packs (Telegram Stars / USDT TON) */}
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-4 sm:p-5 shadow-xl">
        <CoinPacksSection
          packBusyId={packBusyId}
          packError={packError}
          packNotice={packNotice}
          onRequestCoinPack={onRequestCoinPack}
        />
      </section>

      {/* Transaction History */}
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-4 sm:p-5 space-y-3.5 shadow-xl">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border-subtle)]">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--color-accent)]" />
            <h3 className="text-base font-bold text-[var(--color-text)]">
              {t('walletHistoryTitle')}
            </h3>
          </div>
          <span className="text-xs text-[var(--color-text-dim)] tabular-nums">
            {t('walletHistoryCount', { count: transactions.length })}
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--color-text-dim)]">
            {t('walletHistoryEmpty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--color-border-subtle)]" data-testid="wallet-tx-list">
            {transactions.map((tx) => {
              const meta = getTxMeta(tx.type, t);
              const Icon = meta.Icon;
              const isPositive = tx.signedDelta > 0;
              const isNegative = tx.signedDelta < 0;
              const isCoinTx =
                tx.currency === 'coins' ||
                tx.type === 'skin_purchase' ||
                tx.type === 'coins_to_credits_exchange' ||
                tx.type === 'coin_purchase';
              const fmtTxAmount = (val: number) =>
                isCoinTx ? formatShopCoins(val) : formatCredits(val);
              const deltaText =
                tx.type === 'rake'
                  ? t('walletRakeHeld', { amount: fmtTxAmount(tx.amount) })
                  : isPositive
                  ? `+${fmtTxAmount(tx.signedDelta)}`
                  : isNegative
                  ? fmtTxAmount(tx.signedDelta)
                  : fmtTxAmount(tx.amount);

              return (
                <div
                  key={tx.txId}
                  data-testid="wallet-tx-item"
                  data-tx-type={tx.type}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${meta.accentClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-semibold text-[var(--color-text)]">
                          {meta.label}
                        </span>
                        {tx.roomCode && (
                          <span className="font-mono-tabular text-[11px] text-[var(--color-accent)]">
                            {tx.roomCode}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--color-text-muted)] truncate">
                        {tx.description}
                      </div>
                      <div className="text-[11px] text-[var(--color-text-dim)] mt-0.5">
                        {formatAnyTime(
                          extractTimestampMs(tx.createdAt) ?? tx.createdAtMs,
                          intlLocale
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono-tabular text-xs sm:text-sm font-bold ${
                        tx.type === 'rake'
                          ? 'text-[var(--color-text-secondary)]'
                          : isPositive
                          ? 'text-[#4ade80]'
                          : isNegative
                          ? 'text-[#f87171]'
                          : 'text-[var(--color-text)]'
                      }`}
                    >
                      {deltaText}
                    </div>
                    {isCoinTx
                      ? tx.shopCoinsBalanceAfter !== null && tx.shopCoinsBalanceAfter !== undefined && (
                          <div className="font-mono-tabular text-[11px] text-[var(--color-text-dim)] mt-0.5">
                            {t('walletBalanceAfter', {
                              balance: formatShopCoins(tx.shopCoinsBalanceAfter),
                            })}
                          </div>
                        )
                      : tx.balanceAfter !== null && tx.balanceAfter !== undefined && (
                          <div className="font-mono-tabular text-[11px] text-[var(--color-text-dim)] mt-0.5">
                            {t('walletBalanceAfter', {
                              balance: formatCredits(tx.balanceAfter),
                            })}
                          </div>
                        )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
