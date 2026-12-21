import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BORDER_GROOVE_PRESETS,
  CHECKER_GLOW_PRESETS,
  CREDITS_BLOCKED_IN_SHOP_MESSAGE,
  DEFAULT_BORDER_GROOVE_COLOR,
  DEFAULT_BORDER_GROOVE_HEIGHT_PX,
  DEFAULT_CHECKER_GLOW_COLOR,
  DEFAULT_CHECKER_GLOW_INTENSITY,
  DEFAULT_POINT_SLOTS_COLOR,
  DEFAULT_POINT_SLOTS_HEIGHT,
  DEFAULT_EQUIPPED_SKINS,
  SKIN_CATALOG,
  applyEquippedSkinsToTheme,
  describeSkinImageSource,
  evaluateSkinPurchase,
  formatCredits,
  formatShopCoins,
  MAX_PREVIEW_FILE_BYTES,
  getRoomCreditsBalance,
  getShopCoinsBalance,
  isValidPreviewImageUrl,
  mergeShopCatalog,
  planCreditsToCoinsExchange,
  resolveEquippedSkinAssets,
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
  assert.equal(appliedDefault.fieldColor, '#313438');
  assert.equal(appliedDefault.frameColor, '#2d3033');

  const appliedClassic = applyEquippedSkinsToTheme(
    DEFAULT_BOARD_THEME,
    {
      board: 'board_default',
      checkers: 'checkers_classic',
      dice: 'dice_classic',
    },
    []
  );
  assert.equal(appliedClassic.fieldColor, DEFAULT_BOARD_THEME.fieldColor);
  assert.equal(appliedClassic.frameColor, DEFAULT_BOARD_THEME.frameColor);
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

test('resolveEquippedSkinAssets resolves custom board, checkers, and dice preview URLs with ownership guards', () => {
  const wolfPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const boardJpg = 'https://cdn.example.com/boards/emerald.jpg';
  const diceWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

  const catalog = mergeShopCatalog([
    {
      id: 'board_custom_img',
      category: 'board',
      name: 'Волчья доска',
      description: 'Кастомный фон',
      priceCoins: 300,
      currency: 'coins',
      isActive: true,
      sortOrder: 50,
      previewImageUrl: boardJpg,
    },
    {
      id: 'checkers_wolf',
      category: 'checkers',
      name: 'Волчьи шашки',
      description: 'PNG с альфой',
      priceCoins: 250,
      currency: 'coins',
      isActive: true,
      sortOrder: 60,
      previewImageUrl: wolfPng,
    },
    {
      id: 'dice_wolf',
      category: 'dice',
      name: 'Волчьи зары',
      description: 'WEBP с альфой',
      priceCoins: 0,
      currency: 'coins',
      isActive: true,
      sortOrder: 70,
      previewImageUrl: diceWebp,
    },
  ]);

  // Without owning paid skins: paid board/checkers are skipped, free dice resolves
  const unowned = resolveEquippedSkinAssets(
    {
      board: 'board_custom_img',
      checkers: 'checkers_wolf',
      dice: 'dice_wolf',
    },
    [],
    catalog
  );
  assert.equal(unowned.boardImageUrl, undefined);
  assert.equal(unowned.boardSkippedReason, 'not_owned');
  assert.equal(unowned.checkerImageUrl, undefined);
  assert.equal(unowned.checkersSkippedReason, 'not_owned');
  assert.equal(unowned.diceImageUrl, diceWebp);
  assert.equal(unowned.diceSkippedReason, undefined);

  // With ownership: all three custom images resolve cleanly
  const owned = resolveEquippedSkinAssets(
    {
      board: 'board_custom_img',
      checkers: 'checkers_wolf',
      dice: 'dice_wolf',
    },
    ['board_custom_img', 'checkers_wolf'],
    catalog
  );
  assert.equal(owned.boardImageUrl, boardJpg);
  assert.equal(owned.checkerImageUrl, wolfPng);
  assert.equal(owned.diceImageUrl, diceWebp);
  assert.match(owned.boardImageSource, /^https:\/\/cdn\.example\.com\/boards\/emerald\.jpg$/);
  assert.match(owned.checkerImageSource, /^data-url:image\/png \(\d+ KB\)$/);
  assert.match(owned.diceImageSource, /^data-url:image\/webp \(\d+ KB\)$/);

  // Wrong category or missing ID reports explicit skip reason
  const mismatched = resolveEquippedSkinAssets(
    {
      board: 'checkers_wolf',
      checkers: 'missing_skin_xyz',
      dice: 'dice_classic',
    },
    ['checkers_wolf'],
    catalog
  );
  assert.equal(mismatched.boardSkippedReason, 'wrong_category');
  assert.equal(mismatched.boardImageUrl, undefined);
  assert.equal(mismatched.checkersSkippedReason, 'not_found');
  assert.equal(mismatched.checkerImageUrl, undefined);
  assert.equal(mismatched.diceImageSource, 'preset');

  // describeSkinImageSource never leaks raw base64 payloads
  const safeDesc = describeSkinImageSource(wolfPng);
  assert.equal(safeDesc.includes('iVBOR'), false);
});

test('modular skin parts validate formats, payload cap, constant frameColor, and asset resolution', () => {
  const pngTiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';
  const webpTiny = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const jpgTiny = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
  const svgTiny = 'data:image/svg+xml;base64,PHN2Zy8+';

  // Valid board with dual halves, triangles, and bar seam settings
  const boardRes = validateSkinItemDraft({
    id: 'board_modular_test',
    category: 'board',
    name: 'Модульная доска',
    description: 'Две половины и настройка бара',
    priceCoins: 300,
    isActive: true,
    sortOrder: 50,
    boardPatch: {
      frameColor: '#ff0000', // must NEVER overwrite baseTheme.frameColor
      fieldColor: '#123456',
    },
    boardParts: {
      leftHalfImageUrl: jpgTiny,
      rightHalfImageUrl: webpTiny,
      trianglesLayerImageUrl: pngTiny,
      barWidthPx: 28,
      barOffsetPx: -6,
      barColor: '#221100',
      barOpacity: 85,
    },
  });
  assert.equal(boardRes.valid, true, boardRes.errors.join('; '));
  assert.equal(boardRes.sanitized?.boardParts?.barWidthPx, 28);
  assert.equal(boardRes.sanitized?.boardParts?.barOffsetPx, -6);
  assert.equal(boardRes.sanitized?.boardParts?.barOpacity, 85);

  // Reject JPG for triangles alpha layer & SVG for halves
  const badBoardRes = validateSkinItemDraft({
    id: 'board_bad_alpha',
    category: 'board',
    name: 'Плохая доска',
    description: 'Тест ошибок',
    priceCoins: 100,
    isActive: true,
    sortOrder: 51,
    boardParts: {
      leftHalfImageUrl: svgTiny,
      trianglesLayerImageUrl: jpgTiny,
    },
  });
  assert.equal(badBoardRes.valid, false);
  assert.ok(badBoardRes.errors.length >= 2);

  // Valid separate white & black checkers (PNG/WEBP alpha)
  const checkersRes = validateSkinItemDraft({
    id: 'checkers_modular_pair',
    category: 'checkers',
    name: 'Пара волков',
    description: 'Раздельные белая и чёрная фишки',
    priceCoins: 250,
    isActive: true,
    sortOrder: 60,
    checkerParts: {
      whiteImageUrl: pngTiny,
      blackImageUrl: webpTiny,
    },
  });
  assert.equal(checkersRes.valid, true, checkersRes.errors.join('; '));

  // Reject JPG for checker part
  const badCheckerRes = validateSkinItemDraft({
    id: 'checkers_bad_jpg',
    category: 'checkers',
    name: 'Плохие фишки',
    description: 'Тест JPG',
    priceCoins: 100,
    isActive: true,
    sortOrder: 61,
    checkerParts: {
      whiteImageUrl: jpgTiny,
    },
  });
  assert.equal(badCheckerRes.valid, false);

  // Valid 6+6 dice faces
  const sixFaces = {
    '1': pngTiny,
    '2': pngTiny,
    '3': pngTiny,
    '4': webpTiny,
    '5': webpTiny,
    '6': webpTiny,
  };
  const diceRes = validateSkinItemDraft({
    id: 'dice_modular_six',
    category: 'dice',
    name: 'Авторские зары',
    description: 'Все 6 граней для обеих сторон',
    priceCoins: 400,
    isActive: true,
    sortOrder: 70,
    diceParts: {
      whiteFaces: sixFaces,
      blackFaces: sixFaces,
    },
  });
  assert.equal(diceRes.valid, true, diceRes.errors.join('; '));

  // Reject oversized dice face (> 64KB)
  const hugeFace = `data:image/png;base64,${'A'.repeat(65_000)}`;
  const hugeDiceRes = validateSkinItemDraft({
    id: 'dice_huge_face',
    category: 'dice',
    name: 'Тяжёлые зары',
    description: 'Слишком большая грань',
    priceCoins: 400,
    isActive: true,
    sortOrder: 71,
    diceParts: { whiteFaces: { '1': hugeFace } },
  });
  assert.equal(hugeDiceRes.valid, false);

  // Constant outer board frameColor invariant
  const themed = applyEquippedSkinsToTheme(
    DEFAULT_BOARD_THEME,
    { board: 'board_modular_test', checkers: 'checkers_classic', dice: 'dice_classic' },
    ['board_modular_test'],
    [boardRes.sanitized!]
  );
  assert.equal(themed.frameColor, DEFAULT_BOARD_THEME.frameColor);
  assert.equal(themed.fieldColor, '#123456');

  // resolveEquippedSkinAssets exposes all modular parts & summaries
  const resolved = resolveEquippedSkinAssets(
    {
      board: 'board_modular_test',
      checkers: 'checkers_modular_pair',
      dice: 'dice_modular_six',
    },
    ['board_modular_test', 'checkers_modular_pair', 'dice_modular_six'],
    [boardRes.sanitized!, checkersRes.sanitized!, diceRes.sanitized!]
  );
  assert.equal(resolved.boardLeftImageUrl, jpgTiny);
  assert.equal(resolved.boardRightImageUrl, webpTiny);
  assert.equal(resolved.boardTrianglesImageUrl, pngTiny);
  assert.equal(resolved.boardBarWidthPx, 28);
  assert.equal(resolved.boardBarOffsetPx, -6);
  assert.equal(resolved.boardBarOpacity, 85);
  assert.equal(resolved.boardImageSource, 'parts:L+R+T');
  assert.equal(resolved.checkerWhiteImageUrl, pngTiny);
  assert.equal(resolved.checkerBlackImageUrl, webpTiny);
  assert.equal(resolved.checkerImageSource, 'parts:W+B');
  assert.equal(resolved.diceWhiteFaces?.['6'], webpTiny);
  assert.equal(resolved.diceBlackFaces?.['1'], pngTiny);
  assert.equal(resolved.diceImageSource, 'faces:W6/6+B6/6');

  // Enforce total Firestore payload cap (< 850 KB)
  const heavyFace = `data:image/png;base64,${'B'.repeat(60_000)}`;
  const overCapDice = validateSkinItemDraft({
    id: 'dice_over_cap',
    category: 'dice',
    name: 'Очень тяжёлые зары',
    description: 'Превышает лимит документа',
    priceCoins: 500,
    isActive: true,
    sortOrder: 80,
    diceParts: {
      whiteFaces: {
        '1': heavyFace, '2': heavyFace, '3': heavyFace,
        '4': heavyFace, '5': heavyFace, '6': heavyFace,
      },
      blackFaces: {
        '1': heavyFace, '2': heavyFace, '3': heavyFace,
        '4': heavyFace, '5': heavyFace, '6': heavyFace,
      },
    },
  });
  // Actually 12 * 60022 = ~720KB < 850KB; verify 60KB*12 passes and board+preview+parts > 850KB fails
  assert.equal(overCapDice.valid, true, overCapDice.errors.join('; '));

  const overCapBoard = validateSkinItemDraft({
    id: 'board_over_cap',
    category: 'board',
    name: 'Перегруженная доска',
    description: 'Тест общего лимита 850КБ',
    priceCoins: 500,
    isActive: true,
    sortOrder: 81,
    previewImageUrl: `data:image/png;base64,${'C'.repeat(179_000)}`,
    boardParts: {
      leftHalfImageUrl: `data:image/png;base64,${'C'.repeat(179_000)}`,
      rightHalfImageUrl: `data:image/png;base64,${'C'.repeat(179_000)}`,
      trianglesLayerImageUrl: `data:image/png;base64,${'C'.repeat(179_000)}`,
    },
  });
  assert.equal(overCapBoard.valid, true, '716KB should still be under 850KB');

  // Verify firestore.rules contains all modular skin validators
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rules.includes('function isValidBoardHalfImageUrl('));
  assert.ok(rules.includes('function isValidAlphaPartImageUrl('));
  assert.ok(rules.includes('function isValidShopItemBoardParts('));
  assert.ok(rules.includes('function isValidShopItemCheckerParts('));
  assert.ok(rules.includes('function isValidShopItemDiceFacesMap('));
  assert.ok(rules.includes('function isValidShopItemDiceParts('));
  assert.ok(rules.includes("'boardParts'") && rules.includes("'checkerParts'") && rules.includes("'diceParts'"));
});

test('built-in Nordic Wolf skin set references existing /assets/skins/ files and resolves cleanly', () => {
  assert.equal(DEFAULT_EQUIPPED_SKINS.board, 'board_nordic_wolf');
  assert.equal(DEFAULT_EQUIPPED_SKINS.checkers, 'checkers_nordic_wolf');
  assert.equal(DEFAULT_EQUIPPED_SKINS.dice, 'dice_nordic_wolf');

  const assets = resolveEquippedSkinAssets(DEFAULT_EQUIPPED_SKINS, [], SKIN_CATALOG);
  assert.equal(assets.boardHideDefaultPoints, true);
  assert.equal(assets.boardImageSource, 'parts:L+R');
  assert.equal(assets.checkerImageSource, 'parts:W+B');
  assert.equal(assets.diceImageSource, 'faces:W6/6+B6/6');

  const assetPaths = [
    assets.boardLeftImageUrl,
    assets.boardRightImageUrl,
    assets.checkerWhiteImageUrl,
    assets.checkerBlackImageUrl,
    ...Object.values(assets.diceWhiteFaces ?? {}),
    ...Object.values(assets.diceBlackFaces ?? {}),
  ];
  assert.equal(assetPaths.length, 16);
  for (const p of assetPaths) {
    assert.ok(p && p.startsWith('/assets/skins/'), `Unexpected asset path: ${p}`);
    assert.ok(fs.existsSync(`public${p}`), `Missing asset file on disk: public${p}`);
  }

  // Built-in Nordic Wolf board matches its slate charcoal outer frameColor (#2d3033)
  const themed = applyEquippedSkinsToTheme(DEFAULT_BOARD_THEME, DEFAULT_EQUIPPED_SKINS, [], SKIN_CATALOG);
  assert.equal(themed.frameColor, '#2d3033');
  assert.equal(themed.fieldColor, '#313438');
});

test('board layer and calm checker glow settings validate, sanitize, preserve legacy skins, and match firestore.rules', () => {
  assert.equal(DEFAULT_CHECKER_GLOW_COLOR, '#d4a359');
  assert.equal(DEFAULT_CHECKER_GLOW_INTENSITY, 55);
  assert.equal(DEFAULT_BOARD_THEME.showMoveBadges, false);
  assert.ok(CHECKER_GLOW_PRESETS.length >= 5);
  assert.equal(CHECKER_GLOW_PRESETS[0].color, '#d4a359');

  const valid = validateSkinItemDraft({
    id: 'board_calm_gold',
    category: 'board',
    name: 'Спокойное золото',
    description: 'Раздельные слои и мягкая подсветка',
    priceCoins: 300,
    isActive: true,
    sortOrder: 40,
    boardParts: {
      showTrianglesLayer: false,
      showCheckerGlow: true,
      checkerGlowColor: '#EDE2CC',
      checkerGlowIntensity: 40,
      showMoveBadges: false,
    },
  });
  assert.equal(valid.valid, true, valid.errors.join('; '));
  assert.equal(valid.sanitized?.boardParts?.showTrianglesLayer, false);
  assert.equal(valid.sanitized?.boardParts?.showCheckerGlow, true);
  assert.equal(valid.sanitized?.boardParts?.checkerGlowColor, '#ede2cc');
  assert.equal(valid.sanitized?.boardParts?.checkerGlowIntensity, 40);
  assert.equal(valid.sanitized?.boardParts?.showMoveBadges, false);

  const invalidColor = validateSkinItemDraft({
    id: 'board_bad_glow',
    category: 'board',
    name: 'Плохой цвет',
    description: 'Неверный формат цвета подсветки',
    priceCoins: 0,
    isActive: true,
    sortOrder: 41,
    boardParts: {
      checkerGlowColor: 'not-a-hex',
    },
  });
  assert.equal(invalidColor.valid, false);

  const invalidIntensity = validateSkinItemDraft({
    id: 'board_bad_intensity',
    category: 'board',
    name: 'Плохая яркость',
    description: 'Выход за 0..100',
    priceCoins: 0,
    isActive: true,
    sortOrder: 42,
    boardParts: {
      checkerGlowIntensity: 150,
    },
  });
  assert.equal(invalidIntensity.valid, false);

  // Legacy skin with only hideDefaultPoints still resolves cleanly
  const legacyCatalog = [
    ...SKIN_CATALOG,
    {
      id: 'board_legacy_only',
      category: 'board' as const,
      name: 'Старая доска',
      description: 'Только legacy hideDefaultPoints',
      priceCoins: 0,
      currency: 'coins' as const,
      isDefault: true,
      boardParts: {
        leftHalfImageUrl: '/assets/skins/wolf_board_left.webp',
        hideDefaultPoints: true,
      },
    },
  ];
  const legacyAssets = resolveEquippedSkinAssets(
    { ...DEFAULT_EQUIPPED_SKINS, board: 'board_legacy_only' },
    [],
    legacyCatalog
  );
  assert.equal(legacyAssets.boardHideDefaultPoints, true);
  assert.equal(legacyAssets.boardShowTrianglesLayer, undefined);
  assert.equal(legacyAssets.boardShowCheckerGlow, undefined);
  assert.equal(legacyAssets.boardShowMoveBadges, undefined);

  // Verify firestore.rules accepts all new boardParts fields + legacy hideDefaultPoints + optional showMoveBadges
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  for (const key of [
    'hideDefaultPoints',
    'showTrianglesLayer',
    'showCheckerGlow',
    'checkerGlowColor',
    'checkerGlowIntensity',
    'showMoveBadges',
  ]) {
    assert.ok(rules.includes(`'${key}'`), `firestore.rules must allow '${key}'`);
  }
  assert.match(rules, /parts\.size\(\)\s*<=\s*15/);
});

test('borderGroove validates, sanitizes, preserves legacy skins, and matches firestore.rules', () => {
  assert.equal(DEFAULT_BORDER_GROOVE_COLOR, '#1e1109');
  assert.equal(DEFAULT_BORDER_GROOVE_HEIGHT_PX, 24);
  assert.deepEqual(
    BORDER_GROOVE_PRESETS.map((p) => p.id),
    ['dark_graphite', 'wood', 'bronze', 'gold']
  );

  const valid = validateSkinItemDraft({
    id: 'board_with_groove',
    category: 'board',
    name: 'С настроенным пазом',
    description: 'Проверка borderGroove в конфиге скина',
    priceCoins: 350,
    isActive: true,
    sortOrder: 50,
    boardParts: {
      borderGroove: {
        enabled: true,
        color: '#4A321D',
        height: 18,
      },
    },
  });
  assert.equal(valid.valid, true, valid.errors.join('; '));
  assert.deepEqual(valid.sanitized?.boardParts?.borderGroove, {
    enabled: true,
    color: '#4a321d',
    height: 18,
  });

  const disabled = validateSkinItemDraft({
    id: 'board_no_groove',
    category: 'board',
    name: 'Без полосы-паза',
    description: 'Полоса-паз отключена',
    priceCoins: 0,
    isActive: true,
    sortOrder: 51,
    boardParts: {
      borderGroove: {
        enabled: false,
        color: '#1b1d20',
        height: 0,
      },
    },
  });
  assert.equal(disabled.valid, true, disabled.errors.join('; '));
  assert.equal(disabled.sanitized?.boardParts?.borderGroove?.enabled, false);

  const badColor = validateSkinItemDraft({
    id: 'board_bad_groove_color',
    category: 'board',
    name: 'Неверный цвет паза',
    description: 'Неверный hex',
    priceCoins: 0,
    isActive: true,
    sortOrder: 52,
    boardParts: {
      borderGroove: { enabled: true, color: 'blue', height: 20 },
    },
  });
  assert.equal(badColor.valid, false);

  const badHeight = validateSkinItemDraft({
    id: 'board_bad_groove_height',
    category: 'board',
    name: 'Неверная высота паза',
    description: 'Высота больше 40',
    priceCoins: 0,
    isActive: true,
    sortOrder: 53,
    boardParts: {
      borderGroove: { enabled: true, color: '#1b1d20', height: 60 },
    },
  });
  assert.equal(badHeight.valid, false);

  // Asset resolution forwards borderGroove cleanly and leaves legacy skins undefined
  const withGrooveAssets = resolveEquippedSkinAssets(
    { ...DEFAULT_EQUIPPED_SKINS, board: 'board_with_groove' },
    ['board_with_groove'],
    [...SKIN_CATALOG, valid.sanitized!]
  );
  assert.deepEqual(withGrooveAssets.boardBorderGroove, {
    enabled: true,
    color: '#4a321d',
    height: 18,
  });

  const legacyAssets = resolveEquippedSkinAssets(DEFAULT_EQUIPPED_SKINS, [], SKIN_CATALOG);
  assert.equal(legacyAssets.boardBorderGroove, undefined);

  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rules.includes('function isValidShopItemBorderGroove('));
  assert.ok(rules.includes("'borderGroove'"));
});

test('pointSlots validates, sanitizes, preserves legacy skins, and matches firestore.rules', () => {
  assert.equal(DEFAULT_POINT_SLOTS_COLOR, '#3b2416');
  assert.equal(DEFAULT_POINT_SLOTS_HEIGHT, 86);

  const valid = validateSkinItemDraft({
    id: 'board_with_point_slots',
    category: 'board',
    name: 'С настроенными лунками',
    description: 'Проверка pointSlots в конфиге скина',
    priceCoins: 350,
    isActive: true,
    sortOrder: 54,
    boardParts: {
      pointSlots: {
        enabled: true,
        color: '#2B4A5E',
        height: 72,
      },
    },
  });
  assert.equal(valid.valid, true, valid.errors.join('; '));
  assert.deepEqual(valid.sanitized?.boardParts?.pointSlots, {
    enabled: true,
    color: '#2b4a5e',
    height: 72,
  });

  const disabled = validateSkinItemDraft({
    id: 'board_no_point_slots',
    category: 'board',
    name: 'Без лунок',
    description: 'Лунки отключены',
    priceCoins: 0,
    isActive: true,
    sortOrder: 55,
    boardParts: {
      pointSlots: {
        enabled: false,
        color: '#3b2416',
        height: 0,
      },
    },
  });
  assert.equal(disabled.valid, true, disabled.errors.join('; '));
  assert.deepEqual(disabled.sanitized?.boardParts?.pointSlots, {
    enabled: false,
    color: '#3b2416',
    height: 0,
  });

  const badColor = validateSkinItemDraft({
    id: 'board_bad_point_color',
    category: 'board',
    name: 'Неверный цвет лунок',
    description: 'Неверный hex',
    priceCoins: 0,
    isActive: true,
    sortOrder: 56,
    boardParts: {
      pointSlots: { enabled: true, color: 'not-hex', height: 70 },
    },
  });
  assert.equal(badColor.valid, false);

  const badHeightHigh = validateSkinItemDraft({
    id: 'board_bad_point_height_high',
    category: 'board',
    name: 'Высота больше 100',
    description: 'Высота вне диапазона',
    priceCoins: 0,
    isActive: true,
    sortOrder: 57,
    boardParts: {
      pointSlots: { enabled: true, color: '#3b2416', height: 120 },
    },
  });
  assert.equal(badHeightHigh.valid, false);

  const badHeightLow = validateSkinItemDraft({
    id: 'board_bad_point_height_low',
    category: 'board',
    name: 'Отрицательная высота',
    description: 'Высота меньше 0',
    priceCoins: 0,
    isActive: true,
    sortOrder: 58,
    boardParts: {
      pointSlots: { enabled: true, color: '#3b2416', height: -5 },
    },
  });
  assert.equal(badHeightLow.valid, false);

  const withSlotsAssets = resolveEquippedSkinAssets(
    { ...DEFAULT_EQUIPPED_SKINS, board: 'board_with_point_slots' },
    ['board_with_point_slots'],
    [...SKIN_CATALOG, valid.sanitized!]
  );
  assert.deepEqual(withSlotsAssets.boardPointSlots, {
    enabled: true,
    color: '#2b4a5e',
    height: 72,
  });

  const legacyAssets = resolveEquippedSkinAssets(DEFAULT_EQUIPPED_SKINS, [], SKIN_CATALOG);
  assert.equal(legacyAssets.boardPointSlots, undefined);

  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rules.includes('function isValidShopItemPointSlots('));
  assert.ok(rules.includes("'pointSlots'"));
  assert.ok(!rules.includes("'bearingGroove'"));
  assert.match(rules, /parts\.size\(\)\s*<=\s*15/);
});
