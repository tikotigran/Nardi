import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CREDITS_BLOCKED_IN_SHOP_MESSAGE,
  DEFAULT_EQUIPPED_SKINS,
  SKIN_CATALOG,
  applyEquippedSkinsToTheme,
  evaluateSkinPurchase,
  formatCredits,
  formatShopCoins,
  getRoomCreditsBalance,
  getShopCoinsBalance,
  planCreditsToCoinsExchange,
} from './skinShop';
import { DEFAULT_BOARD_THEME } from './boardTheme';

test('all skin catalog items use yellow coins exclusively and match firestore.rules prices', () => {
  assert.ok(SKIN_CATALOG.length >= 10);
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  for (const item of SKIN_CATALOG) {
    assert.equal(item.currency, 'coins', `Skin ${item.id} must only allow coins`);
    assert.ok(Number.isInteger(item.priceCoins) && item.priceCoins >= 0);

    if (!item.isDefault && item.priceCoins > 0) {
      assert.match(
        rules,
        new RegExp(`'${item.id}'\\s*:\\s*${item.priceCoins}\\b`),
        `firestore.rules skinPriceCoins must match price ${item.priceCoins} for ${item.id}`
      );
      assert.match(
        rules,
        new RegExp(`'${item.id}'\\s*:\\s*'${item.category}'`),
        `firestore.rules skinCategory must match category ${item.category} for ${item.id}`
      );
    }
  }
});

test('evaluateSkinPurchase strictly blocks green credits payment even when room balance is high', () => {
  const result = evaluateSkinPurchase({
    skinId: 'board_royal_emerald',
    selectedCurrency: 'credits',
    shopCoinsBalance: 1000,
    roomCreditsBalance: 5000,
    ownedSkinIds: [],
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reasonCode, 'wrong_currency');
  assert.equal(result.message, CREDITS_BLOCKED_IN_SHOP_MESSAGE);
});

test('evaluateSkinPurchase never falls back to room credits when yellow coins are insufficient', () => {
  const result = evaluateSkinPurchase({
    skinId: 'board_dark_walnut', // 250 coins
    selectedCurrency: 'coins',
    shopCoinsBalance: 100,
    roomCreditsBalance: 5000,
    ownedSkinIds: [],
  });

  assert.equal(result.allowed, false);
  assert.equal(result.reasonCode, 'insufficient_coins');
  assert.equal(result.missingCoins, 150);
  assert.match(result.message ?? '', /Баланс комнат/);
});

test('evaluateSkinPurchase allows purchase only with coins and prevents double purchase', () => {
  const allowed = evaluateSkinPurchase({
    skinId: 'dice_dark_gold', // 200 coins
    selectedCurrency: 'coins',
    shopCoinsBalance: 200,
    roomCreditsBalance: 0,
    ownedSkinIds: [],
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.reasonCode, 'ok');
  assert.equal(allowed.message, null);

  const owned = evaluateSkinPurchase({
    skinId: 'dice_dark_gold',
    selectedCurrency: 'coins',
    shopCoinsBalance: 500,
    roomCreditsBalance: 500,
    ownedSkinIds: ['dice_dark_gold'],
  });
  assert.equal(owned.allowed, false);
  assert.equal(owned.reasonCode, 'already_owned');
});

test('planCreditsToCoinsExchange enforces bounds and room credits balance accurately', () => {
  const tooLow = planCreditsToCoinsExchange({
    rawAmount: 5,
    currentRoomCredits: 1000,
    currentShopCoins: 0,
  });
  assert.equal(tooLow.valid, false);

  const insufficient = planCreditsToCoinsExchange({
    rawAmount: 600,
    currentRoomCredits: 500,
    currentShopCoins: 100,
  });
  assert.equal(insufficient.valid, false);

  const ok = planCreditsToCoinsExchange({
    rawAmount: 250,
    currentRoomCredits: 1000,
    currentShopCoins: 50,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.creditsToSpend, 250);
  assert.equal(ok.coinsToReceive, 250);
  assert.equal(ok.nextRoomCredits, 750);
  assert.equal(ok.nextShopCoins, 300);
});

test('applyEquippedSkinsToTheme applies only owned or default skins and ignores unowned ones', () => {
  const appliedUnowned = applyEquippedSkinsToTheme(
    DEFAULT_BOARD_THEME,
    {
      board: 'board_royal_emerald',
      checkers: 'checkers_amber_obsidian',
      dice: 'dice_dark_gold',
    },
    []
  );
  assert.equal(appliedUnowned.fieldColor, DEFAULT_BOARD_THEME.fieldColor);
  assert.equal(appliedUnowned.diceStyle, DEFAULT_BOARD_THEME.diceStyle);

  const appliedOwned = applyEquippedSkinsToTheme(
    DEFAULT_BOARD_THEME,
    {
      board: 'board_royal_emerald',
      checkers: 'checkers_amber_obsidian',
      dice: 'dice_dark_gold',
    },
    ['board_royal_emerald', 'checkers_amber_obsidian', 'dice_dark_gold']
  );
  assert.equal(appliedOwned.fieldColor, '#1b4a33');
  assert.equal(appliedOwned.appBgColor, DEFAULT_BOARD_THEME.appBgColor);
  assert.equal(appliedOwned.panelBgColor, DEFAULT_BOARD_THEME.panelBgColor);
  assert.equal(appliedOwned.accentColor, DEFAULT_BOARD_THEME.accentColor);
  assert.equal(appliedOwned.checkerStyle, 'premium');
  assert.equal(appliedOwned.whiteCheckerColor, '#f3d08a');
  assert.equal(appliedOwned.diceStyle, 'dark_gold');

  for (const item of SKIN_CATALOG) {
    if (item.category === 'board' && item.boardPatch) {
      assert.equal('appBgColor' in item.boardPatch, false, `${item.id} must not set appBgColor`);
      assert.equal('panelBgColor' in item.boardPatch, false, `${item.id} must not set panelBgColor`);
      assert.equal('accentColor' in item.boardPatch, false, `${item.id} must not set accentColor`);
    }
  }

  const appliedDefault = applyEquippedSkinsToTheme(
    DEFAULT_BOARD_THEME,
    DEFAULT_EQUIPPED_SKINS,
    []
  );
  assert.equal(appliedDefault.fieldColor, DEFAULT_BOARD_THEME.fieldColor);
});

test('formatters and balance accessors keep credits and coins clearly distinct', () => {
  assert.equal(formatCredits(1000), '1 000 💵');
  assert.equal(formatShopCoins(250), '250 🪙');
  assert.equal(getShopCoinsBalance({ shopCoinsBalance: undefined }), 0);
  assert.equal(getShopCoinsBalance({ shopCoinsBalance: 320 }), 320);
  assert.equal(getRoomCreditsBalance({ balance: 1000 }), 1000);
});
