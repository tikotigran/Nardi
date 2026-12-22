import {
  BoardThemeConfig,
  CheckerStyle,
  DiceStyle,
  EquippedSkinsState,
  ShopCurrency,
  SkinCategory,
  WalletDoc,
} from './types';

export type DiceFaceKey = '1' | '2' | '3' | '4' | '5' | '6';
export const DICE_FACE_KEYS: readonly DiceFaceKey[] = ['1', '2', '3', '4', '5', '6'];
export type DiceFacesMap = Partial<Record<DiceFaceKey, string>>;

export interface BoardSkinParts {
  leftHalfImageUrl?: string;
  rightHalfImageUrl?: string;
  trianglesLayerImageUrl?: string;
  hideDefaultPoints?: boolean; // Legacy field kept for backward compatibility
  showTrianglesLayer?: boolean; // Controls ONLY the points/triangles layer (uploaded or default)
  showCheckerGlow?: boolean; // Soft guiding glow around selected checker & legal moves
  checkerGlowColor?: string; // #rrggbb calm glow color (default warm gold)
  checkerGlowIntensity?: number; // 0..100 glow softness/intensity
  showMoveBadges?: boolean; // Show numeric +3/+5 step badges on move hints (default false)
  barWidthPx?: number; // 0..64
  barOffsetPx?: number; // -40..40
  barColor?: string; // #rrggbb
  barOpacity?: number; // 0..100
  borderGroove?: BoardBorderGrooveConfig;
  pointSlots?: BoardPointSlotsConfig;
}

export interface BoardBorderGrooveConfig {
  enabled: boolean;
  color: string; // #rrggbb
  height: number; // 0..40 px
}

export interface BoardPointSlotsConfig {
  enabled: boolean;
  color: string; // #rrggbb
  height: number; // 0..100 (% of half-board quadrant height)
}

export const MIN_POINT_SLOTS_HEIGHT = 0;
export const MAX_POINT_SLOTS_HEIGHT = 100;
export const DEFAULT_POINT_SLOTS_HEIGHT = 86;
export const DEFAULT_POINT_SLOTS_COLOR = '#3b2416';

export const MIN_BORDER_GROOVE_HEIGHT_PX = 0;
export const MAX_BORDER_GROOVE_HEIGHT_PX = 40;
export const DEFAULT_BORDER_GROOVE_HEIGHT_PX = 24;
export const DEFAULT_BORDER_GROOVE_COLOR = '#1e1109';

export interface BorderGroovePreset {
  id: string;
  label: string;
  color: string;
}

export const BORDER_GROOVE_PRESETS: readonly BorderGroovePreset[] = [
  { id: 'dark_graphite', label: 'Тёмный графит', color: '#1b1d20' },
  { id: 'wood', label: 'Дерево', color: '#1e1109' },
  { id: 'bronze', label: 'Бронза', color: '#4a321d' },
  { id: 'gold', label: 'Золото', color: '#7a5c29' },
];

export const DEFAULT_CHECKER_GLOW_COLOR = '#d4a359';
export const DEFAULT_CHECKER_GLOW_INTENSITY = 55;
export const DEFAULT_HIT_GLOW_COLOR = '#b85c4e';

export interface CheckerGlowPreset {
  id: string;
  label: string;
  color: string;
}

export const CHECKER_GLOW_PRESETS: readonly CheckerGlowPreset[] = [
  { id: 'warm_gold', label: 'Тёплое золото', color: '#d4a359' },
  { id: 'ivory', label: 'Слоновая кость', color: '#ede2cc' },
  { id: 'silver', label: 'Серебро', color: '#c3cad4' },
  { id: 'amber', label: 'Янтарь', color: '#c98a3b' },
  { id: 'graphite', label: 'Графит', color: '#8a9099' },
];

export interface CheckerSkinParts {
  whiteImageUrl?: string;
  blackImageUrl?: string;
}

export interface DiceSkinParts {
  whiteFaces?: DiceFacesMap;
  blackFaces?: DiceFacesMap;
}

export interface SkinCatalogItem {
  id: string;
  category: SkinCategory;
  name: string;
  description: string;
  priceCoins: number;
  currency: 'coins'; // Skins can ONLY be bought with yellow coins
  isDefault?: boolean;
  // Board theme overrides (for category === 'board'; outer frameColor stays constant)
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
    >
  >;
  // Modular parts for assembling skins from separate assets
  boardParts?: BoardSkinParts;
  checkerParts?: CheckerSkinParts;
  diceParts?: DiceSkinParts;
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
  // Dynamic Firestore catalog metadata
  isActive?: boolean;
  sortOrder?: number;
  previewImageUrl?: string;
  isCustom?: boolean;
  updatedAtMs?: number;
}

export const SKIN_CATEGORIES: readonly SkinCategory[] = ['board', 'checkers', 'dice'];
export const SKIN_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const MAX_SKIN_PRICE_COINS = 1_000_000;
export const MAX_SKIN_SORT_ORDER = 10_000;
export const MAX_SKIN_NAME_LEN = 60;
export const MAX_SKIN_DESC_LEN = 120;
export const MAX_PREVIEW_IMAGE_URL_LEN = 2048;
export const MAX_PREVIEW_FILE_BYTES = 1024 * 1024; // 1 MB before compression
export const MAX_PREVIEW_DATA_URL_LEN = 180_000;
export const MAX_BOARD_PART_DATA_URL_LEN = 180_000;
export const MAX_CHECKER_PART_DATA_URL_LEN = 160_000;
export const MAX_DICE_FACE_DATA_URL_LEN = 64_000;
export const MAX_TOTAL_SKIN_PARTS_BYTES = 850_000; // Safe margin below Firestore's 1 MiB doc cap
export const MIN_BAR_WIDTH_PX = 0;
export const MAX_BAR_WIDTH_PX = 64;
export const MIN_BAR_OFFSET_PX = -40;
export const MAX_BAR_OFFSET_PX = 40;

export interface PreviewCategorySpec {
  allowedMimeTypes: readonly string[];
  allowedExtensions: readonly string[];
  acceptAttr: string;
  formatLabel: string;
  aspectLabel: string;
  renderSizeLabel: string;
  prefersAlpha: boolean;
  minRatio: number;
  maxRatio: number;
  maxCompressWidth: number;
  maxCompressHeight: number;
}

export const PREVIEW_CATEGORY_SPECS: Record<SkinCategory, PreviewCategorySpec> = {
  board: {
    allowedMimeTypes: ['image/png', 'image/webp', 'image/jpeg'],
    allowedExtensions: ['.png', '.webp', '.jpg', '.jpeg'],
    acceptAttr: 'image/png,image/webp,image/jpeg,.png,.webp,.jpg,.jpeg',
    formatLabel: 'PNG, WEBP, JPG',
    aspectLabel: 'горизонтальная (ratio ≥ 1.2)',
    renderSizeLabel: '72×44 px',
    prefersAlpha: false,
    minRatio: 1.2,
    maxRatio: 2.8,
    maxCompressWidth: 288,
    maxCompressHeight: 176,
  },
  checkers: {
    allowedMimeTypes: ['image/png', 'image/webp'],
    allowedExtensions: ['.png', '.webp'],
    acceptAttr: 'image/png,image/webp,.png,.webp',
    formatLabel: 'PNG (с альфа-каналом), WEBP',
    aspectLabel: 'квадрат (ratio ≈ 1.0)',
    renderSizeLabel: '48×48 px',
    prefersAlpha: true,
    minRatio: 0.85,
    maxRatio: 1.15,
    maxCompressWidth: 192,
    maxCompressHeight: 192,
  },
  dice: {
    allowedMimeTypes: ['image/png', 'image/webp'],
    allowedExtensions: ['.png', '.webp'],
    acceptAttr: 'image/png,image/webp,.png,.webp',
    formatLabel: 'PNG (с альфа-каналом), WEBP',
    aspectLabel: 'квадрат (ratio ≈ 1.0)',
    renderSizeLabel: '48×48 px',
    prefersAlpha: true,
    minRatio: 0.85,
    maxRatio: 1.15,
    maxCompressWidth: 192,
    maxCompressHeight: 192,
  },
};

export interface SkinItemDraft {
  id: string;
  category: SkinCategory;
  name: string;
  description: string;
  priceCoins: number | string;
  currency?: 'coins';
  isActive: boolean;
  sortOrder: number | string;
  previewImageUrl?: string;
  isDefault?: boolean;
  boardPatch?: SkinCatalogItem['boardPatch'];
  boardParts?: BoardSkinParts;
  checkerParts?: CheckerSkinParts;
  diceParts?: DiceSkinParts;
  checkerStyle?: CheckerStyle;
  checkerColors?: SkinCatalogItem['checkerColors'];
  diceStyle?: DiceStyle;
  previewSwatches?: readonly [string, string, string];
}

export interface SkinItemValidationResult {
  valid: boolean;
  errors: string[];
  sanitized: SkinCatalogItem | null;
}

const CYRILLIC_TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function isValidSkinId(id: string): boolean {
  return typeof id === 'string' && SKIN_ID_RE.test(id);
}

export function slugifySkinId(category: SkinCategory, rawName: string): string {
  const lowered = rawName.trim().toLowerCase();
  let translit = '';
  for (const ch of lowered) {
    if (ch in CYRILLIC_TRANSLIT) {
      translit += CYRILLIC_TRANSLIT[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      translit += ch;
    } else if (ch === ' ' || ch === '-' || ch === '_') {
      translit += '_';
    }
  }
  const cleaned = translit.replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 42);
  const candidate = cleaned ? `${category}_${cleaned}` : `${category}_custom_${Date.now().toString(36).slice(-4)}`;
  return candidate.slice(0, 64);
}

export function validatePreviewFileMeta(
  category: SkinCategory,
  file: { name: string; type: string; size: number }
): { valid: boolean; error: string | null } {
  const spec = PREVIEW_CATEGORY_SPECS[category];
  const lowerName = (file.name ?? '').trim().toLowerCase();
  const lowerType = (file.type ?? '').trim().toLowerCase();

  if (lowerType.includes('svg') || lowerName.endsWith('.svg') || lowerName.endsWith('.svgz')) {
    return {
      valid: false,
      error: `Формат SVG запрещён. Допустимо для этой категории: ${spec.formatLabel}.`,
    };
  }

  if (lowerType === 'image/gif' || lowerName.endsWith('.gif')) {
    return {
      valid: false,
      error: `Формат GIF не поддерживается. Допустимо для этой категории: ${spec.formatLabel}.`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: 'Файл пустой или повреждён.',
    };
  }

  if (file.size > MAX_PREVIEW_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(2);
    return {
      valid: false,
      error: `Файл слишком большой (${mb} МБ). Максимальный размер до сжатия — 1 МБ.`,
    };
  }

  const extAllowed = spec.allowedExtensions.some((ext) => lowerName.endsWith(ext));
  const mimeAllowed = spec.allowedMimeTypes.includes(lowerType);

  if (lowerType) {
    if (!lowerType.startsWith('image/')) {
      return {
        valid: false,
        error: `Выбран не файл изображения. Допустимо: ${spec.formatLabel}.`,
      };
    }
    if (!mimeAllowed) {
      return {
        valid: false,
        error:
          category === 'board'
            ? 'Для досок разрешены только форматы PNG, WEBP и JPG.'
            : 'Для фишек и заров разрешены только форматы PNG и WEBP (JPG не поддерживает прозрачность).',
      };
    }
  } else if (!extAllowed) {
    return {
      valid: false,
      error: `Неподдерживаемый формат файла. Допустимо: ${spec.formatLabel}.`,
    };
  }

  if (lowerName && lowerName.includes('.') && !extAllowed) {
    return {
      valid: false,
      error:
        category === 'board'
          ? 'Для досок разрешены только расширения .png, .webp, .jpg, .jpeg.'
          : 'Для фишек и заров разрешены только расширения .png и .webp.',
    };
  }

  return { valid: true, error: null };
}

export function isValidPreviewImageUrl(url: string, category?: SkinCategory): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('https://')) {
    if (trimmed.length > MAX_PREVIEW_IMAGE_URL_LEN) return false;
    if (/^https:\/\/[^?#]*\.(svg|svgz|gif)([?#].*)?$/i.test(trimmed)) return false;
    if (
      (category === 'checkers' || category === 'dice') &&
      /^https:\/\/[^?#]*\.(jpg|jpeg)([?#].*)?$/i.test(trimmed)
    ) {
      return false;
    }
    return true;
  }
  if (trimmed.startsWith('/assets/skins/')) {
    if (category === 'checkers' || category === 'dice') {
      return /^\/assets\/skins\/[a-zA-Z0-9_-]+\.(png|webp)$/.test(trimmed);
    }
    return /^\/assets\/skins\/[a-zA-Z0-9_-]+\.(png|webp|jpg|jpeg)$/.test(trimmed);
  }
  if (trimmed.startsWith('data:image/')) {
    if (trimmed.length > MAX_PREVIEW_DATA_URL_LEN) return false;
    if (category === 'checkers' || category === 'dice') {
      return /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
    }
    return /^data:image\/(png|webp|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
  }
  return false;
}

export function validatePreviewAspectRatio(
  category: SkinCategory,
  width: number,
  height: number
): { valid: boolean; ratio: number; error: string | null } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      valid: false,
      ratio: 0,
      error: 'Не удалось определить размеры изображения.',
    };
  }
  const spec = PREVIEW_CATEGORY_SPECS[category];
  const ratio = width / height;
  if (category === 'board') {
    if (width <= height || ratio < spec.minRatio || ratio > spec.maxRatio) {
      return {
        valid: false,
        ratio,
        error: `Для доски нужна горизонтальная картинка (ratio от ${spec.minRatio.toFixed(1)} до ${spec.maxRatio.toFixed(1)}, сейчас ${ratio.toFixed(2)}).`,
      };
    }
    return { valid: true, ratio, error: null };
  }
  if (ratio < spec.minRatio || ratio > spec.maxRatio) {
    return {
      valid: false,
      ratio,
      error: `Для фишек и заров нужна квадратная картинка (ratio ≈ 1.0, от ${spec.minRatio.toFixed(2)} до ${spec.maxRatio.toFixed(2)}, сейчас ${ratio.toFixed(2)}).`,
    };
  }
  return { valid: true, ratio, error: null };
}

export function isValidPartImageUrl(
  url: string,
  kind: 'board_half' | 'board_triangles' | 'checker' | 'dice_face'
): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  const allowJpg = kind === 'board_half';
  const maxDataLen =
    kind === 'board_half'
      ? MAX_BOARD_PART_DATA_URL_LEN
      : kind === 'board_triangles'
      ? MAX_BOARD_PART_DATA_URL_LEN
      : kind === 'checker'
      ? MAX_CHECKER_PART_DATA_URL_LEN
      : MAX_DICE_FACE_DATA_URL_LEN;

  if (trimmed.startsWith('https://')) {
    if (trimmed.length > MAX_PREVIEW_IMAGE_URL_LEN) return false;
    if (/^https:\/\/[^?#]*\.(svg|svgz|gif)([?#].*)?$/i.test(trimmed)) return false;
    if (!allowJpg && /^https:\/\/[^?#]*\.(jpg|jpeg)([?#].*)?$/i.test(trimmed)) return false;
    return true;
  }
  if (trimmed.startsWith('/assets/skins/')) {
    return allowJpg
      ? /^\/assets\/skins\/[a-zA-Z0-9_-]+\.(png|webp|jpg|jpeg)$/.test(trimmed)
      : /^\/assets\/skins\/[a-zA-Z0-9_-]+\.(png|webp)$/.test(trimmed);
  }
  if (trimmed.startsWith('data:image/')) {
    if (trimmed.length > maxDataLen) return false;
    return allowJpg
      ? /^data:image\/(png|webp|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      : /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
  }
  return false;
}

export function validatePartAspectRatio(
  kind: 'board_half' | 'board_triangles' | 'checker' | 'dice_face',
  width: number,
  height: number
): { valid: boolean; ratio: number; error: string | null } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { valid: false, ratio: 0, error: 'Не удалось определить размеры изображения.' };
  }
  const ratio = width / height;
  if (kind === 'board_half') {
    if (ratio < 0.35 || ratio > 2.2) {
      return {
        valid: false,
        ratio,
        error: `Неподходящие пропорции половины доски (ratio ${ratio.toFixed(2)}, допустимо 0.35–2.2).`,
      };
    }
    return { valid: true, ratio, error: null };
  }
  if (kind === 'board_triangles') {
    if (ratio < 0.8 || ratio > 3.0) {
      return {
        valid: false,
        ratio,
        error: `Неподходящие пропорции слоя треугольников (ratio ${ratio.toFixed(2)}, допустимо 0.8–3.0).`,
      };
    }
    return { valid: true, ratio, error: null };
  }
  if (ratio < 0.85 || ratio > 1.15) {
    return {
      valid: false,
      ratio,
      error: `Нужна квадратная картинка (ratio ≈ 1.0, от 0.85 до 1.15, сейчас ${ratio.toFixed(2)}).`,
    };
  }
  return { valid: true, ratio, error: null };
}

export function estimateSkinPartsPayloadBytes(params: {
  previewImageUrl?: string;
  boardParts?: BoardSkinParts;
  checkerParts?: CheckerSkinParts;
  diceParts?: DiceSkinParts;
}): number {
  let total = (params.previewImageUrl ?? '').length;
  if (params.boardParts) {
    total += (params.boardParts.leftHalfImageUrl ?? '').length;
    total += (params.boardParts.rightHalfImageUrl ?? '').length;
    total += (params.boardParts.trianglesLayerImageUrl ?? '').length;
  }
  if (params.checkerParts) {
    total += (params.checkerParts.whiteImageUrl ?? '').length;
    total += (params.checkerParts.blackImageUrl ?? '').length;
  }
  if (params.diceParts) {
    for (const faceKey of DICE_FACE_KEYS) {
      total += (params.diceParts.whiteFaces?.[faceKey] ?? '').length;
      total += (params.diceParts.blackFaces?.[faceKey] ?? '').length;
    }
  }
  return total;
}

function sanitizeBoardParts(raw: unknown): BoardSkinParts | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: BoardSkinParts = {};

  if (typeof obj.leftHalfImageUrl === 'string') {
    const trimmed = obj.leftHalfImageUrl.trim();
    if (trimmed && isValidPartImageUrl(trimmed, 'board_half')) {
      out.leftHalfImageUrl = trimmed;
    }
  }
  if (typeof obj.rightHalfImageUrl === 'string') {
    const trimmed = obj.rightHalfImageUrl.trim();
    if (trimmed && isValidPartImageUrl(trimmed, 'board_half')) {
      out.rightHalfImageUrl = trimmed;
    }
  }
  if (typeof obj.trianglesLayerImageUrl === 'string') {
    const trimmed = obj.trianglesLayerImageUrl.trim();
    if (trimmed && isValidPartImageUrl(trimmed, 'board_triangles')) {
      out.trianglesLayerImageUrl = trimmed;
    }
  }
  if (typeof obj.barWidthPx === 'number' && Number.isFinite(obj.barWidthPx)) {
    out.barWidthPx = Math.max(MIN_BAR_WIDTH_PX, Math.min(MAX_BAR_WIDTH_PX, Math.round(obj.barWidthPx)));
  }
  if (typeof obj.barOffsetPx === 'number' && Number.isFinite(obj.barOffsetPx)) {
    out.barOffsetPx = Math.max(MIN_BAR_OFFSET_PX, Math.min(MAX_BAR_OFFSET_PX, Math.round(obj.barOffsetPx)));
  }
  if (typeof obj.barColor === 'string' && HEX_COLOR_RE.test(obj.barColor.trim())) {
    out.barColor = obj.barColor.trim().toLowerCase();
  }
  if (typeof obj.barOpacity === 'number' && Number.isFinite(obj.barOpacity)) {
    out.barOpacity = Math.max(0, Math.min(100, Math.round(obj.barOpacity)));
  }
  if (typeof obj.hideDefaultPoints === 'boolean') {
    out.hideDefaultPoints = obj.hideDefaultPoints;
  }
  if (typeof obj.showTrianglesLayer === 'boolean') {
    out.showTrianglesLayer = obj.showTrianglesLayer;
  }
  if (typeof obj.showCheckerGlow === 'boolean') {
    out.showCheckerGlow = obj.showCheckerGlow;
  }
  if (typeof obj.checkerGlowColor === 'string' && HEX_COLOR_RE.test(obj.checkerGlowColor.trim())) {
    out.checkerGlowColor = obj.checkerGlowColor.trim().toLowerCase();
  }
  if (typeof obj.checkerGlowIntensity === 'number' && Number.isFinite(obj.checkerGlowIntensity)) {
    out.checkerGlowIntensity = Math.max(0, Math.min(100, Math.round(obj.checkerGlowIntensity)));
  }
  if (typeof obj.showMoveBadges === 'boolean') {
    out.showMoveBadges = obj.showMoveBadges;
  }
  if (obj.borderGroove && typeof obj.borderGroove === 'object') {
    const g = obj.borderGroove as Record<string, unknown>;
    const enabled = typeof g.enabled === 'boolean' ? g.enabled : true;
    const color =
      typeof g.color === 'string' && HEX_COLOR_RE.test(g.color.trim())
        ? g.color.trim().toLowerCase()
        : DEFAULT_BORDER_GROOVE_COLOR;
    const height =
      typeof g.height === 'number' && Number.isFinite(g.height)
        ? Math.max(
            MIN_BORDER_GROOVE_HEIGHT_PX,
            Math.min(MAX_BORDER_GROOVE_HEIGHT_PX, Math.round(g.height))
          )
        : DEFAULT_BORDER_GROOVE_HEIGHT_PX;
    out.borderGroove = { enabled, color, height };
  }
  if (obj.pointSlots && typeof obj.pointSlots === 'object') {
    const p = obj.pointSlots as Record<string, unknown>;
    const enabled = typeof p.enabled === 'boolean' ? p.enabled : true;
    const color =
      typeof p.color === 'string' && HEX_COLOR_RE.test(p.color.trim())
        ? p.color.trim().toLowerCase()
        : DEFAULT_POINT_SLOTS_COLOR;
    const height =
      typeof p.height === 'number' && Number.isFinite(p.height)
        ? Math.max(
            MIN_POINT_SLOTS_HEIGHT,
            Math.min(MAX_POINT_SLOTS_HEIGHT, Math.round(p.height))
          )
        : DEFAULT_POINT_SLOTS_HEIGHT;
    out.pointSlots = { enabled, color, height };
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeCheckerParts(raw: unknown): CheckerSkinParts | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: CheckerSkinParts = {};

  if (typeof obj.whiteImageUrl === 'string') {
    const trimmed = obj.whiteImageUrl.trim();
    if (trimmed && isValidPartImageUrl(trimmed, 'checker')) {
      out.whiteImageUrl = trimmed;
    }
  }
  if (typeof obj.blackImageUrl === 'string') {
    const trimmed = obj.blackImageUrl.trim();
    if (trimmed && isValidPartImageUrl(trimmed, 'checker')) {
      out.blackImageUrl = trimmed;
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeDiceFacesMap(raw: unknown): DiceFacesMap | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: DiceFacesMap = {};

  for (const key of DICE_FACE_KEYS) {
    const val = obj[key];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed && isValidPartImageUrl(trimmed, 'dice_face')) {
        out[key] = trimmed;
      }
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeDiceParts(raw: unknown): DiceSkinParts | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const whiteFaces = sanitizeDiceFacesMap(obj.whiteFaces);
  const blackFaces = sanitizeDiceFacesMap(obj.blackFaces);
  const out: DiceSkinParts = {};
  if (whiteFaces) out.whiteFaces = whiteFaces;
  if (blackFaces) out.blackFaces = blackFaces;
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeColorPatch<T extends Record<string, unknown>>(
  raw: T | undefined,
  keys: readonly string[]
): Partial<Record<string, string>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const key of keys) {
    const val = raw[key];
    if (typeof val === 'string' && HEX_COLOR_RE.test(val.trim())) {
      out[key] = val.trim().toLowerCase();
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const BOARD_PATCH_KEYS = [
  'frameColor',
  'barColor',
  'grooveColor',
  'fieldColor',
  'evenPointColor',
  'oddPointColor',
  'pointBorderColor',
] as const;

const CHECKER_COLOR_KEYS = [
  'whiteCheckerColor',
  'whiteCheckerInnerColor',
  'blackCheckerColor',
  'blackCheckerInnerColor',
] as const;

const VALID_CHECKER_STYLES: readonly CheckerStyle[] = ['classic', 'smooth', 'premium'];
const VALID_DICE_STYLES: readonly DiceStyle[] = ['classic', 'dark_gold', 'tactile_3d'];

export function validateSkinItemDraft(draft: SkinItemDraft): SkinItemValidationResult {
  const errors: string[] = [];
  const id = String(draft.id ?? '').trim();
  const category = draft.category;
  const name = String(draft.name ?? '').trim();
  const description = String(draft.description ?? '').trim();
  const previewImageUrl = String(draft.previewImageUrl ?? '').trim();

  if (!isValidSkinId(id)) {
    errors.push('ID скина: от 2 до 64 символов (латиница, цифры, "_" или "-").');
  }
  if (!SKIN_CATEGORIES.includes(category)) {
    errors.push('Категория должна быть одной из: доски, шашки, зары.');
  }
  if (!name || name.length > MAX_SKIN_NAME_LEN) {
    errors.push(`Название должно быть от 1 до ${MAX_SKIN_NAME_LEN} символов.`);
  }
  if (description.length > MAX_SKIN_DESC_LEN) {
    errors.push(`Описание не должно превышать ${MAX_SKIN_DESC_LEN} символов.`);
  }

  const rawPriceStr = String(draft.priceCoins ?? '').trim();
  const priceNum = Number(rawPriceStr);
  if (
    rawPriceStr === '' ||
    !Number.isFinite(priceNum) ||
    !Number.isInteger(priceNum) ||
    priceNum < 0 ||
    priceNum > MAX_SKIN_PRICE_COINS
  ) {
    errors.push(`Цена должна быть целым числом от 0 до ${MAX_SKIN_PRICE_COINS.toLocaleString('ru-RU')} жёлтых монет.`);
  }

  if (draft.currency !== undefined && draft.currency !== 'coins') {
    errors.push('Валюта магазина может быть только жёлтыми монетами (coins).');
  }

  const rawSortStr = String(draft.sortOrder ?? '0').trim();
  const sortNum = Number(rawSortStr);
  if (
    rawSortStr === '' ||
    !Number.isFinite(sortNum) ||
    !Number.isInteger(sortNum) ||
    sortNum < 0 ||
    sortNum > MAX_SKIN_SORT_ORDER
  ) {
    errors.push(`Порядок сортировки: целое число от 0 до ${MAX_SKIN_SORT_ORDER}.`);
  }

  if (!isValidPreviewImageUrl(previewImageUrl, category)) {
    const spec = PREVIEW_CATEGORY_SPECS[category];
    errors.push(
      `Недопустимое превью. Разрешено: ${spec ? spec.formatLabel : 'PNG, WEBP'} (SVG и GIF запрещены), либо ссылка https://... или сжатый файл до ${Math.round(MAX_PREVIEW_DATA_URL_LEN / 1000)} КБ.`
    );
  }

  // Validate modular parts per category
  if (category === 'board' && draft.boardParts) {
    if (draft.boardParts.leftHalfImageUrl && !isValidPartImageUrl(draft.boardParts.leftHalfImageUrl, 'board_half')) {
      errors.push('Левая половина доски: некорректный формат или превышен размер (PNG/WEBP/JPG до 180 КБ).');
    }
    if (draft.boardParts.rightHalfImageUrl && !isValidPartImageUrl(draft.boardParts.rightHalfImageUrl, 'board_half')) {
      errors.push('Правая половина доски: некорректный формат или превышен размер (PNG/WEBP/JPG до 180 КБ).');
    }
    if (draft.boardParts.trianglesLayerImageUrl && !isValidPartImageUrl(draft.boardParts.trianglesLayerImageUrl, 'board_triangles')) {
      errors.push('Слой треугольников: некорректный формат или превышен размер (PNG/WEBP до 180 КБ).');
    }
    if (draft.boardParts.barColor && !HEX_COLOR_RE.test(draft.boardParts.barColor.trim())) {
      errors.push('Цвет бара должен быть в формате #rrggbb.');
    }
    if (draft.boardParts.checkerGlowColor && !HEX_COLOR_RE.test(draft.boardParts.checkerGlowColor.trim())) {
      errors.push('Цвет подсветки фишек должен быть в формате #rrggbb.');
    }
    if (
      draft.boardParts.checkerGlowIntensity !== undefined &&
      (!Number.isFinite(draft.boardParts.checkerGlowIntensity) ||
        draft.boardParts.checkerGlowIntensity < 0 ||
        draft.boardParts.checkerGlowIntensity > 100)
    ) {
      errors.push('Интенсивность подсветки должна быть от 0 до 100%.');
    }
    if (draft.boardParts.borderGroove) {
      const g = draft.boardParts.borderGroove;
      if (g.color && !HEX_COLOR_RE.test(g.color.trim())) {
        errors.push('Цвет полосы-паза у борта должен быть в формате #rrggbb.');
      }
      if (
        !Number.isFinite(g.height) ||
        g.height < MIN_BORDER_GROOVE_HEIGHT_PX ||
        g.height > MAX_BORDER_GROOVE_HEIGHT_PX
      ) {
        errors.push(
          `Высота полосы-паза должна быть от ${MIN_BORDER_GROOVE_HEIGHT_PX} до ${MAX_BORDER_GROOVE_HEIGHT_PX} px.`
        );
      }
    }
    if (draft.boardParts.pointSlots) {
      const p = draft.boardParts.pointSlots;
      if (p.color && !HEX_COLOR_RE.test(p.color.trim())) {
        errors.push('Цвет лунок (пунктов 1–6) должен быть в формате #rrggbb.');
      }
      if (
        !Number.isFinite(p.height) ||
        p.height < MIN_POINT_SLOTS_HEIGHT ||
        p.height > MAX_POINT_SLOTS_HEIGHT
      ) {
        errors.push(
          `Высота лунок (пунктов 1–6) должна быть от ${MIN_POINT_SLOTS_HEIGHT} до ${MAX_POINT_SLOTS_HEIGHT}%.`
        );
      }
    }
  }
  if (category === 'checkers' && draft.checkerParts) {
    if (draft.checkerParts.whiteImageUrl && !isValidPartImageUrl(draft.checkerParts.whiteImageUrl, 'checker')) {
      errors.push('Белая фишка: некорректный формат или превышен размер (PNG/WEBP до 160 КБ).');
    }
    if (draft.checkerParts.blackImageUrl && !isValidPartImageUrl(draft.checkerParts.blackImageUrl, 'checker')) {
      errors.push('Чёрная фишка: некорректный формат или превышен размер (PNG/WEBP до 160 КБ).');
    }
  }
  if (category === 'dice' && draft.diceParts) {
    for (const faceKey of DICE_FACE_KEYS) {
      const wUrl = draft.diceParts.whiteFaces?.[faceKey];
      const bUrl = draft.diceParts.blackFaces?.[faceKey];
      if (wUrl && !isValidPartImageUrl(wUrl, 'dice_face')) {
        errors.push(`Белые зары (грань ${faceKey}): некорректный формат или превышен размер (PNG/WEBP до 64 КБ).`);
      }
      if (bUrl && !isValidPartImageUrl(bUrl, 'dice_face')) {
        errors.push(`Чёрные зары (грань ${faceKey}): некорректный формат или превышен размер (PNG/WEBP до 64 КБ).`);
      }
    }
  }

  const totalBytes = estimateSkinPartsPayloadBytes({
    previewImageUrl,
    boardParts: category === 'board' ? draft.boardParts : undefined,
    checkerParts: category === 'checkers' ? draft.checkerParts : undefined,
    diceParts: category === 'dice' ? draft.diceParts : undefined,
  });
  if (totalBytes > MAX_TOTAL_SKIN_PARTS_BYTES) {
    errors.push(
      `Суммарный размер изображений скина (${Math.round(totalBytes / 1024)} КБ) превышает лимит Firestore (${Math.round(MAX_TOTAL_SKIN_PARTS_BYTES / 1024)} КБ). Уменьшите размер файлов.`
    );
  }

  if (errors.length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  const builtIn = SKIN_CATALOG.find((s) => s.id === id);
  const sanitized: SkinCatalogItem = {
    id,
    category,
    name,
    description,
    priceCoins: Math.trunc(priceNum),
    currency: 'coins',
    isActive: Boolean(draft.isActive),
    sortOrder: Math.trunc(sortNum),
    isDefault: draft.isDefault ?? builtIn?.isDefault ?? false,
    isCustom: !builtIn,
  };

  if (previewImageUrl) {
    sanitized.previewImageUrl = previewImageUrl;
  }

  if (category === 'board') {
    const patch = sanitizeColorPatch(
      draft.boardPatch as Record<string, unknown> | undefined,
      BOARD_PATCH_KEYS
    ) as SkinCatalogItem['boardPatch'];
    if (patch) sanitized.boardPatch = patch;
    const boardParts = sanitizeBoardParts(draft.boardParts);
    if (boardParts) sanitized.boardParts = boardParts;
    if (
      Array.isArray(draft.previewSwatches) &&
      draft.previewSwatches.length === 3 &&
      draft.previewSwatches.every((c) => typeof c === 'string' && HEX_COLOR_RE.test(c.trim()))
    ) {
      sanitized.previewSwatches = [
        draft.previewSwatches[0].trim().toLowerCase(),
        draft.previewSwatches[1].trim().toLowerCase(),
        draft.previewSwatches[2].trim().toLowerCase(),
      ];
    } else if (patch?.frameColor && patch?.fieldColor && patch?.oddPointColor) {
      sanitized.previewSwatches = [patch.frameColor, patch.fieldColor, patch.oddPointColor];
    } else if (builtIn?.previewSwatches) {
      sanitized.previewSwatches = builtIn.previewSwatches;
    }
  } else if (category === 'checkers') {
    if (draft.checkerStyle && VALID_CHECKER_STYLES.includes(draft.checkerStyle)) {
      sanitized.checkerStyle = draft.checkerStyle;
    } else {
      sanitized.checkerStyle = builtIn?.checkerStyle ?? 'classic';
    }
    const colors = sanitizeColorPatch(
      draft.checkerColors as Record<string, unknown> | undefined,
      CHECKER_COLOR_KEYS
    ) as SkinCatalogItem['checkerColors'];
    if (colors) sanitized.checkerColors = colors;
    const checkerParts = sanitizeCheckerParts(draft.checkerParts);
    if (checkerParts) sanitized.checkerParts = checkerParts;
  } else if (category === 'dice') {
    if (draft.diceStyle && VALID_DICE_STYLES.includes(draft.diceStyle)) {
      sanitized.diceStyle = draft.diceStyle;
    } else {
      sanitized.diceStyle = builtIn?.diceStyle ?? 'classic';
    }
    const diceParts = sanitizeDiceParts(draft.diceParts);
    if (diceParts) sanitized.diceParts = diceParts;
  }

  return { valid: true, errors: [], sanitized };
}

export function sanitizeShopItemToCatalog(raw: unknown): SkinCatalogItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const category = obj.category as SkinCategory;
  if (!isValidSkinId(id) || !SKIN_CATEGORIES.includes(category)) return null;

  const builtIn = SKIN_CATALOG.find((s) => s.id === id);
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, MAX_SKIN_NAME_LEN)
      : builtIn?.name ?? id;
  const description =
    typeof obj.description === 'string'
      ? obj.description.trim().slice(0, MAX_SKIN_DESC_LEN)
      : builtIn?.description ?? '';
  const priceCoins =
    typeof obj.priceCoins === 'number' &&
    Number.isInteger(obj.priceCoins) &&
    obj.priceCoins >= 0 &&
    obj.priceCoins <= MAX_SKIN_PRICE_COINS
      ? obj.priceCoins
      : builtIn?.priceCoins ?? 0;
  const isActive = typeof obj.isActive === 'boolean' ? obj.isActive : true;
  const sortOrder =
    typeof obj.sortOrder === 'number' &&
    Number.isInteger(obj.sortOrder) &&
    obj.sortOrder >= 0 &&
    obj.sortOrder <= MAX_SKIN_SORT_ORDER
      ? obj.sortOrder
      : 500;
  const rawPreviewUrl =
    typeof obj.previewImageUrl === 'string' ? obj.previewImageUrl.trim() : '';
  const previewImageUrl =
    rawPreviewUrl && isValidPreviewImageUrl(rawPreviewUrl, category)
      ? rawPreviewUrl
      : '';

  if (rawPreviewUrl && !previewImageUrl && typeof console !== 'undefined') {
    const prefix = rawPreviewUrl.slice(0, 32);
    console.warn('[skinShop] Dropped invalid previewImageUrl during sanitize:', {
      id,
      category,
      length: rawPreviewUrl.length,
      prefix: rawPreviewUrl.startsWith('data:') ? prefix : rawPreviewUrl.slice(0, 80),
      expected:
        category === 'board'
          ? 'https or PNG/WEBP/JPG data-url <= 180KB'
          : 'https or PNG/WEBP data-url <= 180KB (no JPG/SVG/GIF)',
    });
  }

  const item: SkinCatalogItem = {
    ...(builtIn ?? {}),
    id,
    category,
    name,
    description,
    priceCoins,
    currency: 'coins',
    isActive,
    sortOrder,
    isDefault: typeof obj.isDefault === 'boolean' ? obj.isDefault : Boolean(builtIn?.isDefault),
    isCustom: !builtIn,
  };

  if (previewImageUrl) {
    item.previewImageUrl = previewImageUrl;
  } else {
    delete item.previewImageUrl;
  }

  if (category === 'board') {
    const patch = sanitizeColorPatch(
      obj.boardPatch as Record<string, unknown> | undefined,
      BOARD_PATCH_KEYS
    ) as SkinCatalogItem['boardPatch'];
    if (patch) item.boardPatch = { ...(builtIn?.boardPatch ?? {}), ...patch };
    const boardParts = sanitizeBoardParts(obj.boardParts);
    if (boardParts) item.boardParts = boardParts;
    if (
      Array.isArray(obj.previewSwatches) &&
      obj.previewSwatches.length === 3 &&
      obj.previewSwatches.every((c) => typeof c === 'string' && HEX_COLOR_RE.test(c.trim()))
    ) {
      item.previewSwatches = [
        String(obj.previewSwatches[0]).trim().toLowerCase(),
        String(obj.previewSwatches[1]).trim().toLowerCase(),
        String(obj.previewSwatches[2]).trim().toLowerCase(),
      ];
    }
  } else if (category === 'checkers') {
    if (typeof obj.checkerStyle === 'string' && VALID_CHECKER_STYLES.includes(obj.checkerStyle as CheckerStyle)) {
      item.checkerStyle = obj.checkerStyle as CheckerStyle;
    }
    const colors = sanitizeColorPatch(
      obj.checkerColors as Record<string, unknown> | undefined,
      CHECKER_COLOR_KEYS
    ) as SkinCatalogItem['checkerColors'];
    if (colors) item.checkerColors = { ...(builtIn?.checkerColors ?? {}), ...colors };
    const checkerParts = sanitizeCheckerParts(obj.checkerParts);
    if (checkerParts) item.checkerParts = checkerParts;
  } else if (category === 'dice') {
    if (typeof obj.diceStyle === 'string' && VALID_DICE_STYLES.includes(obj.diceStyle as DiceStyle)) {
      item.diceStyle = obj.diceStyle as DiceStyle;
    }
    const diceParts = sanitizeDiceParts(obj.diceParts);
    if (diceParts) item.diceParts = diceParts;
  }

  if (typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs)) {
    item.updatedAtMs = obj.updatedAtMs;
  }

  return item;
}

export function mergeShopCatalog(
  dynamicItems: readonly SkinCatalogItem[],
  options?: { activeOnly?: boolean }
): SkinCatalogItem[] {
  const byId = new Map<string, SkinCatalogItem>();
  SKIN_CATALOG.forEach((base, idx) => {
    byId.set(base.id, {
      ...base,
      isActive: true,
      sortOrder: base.sortOrder ?? (idx + 1) * 10,
      isCustom: false,
    });
  });

  for (const dyn of dynamicItems) {
    const sanitized = sanitizeShopItemToCatalog(dyn);
    if (!sanitized) continue;
    byId.set(sanitized.id, sanitized);
  }

  const list = Array.from(byId.values()).sort((a, b) => {
    const sa = a.sortOrder ?? 999;
    const sb = b.sortOrder ?? 999;
    if (sa !== sb) return sa - sb;
    return a.name.localeCompare(b.name, 'ru');
  });

  if (options?.activeOnly) {
    return list.filter((item) => item.isActive !== false);
  }
  return list;
}

export const DEFAULT_EQUIPPED_SKINS: EquippedSkinsState = {
  board: 'board_nordic_wolf',
  checkers: 'checkers_nordic_wolf',
  dice: 'dice_nordic_wolf',
};

export const CREDIT_TO_COIN_EXCHANGE_RATE = 1; // 1 green credit -> 1 yellow coin
export const MIN_EXCHANGE_CREDITS = 10;
export const MAX_EXCHANGE_CREDITS = 100_000;
export const EXCHANGE_PRESETS = [100, 250, 500, 1000] as const;

export const SKIN_CATALOG: readonly SkinCatalogItem[] = [
  // Boards
  {
    id: 'board_nordic_wolf',
    category: 'board',
    name: 'Северный волк',
    description: 'Сланцевый дуб, перламутр и резные волки',
    priceCoins: 0,
    currency: 'coins',
    isDefault: true,
    boardPatch: {
      frameColor: '#2d3033',
      barColor: '#252729',
      grooveColor: '#191b1d',
      fieldColor: '#313438',
      evenPointColor: '#2b2d30',
      oddPointColor: '#d7d1c4',
      pointBorderColor: '#8d877c',
    },
    boardParts: {
      leftHalfImageUrl: '/assets/skins/wolf_board_left.webp',
      rightHalfImageUrl: '/assets/skins/wolf_board_right.webp',
      hideDefaultPoints: true,
      showTrianglesLayer: false,
      showCheckerGlow: true,
      checkerGlowColor: DEFAULT_CHECKER_GLOW_COLOR,
      checkerGlowIntensity: DEFAULT_CHECKER_GLOW_INTENSITY,
      showMoveBadges: false,
      barWidthPx: 26,
      barOffsetPx: 0,
      barColor: '#252729',
      barOpacity: 100,
    },
    previewSwatches: ['#2d3033', '#d7d1c4', '#464b4f'],
  },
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
    },
    previewSwatches: ['#4c161b', '#cbb092', '#8d302b'],
  },

  // Checkers
  {
    id: 'checkers_nordic_wolf',
    category: 'checkers',
    name: 'Северный волк',
    description: 'Обсидиан с бронзой и перламутр с серебром',
    priceCoins: 0,
    currency: 'coins',
    isDefault: true,
    checkerStyle: 'premium',
    checkerColors: {
      whiteCheckerColor: '#ede4cf',
      whiteCheckerInnerColor: '#dfd3b7',
      blackCheckerColor: '#242322',
      blackCheckerInnerColor: '#151413',
    },
    checkerParts: {
      whiteImageUrl: '/assets/skins/wolf_checker_white.webp',
      blackImageUrl: '/assets/skins/wolf_checker_black.webp',
    },
  },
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
    id: 'dice_nordic_wolf',
    category: 'dice',
    name: 'Кельтские зары',
    description: 'Эбен с золотыми точками и кость с узором',
    priceCoins: 0,
    currency: 'coins',
    isDefault: true,
    diceStyle: 'dark_gold',
    diceParts: {
      whiteFaces: {
        '1': '/assets/skins/wolf_die_white_1.webp',
        '2': '/assets/skins/wolf_die_white_2.webp',
        '3': '/assets/skins/wolf_die_white_3.webp',
        '4': '/assets/skins/wolf_die_white_4.webp',
        '5': '/assets/skins/wolf_die_white_5.webp',
        '6': '/assets/skins/wolf_die_white_6.webp',
      },
      blackFaces: {
        '1': '/assets/skins/wolf_die_black_1.webp',
        '2': '/assets/skins/wolf_die_black_2.webp',
        '3': '/assets/skins/wolf_die_black_3.webp',
        '4': '/assets/skins/wolf_die_black_4.webp',
        '5': '/assets/skins/wolf_die_black_5.webp',
        '6': '/assets/skins/wolf_die_black_6.webp',
      },
    },
  },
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

export function getSkinCatalogItem(
  skinId: string,
  catalog: readonly SkinCatalogItem[] = SKIN_CATALOG
): SkinCatalogItem | null {
  return (
    catalog.find((item) => item.id === skinId) ??
    (catalog !== SKIN_CATALOG ? SKIN_CATALOG.find((item) => item.id === skinId) ?? null : null)
  );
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

export function formatCreditsAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function formatStakeStepLabel(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.trunc(amount)) : 0;
  if (safe >= 1000 && safe % 1000 === 0) {
    return `${safe / 1000}K`;
  }
  return String(safe);
}

export interface SkinPurchaseCheckResult {
  allowed: boolean;
  reasonCode:
    | 'ok'
    | 'not_found'
    | 'inactive'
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
  catalog?: readonly SkinCatalogItem[];
}): SkinPurchaseCheckResult {
  const item = getSkinCatalogItem(params.skinId, params.catalog ?? SKIN_CATALOG);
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

  if (item.isActive === false) {
    return {
      allowed: false,
      reasonCode: 'inactive',
      message: 'Этот товар временно скрыт из магазина.',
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
  ownedSkinIds: ReadonlySet<string> | readonly string[],
  catalog: readonly SkinCatalogItem[] = SKIN_CATALOG
): BoardThemeConfig {
  const ownedSet =
    ownedSkinIds instanceof Set ? ownedSkinIds : new Set(ownedSkinIds);
  let next: BoardThemeConfig = { ...baseTheme };

  const boardSkin = getSkinCatalogItem(equipped.board, catalog);
  if (
    boardSkin &&
    boardSkin.category === 'board' &&
    boardSkin.boardPatch &&
    (boardSkin.isDefault || boardSkin.priceCoins === 0 || ownedSet.has(boardSkin.id))
  ) {
    const preserveFrameColor = boardSkin.id !== 'board_nordic_wolf';
    next = {
      ...next,
      ...boardSkin.boardPatch,
      // Outer board frame stays constant for custom skins; built-in Nordic Wolf matches its slate wood case
      frameColor: preserveFrameColor
        ? baseTheme.frameColor
        : boardSkin.boardPatch.frameColor ?? baseTheme.frameColor,
      // Board skins never override the global app UI theme colors
      appBgColor: baseTheme.appBgColor,
      panelBgColor: baseTheme.panelBgColor,
      accentColor: baseTheme.accentColor,
    };
  }

  const checkerSkin = getSkinCatalogItem(equipped.checkers, catalog);
  if (
    checkerSkin &&
    checkerSkin.category === 'checkers' &&
    (checkerSkin.isDefault || checkerSkin.priceCoins === 0 || ownedSet.has(checkerSkin.id))
  ) {
    if (checkerSkin.checkerStyle) {
      next = { ...next, checkerStyle: checkerSkin.checkerStyle };
    }
    if (checkerSkin.checkerColors) {
      next = { ...next, ...checkerSkin.checkerColors };
    }
  }

  const diceSkin = getSkinCatalogItem(equipped.dice, catalog);
  if (
    diceSkin &&
    diceSkin.category === 'dice' &&
    diceSkin.diceStyle &&
    (diceSkin.isDefault || diceSkin.priceCoins === 0 || ownedSet.has(diceSkin.id))
  ) {
    next = { ...next, diceStyle: diceSkin.diceStyle };
  }

  return next;
}

export interface ActiveSkinAssets {
  boardId: string;
  boardImageUrl?: string;
  boardLeftImageUrl?: string;
  boardRightImageUrl?: string;
  boardTrianglesImageUrl?: string;
  boardHideDefaultPoints?: boolean;
  boardShowTrianglesLayer?: boolean;
  boardShowCheckerGlow?: boolean;
  boardCheckerGlowColor?: string;
  boardCheckerGlowIntensity?: number;
  boardShowMoveBadges?: boolean;
  boardBarWidthPx?: number;
  boardBarOffsetPx?: number;
  boardBarColor?: string;
  boardBarOpacity?: number;
  boardBorderGroove?: BoardBorderGrooveConfig;
  boardPointSlots?: BoardPointSlotsConfig;
  boardImageSource: string;
  boardSkippedReason?: 'not_found' | 'wrong_category' | 'not_owned';
  checkersId: string;
  checkerImageUrl?: string;
  checkerWhiteImageUrl?: string;
  checkerBlackImageUrl?: string;
  checkerImageSource: string;
  checkersSkippedReason?: 'not_found' | 'wrong_category' | 'not_owned';
  diceId: string;
  diceImageUrl?: string;
  diceWhiteFaces?: DiceFacesMap;
  diceBlackFaces?: DiceFacesMap;
  diceImageSource: string;
  diceSkippedReason?: 'not_found' | 'wrong_category' | 'not_owned';
}

export function describeSkinImageSource(url?: string | null): string {
  if (!url || !url.trim()) return 'preset';
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/')) {
    const mimeMatch = trimmed.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
    const mime = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/*';
    const approxBytes = Math.round(((trimmed.length - trimmed.indexOf(',') - 1) * 3) / 4);
    const kb = Math.max(1, Math.round(approxBytes / 1024));
    return `data-url:${mime} (${kb} KB)`;
  }
  if (trimmed.startsWith('/assets/skins/')) {
    return `asset:${trimmed.split('/').pop()}`;
  }
  if (trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      return `https://${parsed.host}${parsed.pathname.slice(0, 48)}`;
    } catch {
      return trimmed.slice(0, 64);
    }
  }
  return 'invalid';
}

function resolveCategoryAsset(
  category: SkinCategory,
  skinId: string,
  ownedSet: ReadonlySet<string>,
  catalog: readonly SkinCatalogItem[]
): {
  id: string;
  item: SkinCatalogItem | null;
  imageUrl?: string;
  source: string;
  skippedReason?: 'not_found' | 'wrong_category' | 'not_owned';
} {
  const item = getSkinCatalogItem(skinId, catalog);
  if (!item) {
    return {
      id: skinId,
      item: null,
      source: 'preset',
      skippedReason: 'not_found',
    };
  }
  if (item.category !== category) {
    return {
      id: skinId,
      item: null,
      source: 'preset',
      skippedReason: 'wrong_category',
    };
  }
  const usable = Boolean(item.isDefault || item.priceCoins === 0 || ownedSet.has(item.id));
  if (!usable) {
    return {
      id: skinId,
      item: null,
      source: 'preset',
      skippedReason: 'not_owned',
    };
  }
  const rawUrl = item.previewImageUrl?.trim();
  if (rawUrl && isValidPreviewImageUrl(rawUrl, category)) {
    return {
      id: item.id,
      item,
      imageUrl: rawUrl,
      source: describeSkinImageSource(rawUrl),
    };
  }
  return {
    id: item.id,
    item,
    source: 'preset',
  };
}

export function resolveEquippedSkinAssets(
  equipped: EquippedSkinsState,
  ownedSkinIds: ReadonlySet<string> | readonly string[],
  catalog: readonly SkinCatalogItem[] = SKIN_CATALOG
): ActiveSkinAssets {
  const ownedSet =
    ownedSkinIds instanceof Set ? ownedSkinIds : new Set(ownedSkinIds);

  const board = resolveCategoryAsset('board', equipped.board, ownedSet, catalog);
  const checkers = resolveCategoryAsset('checkers', equipped.checkers, ownedSet, catalog);
  const dice = resolveCategoryAsset('dice', equipped.dice, ownedSet, catalog);

  const bp = board.item?.boardParts;
  const boardPartsSummary: string[] = [];
  if (bp?.leftHalfImageUrl) boardPartsSummary.push('L');
  if (bp?.rightHalfImageUrl) boardPartsSummary.push('R');
  if (bp?.trianglesLayerImageUrl) boardPartsSummary.push('T');
  const boardSource =
    boardPartsSummary.length > 0
      ? `parts:${boardPartsSummary.join('+')}`
      : board.source;

  const cp = checkers.item?.checkerParts;
  const checkerPartsSummary: string[] = [];
  if (cp?.whiteImageUrl) checkerPartsSummary.push('W');
  if (cp?.blackImageUrl) checkerPartsSummary.push('B');
  const checkerSource =
    checkerPartsSummary.length > 0
      ? `parts:${checkerPartsSummary.join('+')}`
      : checkers.source;

  const dp = dice.item?.diceParts;
  const wFacesCount = dp?.whiteFaces ? Object.keys(dp.whiteFaces).length : 0;
  const bFacesCount = dp?.blackFaces ? Object.keys(dp.blackFaces).length : 0;
  const diceSource =
    wFacesCount > 0 || bFacesCount > 0
      ? `faces:W${wFacesCount}/6+B${bFacesCount}/6`
      : dice.source;

  return {
    boardId: board.id,
    boardImageUrl: board.imageUrl,
    boardLeftImageUrl: bp?.leftHalfImageUrl,
    boardRightImageUrl: bp?.rightHalfImageUrl,
    boardTrianglesImageUrl: bp?.trianglesLayerImageUrl,
    boardHideDefaultPoints: bp?.hideDefaultPoints,
    boardShowTrianglesLayer: bp?.showTrianglesLayer,
    boardShowCheckerGlow: bp?.showCheckerGlow,
    boardCheckerGlowColor: bp?.checkerGlowColor,
    boardCheckerGlowIntensity: bp?.checkerGlowIntensity,
    boardShowMoveBadges: bp?.showMoveBadges,
    boardBarWidthPx: bp?.barWidthPx,
    boardBarOffsetPx: bp?.barOffsetPx,
    boardBarColor: bp?.barColor,
    boardBarOpacity: bp?.barOpacity,
    boardBorderGroove: bp?.borderGroove,
    boardPointSlots: bp?.pointSlots,
    boardImageSource: boardSource,
    ...(board.skippedReason ? { boardSkippedReason: board.skippedReason } : {}),
    checkersId: checkers.id,
    checkerImageUrl: checkers.imageUrl,
    checkerWhiteImageUrl: cp?.whiteImageUrl,
    checkerBlackImageUrl: cp?.blackImageUrl,
    checkerImageSource: checkerSource,
    ...(checkers.skippedReason ? { checkersSkippedReason: checkers.skippedReason } : {}),
    diceId: dice.id,
    diceImageUrl: dice.imageUrl,
    diceWhiteFaces: dp?.whiteFaces,
    diceBlackFaces: dp?.blackFaces,
    diceImageSource: diceSource,
    ...(dice.skippedReason ? { diceSkippedReason: dice.skippedReason } : {}),
  };
}

