import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Banknote,
  Coins,
  Lock,
  Wallet,
  X,
} from 'lucide-react';
import {
  AdRewardStatus,
  CoinToCreditPackage,
  formatPackageRate,
  planCoinsToCreditsExchange,
} from '../game/economyPackages';
import { formatCredits, formatShopCoins } from '../game/skinShop';
import { RescueRefillStatus } from '../services/walletLogic';
import { AdRewardCard, RescueRefillCard } from './ClubEconomySections';

interface CreditsModalProps {
  isOpen: boolean;
  roomCreditsBalance: number;
  shopCoinsBalance: number;
  frozenCredits: number;
  shortageStake?: number | null;
  exchangePackages: readonly CoinToCreditPackage[];
  exchangeBusy: boolean;
  exchangeError: string | null;
  exchangeNotice: string | null;
  adRewardStatus: AdRewardStatus;
  adRewardBusy: boolean;
  adRewardError: string | null;
  adRewardNotice: string | null;
  rescueStatus: RescueRefillStatus;
  rescueBusy: boolean;
  rescueError: string | null;
  rescueNotice: string | null;
  onExchangeCoinsToCredits: (packageId: string) => Promise<void>;
  onClaimAdReward: () => Promise<void>;
  onClaimRescue: () => void;
  onOpenBuyCoins: () => void;
  onClose: () => void;
}

export const CreditsModal: React.FC<CreditsModalProps> = ({
  isOpen,
  roomCreditsBalance,
  shopCoinsBalance,
  frozenCredits,
  shortageStake = null,
  exchangePackages,
  exchangeBusy,
  exchangeError,
  exchangeNotice,
  adRewardStatus,
  adRewardBusy,
  adRewardError,
  adRewardNotice,
  rescueStatus,
  rescueBusy,
  rescueError,
  rescueNotice,
  onExchangeCoinsToCredits,
  onClaimAdReward,
  onClaimRescue,
  onOpenBuyCoins,
  onClose,
}) => {
  const [exchangingPkgId, setExchangingPkgId] = useState<string | null>(null);

  if (!isOpen) return null;

  const missingForTable =
    typeof shortageStake === 'number' && shortageStake > roomCreditsBalance
      ? shortageStake - roomCreditsBalance
      : 0;

  const handleExchangeClick = async (packageId: string) => {
    setExchangingPkgId(packageId);
    try {
      await onExchangeCoinsToCredits(packageId);
    } finally {
      setExchangingPkgId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
      data-testid="credits-modal"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--color-border-strong)] bg-gradient-to-b from-[var(--color-surface-elevated)] via-[var(--color-surface)] to-[var(--color-bg-deep)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border-subtle)] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/50 bg-emerald-500/15 text-emerald-300">
              <Banknote className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="credits-modal-title"
                className="font-serif text-xl font-bold tracking-wide text-[var(--color-text)] sm:text-2xl"
              >
                Кредиты
              </h2>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                Зелёные купюры (credits) используются для ставок в комнатах. Бесплатно за рекламу или обмен из монет.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно кредитов"
            data-testid="credits-modal-close-btn"
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1.5 text-[var(--color-text-secondary)] transition hover:border-emerald-400/60 hover:text-[var(--color-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-4 theme-scrollbar">
          {/* Balances Strip */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div
              className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/45 bg-emerald-950/25 px-4 py-3"
              data-testid="credits-modal-balance-card"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/90">
                  Доступно для ставок
                </div>
                {frozenCredits > 0 && (
                  <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-amber-200/90">
                    <Lock className="h-3 w-3" />
                    <span>В столах: {formatCredits(frozenCredits)}</span>
                  </div>
                )}
              </div>
              <div
                className="font-mono text-2xl font-bold text-emerald-200 tabular-nums shrink-0"
                data-testid="credits-modal-balance-value"
              >
                {formatCredits(roomCreditsBalance)}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-950/20 px-4 py-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/90">
                  Монеты для обмена
                </div>
                <button
                  type="button"
                  onClick={onOpenBuyCoins}
                  data-testid="credits-open-coins-btn"
                  className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:underline cursor-pointer"
                >
                  <Wallet className="h-3 w-3" />
                  <span>Купить монеты →</span>
                </button>
              </div>
              <div className="font-mono text-xl font-bold text-amber-200 tabular-nums shrink-0">
                {formatShopCoins(shopCoinsBalance)}
              </div>
            </div>
          </div>

          {missingForTable > 0 && (
            <div
              data-testid="credits-shortage-banner"
              className="flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-100"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Для входа за стол со ставкой{' '}
                <strong className="font-mono">
                  {formatCredits(shortageStake!)}
                </strong>{' '}
                не хватает{' '}
                <strong className="font-mono text-amber-200">
                  {formatCredits(missingForTable)}
                </strong>
                .
              </span>
            </div>
          )}

          {/* Free Ad Reward Section */}
          <AdRewardCard
            status={adRewardStatus}
            busy={adRewardBusy}
            error={adRewardError}
            notice={adRewardNotice}
            onClaimAdReward={onClaimAdReward}
          />

          {/* Rescue Refill (only prominent when below threshold) */}
          {rescueStatus.isBelowThreshold && (
            <RescueRefillCard
              rescueStatus={rescueStatus}
              rescueBusy={rescueBusy}
              rescueError={rescueError}
              rescueNotice={rescueNotice}
              onClaimRescue={onClaimRescue}
            />
          )}

          {/* Exact 6-Package Exchange Grid: coins -> credits */}
          <section
            data-testid="credits-exchange-grid-section"
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-[var(--color-text)]">
                  <ArrowRightLeft className="h-4 w-4 text-emerald-300" />
                  <span>Обмен монет (coins) → кредиты (credits)</span>
                </h3>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Фиксированные пакеты обмена через атомарную транзакцию с записью в историю.
                </p>
              </div>
            </div>

            {exchangeError && (
              <div
                role="alert"
                data-testid="credits-exchange-error"
                className="rounded-xl border border-rose-500/45 bg-rose-950/40 px-3.5 py-2 text-xs font-medium text-rose-100"
              >
                {exchangeError}
              </div>
            )}

            {exchangeNotice && (
              <div
                role="status"
                data-testid="credits-exchange-notice"
                className="rounded-xl border border-emerald-500/45 bg-emerald-950/35 px-3.5 py-2 text-xs font-medium text-emerald-100"
              >
                {exchangeNotice}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {exchangePackages.map((pkg) => {
                const plan = planCoinsToCreditsExchange({
                  packageId: pkg.id,
                  packages: exchangePackages,
                  currentShopCoins: shopCoinsBalance,
                  currentRoomCredits: roomCreditsBalance,
                });
                const isThisBusy = exchangeBusy && exchangingPkgId === pkg.id;

                return (
                  <div
                    key={pkg.id}
                    data-testid={`c2cr-package-${pkg.id}`}
                    className={[
                      'relative flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition',
                      pkg.badge === 'best'
                        ? 'border-amber-400/75 bg-gradient-to-b from-amber-500/15 to-[var(--color-surface)]'
                        : pkg.badge === 'popular'
                        ? 'border-emerald-400/60 bg-gradient-to-b from-emerald-500/15 to-[var(--color-surface)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-elevated)]',
                    ].join(' ')}
                  >
                    <div className="space-y-2">
                      <div className="flex min-h-[20px] items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-200 whitespace-nowrap">
                          <Coins className="h-3 w-3 shrink-0" />
                          {formatShopCoins(pkg.coinsCost)}
                        </span>
                        {pkg.badge === 'popular' && (
                          <span className="rounded-md border border-emerald-400/40 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-200 whitespace-nowrap">
                            Хит
                          </span>
                        )}
                        {pkg.badge === 'best' && (
                          <span className="rounded-md border border-amber-400/50 bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-100 whitespace-nowrap">
                            Выгодно
                          </span>
                        )}
                      </div>

                      <div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">Вы получите</div>
                        <div className="font-mono text-lg font-bold text-emerald-200 tabular-nums">
                          +{formatCredits(pkg.creditsReward)}
                        </div>
                        <div className="font-mono text-[10px] text-emerald-300/75 tabular-nums">
                          Курс: {formatPackageRate(pkg)}
                        </div>
                      </div>
                    </div>

                    {plan.valid ? (
                      <button
                        type="button"
                        disabled={exchangeBusy}
                        onClick={() => void handleExchangeClick(pkg.id)}
                        data-testid={`c2cr-exchange-btn-${pkg.id}`}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/65 bg-gradient-to-b from-emerald-500 to-emerald-700 px-3 py-2 text-xs font-bold text-white shadow transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {isThisBusy
                            ? 'Обмениваем...'
                            : `Обменять ${pkg.coinsCost.toLocaleString('ru-RU')} 🪙`}
                        </span>
                      </button>
                    ) : (
                      <div className="space-y-1">
                        <button
                          type="button"
                          disabled
                          data-testid={`c2cr-exchange-btn-${pkg.id}`}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs font-bold text-[var(--color-text-dim)] cursor-not-allowed"
                        >
                          <span>
                            Нужно ещё {plan.missingCoins.toLocaleString('ru-RU')} 🪙
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={onOpenBuyCoins}
                          className="w-full text-center text-[10px] font-semibold text-amber-300 hover:underline cursor-pointer"
                        >
                          Купить монеты →
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
