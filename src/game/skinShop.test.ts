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
  MAX_PREVIEW_FILE_BYTES,
  getRoomCreditsBalance,
  getShopCoinsBalance,
  isValidPreviewImageUrl,
  mergeShopCatalog,
  planCreditsToCoinsExchange,
  slugifySkinId,
  validatePreviewAspectRatio,
  validatePreviewFileMeta,
  validateSkinItemDraft,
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

test('validateSkinItemDraft enforces strict integer coin pricing, valid categories, IDs, and preview URLs', () => {
  const valid = validateSkinItemDraft({
    id: 'board_sapphire',
    category: 'board',
    name: 'Сапфировая доска',
    description: 'Синее сукно и латунь',
    priceCoins: '350',
    currency: 'coins',
    isActive: true,
    sortOrder: '150',
    previewImageUrl: 'https://example.com/sapphire.webp',
    boardPatch: {
      frameColor: '#112233',
      fieldColor: '#224466',
      oddPointColor: '#d4af37',
    },
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.sanitized?.priceCoins, 350);
  assert.equal(valid.sanitized?.currency, 'coins');
  assert.equal(valid.sanitized?.isCustom, true);

  const floatPrice = validateSkinItemDraft({
    id: 'dice_test_float',
    category: 'dice',
    name: 'Тест',
    description: '',
    priceCoins: '99.5',
    isActive: true,
    sortOrder: 10,
  });
  assert.equal(floatPrice.valid, false);

  const negPrice = validateSkinItemDraft({
    id: 'dice_test_neg',
    category: 'dice',
    name: 'Тест',
    description: '',
    priceCoins: -10,
    isActive: true,
    sortOrder: 10,
  });
  assert.equal(negPrice.valid, false);

  const badUrl = validateSkinItemDraft({
    id: 'checkers_bad_url',
    category: 'checkers',
    name: 'Тест',
    description: '',
    priceCoins: 100,
    isActive: true,
    sortOrder: 10,
    previewImageUrl: 'javascript:alert(1)',
  });
  assert.equal(badUrl.valid, false);

  const badCurrency = validateSkinItemDraft({
    id: 'checkers_credits',
    category: 'checkers',
    name: 'Тест',
    description: '',
    priceCoins: 100,
    currency: 'credits' as 'coins',
    isActive: true,
    sortOrder: 10,
  });
  assert.equal(badCurrency.valid, false);
});

test('validatePreviewAspectRatio enforces horizontal board and square checker/dice ratios', () => {
  assert.equal(validatePreviewAspectRatio('board', 800, 500).valid, true);
  assert.equal(validatePreviewAspectRatio('board', 500, 500).valid, false);
  assert.equal(validatePreviewAspectRatio('checkers', 512, 512).valid, true);
  assert.equal(validatePreviewAspectRatio('checkers', 800, 400).valid, false);
  assert.equal(validatePreviewAspectRatio('dice', 300, 320).valid, true);
  assert.equal(validatePreviewAspectRatio('dice', 600, 300).valid, false);
});

test('slugifySkinId transliterates Russian names into safe Firestore IDs', () => {
  const id = slugifySkinId('board', 'Сапфировый бархат!');
  assert.match(id, /^board_sapfirovyy_barhat$/);
});

test('mergeShopCatalog merges custom items, overrides built-ins, filters inactive, and blocks inactive purchases', () => {
  const mergedAll = mergeShopCatalog([
    {
      id: 'board_dark_walnut',
      category: 'board',
      name: 'Тёмный орех PRO',
      description: 'Обновлённая цена',
      priceCoins: 400,
      currency: 'coins',
      isActive: false,
      sortOrder: 20,
    },
    {
      id: 'dice_ruby_3d',
      category: 'dice',
      name: 'Рубиновые зары',
      description: 'Яркие грани',
      priceCoins: 550,
      currency: 'coins',
      isActive: true,
      sortOrder: 5,
      diceStyle: 'tactile_3d',
    },
  ]);

  assert.equal(mergedAll[0].id, 'dice_ruby_3d');
  const walnut = mergedAll.find((i) => i.id === 'board_dark_walnut');
  assert.equal(walnut?.priceCoins, 400);
  assert.equal(walnut?.isActive, false);

  const activeOnly = mergeShopCatalog(mergedAll, { activeOnly: true });
  assert.equal(activeOnly.some((i) => i.id === 'board_dark_walnut'), false);
  assert.equal(activeOnly.some((i) => i.id === 'dice_ruby_3d'), true);

  const buyInactive = evaluateSkinPurchase({
    skinId: 'board_dark_walnut',
    selectedCurrency: 'coins',
    shopCoinsBalance: 1000,
    roomCreditsBalance: 1000,
    ownedSkinIds: [],
    catalog: mergedAll,
  });
  assert.equal(buyInactive.allowed, false);
  assert.equal(buyInactive.reasonCode, 'inactive');

  const buyCustom = evaluateSkinPurchase({
    skinId: 'dice_ruby_3d',
    selectedCurrency: 'coins',
    shopCoinsBalance: 550,
    roomCreditsBalance: 0,
    ownedSkinIds: [],
    catalog: mergedAll,
  });
  assert.equal(buyCustom.allowed, true);
});

test('firestore.rules secures /shop_items with signed-in reads and admin-only writes', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /match \/shop_items\/\{itemId\}/);
  assert.match(rules, /allow get, list: if isSignedIn\(\);/);
  assert.match(rules, /function resolveShopItemPriceCoins\(skinId\)/);
  assert.match(rules, /function resolveShopItemCategory\(skinId\)/);
  assert.match(rules, /function isValidPreviewImageUrl\(val, category\)/);
  assert.match(rules, /data:image\/\(png\|webp\);base64/);
  assert.match(rules, /'shop_item_update'/);
  assert.match(rules, /'dice_dark_gold':\s*200/);
  assert.match(rules, /'dice_dark_gold':\s*'dice'/);
});

test('validatePreviewFileMeta enforces category formats, 1 MB limit, and forbids SVG/GIF/non-images', () => {
  // Boards: PNG, WEBP, JPG allowed
  assert.equal(validatePreviewFileMeta('board', { name: 'oak.png', type: 'image/png', size: 120_000 }).valid, true);
  assert.equal(validatePreviewFileMeta('board', { name: 'oak.webp', type: 'image/webp', size: 80_000 }).valid, true);
  assert.equal(validatePreviewFileMeta('board', { name: 'oak.jpg', type: 'image/jpeg', size: 90_000 }).valid, true);
  assert.equal(validatePreviewFileMeta('board', { name: 'oak.gif', type: 'image/gif', size: 50_000 }).valid, false);
  assert.equal(validatePreviewFileMeta('board', { name: 'oak.svg', type: 'image/svg+xml', size: 10_000 }).valid, false);

  // Checkers & Dice: PNG and WEBP only (JPG/GIF/SVG rejected)
  assert.equal(validatePreviewFileMeta('checkers', { name: 'chip.png', type: 'image/png', size: 100_000 }).valid, true);
  assert.equal(validatePreviewFileMeta('checkers', { name: 'chip.webp', type: 'image/webp', size: 100_000 }).valid, true);
  assert.equal(validatePreviewFileMeta('checkers', { name: 'chip.jpg', type: 'image/jpeg', size: 100_000 }).valid, false);
  assert.equal(validatePreviewFileMeta('dice', { name: 'die.png', type: 'image/png', size: 100_000 }).valid, true);
  assert.equal(validatePreviewFileMeta('dice', { name: 'die.webp', type: 'image/webp', size: 100_000 }).valid, true);
  assert.equal(validatePreviewFileMeta('dice', { name: 'die.jpeg', type: 'image/jpeg', size: 100_000 }).valid, false);
  assert.equal(validatePreviewFileMeta('dice', { name: 'die.svg', type: 'image/svg+xml', size: 5_000 }).valid, false);
  assert.equal(validatePreviewFileMeta('dice', { name: 'doc.pdf', type: 'application/pdf', size: 50_000 }).valid, false);

  // Size limit: 1 MB before compression
  assert.equal(
    validatePreviewFileMeta('board', { name: 'exact.png', type: 'image/png', size: MAX_PREVIEW_FILE_BYTES }).valid,
    true
  );
  assert.equal(
    validatePreviewFileMeta('board', { name: 'big.png', type: 'image/png', size: MAX_PREVIEW_FILE_BYTES + 1 }).valid,
    false
  );
});

test('isValidPreviewImageUrl validates data URLs and HTTPS URLs strictly per category', () => {
  assert.equal(isValidPreviewImageUrl('data:image/png;base64,iVBORw0KGgo=', 'dice'), true);
  assert.equal(isValidPreviewImageUrl('data:image/webp;base64,UklGRg==', 'checkers'), true);
  assert.equal(isValidPreviewImageUrl('data:image/jpeg;base64,/9j/4AAQ', 'dice'), false);
  assert.equal(isValidPreviewImageUrl('data:image/jpeg;base64,/9j/4AAQ', 'board'), true);
  assert.equal(isValidPreviewImageUrl('data:image/svg+xml;base64,PHN2Zz4=', 'board'), false);
  assert.equal(isValidPreviewImageUrl('data:image/gif;base64,R0lGODlh', 'board'), false);
  assert.equal(isValidPreviewImageUrl('https://cdn.example.com/die.svg', 'dice'), false);
  assert.equal(isValidPreviewImageUrl('https://cdn.example.com/die.jpg', 'dice'), false);
  assert.equal(isValidPreviewImageUrl('https://cdn.example.com/board.jpg', 'board'), true);
  assert.equal(isValidPreviewImageUrl('https://cdn.example.com/die.png', 'dice'), true);
});


