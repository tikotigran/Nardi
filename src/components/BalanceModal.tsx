import React from 'react';
import { Banknote, Coins, History, Info, ShoppingBag, X } from 'lucide-react';
import { AdRewardStatus } from '../game/economyPackages';
import { formatCredits, formatCreditsAmount, formatShopCoins } from '../game/skinShop';
import {
  CoinPack,
  CoinPackPaymentMethod,
  MIN_TABLE_STAKE,
  RescueRefillStatus,
} from '../services/walletLogic';
import {
  AdRewardCard,
  CoinPacksSection,
  RescueRefillCard,
} from './ClubEconomySections';

export type { CoinPackPaymentMethod };

interface BalanceModalProps {
  isOpen: boolean;
  coinsBalance: number; // Room credits (balance)
  shopCoinsBalance?: number; // Shop yellow coins
  frozenCoins: number;
  rescueStatus: RescueRefillStatus;
  shortageStake?: number | null;
  rescueBusy: boolean;
  rescueError: string | null;
  rescueNotice: string | null;
  packBusyId: string | null;
  packError: string | null;
  packNotice: string | null;
  adRewardStatus?: AdRewardStatus;
  adRewardBusy?: boolean;
  adRewardError?: string | null;
  adRewardNotice?: string | null;
  onClaimRescue: () => void;
  onClaimAdReward?: () => Promise<void> | void;
  onRequestCoinPack: (pack: CoinPack, method: CoinPackPaymentMethod) => void;
  onOpenShop?: () => void;
  onOpenHistory: () => void;
  onClose: () => void;
}

export const BalanceModal: React.FC<BalanceModalProps> = ({
  isOpen,
  coinsBalance,
  shopCoinsBalance = 0,
  frozenCoins,
  rescueStatus,
  shortageStake,
  rescueBusy,
  rescueError,
  rescueNotice,
  packBusyId,
  packError,
  packNotice,
  adRewardStatus,
  adRewardBusy = false,
  adRewardError = null,
  adRewardNotice = null,
  onClaimRescue,
  onClaimAdReward,
  onRequestCoinPack,
  onOpenShop,
  onOpenHistory,
  onClose,
}) => {
  if (!isOpen) return null;

  const missingCoins =
    typeof shortageStake === 'number' && shortageStake > coinsBalance
      ? shortageStake - coinsBalance
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="balance-modal-title"
      onClick={onClose}
    >
      <div
        className="emerald-modal-frameless relative max-h-[92vh] w-full max-w-xl overflow-y-auto theme-scrollbar rounded-3xl p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно баланса"
          className="absolute right-3.5 top-3.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1.5 text-[var(--color-text-secondary)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Header */}
        <div className="flex items-start gap-3 pr-8">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--color-accent-border)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h2
              id="balance-modal-title"
              className="font-serif text-2xl font-bold tracking-wide text-[var(--color-text)]"
            >
              Баланс клуба
            </h2>
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--color-text-muted)]">
              <span>Минимальная ставка за столом: {MIN_TABLE_STAKE}</span>
              <Banknote className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            </p>
          </div>
        </div>

        {/* Balance summary */}
        <div className="mt-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/90 p-4 space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-emerald-200/90">
                <Banknote className="h-3.5 w-3.5 text-emerald-300" />
                <span>Для ставок (credits)</span>
              </div>
              <div className="mt-0.5 font-mono text-xl font-bold text-emerald-100">
                {formatCreditsAmount(coinsBalance)}
              </div>
              {frozenCoins > 0 && (
                <div className="mt-0.5 text-[10px] text-[#9ebea9]">
                  В столах: {formatCreditsAmount(frozenCoins)}
                </div>
              )}
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-amber-500/35 bg-amber-950/20 px-3 py-2.5">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-amber-200/90">
                  <Coins className="h-3.5 w-3.5 text-amber-300" />
                  <span>Для скинов (coins)</span>
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold text-amber-100">
                  {formatShopCoins(shopCoinsBalance)}
                </div>
              </div>
              {onOpenShop && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShop();
                  }}
                  className="mt-1 inline-flex items-center gap-1 self-start text-[11px] font-semibold text-amber-300 hover:underline cursor-pointer"
                >
                  <ShoppingBag className="h-3 w-3" />
                  <span>Магазин / Обмен →</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)]/80 px-3 py-2 text-[11px] text-[var(--color-text-secondary)]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
            <span>
              Купюры — только для ставок в комнатах (мин. {MIN_TABLE_STAKE}). Скины покупаются только за жёлтые монеты (🪙).
            </span>
          </div>
        </div>

        {/* Shortage banner */}
        {missingCoins > 0 && shortageStake && (
          <div className="mt-3 rounded-xl border border-amber-500/45 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100">
            Для стола со ставкой{' '}
            <strong className="font-mono">{formatCredits(shortageStake)}</strong> не хватает{' '}
            <strong className="font-mono">{formatCredits(missingCoins)}</strong>. Заберите бесплатное пополнение ниже или выберите пакет очков.
          </div>
        )}

        <RescueRefillCard
          rescueStatus={rescueStatus}
          rescueBusy={rescueBusy}
          rescueError={rescueError}
          rescueNotice={rescueNotice}
          onClaimRescue={onClaimRescue}
          className="mt-4"
        />

        {adRewardStatus && onClaimAdReward && (
          <AdRewardCard
            status={adRewardStatus}
            busy={adRewardBusy}
            error={adRewardError}
            notice={adRewardNotice}
            onClaimAdReward={onClaimAdReward}
            className="mt-4"
          />
        )}

        <CoinPacksSection
          packBusyId={packBusyId}
          packError={packError}
          packNotice={packNotice}
          onRequestCoinPack={onRequestCoinPack}
          className="mt-5"
        />

        {/* Footer actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-subtle)] pt-3.5">
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--color-text-secondary)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            История операций
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--color-text)] transition hover:bg-[var(--color-surface-hover)] cursor-pointer"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
