import React from 'react';
import { Coins, History, Info, X } from 'lucide-react';
import {
  CoinPack,
  CoinPackPaymentMethod,
  MIN_TABLE_STAKE,
  RescueRefillStatus,
  formatCoins,
} from '../services/walletLogic';
import { CoinPacksSection, RescueRefillCard } from './ClubEconomySections';

export type { CoinPackPaymentMethod };

interface BalanceModalProps {
  isOpen: boolean;
  coinsBalance: number;
  frozenCoins: number;
  rescueStatus: RescueRefillStatus;
  shortageStake?: number | null;
  rescueBusy: boolean;
  rescueError: string | null;
  rescueNotice: string | null;
  packBusyId: string | null;
  packError: string | null;
  packNotice: string | null;
  onClaimRescue: () => void;
  onRequestCoinPack: (pack: CoinPack, method: CoinPackPaymentMethod) => void;
  onOpenHistory: () => void;
  onClose: () => void;
}

export const BalanceModal: React.FC<BalanceModalProps> = ({
  isOpen,
  coinsBalance,
  frozenCoins,
  rescueStatus,
  shortageStake,
  rescueBusy,
  rescueError,
  rescueNotice,
  packBusyId,
  packError,
  packNotice,
  onClaimRescue,
  onRequestCoinPack,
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
        className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#8e6334]/60 bg-gradient-to-b from-[#2b1a10] via-[#1f130c] to-[#160d08] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно баланса"
          className="absolute right-3.5 top-3.5 rounded-lg border border-[#4a311e] bg-[#2a1b12]/90 p-1.5 text-[#c8b291] transition hover:border-[#b98948] hover:text-[#f4e7d3] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Header */}
        <div className="flex items-start gap-3 pr-8">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#d4a359]/50 bg-[#d4a359]/15 text-[#f0c879]">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h2
              id="balance-modal-title"
              className="font-serif text-2xl font-bold tracking-wide text-[#f6e8d2]"
            >
              Баланс клуба
            </h2>
            <p className="mt-0.5 text-xs text-[#c7b08e]">
              Минимальная ставка за столом: {MIN_TABLE_STAKE} 🪙
            </p>
          </div>
        </div>

        {/* Balance summary */}
        <div className="mt-4 rounded-xl border border-[#6f4b27]/60 bg-[#140c07]/90 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#b39b78]">
                Доступно для ставок
              </div>
              <div className="mt-0.5 font-mono text-2xl font-bold text-[#f5d080]">
                {formatCoins(coinsBalance)}
              </div>
            </div>
            {frozenCoins > 0 && (
              <div className="text-right">
                <div className="text-[11px] uppercase tracking-wider text-[#9c8464]">
                  В активных столах
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-[#e6c993]">
                  {formatCoins(frozenCoins)}
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#4a311e]/80 bg-[#21150e]/80 px-3 py-2 text-[11px] text-[#cbb697]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d4a359]" />
            <span>
              Очки только для игры, минимальная ставка — {MIN_TABLE_STAKE}, вывода нет.
            </span>
          </div>
        </div>

        {/* Shortage banner */}
        {missingCoins > 0 && shortageStake && (
          <div className="mt-3 rounded-xl border border-amber-500/45 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100">
            Для стола со ставкой{' '}
            <strong className="font-mono">{formatCoins(shortageStake)}</strong> не хватает{' '}
            <strong className="font-mono">{formatCoins(missingCoins)}</strong>. Заберите бесплатное пополнение ниже или выберите пакет очков.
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

        <CoinPacksSection
          packBusyId={packBusyId}
          packError={packError}
          packNotice={packNotice}
          onRequestCoinPack={onRequestCoinPack}
          className="mt-5"
        />

        {/* Footer actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#4a311e] pt-3.5">
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#4a311e] bg-[#21140d] px-3 py-2 text-xs font-semibold text-[#d7c2a3] transition hover:border-[#b98948] hover:text-white cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[#d4a359]" />
            История операций
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#5a3b24] bg-[#2a1b12] px-4 py-2 text-xs font-semibold text-[#efe0c8] transition hover:border-[#b98948] cursor-pointer"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
