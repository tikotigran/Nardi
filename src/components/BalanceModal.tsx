import React, { useState } from 'react';
import {
  Clock,
  Coins,
  History,
  Info,
  LifeBuoy,
  Sparkles,
  Star,
  Wallet,
  X,
} from 'lucide-react';
import {
  COIN_PACKS,
  CoinPack,
  MIN_TABLE_STAKE,
  RESCUE_AMOUNT,
  RESCUE_THRESHOLD,
  RescueRefillStatus,
  formatCoins,
  formatCountdownMs,
} from '../services/walletLogic';

export type CoinPackPaymentMethod = 'telegram_stars' | 'usdt_ton';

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
  const [paymentMethod, setPaymentMethod] =
    useState<CoinPackPaymentMethod>('telegram_stars');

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
          className="absolute right-3.5 top-3.5 rounded-lg border border-[#4a311e] bg-[#2a1b12]/90 p-1.5 text-[#c8b291] transition hover:border-[#b98948] hover:text-[#f4e7d3]"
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
              Очки — это условные единицы (демо-очки) только для игры и ставок внутри клуба. Вывод в реальные деньги отсутствует.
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

        {/* Rescue refill block */}
        <div
          className={[
            'mt-4 rounded-xl border p-4',
            rescueStatus.isBelowThreshold
              ? rescueStatus.canClaim
                ? 'border-emerald-500/45 bg-gradient-to-br from-emerald-950/45 to-[#16100a]'
                : 'border-amber-500/35 bg-gradient-to-br from-amber-950/30 to-[#16100a]'
              : 'border-[#4a311e] bg-[#1a110b]/80',
          ].join(' ')}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                  rescueStatus.isBelowThreshold
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#5c3e26] bg-[#2a1b12] text-[#a78f70]'
                }`}
              >
                <LifeBuoy className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#f3e5ce]">
                  Спасательный круг (+{RESCUE_AMOUNT} 🪙)
                </h3>
                <p className="mt-0.5 text-xs text-[#c7b08e]">
                  {rescueStatus.isBelowThreshold
                    ? rescueStatus.canClaim
                      ? 'Баланс ниже 50 очков — вы можете забрать бесплатное пополнение!'
                      : 'Бесплатное пополнение доступно раз в 4 часа при балансе ниже 50 очков.'
                    : `Активируется автоматически, когда баланс опустится ниже ${RESCUE_THRESHOLD} очков (раз в 4 часа).`}
                </p>
              </div>
            </div>
          </div>

          {rescueError && (
            <div className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200">
              {rescueError}
            </div>
          )}

          {rescueNotice && (
            <div className="mt-2.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 text-xs text-emerald-200">
              {rescueNotice}
            </div>
          )}

          <div className="mt-3">
            {rescueStatus.isBelowThreshold && rescueStatus.canClaim ? (
              <button
                type="button"
                disabled={rescueBusy}
                onClick={onClaimRescue}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/60 bg-gradient-to-b from-emerald-500 to-emerald-700 px-4 py-2.5 text-sm font-bold text-white shadow transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LifeBuoy className="h-4 w-4" />
                {rescueBusy
                  ? 'Начисляем...'
                  : `Забрать +${RESCUE_AMOUNT} 🪙 бесплатно`}
              </button>
            ) : rescueStatus.isBelowThreshold ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-black/25 px-3 py-2.5 text-xs text-amber-100">
                <Clock className="h-4 w-4 text-amber-300" />
                <span>До следующего пополнения:</span>
                <span className="font-mono text-sm font-bold text-amber-200">
                  {formatCountdownMs(rescueStatus.remainingMs)}
                </span>
              </div>
            ) : (
              <div className="rounded-lg border border-[#4a311e] bg-black/20 px-3 py-2 text-center text-[11px] text-[#a99375]">
                Сейчас у вас достаточно очков для игры (минимум {MIN_TABLE_STAKE} 🪙).
              </div>
            )}
          </div>
        </div>

        {/* Coin Packs Stub */}
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#f3e5ce]">
                Докупка очков
              </h3>
              <p className="text-[11px] text-[#b49d7d]">
                Тестовый модуль заявки (для будущего подключения оплаты)
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-[#4a311e] bg-[#140c07] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setPaymentMethod('telegram_stars')}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  paymentMethod === 'telegram_stars'
                    ? 'bg-[#d4a359]/25 text-[#f6d388]'
                    : 'text-[#a89274] hover:text-[#e6d3b3]'
                }`}
              >
                <Star className="h-3.5 w-3.5" />
                Telegram Stars
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('usdt_ton')}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  paymentMethod === 'usdt_ton'
                    ? 'bg-[#d4a359]/25 text-[#f6d388]'
                    : 'text-[#a89274] hover:text-[#e6d3b3]'
                }`}
              >
                <Wallet className="h-3.5 w-3.5" />
                USDT (TON)
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {COIN_PACKS.map((pack) => {
              const isBusy = packBusyId === pack.id;
              const priceLabel =
                paymentMethod === 'telegram_stars'
                  ? `${pack.starsPrice} ★`
                  : `${pack.usdtPrice.toFixed(2)} USDT`;

              return (
                <div
                  key={pack.id}
                  className={[
                    'relative flex flex-col justify-between rounded-xl border p-3.5 transition',
                    pack.badge === 'popular'
                      ? 'border-[#d4a359]/70 bg-gradient-to-b from-[#332013] to-[#1a100a]'
                      : pack.badge === 'best'
                      ? 'border-amber-400/60 bg-gradient-to-b from-[#392412] to-[#1a100a]'
                      : 'border-[#4a311e] bg-[#1a110b]/90',
                  ].join(' ')}
                >
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#d7c2a3]">
                        {pack.label}
                      </span>
                      {pack.badge && (
                        <span
                          className={`inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            pack.badge === 'popular'
                              ? 'bg-[#d4a359]/25 text-[#f8d78e]'
                              : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          <Sparkles className="h-2.5 w-2.5" />
                          {pack.badge === 'popular' ? 'ПОПУЛЯРНЫЙ' : 'ВЫГОДНО'}
                        </span>
                      )}
                    </div>

                    <div className="font-mono text-lg font-bold text-[#f7e5c3]">
                      +{pack.coins.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}
                    </div>
                    <div className="text-[11px] text-[#b49d7d]">очков</div>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(packBusyId)}
                    onClick={() => onRequestCoinPack(pack, paymentMethod)}
                    className="mt-3 w-full rounded-lg border border-[#b98948]/60 bg-[#3a2515] px-2.5 py-2 text-xs font-bold text-[#f5d899] transition hover:border-[#f0c879] hover:bg-[#4b311d] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isBusy ? 'Отправляем...' : priceLabel}
                  </button>
                </div>
              );
            })}
          </div>

          {packError && (
            <div className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {packError}
            </div>
          )}

          {packNotice && (
            <div className="mt-2.5 rounded-lg border border-[#d4a359]/45 bg-[#2d1e12] px-3 py-2 text-xs text-[#f3dfb8]">
              {packNotice}
            </div>
          )}

          <p className="mt-2 text-[11px] text-[#9b8466]">
            Режим заглушки: заявка сохраняется со статусом «ожидает оплаты», автоматического списания и начисления пока нет.
          </p>
        </div>

        {/* Footer actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#4a311e] pt-3.5">
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#4a311e] bg-[#21140d] px-3 py-2 text-xs font-semibold text-[#d7c2a3] transition hover:border-[#b98948] hover:text-white"
          >
            <History className="h-3.5 w-3.5 text-[#d4a359]" />
            История операций
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#5a3b24] bg-[#2a1b12] px-4 py-2 text-xs font-semibold text-[#efe0c8] transition hover:border-[#b98948]"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
