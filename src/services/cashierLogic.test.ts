import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TON_USD_RATE,
  canTransitionPayoutStatus,
  generateTonDepositMemo,
  maskPayoutDestination,
  quoteDepositConversion,
  quoteWithdrawalPayout,
  validateDepositAmount,
  validateWithdrawalInput,
} from './cashierLogic.ts';

test('quoteDepositConversion converts card USD to TON/USDT with gateway fee and zero fee on TON direct', () => {
  const cardQuote = quoteDepositConversion({
    amountCoins: 100,
    method: 'card',
    settlementRail: 'ton',
  });
  assert.equal(cardQuote.grossUsd, 100);
  assert.equal(cardQuote.gatewayFeeUsd, 2.5);
  assert.equal(cardQuote.totalChargeUsd, 102.5);
  assert.equal(cardQuote.convertedAssetSymbol, 'TON');
  assert.equal(
    cardQuote.estimatedTon,
    Math.round((100 / TON_USD_RATE) * 10000) / 10000
  );
  assert.equal(cardQuote.estimatedUsdt, 100);

  const tonDirect = quoteDepositConversion({
    amountCoins: 50,
    method: 'ton_direct',
    settlementRail: 'usdt',
  });
  assert.equal(tonDirect.settlementRail, 'ton');
  assert.equal(tonDirect.feePercent, 0);
  assert.equal(tonDirect.gatewayFeeUsd, 0);
  assert.equal(tonDirect.totalChargeUsd, 50);
});

test('quoteWithdrawalPayout enforces minimum fee and returns net TON/USDT/USD payout', () => {
  const smallWithdraw = quoteWithdrawalPayout({
    amountCoins: 10,
    destinationType: 'usdt',
  });
  assert.equal(smallWithdraw.feeCoins, 2);
  assert.equal(smallWithdraw.netCoins, 8);
  assert.equal(smallWithdraw.estimatedAssetSymbol, 'USDT');
  assert.equal(smallWithdraw.estimatedAssetAmount, 8);

  const largeTonWithdraw = quoteWithdrawalPayout({
    amountCoins: 500,
    destinationType: 'ton',
  });
  assert.equal(largeTonWithdraw.feeCoins, 10);
  assert.equal(largeTonWithdraw.netCoins, 490);
  assert.equal(largeTonWithdraw.estimatedAssetSymbol, 'TON');
});

test('validateWithdrawalInput strictly validates against available balance only (excluding frozen)', () => {
  assert.equal(
    validateWithdrawalInput({
      amountCoins: 50,
      availableBalance: 40, // Even if frozen is 500, only availableBalance counts
      destinationType: 'ton',
      destination: 'UQA1234567890abcdef',
    }),
    'insufficient_available'
  );

  assert.equal(
    validateWithdrawalInput({
      amountCoins: 5,
      availableBalance: 200,
      destinationType: 'card',
      destination: '4276 3800 1234 5678',
    }),
    'min_withdraw'
  );

  assert.equal(
    validateWithdrawalInput({
      amountCoins: 50,
      availableBalance: 200,
      destinationType: 'card',
      destination: '123',
    }),
    'invalid_destination'
  );

  assert.equal(
    validateWithdrawalInput({
      amountCoins: 50,
      availableBalance: 200,
      destinationType: 'card',
      destination: '4276 3800 1234 5678',
    }),
    null
  );
});

test('validateDepositAmount, generateTonDepositMemo, maskPayoutDestination, and status transitions', () => {
  assert.equal(validateDepositAmount(4), 'min_deposit');
  assert.equal(validateDepositAmount(100), null);

  assert.match(generateTonDepositMemo('abc123xyz'), /^NRD-[A-Z0-9]+$/);
  assert.equal(
    maskPayoutDestination('4276 3800 1234 5678', 'card'),
    '4276 •••• •••• 5678'
  );

  assert.equal(canTransitionPayoutStatus('pending', 'approved'), true);
  assert.equal(canTransitionPayoutStatus('pending', 'paid'), true);
  assert.equal(canTransitionPayoutStatus('pending', 'rejected'), true);
  assert.equal(canTransitionPayoutStatus('approved', 'paid'), true);
  assert.equal(canTransitionPayoutStatus('rejected', 'paid'), false);
  assert.equal(canTransitionPayoutStatus('paid', 'rejected'), false);
});
