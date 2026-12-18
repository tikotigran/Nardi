import React, { useState } from 'react';
import { Clock, LifeBuoy, Sparkles, Star, Wallet } from 'lucide-react';
import {
  COIN_PACKS,
  CoinPack,
  CoinPackPaymentMethod,
  MIN_TABLE_STAKE,
  RESCUE_AMOUNT,
  RESCUE_THRESHOLD,
  RescueRefillStatus,
  formatCountdownMs,
} from '../services/walletLogic';

interface RescueRefillCardProps {
  rescueStatus: RescueRefillStatus;
  rescueBusy: boolean;
  rescueError: string | null;
  rescueNotice: string | null;
  onClaimRescue: () => void;
  className?: string;
}

export const RescueRefillCard: React.FC<RescueRefillCardProps> = ({
  rescueStatus,
  rescueBusy,
  rescueError,
  rescueNotice,
  onClaimRescue,
  className = '',
}) => (
  <div
    data-testid="rescue-refill-card"
    className={[
      'rounded-xl border p-4',
      rescueStatus.isBelowThreshold
        ? rescueStatus.canClaim
          ? 'border-emerald-500/45 bg-gradient-to-br from-emerald-950/45 to-[#16100a]'
          : 'border-amber-500/35 bg-gradient-to-br from-amber-950/30 to-[#16100a]'
        : 'border-[#4a311e] bg-[#1a110b]/80',
      className,
    ]
      .filter(Boolean)
      .join(' ')}
  >
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <div
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
            rescueStatus.isBelowThreshold
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
              : 'border-[#5c3e26] bg-[#2a1b12] text-[#a78f70]'
          }`}
        >
          <LifeBuoy className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[#f3e5ce]">
            Спасательный круг (+{RESCUE_AMOUNT} 🪙)
          </h3>
          <p className="mt-0.5 text-xs text-[#c7b08e]">
            {rescueStatus.isBelowThreshold
              ? rescueStatus.canClaim
                ? `Баланс ниже ${RESCUE_THRESHOLD} очков — вы можете забрать бесплатное пополнение!`
                : `Бесплатное пополнение доступно раз в 4 часа при балансе ниже ${RESCUE_THRESHOLD} очков.`
              : `Активируется автоматически, когда баланс опустится ниже ${RESCUE_THRESHOLD} очков (раз в 4 часа).`}
          </p>
        </div>
      </div>
    </div>

    {rescueError && (
      <div
        data-testid="rescue-refill-error"
        className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200"
      >
        {rescueError}
      </div>
    )}

    {rescueNotice && (
      <div
        data-testid="rescue-refill-notice"
        className="mt-2.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 text-xs text-emerald-200"
      >
        {rescueNotice}
      </div>
    )}

    <div className="mt-3">
      {rescueStatus.isBelowThreshold && rescueStatus.canClaim ? (
        <button
          type="button"
          disabled={rescueBusy}
          onClick={onClaimRescue}
          data-testid="rescue-refill-claim-btn"
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/60 bg-gradient-to-b from-emerald-500 to-emerald-700 px-4 py-2.5 text-sm font-bold text-white shadow transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
        >
          <LifeBuoy className="h-4 w-4" />
          {rescueBusy ? 'Начисляем...' : `Забрать +${RESCUE_AMOUNT} 🪙 бесплатно`}
        </button>
      ) : rescueStatus.isBelowThreshold ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-black/25 px-3 py-2.5 text-xs text-amber-100">
          <Clock className="h-4 w-4 shrink-0 text-amber-300" />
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
);

interface CoinPacksSectionProps {
  packBusyId: string | null;
  packError: string | null;
  packNotice: string | null;
  onRequestCoinPack: (pack: CoinPack, method: CoinPackPaymentMethod) => void;
  className?: string;
}

export const CoinPacksSection: React.FC<CoinPacksSectionProps> = ({
  packBusyId,
  packError,
  packNotice,
  onRequestCoinPack,
  className = '',
}) => {
  const [paymentMethod, setPaymentMethod] =
    useState<CoinPackPaymentMethod>('telegram_stars');

  return (
    <div className={className} data-testid="coin-packs-section">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#f3e5ce]">Докупка очков</h3>
          <p className="text-[11px] text-[#b49d7d]">
            Тестовый модуль заявки (для будущего подключения оплаты)
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[#4a311e] bg-[#140c07] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setPaymentMethod('telegram_stars')}
            data-testid="pack-method-stars"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition cursor-pointer ${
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
            data-testid="pack-method-usdt"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition cursor-pointer ${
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
              data-testid={`coin-pack-card-${pack.id}`}
              className={[
                'relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border p-3.5 transition',
                pack.badge === 'popular'
                  ? 'border-[#d4a359]/70 bg-gradient-to-b from-[#332013] to-[#1a100a]'
                  : pack.badge === 'best'
                  ? 'border-amber-400/60 bg-gradient-to-b from-[#392412] to-[#1a100a]'
                  : 'border-[#4a311e] bg-[#1a110b]/90',
              ].join(' ')}
            >
              <div className="min-w-0">
                <div className="mb-2 flex min-h-[22px] items-center">
                  {pack.badge ? (
                    <span
                      className={`inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${
                        pack.badge === 'popular'
                          ? 'bg-[#d4a359]/25 text-[#f8d78e]'
                          : 'bg-amber-500/20 text-amber-200'
                      }`}
                    >
                      <Sparkles className="h-2.5 w-2.5 shrink-0" />
                      <span>{pack.label}</span>
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-[#d7c2a3] whitespace-nowrap">
                      {pack.label}
                    </span>
                  )}
                </div>

                <div className="font-mono text-lg font-bold text-[#f7e5c3] tabular-nums">
                  +{pack.coins.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}
                </div>
                <div className="text-[11px] text-[#b49d7d]">очков</div>
              </div>

              <button
                type="button"
                disabled={Boolean(packBusyId)}
                onClick={() => onRequestCoinPack(pack, paymentMethod)}
                data-testid={`coin-pack-btn-${pack.id}`}
                className="mt-3 w-full rounded-lg border border-[#b98948]/60 bg-[#3a2515] px-2.5 py-2 text-xs font-bold text-[#f5d899] transition hover:border-[#f0c879] hover:bg-[#4b311d] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {isBusy ? 'Отправляем...' : priceLabel}
              </button>
            </div>
          );
        })}
      </div>

      {packError && (
        <div
          data-testid="coin-pack-error"
          className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
        >
          {packError}
        </div>
      )}

      {packNotice && (
        <div
          data-testid="coin-pack-notice"
          className="mt-2.5 rounded-lg border border-[#d4a359]/45 bg-[#2d1e12] px-3 py-2 text-xs text-[#f3dfb8]"
        >
          {packNotice}
        </div>
      )}

      <p className="mt-2 text-[11px] text-[#9b8466]">
        Режим заглушки: заявка сохраняется со статусом «ожидает оплаты», автоматического списания и начисления пока нет.
      </p>
    </div>
  );
};
