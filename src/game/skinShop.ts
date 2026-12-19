import {
  BoardThemeConfig,
  CheckerStyle,
  DiceStyle,
  EquippedSkinsState,
  ShopCurrency,
  SkinCategory,
  WalletDoc,
} from './types';

export interface SkinCatalogItem {
  id: string;
  category: SkinCategory;
  name: string;
  description: string;
  priceCoins: number;
  currency: 'coins'; // Skins can ONLY be bought with yellow coins
  isDefault?: boolean;
  // Board theme overrides (for category === 'board')
  boardPatch?: Partial<
    Pick<
      BoardThemeConfig,
      | 'frameColor'
      | 'barColor'
      | 'grooveColor'
      | 'fieldColor'
      | 'evenPointColor'
      | 'oddPointColor'
      | 'pointBorderColor'
      | 'appBgColor'
      | 'panelBgColor'
      | 'accentColor'
    >
  >;
  // Checker overrides (for category === 'checkers')
  checkerStyle?: CheckerStyle;
  checkerColors?: Partial<
    Pick<
      BoardThemeConfig,
      | 'whiteCheckerColor'
      | 'whiteCheckerInnerColor'
      | 'blackCheckerColor'
      | 'blackCheckerInnerColor'
    >
  >;
  // Dice override (for category === 'dice')
  diceStyle?: DiceStyle;
  // Preview swatches
  previewSwatches?: readonly [string, string, string];
}

export const DEFAULT_EQUIPPED_SKINS: EquippedSkinsState = {
  board: 'board_default',
  checkers: 'checkers_classic',
  dice: 'dice_classic',
};

export const CREDIT_TO_COIN_EXCHANGE_RATE = 1; // 1 green credit -> 1 yellow coin
export const MIN_EXCHANGE_CREDITS = 10;
export const MAX_EXCHANGE_CREDITS = 100_000;
export const EXCHANGE_PRESETS = [100, 250, 500, 1000] as const;

export const SKIN_CATALOG: readonly SkinCatalogItem[] = [
  // Boards
  {
    id: 'board_default',
    category: 'board',
    name: 'Клубная классика',
    description: 'Текущая доска клуба по умолчанию',
    priceCoins: 0,
    currency: 'coins',
    isDefault: true,
    previewSwatches: ['#311c0f', '#d2b98e', '#804726'],
  },
  {
    id: 'board_dark_walnut',
    category: 'board',
    name: 'Тёмный орех',
    description: 'Дымчатый дуб и глубокий эспрессо',
    priceCoins: 250,
    currency: 'coins',
    boardPatch: {
      frameColor: '#1f130c',
      barColor: '#190f09',
      grooveColor: '#110a06',
      fieldColor: '#b99b72',
      evenPointColor: '#311d12',
      oddPointColor: '#7a3e1f',
      pointBorderColor: '#d8b37a',
      appBgColor: '#0e0a08',
      panelBgColor: '#17100c',
      accentColor: '#c99352',
    },
    previewSwatches: ['#1f130c', '#b99b72', '#7a3e1f'],
  },
  {
    id: 'board_royal_emerald',
    category: 'board',
    name: 'Королевский изумруд',
    description: 'Изумрудное сукно, золото и эбен',
    priceCoins: 450,
    currency: 'coins',
    boardPatch: {
      frameColor: '#24140d',
      barColor: '#1d100a',
      grooveColor: '#130a06',
      fieldColor: '#1b4a33',
      evenPointColor: '#102e20',
      oddPointColor: '#b5894b',
      pointBorderColor: '#e6c88a',
      appBgColor: '#091812',
      panelBgColor: '#0e2219',
      accentColor: '#d9b466',
    },
    previewSwatches: ['#1b4a33', '#b5894b', '#102e20'],
  },
  {
    id: 'board_crimson_mahogany',
    category: 'board',
    name: 'Красное дерево',
    description: 'Бордовый махагон, слоновая кость и латунь',
    priceCoins: 650,
    currency: 'coins',
    boardPatch: {
      frameColor: '#2c0f12',
      barColor: '#210b0d',
      grooveColor: '#160708',
      fieldColor: '#cbb092',
      evenPointColor: '#4c161b',
      oddPointColor: '#8d302b',
      pointBorderColor: '#e7c995',
      appBgColor: '#140809',
      panelBgColor: '#1f0d0f',
      accentColor: '#deb26a',
    },
    previewSwatches: ['#4c161b', '#cbb092', '#8d302b'],
  },

  // Checkers
  {
    id: 'checkers_classic',
    category: 'checkers',
    name: 'Классические шашки',
    description: 'Тёплый клён и тёмный эбен',
    priceCoins: 0,
    currency: 'coins',
    isDefault: true,
    checkerStyle: 'classic',
    checkerColors: {
      whiteCheckerColor: '#f1e4cb',
      whiteCheckerInnerColor: '#e7d4b1',
      blackCheckerColor: '#2b211e',
      blackCheckerInnerColor: '#1d1614',
    },
  },
  {
    id: 'checkers_smooth',
    category: 'checkers',
    name: 'Гладкий фарфор',
    description: 'Сатиновые фишки с мягким бликом',
    priceCoins: 180,
    currency: 'coins',
    checkerStyle: 'smooth',
    checkerColors: {
      whiteCheckerColor: '#f4efe6',
      whiteCheckerInnerColor: '#e4d8c5',
      blackCheckerColor: '#25262a',
      blackCheckerInnerColor: '#151618',
    },
  },
  {
    id: 'checkers_premium',
    category: 'checkers',
    name: 'Премиум-перламутр',
    description: 'Глубокий рельеф с золотистым акцентом',
    priceCoins: 350,
    currency: 'coins',
    checkerStyle: 'premium',
    checkerColors: {
      whiteCheckerColor: '#f7f1e3',
      whiteCheckerInnerColor: '#e7dcc2',
      blackCheckerColor: '#1f2224',
      blackCheckerInnerColor: '#111315',
    },
  },
  {
    id: 'checkers_amber_obsidian',
    category: 'checkers',
    name: 'Янтарь и обсидиан',
    description: 'Контрастные фишки с янтарным отливом',
    priceCoins: 500,
    currency: 'coins',
    checkerStyle: 'premium',
    checkerColors: {
      whiteCheckerColor: '#f3d08a',
      whiteCheckerInnerColor: '#d9a44b',
      blackCheckerColor: '#1c1d22',
      blackCheckerInnerColor: '#0e0f12',
    },
  },

  // Dice
  {
    id: 'dice_classic',
    category: 'dice',
    name: 'Классические зары',
    description: 'Традиционные светлые кубики',
    priceCoins: 0,
    currency: 'coins',
    isDefault: true,
    diceStyle: 'classic',
  },
  {
    id: 'dice_dark_gold',
    category: 'dice',
    name: 'Чёрное золото',
    description: 'Графитовые зары с золотыми точками',
    priceCoins: 200,
    currency: 'coins',
    diceStyle: 'dark_gold',
  },
  {
    id: 'dice_tactile_3d',
    category: 'dice',
    name: 'Объёмные 3D-зары',
    description: 'Скульптурные фаски и глубокие лунки',
    priceCoins: 320,
    currency: 'coins',
    diceStyle: 'tactile_3d',
  },
] as const;

export function getSkinCatalogItem(skinId: string): SkinCatalogItem | null {
  return SKIN_CATALOG.find((item) => item.id === skinId) ?? null;
}

export function getShopCoinsBalance(wallet: Pick<WalletDoc, 'shopCoinsBalance'> | null | undefined): number {
  const raw = wallet?.shopCoinsBalance;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

export function getRoomCreditsBalance(wallet: Pick<WalletDoc, 'balance'> | null | undefined): number {
  const raw = wallet?.balance;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

export function formatShopCoins(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  return `${safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} 🪙`;
}

export function formatCredits(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  return `${safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} 💵`;
}

export interface SkinPurchaseCheckResult {
  allowed: boolean;
  reasonCode:
    | 'ok'
    | 'not_found'
    | 'already_owned'
    | 'wrong_currency'
    | 'insufficient_coins';
  message: string | null;
  requiredCoins: number;
  currentCoins: number;
  currentCredits: number;
  missingCoins: number;
}

export const CREDITS_BLOCKED_IN_SHOP_MESSAGE =
  'Зелёные купюры (credits) предназначены только для ставок в комнатах. Скины покупаются только за жёлтые монеты (coins) — обменяйте купюры на монеты или пополните баланс.';

/**
 * Strictly validates a skin purchase request:
 * - Only yellow coins ('coins') are accepted.
 * - Green credits ('credits') are always blocked, even if credits >= price.
 * - Never falls back to room/table balance (`balance`).
 */
export function evaluateSkinPurchase(params: {
  skinId: string;
  selectedCurrency: ShopCurrency;
  shopCoinsBalance: number;
  roomCreditsBalance: number;
  ownedSkinIds: ReadonlySet<string> | readonly string[];
}): SkinPurchaseCheckResult {
  const item = getSkinCatalogItem(params.skinId);
  const currentCoins = Math.max(
    0,
    Math.floor(Number.isFinite(params.shopCoinsBalance) ? params.shopCoinsBalance : 0)
  );
  const currentCredits = Math.max(
    0,
    Math.floor(Number.isFinite(params.roomCreditsBalance) ? params.roomCreditsBalance : 0)
  );

  if (!item) {
    return {
      allowed: false,
      reasonCode: 'not_found',
      message: 'Товар не найден в каталоге магазина.',
      requiredCoins: 0,
      currentCoins,
      currentCredits,
      missingCoins: 0,
    };
  }

  const ownedSet =
    params.ownedSkinIds instanceof Set
      ? params.ownedSkinIds
      : new Set(params.ownedSkinIds);

  if (item.isDefault || item.priceCoins === 0 || ownedSet.has(item.id)) {
    return {
      allowed: false,
      reasonCode: 'already_owned',
      message: 'Этот скин уже доступен в вашем инвентаре.',
      requiredCoins: item.priceCoins,
      currentCoins,
      currentCredits,
      missingCoins: 0,
    };
  }

  if (params.selectedCurrency !== 'coins') {
    return {
      allowed: false,
      reasonCode: 'wrong_currency',
      message: CREDITS_BLOCKED_IN_SHOP_MESSAGE,
      requiredCoins: item.priceCoins,
      currentCoins,
      currentCredits,
      missingCoins: Math.max(0, item.priceCoins - currentCoins),
    };
  }

  if (currentCoins < item.priceCoins) {
    const missingCoins = item.priceCoins - currentCoins;
    return {
      allowed: false,
      reasonCode: 'insufficient_coins',
      message: `Недостаточно жёлтых монет (нужно ${formatShopCoins(item.priceCoins)}, доступно ${formatShopCoins(currentCoins)}). Баланс комнат (${formatCredits(currentCredits)}) на скины не списывается — обменяйте купюры на монеты.`,
      requiredCoins: item.priceCoins,
      currentCoins,
      currentCredits,
      missingCoins,
    };
  }

  return {
    allowed: true,
    reasonCode: 'ok',
    message: null,
    requiredCoins: item.priceCoins,
    currentCoins,
    currentCredits,
    missingCoins: 0,
  };
}

export interface ExchangePlan {
  valid: boolean;
  creditsToSpend: number;
  coinsToReceive: number;
  nextRoomCredits: number;
  nextShopCoins: number;
  error: string | null;
}

export function planCreditsToCoinsExchange(params: {
  rawAmount: number;
  currentRoomCredits: number;
  currentShopCoins: number;
}): ExchangePlan {
  const currentRoomCredits = Math.max(
    0,
    Math.floor(Number.isFinite(params.currentRoomCredits) ? params.currentRoomCredits : 0)
  );
  const currentShopCoins = Math.max(
    0,
    Math.floor(Number.isFinite(params.currentShopCoins) ? params.currentShopCoins : 0)
  );
  const creditsToSpend = Number.isFinite(params.rawAmount)
    ? Math.floor(params.rawAmount)
    : 0;

  if (creditsToSpend < MIN_EXCHANGE_CREDITS) {
    return {
      valid: false,
      creditsToSpend,
      coinsToReceive: 0,
      nextRoomCredits: currentRoomCredits,
      nextShopCoins: currentShopCoins,
      error: `Минимальная сумма обмена — ${formatCredits(MIN_EXCHANGE_CREDITS)}.`,
    };
  }
  if (creditsToSpend > MAX_EXCHANGE_CREDITS) {
    return {
      valid: false,
      creditsToSpend,
      coinsToReceive: 0,
      nextRoomCredits: currentRoomCredits,
      nextShopCoins: currentShopCoins,
      error: `Максимальная сумма одного обмена — ${formatCredits(MAX_EXCHANGE_CREDITS)}.`,
    };
  }
  if (creditsToSpend > currentRoomCredits) {
    return {
      valid: false,
      creditsToSpend,
      coinsToReceive: 0,
      nextRoomCredits: currentRoomCredits,
      nextShopCoins: currentShopCoins,
      error: `Недостаточно зелёных купюр для обмена (доступно ${formatCredits(currentRoomCredits)}).`,
    };
  }

  const coinsToReceive = creditsToSpend * CREDIT_TO_COIN_EXCHANGE_RATE;
  return {
    valid: true,
    creditsToSpend,
    coinsToReceive,
    nextRoomCredits: currentRoomCredits - creditsToSpend,
    nextShopCoins: currentShopCoins + coinsToReceive,
    error: null,
  };
}

export function applyEquippedSkinsToTheme(
  baseTheme: BoardThemeConfig,
  equipped: EquippedSkinsState,
  ownedSkinIds: ReadonlySet<string> | readonly string[]
): BoardThemeConfig {
  const ownedSet =
    ownedSkinIds instanceof Set ? ownedSkinIds : new Set(ownedSkinIds);
  let next: BoardThemeConfig = { ...baseTheme };

  const boardSkin = getSkinCatalogItem(equipped.board);
  if (
    boardSkin &&
    boardSkin.category === 'board' &&
    boardSkin.boardPatch &&
    (boardSkin.isDefault || ownedSet.has(boardSkin.id))
  ) {
    next = { ...next, ...boardSkin.boardPatch };
  }

  const checkerSkin = getSkinCatalogItem(equipped.checkers);
  if (
    checkerSkin &&
    checkerSkin.category === 'checkers' &&
    (checkerSkin.isDefault || ownedSet.has(checkerSkin.id))
  ) {
    if (checkerSkin.checkerStyle) {
      next = { ...next, checkerStyle: checkerSkin.checkerStyle };
    }
    if (checkerSkin.checkerColors) {
      next = { ...next, ...checkerSkin.checkerColors };
    }
  }

  const diceSkin = getSkinCatalogItem(equipped.dice);
  if (
    diceSkin &&
    diceSkin.category === 'dice' &&
    diceSkin.diceStyle &&
    (diceSkin.isDefault || ownedSet.has(diceSkin.id))
  ) {
    next = { ...next, diceStyle: diceSkin.diceStyle };
  }

  return next;
}
