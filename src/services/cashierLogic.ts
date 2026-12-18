export type CashierDepositMethod = 'card' | 'apple_pay' | 'google_pay' | 'ton_direct' | 'telegram_stars';
export type CashierSettlementRail = 'ton' | 'usdt' | 'stars';
export type PayoutDestinationType = 'card' | 'ton' | 'usdt';
export type DepositRequestStatus = 'pending' | 'confirmed' | 'rejected';
export type PayoutRequestStatus = 'pending' | 'approved' | 'paid' | 'rejected';

export const PLATFORM_TON_DEPOSIT_ADDRESS =
  'UQTestNardeTreasuryTONWallet0001DemoAddr9kLm';

export const COIN_USD_RATE = 1.0;
export const TON_USD_RATE = 5.25;
export const USDT_USD_RATE = 1.0;
export const STARS_PER_PACK_UNIT = 0.1;

export const MIN_DEPOSIT_COINS = 5;
export const MAX_DEPOSIT_COINS = 100_000;
export const DEPOSIT_PRESETS = [500, 1500, 5000] as const;

export const MIN_WITHDRAWAL_COINS = 10;
export const MAX_WITHDRAWAL_COINS = 100_000;
export const WITHDRAWAL_FEE_PERCENT = 2;
export const MIN_WITHDRAWAL_FEE_COINS = 2;

export const DEPOSIT_GATEWAY_FEE_PERCENT: Record<CashierDepositMethod, number> = {
  card: 2.5,
  apple_pay: 2.5,
  google_pay: 2.5,
  ton_direct: 0,
  telegram_stars: 0,
};

export interface DepositQuote {
  amountCoins: number;
  method: CashierDepositMethod;
  settlementRail: CashierSettlementRail;
  feePercent: number;
  grossUsd: number;
  gatewayFeeUsd: number;
  totalChargeUsd: number;
  estimatedTon: number;
  estimatedUsdt: number;
  convertedAssetAmount: number;
  convertedAssetSymbol: 'TON' | 'USDT' | 'STARS';
}

export interface WithdrawalQuote {
  amountCoins: number;
  destinationType: PayoutDestinationType;
  feePercent: number;
  feeCoins: number;
  netCoins: number;
  estimatedAssetSymbol: 'USD' | 'TON' | 'USDT';
  estimatedAssetAmount: number;
}

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function normalizeCashierCoins(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(MAX_DEPOSIT_COINS, Math.floor(raw)));
}

export function quoteDepositConversion(params: {
  amountCoins: number;
  method: CashierDepositMethod;
  settlementRail?: CashierSettlementRail;
}): DepositQuote {
  const safeCoins = normalizeCashierCoins(params.amountCoins);
  const rail: CashierSettlementRail =
    params.method === 'telegram_stars'
      ? 'stars'
      : params.method === 'ton_direct'
      ? 'ton'
      : params.settlementRail ?? 'usdt';
  const feePercent = DEPOSIT_GATEWAY_FEE_PERCENT[params.method];
  const grossUsd = roundTo(safeCoins * COIN_USD_RATE, 2);
  const gatewayFeeUsd = roundTo((grossUsd * feePercent) / 100, 2);
  const totalChargeUsd = roundTo(grossUsd + gatewayFeeUsd, 2);
  const estimatedTon = roundTo(grossUsd / TON_USD_RATE, 4);
  const estimatedUsdt = roundTo(grossUsd / USDT_USD_RATE, 2);
  const estimatedStars = Math.max(1, Math.round(safeCoins * STARS_PER_PACK_UNIT));

  return {
    amountCoins: safeCoins,
    method: params.method,
    settlementRail: rail,
    feePercent,
    grossUsd,
    gatewayFeeUsd,
    totalChargeUsd,
    estimatedTon,
    estimatedUsdt,
    convertedAssetAmount:
      rail === 'stars'
        ? estimatedStars
        : rail === 'ton'
        ? estimatedTon
        : estimatedUsdt,
    convertedAssetSymbol:
      rail === 'stars' ? 'STARS' : rail === 'ton' ? 'TON' : 'USDT',
  };
}

export function quoteWithdrawalPayout(params: {
  amountCoins: number;
  destinationType: PayoutDestinationType;
}): WithdrawalQuote {
  const safeCoins = Math.max(
    0,
    Math.min(MAX_WITHDRAWAL_COINS, Math.floor(Number.isFinite(params.amountCoins) ? params.amountCoins : 0))
  );
  const feeCoins =
    safeCoins > 0
      ? Math.min(
          safeCoins - 1,
          Math.max(
            MIN_WITHDRAWAL_FEE_COINS,
            Math.ceil((safeCoins * WITHDRAWAL_FEE_PERCENT) / 100)
          )
        )
      : 0;
  const netCoins = Math.max(0, safeCoins - feeCoins);
  const netUsd = netCoins * COIN_USD_RATE;

  if (params.destinationType === 'ton') {
    return {
      amountCoins: safeCoins,
      destinationType: params.destinationType,
      feePercent: WITHDRAWAL_FEE_PERCENT,
      feeCoins,
      netCoins,
      estimatedAssetSymbol: 'TON',
      estimatedAssetAmount: roundTo(netUsd / TON_USD_RATE, 4),
    };
  }
  if (params.destinationType === 'usdt') {
    return {
      amountCoins: safeCoins,
      destinationType: params.destinationType,
      feePercent: WITHDRAWAL_FEE_PERCENT,
      feeCoins,
      netCoins,
      estimatedAssetSymbol: 'USDT',
      estimatedAssetAmount: roundTo(netUsd / USDT_USD_RATE, 2),
    };
  }
  return {
    amountCoins: safeCoins,
    destinationType: params.destinationType,
    feePercent: WITHDRAWAL_FEE_PERCENT,
    feeCoins,
    netCoins,
    estimatedAssetSymbol: 'USD',
    estimatedAssetAmount: roundTo(netUsd, 2),
  };
}

export function generateTonDepositMemo(uid: string): string {
  const clean = (uid || 'GUEST')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const suffix = (clean.slice(-8) || 'PLAYER').padStart(6, '0');
  return `NRD-${suffix}`;
}

export function generateCashierRequestId(prefix: 'dep' | 'wd'): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`;
}

export function validateDepositAmount(amountCoins: number): string | null {
  if (!Number.isFinite(amountCoins) || !Number.isInteger(amountCoins)) {
    return 'invalid_integer';
  }
  if (amountCoins < MIN_DEPOSIT_COINS) {
    return 'min_deposit';
  }
  if (amountCoins > MAX_DEPOSIT_COINS) {
    return 'max_deposit';
  }
  return null;
}

export function validateWithdrawalInput(params: {
  amountCoins: number;
  availableBalance: number;
  destinationType: PayoutDestinationType;
  destination: string;
}): string | null {
  const { amountCoins, availableBalance, destination } = params;
  if (!Number.isFinite(amountCoins) || !Number.isInteger(amountCoins)) {
    return 'invalid_integer';
  }
  if (amountCoins < MIN_WITHDRAWAL_COINS) {
    return 'min_withdraw';
  }
  if (amountCoins > MAX_WITHDRAWAL_COINS) {
    return 'max_withdraw';
  }
  if (amountCoins > Math.max(0, Math.floor(availableBalance))) {
    return 'insufficient_available';
  }
  const trimmedDest = destination.trim();
  if (trimmedDest.length < 6 || trimmedDest.length > 120) {
    return 'invalid_destination';
  }
  return null;
}

export function maskPayoutDestination(
  destination: string,
  destinationType: PayoutDestinationType
): string {
  const clean = destination.trim();
  if (clean.length <= 8) return clean;
  if (destinationType === 'card') {
    const digits = clean.replace(/\s+/g, '');
    if (digits.length >= 8) {
      return `${digits.slice(0, 4)} •••• •••• ${digits.slice(-4)}`;
    }
  }
  return `${clean.slice(0, 6)}…${clean.slice(-4)}`;
}

export function canTransitionPayoutStatus(
  from: PayoutRequestStatus,
  to: PayoutRequestStatus
): boolean {
  if (from === 'pending') {
    return to === 'approved' || to === 'paid' || to === 'rejected';
  }
  if (from === 'approved') {
    return to === 'paid' || to === 'rejected';
  }
  return false;
}
