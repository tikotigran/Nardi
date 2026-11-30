import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Coins,
  Gift,
  History,
  Lock,
  Percent,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
} from 'lucide-react';
import { WalletDoc, WalletTransactionDoc, WalletTransactionType } from '../game/types';
import { extractTimestampMs } from '../services/onlineRoomService';
import { FAUCET_AMOUNT, FAUCET_THRESHOLD, formatCoins } from '../services/walletLogic';

interface WalletPanelProps {
  wallet: WalletDoc;
  transactions: WalletTransactionDoc[];
  faucetThreshold?: number;
  faucetAmount?: number;
  faucetBusy?: boolean;
  faucetError?: string | null;
  faucetNotice?: string | null;
  onClaimFaucet: () => Promise<void>;
}

function getTxMeta(type: WalletTransactionType): {
  label: string;
  accentClass: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (type) {
    case 'initial_bonus':
      return {
        label: 'Стартовый бонус',
        accentClass: 'text-[#e5b869] bg-[#2a1d11] border-[#5b3f25]',
        Icon: Gift,
      };
    case 'faucet':
      return {
        label: 'Пополнение',
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: ArrowDownLeft,
      };
    case 'stake_lock':
      return {
        label: 'Ставка за стол',
        accentClass: 'text-[#fbbf24] bg-[#291e10] border-[#573f1e]',
        Icon: Lock,
      };
    case 'stake_refund':
      return {
        label: 'Возврат ставки',
        accentClass: 'text-[#60a5fa] bg-[#141f2e] border-[#2b4464]',
        Icon: RotateCcw,
      };
    case 'win':
      return {
        label: 'Выигрыш',
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: Trophy,
      };
    case 'loss':
      return {
        label: 'Поражение',
        accentClass: 'text-[#f87171] bg-[#2a1514] border-[#5a2c29]',
        Icon: ArrowUpRight,
      };
    case 'rake':
      return {
        label: 'Комиссия платформы',
        accentClass: 'text-[#cbb699] bg-[#22170f] border-[#453020]',
        Icon: Percent,
      };
    case 'admin_adjustment':
      return {
        label: 'Корректировка админа',
        accentClass: 'text-[#e5b869] bg-[#2b1d10] border-[#6a4826]',
        Icon: SlidersHorizontal,
      };
  }
}

function formatTxTime(tx: WalletTransactionDoc): string {
  const ms = extractTimestampMs(tx.createdAt) ?? tx.createdAtMs ?? null;
  if (!ms) return 'Только что';
  try {
    return new Date(ms).toLocaleString('ru-RU', {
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
  faucetThreshold = FAUCET_THRESHOLD,
  faucetAmount = FAUCET_AMOUNT,
  faucetBusy = false,
  faucetError = null,
  faucetNotice = null,
  onClaimFaucet,
}) => {
  const canClaimFaucet = wallet.balance < faucetThreshold && !faucetBusy;

  return (
    <div className="space-y-5" data-testid="wallet-panel">
      {/* Balance Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <section className="rounded-2xl border border-[#5a3d24] bg-[#20150e] p-4 sm:p-5 shadow-lg">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#bfa98a]">
            <Coins className="w-4 h-4 text-[#e5b869]" />
            <span>Доступный баланс</span>
          </div>
          <div
            className="mt-2 font-mono-tabular text-3xl font-bold text-[#faf2e4]"
            data-testid="wallet-available-balance"
          >
            {formatCoins(wallet.balance)}
          </div>
          <p className="mt-1 text-xs text-[#9c8467]">
            Можно использовать для создания и входа за платные столы
          </p>
        </section>

        <section className="rounded-2xl border border-[#422c1b] bg-[#160f0a] p-4 sm:p-5 shadow-lg">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#bfa98a]">
            <Lock className="w-4 h-4 text-[#d4a359]" />
            <span>Заморожено в столах</span>
          </div>
          <div
            className="mt-2 font-mono-tabular text-3xl font-bold text-[#e5b869]"
            data-testid="wallet-frozen-balance"
          >
            {formatCoins(wallet.frozen)}
          </div>
          <p className="mt-1 text-xs text-[#9c8467]">
            Резерв текущих ставок до завершения матча или отмены ожидания
          </p>
        </section>
      </div>

      {/* Test Faucet Card */}
      <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-[#faf2e4]">
            Тестовое пополнение кошелька
          </h3>
          <p className="text-xs text-[#bfa98a]">
            {wallet.balance < faucetThreshold
              ? `Ваш баланс ниже ${faucetThreshold} монет — доступно пополнение на +${faucetAmount} монет.`
              : `Пополнение открывается автоматически, когда доступный баланс ниже ${faucetThreshold} 🪙.`}
          </p>
          {faucetError && (
            <p className="text-xs text-[#f87171]" data-testid="wallet-faucet-error">
              {faucetError}
            </p>
          )}
          {faucetNotice && (
            <p className="text-xs text-[#86efac]" data-testid="wallet-faucet-notice">
              {faucetNotice}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={!canClaimFaucet}
          onClick={() => void onClaimFaucet()}
          data-testid="wallet-faucet-btn"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:bg-[#2a1d13] disabled:text-[#7f6951] disabled:border disabled:border-[#3e291a] text-xs sm:text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          <Gift className="w-4 h-4" />
          <span>Получить +{faucetAmount} монет</span>
        </button>
      </section>

      {/* Transaction Ledger */}
      <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-3.5 shadow-xl">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#342215]">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#d4a359]" />
            <h3 className="text-base font-bold text-[#faf2e4]">
              История операций
            </h3>
          </div>
          <span className="text-xs text-[#9c8467] tabular-nums">
            Операций: {transactions.length}
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#9c8467]">
            Операций пока нет. Создайте или войдите за стол со ставкой.
          </div>
        ) : (
          <div
            className="divide-y divide-[#2f1f14]"
            data-testid="wallet-tx-list"
          >
            {transactions.map((tx) => {
              const meta = getTxMeta(tx.type);
              const Icon = meta.Icon;
              const isPositive = tx.signedDelta > 0;
              const isNegative = tx.signedDelta < 0;
              const deltaText =
                tx.type === 'rake'
                  ? `Удержано ${formatCoins(tx.amount)}`
                  : isPositive
                  ? `+${formatCoins(tx.signedDelta)}`
                  : isNegative
                  ? formatCoins(tx.signedDelta)
                  : formatCoins(tx.amount);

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
                        <span className="text-xs sm:text-sm font-semibold text-[#faf2e4]">
                          {meta.label}
                        </span>
                        {tx.roomCode && (
                          <span className="font-mono-tabular text-[11px] text-[#d4a359]">
                            {tx.roomCode}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#bfa98a] truncate">
                        {tx.description}
                      </div>
                      <div className="text-[11px] text-[#8d7458] mt-0.5">
                        {formatTxTime(tx)}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono-tabular text-xs sm:text-sm font-bold ${
                        tx.type === 'rake'
                          ? 'text-[#cbb699]'
                          : isPositive
                          ? 'text-[#4ade80]'
                          : isNegative
                          ? 'text-[#f87171]'
                          : 'text-[#faf2e4]'
                      }`}
                    >
                      {deltaText}
                    </div>
                    {tx.balanceAfter !== null &&
                      tx.balanceAfter !== undefined && (
                        <div className="font-mono-tabular text-[11px] text-[#9c8467] mt-0.5">
                          Баланс: {formatCoins(tx.balanceAfter)}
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
