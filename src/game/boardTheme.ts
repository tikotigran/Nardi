import {
  BoardThemeConfig,
  BoardThemeDevice,
  BoardThemeProfiles,
  CheckerStyle,
  DiceAnimationType,
  DiceStyle,
  GameState,
  PointData,
} from './types';

export type BoardThemePresetId = 'classic_wood' | 'dark_walnut' | 'royal_emerald';

export interface BoardThemePreset {
  id: BoardThemePresetId;
  label: string;
  subtitle: string;
  theme: BoardThemeConfig;
}

export const CHECKER_STYLE_IDS: readonly CheckerStyle[] = ['classic', 'smooth', 'premium'];
export const DICE_STYLE_IDS: readonly DiceStyle[] = ['classic', 'dark_gold', 'tactile_3d'];
export const DICE_ANIMATION_TYPE_IDS: readonly DiceAnimationType[] = ['spin', 'bounce', 'shake'];

export const BOARD_THEME_BOUNDS = {
  checkerStepPercent: { min: 30, max: 95, defaultVal: 60 },
  maxStackHeightPercent: { min: 60, max: 95, defaultVal: 88 },
  checkerSizePercent: { min: 70, max: 105, defaultVal: 82 },
  firstCheckerOffsetPx: { min: 0, max: 15, defaultVal: 2 },
  checkerReliefDepth: { min: 0, max: 100, defaultVal: 65 },
  triangleHeightPercent: { min: 65, max: 90, defaultVal: 86 },
  triangleCornerRadiusPx: { min: 0, max: 30, defaultVal: 24 },
  railGrooveHeightPx: { min: 0, max: 40, defaultVal: 24 },
  frameWidthPx: { min: 4, max: 24, defaultVal: 10 },
  barWidthPx: { min: 5, max: 64, defaultVal: 40 },
  boardBorderRadiusPx: { min: 0, max: 28, defaultVal: 16 },
  boardMaxHeightPercent: { min: 35, max: 100, defaultVal: 55 },
  borneOffTrayHeight: { min: 24, max: 72, defaultVal: 40 },
  desktopAvatarSizePx: { min: 40, max: 100, defaultVal: 48 },
  mobileAvatarSizePx: { min: 32, max: 72, defaultVal: 60 },
  diceSizePercent: { min: 60, max: 160, defaultVal: 100 },
  checkerAnimationDurationMs: { min: 100, max: 1000, defaultVal: 280 },
  diceAnimationDurationMs: { min: 400, max: 2500, defaultVal: 750 },
} as const;

export const MAX_DICE_SOUND_FILE_BYTES = 450 * 1024; // 450 KB raw audio (~600 KB base64)
export const MAX_DICE_SOUND_URL_LENGTH = 650_000;
export const MAX_DICE_SOUND_HTTP_URL_LENGTH = 2048;

export const MAX_CHECKER_SOUND_FILE_BYTES = 200 * 1024; // 200 KB raw audio (~275 KB base64)
export const MAX_CHECKER_SOUND_URL_LENGTH = 290_000;

export const DEFAULT_BOARD_THEME: BoardThemeConfig = {
  checkerStepPercent: 60,
  maxStackHeightPercent: 88,
  checkerSizePercent: 82,
  firstCheckerOffsetPx: 2,
  checkerReliefDepth: 65,
  triangleHeightPercent: 86,
  triangleCornerRadiusPx: 24,
  showRailGroove: true,
  railGrooveHeightPx: 24,
  frameWidthPx: 10,
  barWidthPx: 40,
  boardBorderRadiusPx: 16,
  boardMaxHeightPercent: 55,
  borneOffTrayHeight: 40,
  desktopAvatarSizePx: 48,
  mobileAvatarSizePx: 60,
  showPointNumbers: false,
  showMoveBadges: false,
  frameColor: '#311c0f',
  barColor: '#2b180d',
  grooveColor: '#1e1109',
  fieldColor: '#d2b98e',
  evenPointColor: '#462917',
  oddPointColor: '#804726',
  pointBorderColor: '#ebd0a6',
  whiteCheckerColor: '#f1e4cb',
  whiteCheckerInnerColor: '#e7d4b1',
  blackCheckerColor: '#2b211e',
  blackCheckerInnerColor: '#1d1614',
  appBgColor: '#07130f',
  panelBgColor: '#0b1d17',
  accentColor: '#d8b25e',
  checkerStyle: 'classic',
  diceStyle: 'classic',
  diceSizePercent: 100,
  checkerAnimationDurationMs: 280,
  diceAnimationType: 'bounce',
  diceAnimationDurationMs: 750,
  diceSoundUrl: '',
  checkerSoundUrl: '',
};

/**
 * Mobile / Telegram Mini App defaults (slightly trimmer bar & frame for narrow screens).
 * Existing legacy Firestore documents without a `mobile` field still inherit the saved
 * top-level layout until the admin explicitly customizes/resets the Mobile profile.
 */
export const DEFAULT_MOBILE_BOARD_THEME: BoardThemeConfig = {
  ...DEFAULT_BOARD_THEME,
  barWidthPx: 22,
  frameWidthPx: 8,
};

export function getDefaultBoardThemeForDevice(
  device: BoardThemeDevice
): BoardThemeConfig {
  return device === 'mobile' ? DEFAULT_MOBILE_BOARD_THEME : DEFAULT_BOARD_THEME;
}

export const BOARD_THEME_PRESETS: BoardThemePreset[] = [
  {
    id: 'classic_wood',
    label: 'Классическое дерево',
    subtitle: 'Тёплый клён, каштан и орех',
    theme: DEFAULT_BOARD_THEME,
  },
  {
    id: 'dark_walnut',
    label: 'Тёмный орех',
    subtitle: 'Дымчатый дуб и глубокий эспрессо',
    theme: {
      ...DEFAULT_BOARD_THEME,
      frameColor: '#1f130c',
      barColor: '#190f09',
      grooveColor: '#110a06',
      fieldColor: '#b99b72',
      evenPointColor: '#311d12',
      oddPointColor: '#7a3e1f',
      pointBorderColor: '#d8b37a',
      whiteCheckerColor: '#efe2c8',
      whiteCheckerInnerColor: '#dfd0ae',
      blackCheckerColor: '#201917',
      blackCheckerInnerColor: '#120e0d',
      appBgColor: '#0e0a08',
      panelBgColor: '#17100c',
      accentColor: '#c99352',
    },
  },
  {
    id: 'royal_emerald',
    label: 'Королевский изумруд',
    subtitle: 'Изумрудное сукно, золото и эбен',
    theme: {
      ...DEFAULT_BOARD_THEME,
      frameColor: '#24140d',
      barColor: '#1d100a',
      grooveColor: '#130a06',
      fieldColor: '#1b4a33',
      evenPointColor: '#102e20',
      oddPointColor: '#b5894b',
      pointBorderColor: '#e6c88a',
      whiteCheckerColor: '#f7f1e3',
      whiteCheckerInnerColor: '#e7dcc2',
      blackCheckerColor: '#1f2224',
      blackCheckerInnerColor: '#111315',
      appBgColor: '#091812',
      panelBgColor: '#0e2219',
      accentColor: '#d9b466',
      checkerStyle: 'premium',
      diceStyle: 'dark_gold',
    },
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === 'string' && HEX_COLOR_RE.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

export function sanitizeCheckerStyle(
  value: unknown,
  fallback: CheckerStyle = DEFAULT_BOARD_THEME.checkerStyle
): CheckerStyle {
  if (value === 'classic' || value === 'smooth' || value === 'premium') {
    return value;
  }
  return fallback;
}

export function sanitizeDiceStyle(
  value: unknown,
  fallback: DiceStyle = DEFAULT_BOARD_THEME.diceStyle
): DiceStyle {
  if (value === 'classic' || value === 'dark_gold' || value === 'tactile_3d') {
    return value;
  }
  return fallback;
}

export function sanitizeDiceAnimationType(
  value: unknown,
  fallback: DiceAnimationType = DEFAULT_BOARD_THEME.diceAnimationType
): DiceAnimationType {
  if (value === 'spin' || value === 'bounce' || value === 'shake') {
    return value;
  }
  return fallback;
}

const HTTPS_SOUND_URL_RE = /^https:\/\/[^\s<>"]+$/i;
const DATA_AUDIO_URL_RE =
  /^data:audio\/(mpeg|mp3|wav|x-wav|wave|ogg|webm|mp4|aac|flac)(?:;[a-zA-Z0-9=+._-]+){0,3};base64,[A-Za-z0-9+/=]+$/i;

export function isValidDiceSoundUrl(value: string): boolean {
  if (value === '') return true;
  if (value.startsWith('https://') || value.startsWith('HTTPS://')) {
    return (
      value.length <= MAX_DICE_SOUND_HTTP_URL_LENGTH &&
      HTTPS_SOUND_URL_RE.test(value)
    );
  }
  if (value.toLowerCase().startsWith('data:audio/')) {
    return (
      value.length <= MAX_DICE_SOUND_URL_LENGTH &&
      DATA_AUDIO_URL_RE.test(value)
    );
  }
  return false;
}

export function sanitizeDiceSoundUrl(
  value: unknown,
  fallback: string = DEFAULT_BOARD_THEME.diceSoundUrl
): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (trimmed === '') return '';
  return isValidDiceSoundUrl(trimmed) ? trimmed : fallback;
}

export function isValidCheckerSoundUrl(value: string): boolean {
  if (value === '') return true;
  if (value.startsWith('https://') || value.startsWith('HTTPS://')) {
    return (
      value.length <= MAX_DICE_SOUND_HTTP_URL_LENGTH &&
      HTTPS_SOUND_URL_RE.test(value)
    );
  }
  if (value.toLowerCase().startsWith('data:audio/')) {
    return (
      value.length <= MAX_CHECKER_SOUND_URL_LENGTH &&
      DATA_AUDIO_URL_RE.test(value)
    );
  }
  return false;
}

export function sanitizeCheckerSoundUrl(
  value: unknown,
  fallback: string = DEFAULT_BOARD_THEME.checkerSoundUrl
): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (trimmed === '') return '';
  return isValidCheckerSoundUrl(trimmed) ? trimmed : fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function sanitizeBoardThemeConfig(
  raw?: Partial<BoardThemeConfig> | null
): BoardThemeConfig {
  const src = raw ?? {};
  const b = BOARD_THEME_BOUNDS;
  return {
    checkerStepPercent: clampInt(
      src.checkerStepPercent,
      b.checkerStepPercent.min,
      b.checkerStepPercent.max,
      DEFAULT_BOARD_THEME.checkerStepPercent
    ),
    maxStackHeightPercent: clampInt(
      src.maxStackHeightPercent,
      b.maxStackHeightPercent.min,
      b.maxStackHeightPercent.max,
      DEFAULT_BOARD_THEME.maxStackHeightPercent
    ),
    checkerSizePercent: clampInt(
      src.checkerSizePercent,
      b.checkerSizePercent.min,
      b.checkerSizePercent.max,
      DEFAULT_BOARD_THEME.checkerSizePercent
    ),
    firstCheckerOffsetPx: clampInt(
      src.firstCheckerOffsetPx,
      b.firstCheckerOffsetPx.min,
      b.firstCheckerOffsetPx.max,
      DEFAULT_BOARD_THEME.firstCheckerOffsetPx
    ),
    checkerReliefDepth: clampInt(
      src.checkerReliefDepth,
      b.checkerReliefDepth.min,
      b.checkerReliefDepth.max,
      DEFAULT_BOARD_THEME.checkerReliefDepth
    ),
    triangleHeightPercent: clampInt(
      src.triangleHeightPercent,
      b.triangleHeightPercent.min,
      b.triangleHeightPercent.max,
      DEFAULT_BOARD_THEME.triangleHeightPercent
    ),
    triangleCornerRadiusPx: clampInt(
      src.triangleCornerRadiusPx,
      b.triangleCornerRadiusPx.min,
      b.triangleCornerRadiusPx.max,
      DEFAULT_BOARD_THEME.triangleCornerRadiusPx
    ),
    showRailGroove:
      typeof src.showRailGroove === 'boolean'
        ? src.showRailGroove
        : DEFAULT_BOARD_THEME.showRailGroove,
    railGrooveHeightPx: clampInt(
      src.railGrooveHeightPx,
      b.railGrooveHeightPx.min,
      b.railGrooveHeightPx.max,
      DEFAULT_BOARD_THEME.railGrooveHeightPx
    ),
    frameWidthPx: clampInt(
      src.frameWidthPx,
      b.frameWidthPx.min,
      b.frameWidthPx.max,
      DEFAULT_BOARD_THEME.frameWidthPx
    ),
    barWidthPx: clampInt(
      src.barWidthPx,
      b.barWidthPx.min,
      b.barWidthPx.max,
      DEFAULT_BOARD_THEME.barWidthPx
    ),
    boardBorderRadiusPx: clampInt(
      src.boardBorderRadiusPx,
      b.boardBorderRadiusPx.min,
      b.boardBorderRadiusPx.max,
      DEFAULT_BOARD_THEME.boardBorderRadiusPx
    ),
    boardMaxHeightPercent: clampInt(
      src.boardMaxHeightPercent,
      b.boardMaxHeightPercent.min,
      b.boardMaxHeightPercent.max,
      DEFAULT_BOARD_THEME.boardMaxHeightPercent
    ),
    borneOffTrayHeight: clampInt(
      src.borneOffTrayHeight,
      b.borneOffTrayHeight.min,
      b.borneOffTrayHeight.max,
      b.borneOffTrayHeight.defaultVal
    ),
    desktopAvatarSizePx: clampInt(
      src.desktopAvatarSizePx,
      b.desktopAvatarSizePx.min,
      b.desktopAvatarSizePx.max,
      b.desktopAvatarSizePx.defaultVal
    ),
    mobileAvatarSizePx: clampInt(
      src.mobileAvatarSizePx,
      b.mobileAvatarSizePx.min,
      b.mobileAvatarSizePx.max,
      b.mobileAvatarSizePx.defaultVal
    ),
    showPointNumbers:
      typeof src.showPointNumbers === 'boolean'
        ? src.showPointNumbers
        : DEFAULT_BOARD_THEME.showPointNumbers,
    showMoveBadges:
      typeof src.showMoveBadges === 'boolean'
        ? src.showMoveBadges
        : DEFAULT_BOARD_THEME.showMoveBadges,
    frameColor: sanitizeHexColor(src.frameColor, DEFAULT_BOARD_THEME.frameColor),
    barColor: sanitizeHexColor(src.barColor, DEFAULT_BOARD_THEME.barColor),
    grooveColor: sanitizeHexColor(src.grooveColor, DEFAULT_BOARD_THEME.grooveColor),
    fieldColor: sanitizeHexColor(src.fieldColor, DEFAULT_BOARD_THEME.fieldColor),
    evenPointColor: sanitizeHexColor(
      src.evenPointColor,
      DEFAULT_BOARD_THEME.evenPointColor
    ),
    oddPointColor: sanitizeHexColor(
      src.oddPointColor,
      DEFAULT_BOARD_THEME.oddPointColor
    ),
    pointBorderColor: sanitizeHexColor(
      src.pointBorderColor,
      DEFAULT_BOARD_THEME.pointBorderColor
    ),
    whiteCheckerColor: sanitizeHexColor(
      src.whiteCheckerColor,
      DEFAULT_BOARD_THEME.whiteCheckerColor
    ),
    whiteCheckerInnerColor: sanitizeHexColor(
      src.whiteCheckerInnerColor,
      DEFAULT_BOARD_THEME.whiteCheckerInnerColor
    ),
    blackCheckerColor: sanitizeHexColor(
      src.blackCheckerColor,
      DEFAULT_BOARD_THEME.blackCheckerColor
    ),
    blackCheckerInnerColor: sanitizeHexColor(
      src.blackCheckerInnerColor,
      DEFAULT_BOARD_THEME.blackCheckerInnerColor
    ),
    appBgColor: sanitizeHexColor(src.appBgColor, DEFAULT_BOARD_THEME.appBgColor),
    panelBgColor: sanitizeHexColor(
      src.panelBgColor,
      DEFAULT_BOARD_THEME.panelBgColor
    ),
    accentColor: sanitizeHexColor(src.accentColor, DEFAULT_BOARD_THEME.accentColor),
    checkerStyle: sanitizeCheckerStyle(
      src.checkerStyle,
      DEFAULT_BOARD_THEME.checkerStyle
    ),
    diceStyle: sanitizeDiceStyle(src.diceStyle, DEFAULT_BOARD_THEME.diceStyle),
    diceSizePercent: clampInt(
      src.diceSizePercent,
      b.diceSizePercent.min,
      b.diceSizePercent.max,
      DEFAULT_BOARD_THEME.diceSizePercent
    ),
    checkerAnimationDurationMs: clampInt(
      src.checkerAnimationDurationMs,
      b.checkerAnimationDurationMs.min,
      b.checkerAnimationDurationMs.max,
      DEFAULT_BOARD_THEME.checkerAnimationDurationMs
    ),
    diceAnimationType: sanitizeDiceAnimationType(
      src.diceAnimationType,
      DEFAULT_BOARD_THEME.diceAnimationType
    ),
    diceAnimationDurationMs: clampInt(
      src.diceAnimationDurationMs,
      b.diceAnimationDurationMs.min,
      b.diceAnimationDurationMs.max,
      DEFAULT_BOARD_THEME.diceAnimationDurationMs
    ),
    diceSoundUrl: sanitizeDiceSoundUrl(
      src.diceSoundUrl,
      DEFAULT_BOARD_THEME.diceSoundUrl
    ),
    checkerSoundUrl: sanitizeCheckerSoundUrl(
      src.checkerSoundUrl,
      DEFAULT_BOARD_THEME.checkerSoundUrl
    ),
    ...(typeof src.updatedBy === 'string'
      ? { updatedBy: src.updatedBy }
      : {}),
    ...(typeof src.updatedByUid === 'string'
      ? { updatedByUid: src.updatedByUid }
      : {}),
    ...(() => {
      if (typeof src.updatedAtMs === 'number' && Number.isFinite(src.updatedAtMs)) {
        return { updatedAtMs: src.updatedAtMs };
      }
      if (
        src.updatedAt &&
        typeof src.updatedAt === 'object' &&
        'toMillis' in src.updatedAt &&
        typeof (src.updatedAt as { toMillis?: unknown }).toMillis === 'function'
      ) {
        const ms = (src.updatedAt as { toMillis: () => number }).toMillis();
        if (Number.isFinite(ms)) return { updatedAtMs: ms };
      }
      return {};
    })(),
  };
}

export function areBoardThemesEqual(
  a: BoardThemeConfig,
  b: BoardThemeConfig
): boolean {
  return (
    a.checkerStepPercent === b.checkerStepPercent &&
    a.maxStackHeightPercent === b.maxStackHeightPercent &&
    a.checkerSizePercent === b.checkerSizePercent &&
    a.firstCheckerOffsetPx === b.firstCheckerOffsetPx &&
    a.checkerReliefDepth === b.checkerReliefDepth &&
    a.triangleHeightPercent === b.triangleHeightPercent &&
    a.triangleCornerRadiusPx === b.triangleCornerRadiusPx &&
    a.showRailGroove === b.showRailGroove &&
    a.railGrooveHeightPx === b.railGrooveHeightPx &&
    a.frameWidthPx === b.frameWidthPx &&
    a.barWidthPx === b.barWidthPx &&
    a.boardBorderRadiusPx === b.boardBorderRadiusPx &&
    a.boardMaxHeightPercent === b.boardMaxHeightPercent &&
    (a.borneOffTrayHeight ?? BOARD_THEME_BOUNDS.borneOffTrayHeight.defaultVal) ===
      (b.borneOffTrayHeight ?? BOARD_THEME_BOUNDS.borneOffTrayHeight.defaultVal) &&
    (a.desktopAvatarSizePx ?? BOARD_THEME_BOUNDS.desktopAvatarSizePx.defaultVal) ===
      (b.desktopAvatarSizePx ?? BOARD_THEME_BOUNDS.desktopAvatarSizePx.defaultVal) &&
    (a.mobileAvatarSizePx ?? BOARD_THEME_BOUNDS.mobileAvatarSizePx.defaultVal) ===
      (b.mobileAvatarSizePx ?? BOARD_THEME_BOUNDS.mobileAvatarSizePx.defaultVal) &&
    a.showPointNumbers === b.showPointNumbers &&
    Boolean(a.showMoveBadges) === Boolean(b.showMoveBadges) &&
    a.frameColor === b.frameColor &&
    a.barColor === b.barColor &&
    a.grooveColor === b.grooveColor &&
    a.fieldColor === b.fieldColor &&
    a.evenPointColor === b.evenPointColor &&
    a.oddPointColor === b.oddPointColor &&
    a.pointBorderColor === b.pointBorderColor &&
    a.whiteCheckerColor === b.whiteCheckerColor &&
    a.whiteCheckerInnerColor === b.whiteCheckerInnerColor &&
    a.blackCheckerColor === b.blackCheckerColor &&
    a.blackCheckerInnerColor === b.blackCheckerInnerColor &&
    a.appBgColor === b.appBgColor &&
    a.panelBgColor === b.panelBgColor &&
    a.accentColor === b.accentColor &&
    a.checkerStyle === b.checkerStyle &&
    a.diceStyle === b.diceStyle &&
    a.diceSizePercent === b.diceSizePercent &&
    a.checkerAnimationDurationMs === b.checkerAnimationDurationMs &&
    a.diceAnimationType === b.diceAnimationType &&
    a.diceAnimationDurationMs === b.diceAnimationDurationMs &&
    a.diceSoundUrl === b.diceSoundUrl &&
    a.checkerSoundUrl === b.checkerSoundUrl
  );
}

export function serializeBoardThemeForFirestore(
  theme: Partial<BoardThemeConfig>,
  adminUid: string
): Omit<BoardThemeConfig, 'updatedAt' | 'updatedAtMs'> & {
  updatedBy: string;
  updatedByUid: string;
} {
  const s = sanitizeBoardThemeConfig(theme);
  return {
    checkerStepPercent: s.checkerStepPercent,
    maxStackHeightPercent: s.maxStackHeightPercent,
    checkerSizePercent: s.checkerSizePercent,
    firstCheckerOffsetPx: s.firstCheckerOffsetPx,
    checkerReliefDepth: s.checkerReliefDepth,
    triangleHeightPercent: s.triangleHeightPercent,
    triangleCornerRadiusPx: s.triangleCornerRadiusPx,
    showRailGroove: s.showRailGroove,
    railGrooveHeightPx: s.railGrooveHeightPx,
    frameWidthPx: s.frameWidthPx,
    barWidthPx: s.barWidthPx,
    boardBorderRadiusPx: s.boardBorderRadiusPx,
    boardMaxHeightPercent: s.boardMaxHeightPercent,
    borneOffTrayHeight:
      s.borneOffTrayHeight ?? BOARD_THEME_BOUNDS.borneOffTrayHeight.defaultVal,
    desktopAvatarSizePx:
      s.desktopAvatarSizePx ?? BOARD_THEME_BOUNDS.desktopAvatarSizePx.defaultVal,
    mobileAvatarSizePx:
      s.mobileAvatarSizePx ?? BOARD_THEME_BOUNDS.mobileAvatarSizePx.defaultVal,
    showPointNumbers: s.showPointNumbers,
    showMoveBadges: Boolean(s.showMoveBadges),
    frameColor: s.frameColor,
    barColor: s.barColor,
    grooveColor: s.grooveColor,
    fieldColor: s.fieldColor,
    evenPointColor: s.evenPointColor,
    oddPointColor: s.oddPointColor,
    pointBorderColor: s.pointBorderColor,
    whiteCheckerColor: s.whiteCheckerColor,
    whiteCheckerInnerColor: s.whiteCheckerInnerColor,
    blackCheckerColor: s.blackCheckerColor,
    blackCheckerInnerColor: s.blackCheckerInnerColor,
    appBgColor: s.appBgColor,
    panelBgColor: s.panelBgColor,
    accentColor: s.accentColor,
    checkerStyle: s.checkerStyle,
    diceStyle: s.diceStyle,
    diceSizePercent: s.diceSizePercent,
    checkerAnimationDurationMs: s.checkerAnimationDurationMs,
    diceAnimationType: s.diceAnimationType,
    diceAnimationDurationMs: s.diceAnimationDurationMs,
    diceSoundUrl: s.diceSoundUrl,
    checkerSoundUrl: s.checkerSoundUrl,
    updatedBy: adminUid,
    updatedByUid: adminUid,
  };
}

export type SerializedBoardThemeProfilePatch = Omit<
  BoardThemeConfig,
  'diceSoundUrl' | 'checkerSoundUrl' | 'updatedAt' | 'updatedAtMs' | 'updatedBy' | 'updatedByUid'
>;

export function serializeBoardThemeProfilePatchForFirestore(
  theme: Partial<BoardThemeConfig>
): SerializedBoardThemeProfilePatch {
  const s = sanitizeBoardThemeConfig(theme);
  return {
    checkerStepPercent: s.checkerStepPercent,
    maxStackHeightPercent: s.maxStackHeightPercent,
    checkerSizePercent: s.checkerSizePercent,
    firstCheckerOffsetPx: s.firstCheckerOffsetPx,
    checkerReliefDepth: s.checkerReliefDepth,
    triangleHeightPercent: s.triangleHeightPercent,
    triangleCornerRadiusPx: s.triangleCornerRadiusPx,
    showRailGroove: s.showRailGroove,
    railGrooveHeightPx: s.railGrooveHeightPx,
    frameWidthPx: s.frameWidthPx,
    barWidthPx: s.barWidthPx,
    boardBorderRadiusPx: s.boardBorderRadiusPx,
    boardMaxHeightPercent: s.boardMaxHeightPercent,
    borneOffTrayHeight:
      s.borneOffTrayHeight ?? BOARD_THEME_BOUNDS.borneOffTrayHeight.defaultVal,
    desktopAvatarSizePx:
      s.desktopAvatarSizePx ?? BOARD_THEME_BOUNDS.desktopAvatarSizePx.defaultVal,
    mobileAvatarSizePx:
      s.mobileAvatarSizePx ?? BOARD_THEME_BOUNDS.mobileAvatarSizePx.defaultVal,
    showPointNumbers: s.showPointNumbers,
    showMoveBadges: Boolean(s.showMoveBadges),
    frameColor: s.frameColor,
    barColor: s.barColor,
    grooveColor: s.grooveColor,
    fieldColor: s.fieldColor,
    evenPointColor: s.evenPointColor,
    oddPointColor: s.oddPointColor,
    pointBorderColor: s.pointBorderColor,
    whiteCheckerColor: s.whiteCheckerColor,
    whiteCheckerInnerColor: s.whiteCheckerInnerColor,
    blackCheckerColor: s.blackCheckerColor,
    blackCheckerInnerColor: s.blackCheckerInnerColor,
    appBgColor: s.appBgColor,
    panelBgColor: s.panelBgColor,
    accentColor: s.accentColor,
    checkerStyle: s.checkerStyle,
    diceStyle: s.diceStyle,
    diceSizePercent: s.diceSizePercent,
    checkerAnimationDurationMs: s.checkerAnimationDurationMs,
    diceAnimationType: s.diceAnimationType,
    diceAnimationDurationMs: s.diceAnimationDurationMs,
  };
}

export function extractBoardThemeProfiles(
  raw?: (Partial<BoardThemeConfig> & {
    desktop?: Partial<BoardThemeConfig> | null;
    mobile?: Partial<BoardThemeConfig> | null;
  }) | null
): BoardThemeProfiles {
  const base = sanitizeBoardThemeConfig(raw ?? null);
  const rawDesktop =
    raw && typeof raw.desktop === 'object' && raw.desktop !== null
      ? raw.desktop
      : null;
  const rawMobile =
    raw && typeof raw.mobile === 'object' && raw.mobile !== null
      ? raw.mobile
      : null;

  const desktop = rawDesktop
    ? sanitizeBoardThemeConfig({
        ...base,
        ...rawDesktop,
        diceSoundUrl:
          typeof rawDesktop.diceSoundUrl === 'string'
            ? rawDesktop.diceSoundUrl
            : base.diceSoundUrl,
        checkerSoundUrl:
          typeof rawDesktop.checkerSoundUrl === 'string'
            ? rawDesktop.checkerSoundUrl
            : base.checkerSoundUrl,
        updatedAt: base.updatedAt,
        updatedAtMs: base.updatedAtMs,
        updatedBy: base.updatedBy,
        updatedByUid: base.updatedByUid,
      })
    : base;

  const mobile = rawMobile
    ? sanitizeBoardThemeConfig({
        ...base,
        ...rawMobile,
        diceSoundUrl:
          typeof rawMobile.diceSoundUrl === 'string'
            ? rawMobile.diceSoundUrl
            : base.diceSoundUrl,
        checkerSoundUrl:
          typeof rawMobile.checkerSoundUrl === 'string'
            ? rawMobile.checkerSoundUrl
            : base.checkerSoundUrl,
        updatedAt: base.updatedAt,
        updatedAtMs: base.updatedAtMs,
        updatedBy: base.updatedBy,
        updatedByUid: base.updatedByUid,
      })
    : base;

  return { desktop, mobile };
}

export function areBoardThemeProfilesEqual(
  a: BoardThemeProfiles,
  b: BoardThemeProfiles
): boolean {
  return (
    areBoardThemesEqual(a.desktop, b.desktop) &&
    areBoardThemesEqual(a.mobile, b.mobile)
  );
}

export function serializeBoardThemeProfilesForFirestore(
  profiles: BoardThemeProfiles,
  adminUid: string
): Omit<BoardThemeConfig, 'updatedAt' | 'updatedAtMs'> & {
  updatedBy: string;
  updatedByUid: string;
  desktop: SerializedBoardThemeProfilePatch;
  mobile: SerializedBoardThemeProfilePatch;
} {
  const sanitizedDesktop = sanitizeBoardThemeConfig(profiles.desktop);
  const sanitizedMobile = sanitizeBoardThemeConfig(profiles.mobile);
  const top = serializeBoardThemeForFirestore(sanitizedDesktop, adminUid);
  return {
    ...top,
    desktop: serializeBoardThemeProfilePatchForFirestore(sanitizedDesktop),
    mobile: serializeBoardThemeProfilePatchForFirestore(sanitizedMobile),
  };
}

export function detectBoardThemeDevice(
  viewportWidth?: number,
  isTelegram?: boolean
): BoardThemeDevice {
  if (isTelegram === true) return 'mobile';
  if (typeof viewportWidth === 'number' && Number.isFinite(viewportWidth)) {
    return viewportWidth < 768 ? 'mobile' : 'desktop';
  }
  return 'desktop';
}

export function resolveBoardThemeForDevice(
  profiles: BoardThemeProfiles,
  device: BoardThemeDevice
): BoardThemeConfig {
  return device === 'mobile' ? profiles.mobile : profiles.desktop;
}

export function adjustHexColor(hex: string, delta: number): string {
  const clean = sanitizeHexColor(hex, '#000000').slice(1);
  const r = Math.max(0, Math.min(255, parseInt(clean.slice(0, 2), 16) + delta));
  const g = Math.max(0, Math.min(255, parseInt(clean.slice(2, 4), 16) + delta));
  const b = Math.max(0, Math.min(255, parseInt(clean.slice(4, 6), 16) + delta));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`;
}

export function mixHexColor(hexA: string, hexB: string, weightB: number): string {
  const w = Math.max(0, Math.min(1, weightB));
  const a = sanitizeHexColor(hexA, '#000000').slice(1);
  const b = sanitizeHexColor(hexB, '#000000').slice(1);
  const r = Math.round(
    parseInt(a.slice(0, 2), 16) * (1 - w) + parseInt(b.slice(0, 2), 16) * w
  );
  const g = Math.round(
    parseInt(a.slice(2, 4), 16) * (1 - w) + parseInt(b.slice(2, 4), 16) * w
  );
  const bl = Math.round(
    parseInt(a.slice(4, 6), 16) * (1 - w) + parseInt(b.slice(4, 6), 16) * w
  );
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl
    .toString(16)
    .padStart(2, '0')}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const clean = sanitizeHexColor(hex, '#000000').slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function getRelativeLuminance(hex: string): number {
  const clean = sanitizeHexColor(hex, '#000000').slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function getContrastTextColor(hex: string): string {
  return getRelativeLuminance(hex) > 0.54 ? '#1a1008' : '#faf2e4';
}

export function deriveAppThemeCssVars(
  theme: BoardThemeConfig
): Record<string, string> {
  // Harmonize legacy wood-shell defaults with the emerald-gold site design system
  const normalizedAppBg =
    theme.appBgColor.toLowerCase() === '#140f0b' ? '#07130f' : theme.appBgColor;
  const normalizedPanelBg =
    theme.panelBgColor.toLowerCase() === '#1a110b' ? '#0b1d17' : theme.panelBgColor;
  const normalizedAccent =
    theme.accentColor.toLowerCase() === '#d4a359' ? '#d8b25e' : theme.accentColor;

  const isLightPanel = getRelativeLuminance(normalizedPanelBg) > 0.58;
  const bgCenter = isLightPanel
    ? adjustHexColor(normalizedAppBg, -10)
    : '#0f2a21';
  const bgEdge = adjustHexColor(normalizedAppBg, isLightPanel ? -22 : -4);

  const surfaceSubtle = adjustHexColor(normalizedPanelBg, isLightPanel ? -12 : -4);
  const surfaceElevated = adjustHexColor(normalizedPanelBg, isLightPanel ? 10 : 10);
  const surfaceHover = adjustHexColor(normalizedPanelBg, isLightPanel ? -18 : 20);
  const surfaceActive = adjustHexColor(normalizedPanelBg, isLightPanel ? -26 : 28);
  const borderSubtle = isLightPanel
    ? 'rgba(26, 16, 8, 0.08)'
    : 'rgba(255, 255, 255, 0.07)';
  const border = isLightPanel
    ? 'rgba(26, 16, 8, 0.14)'
    : hexToRgba(normalizedAccent, 0.14);
  const borderStrong = isLightPanel
    ? 'rgba(26, 16, 8, 0.28)'
    : hexToRgba(normalizedAccent, 0.34);

  const accentHover = adjustHexColor(normalizedAccent, isLightPanel ? -14 : 18);
  const accentBright = adjustHexColor(normalizedAccent, isLightPanel ? -18 : 26);
  const accentDeep = adjustHexColor(normalizedAccent, -38);
  const accentText = isLightPanel ? '#faf2e4' : '#07130f';
  const accentSoft = hexToRgba(normalizedAccent, 0.14);
  const accentBorder = hexToRgba(normalizedAccent, 0.45);

  const primaryText = isLightPanel ? '#0b1914' : '#f7f2e7';
  const secondaryText = isLightPanel
    ? mixHexColor(primaryText, normalizedPanelBg, 0.18)
    : '#d5cfc0';
  const mutedText = isLightPanel
    ? mixHexColor(primaryText, normalizedPanelBg, 0.34)
    : '#9eb3aa';
  const dimText = isLightPanel
    ? mixHexColor(primaryText, normalizedPanelBg, 0.48)
    : '#738d82';

  const scrollbar = isLightPanel
    ? 'rgba(26, 16, 8, 0.22)'
    : hexToRgba(normalizedAccent, 0.22);
  const scrollbarHover = isLightPanel
    ? 'rgba(26, 16, 8, 0.38)'
    : hexToRgba(normalizedAccent, 0.42);

  const bgRadial = isLightPanel
    ? `radial-gradient(ellipse at 50% 30%, ${bgCenter} 0%, ${normalizedAppBg} 68%, ${bgEdge} 100%)`
    : `radial-gradient(ellipse at 50% 22%, rgba(31, 111, 84, 0.28) 0%, rgba(9, 25, 19, 0.94) 56%, ${bgEdge} 100%)`;

  return {
    // Unified semantic theme tokens
    '--color-bg': normalizedAppBg,
    '--color-bg-deep': bgEdge,
    '--color-bg-center': bgCenter,
    '--color-surface': normalizedPanelBg,
    '--color-surface-subtle': surfaceSubtle,
    '--color-surface-elevated': surfaceElevated,
    '--color-surface-hover': surfaceHover,
    '--color-surface-active': surfaceActive,
    '--color-border': border,
    '--color-border-subtle': borderSubtle,
    '--color-border-strong': borderStrong,
    '--color-accent': normalizedAccent,
    '--color-accent-bright': accentBright,
    '--color-accent-hover': accentHover,
    '--color-accent-deep': accentDeep,
    '--color-accent-text': accentText,
    '--color-accent-soft': accentSoft,
    '--color-accent-border': accentBorder,
    '--color-text': primaryText,
    '--color-text-secondary': secondaryText,
    '--color-text-muted': mutedText,
    '--color-text-dim': dimText,
    '--color-scrollbar': scrollbar,
    '--color-scrollbar-hover': scrollbarHover,
    // Backward-compatible app theme aliases
    '--app-bg-color': normalizedAppBg,
    '--app-bg-radial': bgRadial,
    '--app-panel-bg': normalizedPanelBg,
    '--app-panel-surface': surfaceElevated,
    '--app-panel-surface-hover': surfaceHover,
    '--app-panel-border': border,
    '--app-accent': normalizedAccent,
    '--app-accent-hover': accentHover,
    '--app-accent-text': accentText,
    '--avatar-size-desktop': `${clampInt(
      theme.desktopAvatarSizePx,
      BOARD_THEME_BOUNDS.desktopAvatarSizePx.min,
      BOARD_THEME_BOUNDS.desktopAvatarSizePx.max,
      BOARD_THEME_BOUNDS.desktopAvatarSizePx.defaultVal
    )}px`,
    '--avatar-size-mobile': `${clampInt(
      theme.mobileAvatarSizePx,
      BOARD_THEME_BOUNDS.mobileAvatarSizePx.min,
      BOARD_THEME_BOUNDS.mobileAvatarSizePx.max,
      BOARD_THEME_BOUNDS.mobileAvatarSizePx.defaultVal
    )}px`,
  };
}

export function deriveBoardSurfaceCssVars(
  theme: BoardThemeConfig
): Record<string, string> {
  const frameLight = adjustHexColor(theme.frameColor, 26);
  const frameDark = adjustHexColor(theme.frameColor, -14);
  const frameBorder = adjustHexColor(theme.frameColor, 44);

  const barLight = adjustHexColor(theme.barColor, 20);
  const barDark = adjustHexColor(theme.barColor, -12);

  const fieldLight = adjustHexColor(theme.fieldColor, 14);
  const fieldDark = adjustHexColor(theme.fieldColor, -14);

  const grooveLight = adjustHexColor(theme.grooveColor, 12);
  const grooveDark = adjustHexColor(theme.grooveColor, -12);

  const trayBg = adjustHexColor(theme.frameColor, -18);
  const trayBorder = adjustHexColor(theme.frameColor, 26);
  const grooveBorder = adjustHexColor(theme.grooveColor, -8);
  const barBorder = adjustHexColor(theme.barColor, -14);

  return {
    ...deriveAppThemeCssVars(theme),
    '--board-frame-bg': `repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.018) 0px, rgba(255, 255, 255, 0.018) 2px, transparent 2px, transparent 9px), linear-gradient(145deg, ${frameLight} 0%, ${theme.frameColor} 52%, ${frameDark} 100%)`,
    '--board-frame-border': frameBorder,
    '--board-bar-bg': `repeating-linear-gradient(180deg, rgba(255, 255, 255, 0.02) 0px, rgba(255, 255, 255, 0.02) 2px, transparent 2px, transparent 8px), linear-gradient(90deg, ${theme.barColor} 0%, ${barLight} 50%, ${barDark} 100%)`,
    '--board-bar-border': barBorder,
    '--board-tray-bg': trayBg,
    '--board-tray-border': trayBorder,
    '--board-groove-border': grooveBorder,
    '--board-field-bg': `repeating-linear-gradient(180deg, rgba(120, 74, 38, 0.04) 0px, rgba(120, 74, 38, 0.04) 3px, transparent 3px, transparent 11px), linear-gradient(180deg, ${fieldLight} 0%, ${theme.fieldColor} 50%, ${fieldDark} 100%)`,
    '--board-groove-bottom-bg': `linear-gradient(180deg, ${grooveDark} 0%, ${grooveLight} 26%, ${theme.grooveColor} 70%, ${grooveDark} 100%)`,
    '--board-groove-top-bg': `linear-gradient(0deg, ${grooveDark} 0%, ${grooveLight} 26%, ${theme.grooveColor} 70%, ${grooveDark} 100%)`,
  };
}

export const BOARD_MOBILE_VIEWPORT = {
  widthPx: 390,
  heightPx: 844,
  outerPaddingXPx: 4, // matches <main className="px-1">
  outerPaddingTopPx: 4, // matches <main className="py-1">
  outerPaddingBottomPx: 16, // matches <main className="py-1"> + shell pb-3 (12px)
  topBarHeightPx: 116, // enlarged 80px circular avatars + center score/mode/pot
  actionBarHeightPx: 36, // thin quick action bar (mute, auto-roll, undo, white flag)
  bottomBarHeightPx: 28, // mobile subtle tap-to-roll hint
  bearOffTraysTotalPx: 42, // default borneOffTrayHeight (40px) + 2px gap
  verticalGapsTotalPx: 16, // flex vertical gaps between sections
  frameBorderTotalPx: 2, // border (1px left/right & top/bottom)
  fieldBorderTotalPx: 4, // border-2 (2px left/right)
} as const;

export const BOARD_MOBILE_CHROME_OVERHEAD_PX =
  BOARD_MOBILE_VIEWPORT.outerPaddingTopPx +
  BOARD_MOBILE_VIEWPORT.outerPaddingBottomPx +
  BOARD_MOBILE_VIEWPORT.topBarHeightPx +
  BOARD_MOBILE_VIEWPORT.actionBarHeightPx +
  BOARD_MOBILE_VIEWPORT.bottomBarHeightPx +
  BOARD_MOBILE_VIEWPORT.bearOffTraysTotalPx +
  BOARD_MOBILE_VIEWPORT.verticalGapsTotalPx;

export const BOARD_REFERENCE_MOBILE_FIELD_WIDTH_PX = 368;

export interface BoardLayoutMetrics {
  /** Reference playing-field width on a standard 390px phone viewport. */
  referenceFieldWidthPx: number;
  /** Canonical available playing-field height on mobile (reference height minus header, bottom bar, trays, and frame). */
  availableFieldHeightPx: number;
  /** Playing-field height in pixels derived from boardMaxHeightPercent (independent of 100vh/dvh/Telegram viewportHeight). */
  fieldHeightPx: number;
  /** CSS aspect-ratio value (width / height) derived from the same canonical mobile dimensions. */
  fieldAspectRatio: string;
  /** Outer wooden frame height in pixels (field + top/bottom frame padding + border + optional rails). */
  frameHeightPx: number;
  /** True when boardMaxHeightPercent is in 98..100% max-height mode. */
  isMaxHeightMode: boolean;
  /** Desktop <main> max-height CSS value. */
  desktopMainMaxHeightCss: string;
  /** Shared CSS custom properties for both Admin preview and live game containers. */
  cssVars: {
    '--board-height': string;
    '--board-field-height': string;
    '--board-aspect': string;
    '--board-max-h': string;
    '--main-lg-max-h': string;
  };
}

/**
 * Single shared board height/proportion formula used by the regular mobile
 * website, Telegram Mini App, and Admin Mobile/Desktop preview.
 * Mobile height is derived strictly from the canonical available height
 * (reference viewport minus header, bottom bar, trays, and paddings), so it
 * never drifts between 100vh, 100dvh, and Telegram WebApp viewportHeight.
 */
export function computeBoardLayoutMetrics(
  theme: Pick<BoardThemeConfig, 'boardMaxHeightPercent' | 'frameWidthPx' | 'showPointNumbers'> & {
    borneOffTrayHeight?: number;
  },
  device: BoardThemeDevice = 'mobile'
): BoardLayoutMetrics {
  const b = BOARD_THEME_BOUNDS;
  const pct = clampInt(
    theme.boardMaxHeightPercent,
    b.boardMaxHeightPercent.min,
    b.boardMaxHeightPercent.max,
    b.boardMaxHeightPercent.defaultVal
  );
  const frameWidthPx = clampInt(
    theme.frameWidthPx,
    b.frameWidthPx.min,
    b.frameWidthPx.max,
    b.frameWidthPx.defaultVal
  );
  const borneOffTrayHeightPx = clampInt(
    theme.borneOffTrayHeight,
    b.borneOffTrayHeight.min,
    b.borneOffTrayHeight.max,
    b.borneOffTrayHeight.defaultVal
  );
  const showPointNumbers = Boolean(theme.showPointNumbers);
  const isMaxHeightMode = pct >= 98;

  const referenceFieldWidthPx = Math.max(
    280,
    BOARD_MOBILE_VIEWPORT.widthPx -
      BOARD_MOBILE_VIEWPORT.outerPaddingXPx * 2 -
      frameWidthPx * 2 -
      BOARD_MOBILE_VIEWPORT.frameBorderTotalPx -
      BOARD_MOBILE_VIEWPORT.fieldBorderTotalPx
  );

  const numberRailsOverheadPx = showPointNumbers ? 36 : 0;
  // Frame vertical overhead (border-box): top+bottom frame padding + 1px borders + optional rails
  const frameOverheadPx =
    frameWidthPx * 2 +
    BOARD_MOBILE_VIEWPORT.frameBorderTotalPx +
    numberRailsOverheadPx;

  const chromeOverheadPx =
    BOARD_MOBILE_VIEWPORT.outerPaddingTopPx +
    BOARD_MOBILE_VIEWPORT.outerPaddingBottomPx +
    BOARD_MOBILE_VIEWPORT.topBarHeightPx +
    BOARD_MOBILE_VIEWPORT.actionBarHeightPx +
    BOARD_MOBILE_VIEWPORT.bottomBarHeightPx +
    (borneOffTrayHeightPx + 2) +
    BOARD_MOBILE_VIEWPORT.verticalGapsTotalPx;

  const availableFieldHeightPx = Math.max(
    260,
    BOARD_MOBILE_VIEWPORT.heightPx -
      chromeOverheadPx -
      frameOverheadPx
  );

  // Monotonic height directly proportional to canonical available height (no 100vh/dvh/TG drift)
  const mobileFieldHeightPx = Math.max(
    200,
    Math.round((availableFieldHeightPx * pct) / 100)
  );

  const fieldHeightPx =
    device === 'mobile'
      ? mobileFieldHeightPx
      : Math.round(230 + pct * 3.1);

  const frameHeightPx = fieldHeightPx + frameOverheadPx;
  const fieldAspectRatio =
    device === 'mobile'
      ? `${(referenceFieldWidthPx / mobileFieldHeightPx).toFixed(3)} / 1`
      : `${referenceFieldWidthPx} / ${fieldHeightPx}`;

  // Mobile always uses deterministic px height (never '100%' tied to 100dvh/viewportHeight)
  const boardHeightCss =
    device === 'mobile'
      ? `${frameHeightPx}px`
      : isMaxHeightMode
        ? '100%'
        : `${frameHeightPx}px`;
  const desktopMainMaxHeightCss = isMaxHeightMode
    ? '98dvh'
    : `min(98dvh, ${Math.round(420 + pct * 5)}px)`;

  return {
    referenceFieldWidthPx,
    availableFieldHeightPx,
    fieldHeightPx,
    fieldAspectRatio,
    frameHeightPx,
    isMaxHeightMode,
    desktopMainMaxHeightCss,
    cssVars: {
      '--board-height': boardHeightCss,
      '--board-field-height': `${fieldHeightPx}px`,
      '--board-aspect': fieldAspectRatio,
      '--board-max-h': boardHeightCss,
      '--main-lg-max-h': desktopMainMaxHeightCss,
    },
  };
}

/**
 * Delegates directly to computeBoardLayoutMetrics so the Admin Mobile preview
 * and the real phone match screen always share the exact same formula.
 */
export function computeMobilePreviewAspectRatio(
  boardMaxHeightPercent: number
): string {
  return computeBoardLayoutMetrics(
    {
      boardMaxHeightPercent,
      frameWidthPx: DEFAULT_BOARD_THEME.frameWidthPx,
      showPointNumbers: false,
    },
    'mobile'
  ).fieldAspectRatio;
}

/**
 * Deterministic showcase board state for the Admin Live Preview:
 * - Point 24 (top-right): 15 white checkers (full Long Narde head stack)
 * - Point 6 (bottom-right): 5 white checkers
 * - Point 8 (bottom-left): 3 white checkers
 * - Point 12 (bottom-left): 5 black checkers
 * - Point 17 (top-left): 3 black checkers
 * - Point 1 (bottom-right): 2 black checkers
 * - Point 19 (top-right): 4 black checkers
 * - Point 14 (top-left): 2 white checkers
 */
export function buildThemePreviewBoardState(): GameState {
  const points: PointData[] = Array.from({ length: 25 }, () => ({
    owner: null,
    count: 0,
  }));

  points[24] = { owner: 'white', count: 15 };
  points[6] = { owner: 'white', count: 5 };
  points[8] = { owner: 'white', count: 3 };
  points[14] = { owner: 'white', count: 2 };

  points[12] = { owner: 'black', count: 5 };
  points[19] = { owner: 'black', count: 4 };
  points[17] = { owner: 'black', count: 3 };
  points[1] = { owner: 'black', count: 2 };

  return {
    config: {
      mode: 'long',
      opponent: 'local',
      aiDifficulty: 'medium',
      targetScore: 1,
      scoringMode: 'wins',
    },
    points,
    bar: { white: 0, black: 0 },
    borneOff: { white: 2, black: 1 },
    currentPlayer: 'white',
    turnPhase: 'moving',
    dice: [6, 3],
    diceSlots: [
      { value: 6, used: false },
      { value: 3, used: false },
    ],
    openingRoll: null,
    isFirstTurnForPlayer: { white: false, black: false },
    headMovesThisTurn: 0,
    undoStack: [],
    turnNumber: 4,
    lastMove: null,
    winInfo: null,
  };
}
