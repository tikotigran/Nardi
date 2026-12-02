import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Coins,
  Copy,
  CreditCard,
  Gift,
  History,
  Info,
  Loader2,
  Lock,
  Percent,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Trophy,
  Wallet,
} from 'lucide-react';
import {
  CashierDepositMethod,
  CashierSettlementRail,
  DepositRequestDoc,
  PayoutDestinationType,
  PayoutRequestDoc,
  WalletDoc,
  WalletTransactionDoc,
  WalletTransactionType,
} from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import { TranslationKey } from '../i18n/translations';
import {
  DEPOSIT_PRESETS,
  MIN_WITHDRAWAL_COINS,
  PLATFORM_TON_DEPOSIT_ADDRESS,
  TON_USD_RATE,
  generateTonDepositMemo,
  quoteDepositConversion,
  quoteWithdrawalPayout,
  validateDepositAmount,
  validateWithdrawalInput,
} from '../services/cashierLogic';
import { extractTimestampMs } from '../services/onlineRoomService';
import { FAUCET_AMOUNT, FAUCET_THRESHOLD, formatCoins } from '../services/walletLogic';

interface WalletPanelProps {
  uid: string;
  wallet: WalletDoc;
  transactions: WalletTransactionDoc[];
  depositRequests?: DepositRequestDoc[];
  payoutRequests?: PayoutRequestDoc[];
  isRealAccount?: boolean;
  faucetThreshold?: number;
  faucetAmount?: number;
  faucetBusy?: boolean;
  faucetError?: string | null;
  faucetNotice?: string | null;
  onClaimFaucet: () => Promise<void>;
  onSubmitDeposit?: (params: {
    amountCoins: number;
    method: CashierDepositMethod;
    settlementRail: CashierSettlementRail;
  }) => Promise<DepositRequestDoc>;
  onSubmitWithdraw?: (params: {
    amountCoins: number;
    destinationType: PayoutDestinationType;
    destination: string;
  }) => Promise<PayoutRequestDoc>;
}

type CashierTab = 'overview' | 'deposit' | 'withdraw';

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
        accentClass: 'text-[#e5b869] bg-[#2a1d11] border-[#5b3f25]',
        Icon: Gift,
      };
    case 'faucet':
      return {
        label: t('txFaucet'),
        accentClass: 'text-[#4ade80] bg-[#142318] border-[#2d4e34]',
        Icon: ArrowDownLeft,
      };
    case 'stake_lock':
      return {
        label: t('txStakeLock'),
        accentClass: 'text-[#fbbf24] bg-[#291e10] border-[#573f1e]',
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
        accentClass: 'text-[#cbb699] bg-[#22170f] border-[#453020]',
        Icon: Percent,
      };
    case 'admin_adjustment':
      return {
        label: t('txAdminAdj'),
        accentClass: 'text-[#e5b869] bg-[#2b1d10] border-[#6a4826]',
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
        accentClass: 'text-[#fbbf24] bg-[#291e10] border-[#573f1e]',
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
  }
}

function formatAnyTime(msValue: number | null | undefined, intlLocale: string): string {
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
  uid,
  wallet,
  transactions,
  depositRequests = [],
  payoutRequests = [],
  isRealAccount = false,
  faucetThreshold = FAUCET_THRESHOLD,
  faucetAmount = FAUCET_AMOUNT,
  faucetBusy = false,
  faucetError = null,
  faucetNotice = null,
  onClaimFaucet,
  onSubmitDeposit,
  onSubmitWithdraw,
}) => {
  const { t, intlLocale } = useI18n();
  const [cashierTab, setCashierTab] = useState<CashierTab>('overview');

  // Deposit state
  const [depositAmountStr, setDepositAmountStr] = useState<string>('50');
  const [depositMethod, setDepositMethod] = useState<CashierDepositMethod>('card');
  const [settlementRail, setSettlementRail] = useState<CashierSettlementRail>('usdt');
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [depositNotice, setDepositNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'addr' | 'memo' | null>(null);

  // Withdraw state
  const [withdrawType, setWithdrawType] = useState<PayoutDestinationType>('ton');
  const [withdrawDest, setWithdrawDest] = useState<string>('');
  const [withdrawAmountStr, setWithdrawAmountStr] = useState<string>('25');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawNotice, setWithdrawNotice] = useState<string | null>(null);

  const canClaimFaucet =
    !isRealAccount && wallet.balance < faucetThreshold && !faucetBusy;

  const parsedDepositCoins = Number(depositAmountStr);
  const depositQuote = useMemo(
    () =>
      quoteDepositConversion({
        amountCoins: Number.isFinite(parsedDepositCoins) ? parsedDepositCoins : 0,
        method: depositMethod,
        settlementRail,
      }),
    [depositMethod, parsedDepositCoins, settlementRail]
  );

  const parsedWithdrawCoins = Number(withdrawAmountStr);
  const withdrawQuote = useMemo(
    () =>
      quoteWithdrawalPayout({
        amountCoins: Number.isFinite(parsedWithdrawCoins) ? parsedWithdrawCoins : 0,
        destinationType: withdrawType,
      }),
    [parsedWithdrawCoins, withdrawType]
  );

  const tonMemo = useMemo(() => generateTonDepositMemo(uid), [uid]);

  const handleCopy = async (text: string, which: 'addr' | 'memo') => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(which);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const mapValidationError = (code: string): string => {
    switch (code) {
      case 'invalid_integer':
        return t('cashierErrInvalidInt');
      case 'min_deposit':
        return t('cashierErrMinDeposit');
      case 'max_deposit':
        return t('cashierErrMaxDeposit');
      case 'min_withdraw':
        return t('cashierErrMinWithdraw');
      case 'max_withdraw':
        return t('cashierErrMaxDeposit');
      case 'insufficient_available':
        return t('cashierErrInsufficientAvail', {
          available: formatCoins(wallet.balance),
        });
      case 'invalid_destination':
        return t('cashierErrInvalidDest');
      default:
        return t('cashierErrInvalidInt');
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitDeposit) return;
    setDepositError(null);
    setDepositNotice(null);

    const errCode = validateDepositAmount(parsedDepositCoins);
    if (errCode) {
      setDepositError(mapValidationError(errCode));
      return;
    }

    setDepositBusy(true);
    try {
      const res = await onSubmitDeposit({
        amountCoins: parsedDepositCoins,
        method: depositMethod,
        settlementRail,
      });
      setDepositNotice(
        res.mode === 'demo'
          ? t('cashierDepositDoneDemo', { coins: res.amountCoins })
          : t('cashierDepositSentPending', { coins: res.amountCoins })
      );
    } catch (err) {
      setDepositError(err instanceof Error ? err.message : t('cashierErrInvalidInt'));
    } finally {
      setDepositBusy(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitWithdraw) return;
    setWithdrawError(null);
    setWithdrawNotice(null);

    const errCode = validateWithdrawalInput({
      amountCoins: parsedWithdrawCoins,
      availableBalance: wallet.balance,
      destinationType: withdrawType,
      destination: withdrawDest,
    });
    if (errCode) {
      setWithdrawError(mapValidationError(errCode));
      return;
    }

    setWithdrawBusy(true);
    try {
      const res = await onSubmitWithdraw({
        amountCoins: parsedWithdrawCoins,
        destinationType: withdrawType,
        destination: withdrawDest,
      });
      setWithdrawNotice(t('cashierWithdrawCreated', { coins: res.amountCoins }));
      setWithdrawDest('');
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : t('cashierErrInvalidInt'));
    } finally {
      setWithdrawBusy(false);
    }
  };

  const getStatusLabel = (status: string): string => {
    switch (status) {
      case 'pending':
        return t('cashierStatusPending');
      case 'approved':
        return t('cashierStatusApproved');
      case 'paid':
        return t('cashierStatusPaid');
      case 'confirmed':
        return t('cashierStatusConfirmed');
      case 'rejected':
        return t('cashierStatusRejected');
      default:
        return status;
    }
  };

  const getStatusColor = (status: string): string => {
    switch (status) {
      case 'paid':
      case 'confirmed':
        return 'text-[#4ade80] border-[#2d4e34] bg-[#142318]';
      case 'approved':
        return 'text-[#60a5fa] border-[#2b4464] bg-[#141f2e]';
      case 'rejected':
        return 'text-[#fca5a5] border-[#6b342e] bg-[#2d1513]';
      default:
        return 'text-[#e5b869] border-[#5f4124] bg-[#241810]';
    }
  };

  const getDepositMethodLabel = (m: CashierDepositMethod): string => {
    switch (m) {
      case 'card':
        return t('cashierMethodCard');
      case 'apple_pay':
        return t('cashierMethodApplePay');
      case 'google_pay':
        return t('cashierMethodGooglePay');
      case 'ton_direct':
        return t('cashierMethodTonDirect');
    }
  };

  const getWithdrawDestLabel = (dest: PayoutDestinationType): string => {
    switch (dest) {
      case 'card':
        return t('cashierDestCard');
      case 'ton':
        return t('cashierDestTon');
      case 'usdt':
        return t('cashierDestUsdt');
    }
  };

  const destPlaceholder =
    withdrawType === 'card'
      ? t('cashierDestPlaceholderCard')
      : withdrawType === 'ton'
      ? t('cashierDestPlaceholderTon')
      : t('cashierDestPlaceholderUsdt');

  return (
    <div className="space-y-5" data-testid="wallet-panel">
      {/* Balance Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <section className="rounded-2xl border border-[#5a3d24] bg-[#20150e] p-4 sm:p-5 shadow-lg">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#bfa98a]">
            <Coins className="w-4 h-4 text-[#e5b869]" />
            <span>{t('walletAvailable')}</span>
          </div>
          <div
            className="mt-2 font-mono-tabular text-3xl font-bold text-[#faf2e4]"
            data-testid="wallet-available-balance"
          >
            {formatCoins(wallet.balance)}
          </div>
          <p className="mt-1 text-xs text-[#9c8467]">{t('walletAvailableDesc')}</p>
        </section>

        <section className="rounded-2xl border border-[#422c1b] bg-[#160f0a] p-4 sm:p-5 shadow-lg">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#bfa98a]">
            <Lock className="w-4 h-4 text-[#d4a359]" />
            <span>{t('walletFrozen')}</span>
          </div>
          <div
            className="mt-2 font-mono-tabular text-3xl font-bold text-[#e5b869]"
            data-testid="wallet-frozen-balance"
          >
            {formatCoins(wallet.frozen)}
          </div>
          <p className="mt-1 text-xs text-[#9c8467]">{t('walletFrozenDesc')}</p>
        </section>
      </div>

      {/* Preparatory Cashier Mode Notice */}
      <section
        className="rounded-2xl border border-[#6e4b2b] bg-[#21150c] p-4 flex items-start gap-3 shadow-md"
        data-testid="cashier-prep-banner"
      >
        <Info className="w-4 h-4 text-[#e5b869] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="text-xs sm:text-sm font-bold text-[#faf2e4]">
            {t('walletPrepBannerTitle')}
          </h3>
          <p className="text-xs text-[#cbb699] leading-relaxed">
            {isRealAccount
              ? t('walletPrepBannerFirebase')
              : t('walletPrepBannerLocal')}
          </p>
        </div>
      </section>

      {/* Cashier Sub-Tabs */}
      <div
        className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 shadow-md"
        role="tablist"
        aria-label={t('accountTabWallet')}
      >
        <button
          type="button"
          role="tab"
          aria-selected={cashierTab === 'overview'}
          onClick={() => setCashierTab('overview')}
          data-testid="wallet-tab-overview"
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            cashierTab === 'overview'
              ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
              : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
          }`}
        >
          <History className="w-4 h-4 text-[#d4a359]" />
          <span>{t('walletTabOverview')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={cashierTab === 'deposit'}
          onClick={() => setCashierTab('deposit')}
          data-testid="wallet-tab-deposit"
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            cashierTab === 'deposit'
              ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
              : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
          }`}
        >
          <ArrowDownLeft className="w-4 h-4 text-[#4ade80]" />
          <span>{t('walletTabDeposit')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={cashierTab === 'withdraw'}
          onClick={() => setCashierTab('withdraw')}
          data-testid="wallet-tab-withdraw"
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            cashierTab === 'withdraw'
              ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
              : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
          }`}
        >
          <ArrowUpRight className="w-4 h-4 text-[#e5b869]" />
          <span>{t('walletTabWithdraw')}</span>
        </button>
      </div>

      {/* TAB: DEPOSIT */}
      {cashierTab === 'deposit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section
            className="lg:col-span-7 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-4 shadow-xl"
            data-testid="cashier-deposit-panel"
          >
            <div>
              <h3 className="text-base sm:text-lg font-bold text-[#faf2e4]">
                {t('cashierDepositTitle')}
              </h3>
              <p className="text-xs text-[#bfa98a] mt-1 leading-relaxed">
                {t('cashierDepositSubtitle')}
              </p>
            </div>

            <form onSubmit={(e) => void handleDepositSubmit(e)} className="space-y-4">
              {/* Presets & Amount */}
              <div className="space-y-2">
                <label
                  htmlFor="cashier-deposit-amount"
                  className="block text-xs font-semibold tracking-wider text-[#b99f7d]"
                >
                  {t('cashierAmountCoins')}
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {DEPOSIT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDepositAmountStr(String(preset))}
                      data-deposit-preset={preset}
                      className={`py-2 px-2 rounded-xl border text-xs font-mono-tabular font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        Number(depositAmountStr) === preset
                          ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                          : 'bg-[#140d09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                      }`}
                    >
                      {preset} 🪙
                    </button>
                  ))}
                </div>
                <input
                  id="cashier-deposit-amount"
                  type="number"
                  min={5}
                  max={100000}
                  step={1}
                  value={depositAmountStr}
                  onChange={(e) => setDepositAmountStr(e.target.value)}
                  data-testid="cashier-deposit-amount-input"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#4a311f] bg-[#140d09] font-mono-tabular text-sm text-[#faf2e4] focus:outline-none focus:border-[#d4a359]"
                />
              </div>

              {/* Payment Method */}
              <div className="space-y-2">
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d]">
                  {t('cashierMethodLabel')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'card', icon: CreditCard },
                      { id: 'apple_pay', icon: Smartphone },
                      { id: 'google_pay', icon: Smartphone },
                      { id: 'ton_direct', icon: Wallet },
                    ] as { id: CashierDepositMethod; icon: React.FC<{ className?: string }> }[]
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = depositMethod === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDepositMethod(item.id)}
                        data-deposit-method={item.id}
                        className={`inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                            : 'bg-[#140d09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 text-[#d4a359] shrink-0" />
                        <span>{getDepositMethodLabel(item.id)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Settlement Rail for Fiat */}
              {depositMethod !== 'ton_direct' && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold tracking-wider text-[#b99f7d]">
                    {t('cashierRailLabel')}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['usdt', 'ton'] as CashierSettlementRail[]).map((rail) => (
                      <button
                        key={rail}
                        type="button"
                        onClick={() => setSettlementRail(rail)}
                        data-deposit-rail={rail}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold uppercase tracking-wide transition-colors whitespace-nowrap cursor-pointer ${
                          settlementRail === rail
                            ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                            : 'bg-[#140d09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                        }`}
                      >
                        {rail === 'usdt' ? 'USDT (TRC20 / TON)' : 'TON (The Open Network)'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Direct TON Instructions */}
              {depositMethod === 'ton_direct' && (
                <div
                  className="rounded-xl border border-[#5a3d24] bg-[#140d09] p-3.5 space-y-2.5 text-xs"
                  data-testid="cashier-ton-instructions"
                >
                  <div>
                    <div className="text-[11px] text-[#9c8467] mb-1">
                      {t('cashierTonAddressLabel')}
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#3a2618] bg-[#1c120c] px-2.5 py-2">
                      <code className="font-mono-tabular text-[11px] text-[#f3ead8] break-all">
                        {PLATFORM_TON_DEPOSIT_ADDRESS}
                      </code>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(PLATFORM_TON_DEPOSIT_ADDRESS, 'addr')
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#4c3320] bg-[#241810] text-[11px] font-semibold text-[#e5b869] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedKey === 'addr' ? (
                          <Check className="w-3 h-3 text-[#4ade80]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === 'addr' ? t('copied') : t('copy')}</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-[#9c8467] mb-1">
                      {t('cashierTonMemoLabel')}
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#3a2618] bg-[#1c120c] px-2.5 py-2">
                      <code
                        className="font-mono-tabular text-xs font-bold text-[#e5b869]"
                        data-testid="cashier-ton-memo"
                      >
                        {tonMemo}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopy(tonMemo, 'memo')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#4c3320] bg-[#241810] text-[11px] font-semibold text-[#e5b869] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedKey === 'memo' ? (
                          <Check className="w-3 h-3 text-[#4ade80]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === 'memo' ? t('copied') : t('copy')}</span>
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-[#bfa98a] leading-relaxed">
                    {t('cashierTonWarning')}
                  </p>
                </div>
              )}

              {/* Live Conversion Quote Box */}
              <div
                className="rounded-xl border border-[#452e1d] bg-[#140d09] p-3.5 space-y-1.5 text-xs"
                data-testid="cashier-deposit-quote"
              >
                <div className="font-semibold text-[#e5b869]">
                  {t('cashierQuoteTitle')}
                </div>
                <div className="text-[11px] text-[#9c8467]">
                  {t('cashierCourseHint', { tonRate: TON_USD_RATE.toFixed(2) })}
                </div>
                <div className="flex items-center justify-between text-[#cbb699] pt-1">
                  <span>{t('cashierGatewayFee', { pct: depositQuote.feePercent })}</span>
                  <span className="font-mono-tabular">
                    ${depositQuote.gatewayFeeUsd.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#faf2e4] font-semibold">
                  <span>{t('cashierTotalToPay')}</span>
                  <span className="font-mono-tabular">
                    ${depositQuote.totalChargeUsd.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#86efac] font-bold pt-1 border-t border-[#2d1e13]">
                  <span>{t('cashierAutoConverted')}</span>
                  <span
                    className="font-mono-tabular whitespace-nowrap shrink-0"
                    data-testid="cashier-converted-value"
                  >
                    {depositQuote.convertedAssetAmount} {depositQuote.convertedAssetSymbol}
                  </span>
                </div>
              </div>

              {depositError && (
                <p
                  className="text-xs font-semibold text-[#f87171]"
                  data-testid="cashier-deposit-error"
                >
                  {depositError}
                </p>
              )}
              {depositNotice && (
                <p
                  className="text-xs font-semibold text-[#86efac]"
                  data-testid="cashier-deposit-notice"
                >
                  {depositNotice}
                </p>
              )}

              <button
                type="submit"
                disabled={depositBusy || !onSubmitDeposit}
                data-testid="cashier-deposit-submit-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer"
              >
                {depositBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowDownLeft className="w-4 h-4" />
                )}
                <span>
                  {isRealAccount
                    ? t('cashierSubmitDepositFirebase', {
                        coins: Number.isFinite(parsedDepositCoins)
                          ? Math.max(0, Math.floor(parsedDepositCoins))
                          : 0,
                      })
                    : t('cashierSubmitDepositDemo', {
                        coins: Number.isFinite(parsedDepositCoins)
                          ? Math.max(0, Math.floor(parsedDepositCoins))
                          : 0,
                      })}
                </span>
              </button>
            </form>
          </section>

          {/* Deposit Requests History */}
          <section className="lg:col-span-5 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-3 shadow-xl">
            <h4 className="text-sm font-bold text-[#faf2e4]">
              {t('cashierDepositRequestsSub', { count: depositRequests.length })}
            </h4>
            {depositRequests.length === 0 ? (
              <p className="text-xs text-[#9c8467] py-4">
                {t('cashierNoDepositRequests')}
              </p>
            ) : (
              <div className="divide-y divide-[#2f1f14]" data-testid="cashier-deposit-history">
                {depositRequests.map((req) => (
                  <div key={req.requestId} className="py-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular font-bold text-[#faf2e4]">
                        +{formatCoins(req.amountCoins)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${getStatusColor(
                          req.status
                        )}`}
                      >
                        {getStatusLabel(req.status)}
                      </span>
                    </div>
                    <div className="text-[#bfa98a]">
                      {getDepositMethodLabel(req.method)} → {req.estimatedAssetAmount}{' '}
                      {req.estimatedAssetSymbol}
                    </div>
                    <div className="text-[11px] text-[#8d7458]">
                      {formatAnyTime(
                        extractTimestampMs(req.createdAt) ?? req.createdAtMs,
                        intlLocale
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: WITHDRAW */}
      {cashierTab === 'withdraw' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section
            className="lg:col-span-7 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-4 shadow-xl"
            data-testid="cashier-withdraw-panel"
          >
            <div>
              <h3 className="text-base sm:text-lg font-bold text-[#faf2e4]">
                {t('cashierWithdrawTitle')}
              </h3>
              <p className="text-xs text-[#bfa98a] mt-1 leading-relaxed">
                {t('cashierWithdrawSubtitle', {
                  available: formatCoins(wallet.balance),
                })}
              </p>
            </div>

            <form onSubmit={(e) => void handleWithdrawSubmit(e)} className="space-y-4">
              {/* Destination Type */}
              <div className="space-y-2">
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d]">
                  {t('cashierWithdrawDestType')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['ton', 'usdt', 'card'] as PayoutDestinationType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setWithdrawType(type)}
                      data-withdraw-type={type}
                      className={`px-2.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        withdrawType === type
                          ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                          : 'bg-[#140d09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                      }`}
                    >
                      {getWithdrawDestLabel(type)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Destination Input */}
              <div>
                <label
                  htmlFor="cashier-withdraw-dest"
                  className="block text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5"
                >
                  {t('cashierDestInputLabel')}
                </label>
                <input
                  id="cashier-withdraw-dest"
                  type="text"
                  maxLength={120}
                  value={withdrawDest}
                  onChange={(e) => setWithdrawDest(e.target.value)}
                  placeholder={destPlaceholder}
                  data-testid="cashier-withdraw-dest-input"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#4a311f] bg-[#140d09] text-sm text-[#faf2e4] placeholder:text-[#7c644c] focus:outline-none focus:border-[#d4a359]"
                />
              </div>

              {/* Amount Input + Max */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="cashier-withdraw-amount"
                    className="text-xs font-semibold tracking-wider text-[#b99f7d]"
                  >
                    {t('cashierWithdrawAmountLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setWithdrawAmountStr(String(Math.max(0, Math.floor(wallet.balance))))
                    }
                    data-testid="cashier-withdraw-max-btn"
                    className="text-[11px] font-bold text-[#e5b869] hover:text-[#f5d597] cursor-pointer"
                  >
                    MAX ({formatCoins(wallet.balance)})
                  </button>
                </div>
                <input
                  id="cashier-withdraw-amount"
                  type="number"
                  min={MIN_WITHDRAWAL_COINS}
                  max={100000}
                  step={1}
                  value={withdrawAmountStr}
                  onChange={(e) => setWithdrawAmountStr(e.target.value)}
                  data-testid="cashier-withdraw-amount-input"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#4a311f] bg-[#140d09] font-mono-tabular text-sm text-[#faf2e4] focus:outline-none focus:border-[#d4a359]"
                />
              </div>

              {/* Quote */}
              <div
                className="rounded-xl border border-[#452e1d] bg-[#140d09] p-3.5 space-y-1.5 text-xs"
                data-testid="cashier-withdraw-quote"
              >
                <div className="flex items-center justify-between text-[#cbb699]">
                  <span>{t('cashierWithdrawFeeRow')}</span>
                  <span className="font-mono-tabular">
                    -{formatCoins(withdrawQuote.feeCoins)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#86efac] font-bold pt-1 border-t border-[#2d1e13]">
                  <span>{t('cashierWithdrawNetRow')}</span>
                  <span className="font-mono-tabular whitespace-nowrap shrink-0">
                    {formatCoins(withdrawQuote.netCoins)} ≈{' '}
                    {withdrawQuote.estimatedAssetAmount}{' '}
                    {withdrawQuote.estimatedAssetSymbol}
                  </span>
                </div>
              </div>

              {withdrawError && (
                <p
                  className="text-xs font-semibold text-[#f87171]"
                  data-testid="cashier-withdraw-error"
                >
                  {withdrawError}
                </p>
              )}
              {withdrawNotice && (
                <p
                  className="text-xs font-semibold text-[#86efac]"
                  data-testid="cashier-withdraw-notice"
                >
                  {withdrawNotice}
                </p>
              )}

              <button
                type="submit"
                disabled={withdrawBusy || !onSubmitWithdraw}
                data-testid="cashier-withdraw-submit-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer"
              >
                {withdrawBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUpRight className="w-4 h-4" />
                )}
                <span>{t('cashierWithdrawSubmit')}</span>
              </button>
            </form>
          </section>

          {/* Payout Requests History */}
          <section className="lg:col-span-5 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-3 shadow-xl">
            <h4 className="text-sm font-bold text-[#faf2e4]">
              {t('cashierWithdrawRequestsSub', { count: payoutRequests.length })}
            </h4>
            {payoutRequests.length === 0 ? (
              <p className="text-xs text-[#9c8467] py-4">
                {t('cashierNoWithdrawRequests')}
              </p>
            ) : (
              <div className="divide-y divide-[#2f1f14]" data-testid="cashier-withdraw-history">
                {payoutRequests.map((req) => (
                  <div
                    key={req.requestId}
                    data-testid="cashier-withdraw-item"
                    className="py-2.5 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular font-bold text-[#faf2e4]">
                        {formatCoins(req.amountCoins)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${getStatusColor(
                          req.status
                        )}`}
                      >
                        {getStatusLabel(req.status)}
                      </span>
                    </div>
                    <div className="text-[#bfa98a] truncate">
                      {getWithdrawDestLabel(req.method)} · {req.destinationMasked}
                    </div>
                    <div className="text-[11px] text-[#86efac] font-mono-tabular">
                      {req.netCoins} 🪙 → {req.estimatedAssetAmount}{' '}
                      {req.estimatedAssetSymbol}
                    </div>
                    {req.adminNote && (
                      <div className="text-[11px] text-[#cbb699]">
                        {req.adminNote}
                      </div>
                    )}
                    <div className="text-[11px] text-[#8d7458]">
                      {formatAnyTime(
                        extractTimestampMs(req.createdAt) ?? req.createdAtMs,
                        intlLocale
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: OVERVIEW & HISTORY */}
      {cashierTab === 'overview' && (
        <>
          {!isRealAccount && (
            <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#faf2e4]">
                  {t('walletDemoFaucetTitle')}
                </h3>
                <p className="text-xs text-[#bfa98a]">
                  {wallet.balance < faucetThreshold
                    ? t('walletDemoFaucetBelow', {
                        threshold: faucetThreshold,
                        amount: faucetAmount,
                      })
                    : t('walletDemoFaucetAbove', { threshold: faucetThreshold })}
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
                <span>{t('walletDemoFaucetBtn', { amount: faucetAmount })}</span>
              </button>
            </section>
          )}

          {/* Transaction Ledger */}
          <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#342215]">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#d4a359]" />
                <h3 className="text-base font-bold text-[#faf2e4]">
                  {t('walletHistoryTitle')}
                </h3>
              </div>
              <span className="text-xs text-[#9c8467] tabular-nums">
                {t('walletHistoryCount', { count: transactions.length })}
              </span>
            </div>

            {transactions.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9c8467]">
                {t('walletHistoryEmpty')}
              </div>
            ) : (
              <div className="divide-y divide-[#2f1f14]" data-testid="wallet-tx-list">
                {transactions.map((tx) => {
                  const meta = getTxMeta(tx.type, t);
                  const Icon = meta.Icon;
                  const isPositive = tx.signedDelta > 0;
                  const isNegative = tx.signedDelta < 0;
                  const deltaText =
                    tx.type === 'rake'
                      ? t('walletRakeHeld', { amount: formatCoins(tx.amount) })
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
                              {t('walletBalanceAfter', {
                                balance: formatCoins(tx.balanceAfter),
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
        </>
      )}
    </div>
  );
};
