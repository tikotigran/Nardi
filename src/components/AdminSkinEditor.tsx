import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Coins,
  Copy,
  Dices,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { buildThemePreviewBoardState } from '../game/boardTheme';
import {
  ActiveSkinAssets,
  BORDER_GROOVE_PRESETS,
  BoardBorderGrooveConfig,
  BoardPointSlotsConfig,
  BoardSkinParts,
  CHECKER_GLOW_PRESETS,
  CheckerSkinParts,
  DEFAULT_BORDER_GROOVE_COLOR,
  DEFAULT_BORDER_GROOVE_HEIGHT_PX,
  DEFAULT_CHECKER_GLOW_COLOR,
  DEFAULT_CHECKER_GLOW_INTENSITY,
  DEFAULT_POINT_SLOTS_COLOR,
  DEFAULT_POINT_SLOTS_HEIGHT,
  DICE_FACE_KEYS,
  DiceFaceKey,
  DiceFacesMap,
  DiceSkinParts,
  MAX_BAR_OFFSET_PX,
  MAX_BAR_WIDTH_PX,
  MAX_BOARD_PART_DATA_URL_LEN,
  MAX_BORDER_GROOVE_HEIGHT_PX,
  MAX_CHECKER_PART_DATA_URL_LEN,
  MAX_DICE_FACE_DATA_URL_LEN,
  MAX_POINT_SLOTS_HEIGHT,
  MAX_PREVIEW_FILE_BYTES,
  MAX_SKIN_DESC_LEN,
  MAX_SKIN_NAME_LEN,
  MAX_SKIN_PRICE_COINS,
  MAX_TOTAL_SKIN_PARTS_BYTES,
  MIN_BAR_OFFSET_PX,
  MIN_BAR_WIDTH_PX,
  MIN_BORDER_GROOVE_HEIGHT_PX,
  MIN_POINT_SLOTS_HEIGHT,
  SkinCatalogItem,
  SkinItemDraft,
  estimateSkinPartsPayloadBytes,
  formatShopCoins,
  isValidPartImageUrl,
  slugifySkinId,
  validatePartAspectRatio,
} from '../game/skinShop';
import {
  BoardThemeConfig,
  CheckerStyle,
  DiceStyle,
  GameState,
  MoveOption,
  MoveStep,
  Player,
  SkinCategory,
} from '../game/types';
import { BackgammonBoard } from './BackgammonBoard';
import { SkinThumbnail } from './SkinShopModal';

interface AdminSkinEditorProps {
  draft: SkinItemDraft;
  isEditing: boolean;
  idManuallyEdited: boolean;
  baseTheme: BoardThemeConfig;
  busy: boolean;
  error: string | null;
  onChangeDraft: (updater: (prev: SkinItemDraft) => SkinItemDraft) => void;
  onToggleIdManual: (manual: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

type PartKind = 'board_half' | 'board_triangles' | 'checker' | 'dice_face';

const NOOP = () => {};
const EMPTY_STEPS: MoveStep[] = [];
const EMPTY_OPTIONS: MoveOption[] = [];
const PREVIEW_HIGHLIGHT_STEPS: MoveStep[] = [
  { from: 6, to: 3, dieValue: 3, dieSlotIndex: 1, isHit: false },
  { from: 24, to: 18, dieValue: 6, dieSlotIndex: 0, isHit: false },
];
const PREVIEW_HIGHLIGHT_OPTIONS: MoveOption[] = [
  {
    from: 6,
    to: 3,
    steps: [{ from: 6, to: 3, dieValue: 3, dieSlotIndex: 1, isHit: false }],
    totalDieValue: 3,
    hitsCount: 0,
  },
];

const CHECKER_STYLE_OPTIONS: readonly { value: CheckerStyle; label: string }[] = [
  { value: 'classic', label: 'Классика' },
  { value: 'smooth', label: 'Гладкие' },
  { value: 'premium', label: 'Премиум-рельеф' },
];

const DICE_STYLE_OPTIONS: readonly { value: DiceStyle; label: string }[] = [
  { value: 'classic', label: 'Классические' },
  { value: 'dark_gold', label: 'Чёрное золото' },
  { value: 'tactile_3d', label: 'Объёмные 3D' },
];

const PART_SPECS: Record<
  PartKind,
  {
    allowedMimes: readonly string[];
    allowedExts: readonly string[];
    accept: string;
    preserveAlpha: boolean;
    maxW: number;
    maxH: number;
    maxDataLen: number;
    formatLabel: string;
    targetLabel: string;
  }
> = {
  board_half: {
    allowedMimes: ['image/png', 'image/webp', 'image/jpeg'],
    allowedExts: ['.png', '.webp', '.jpg', '.jpeg'],
    accept: 'image/png,image/webp,image/jpeg,.png,.webp,.jpg,.jpeg',
    preserveAlpha: false,
    maxW: 480,
    maxH: 640,
    maxDataLen: MAX_BOARD_PART_DATA_URL_LEN,
    formatLabel: 'PNG, WEBP, JPG',
    targetLabel: 'до 180 КБ, ratio 0.35–2.2',
  },
  board_triangles: {
    allowedMimes: ['image/png', 'image/webp'],
    allowedExts: ['.png', '.webp'],
    accept: 'image/png,image/webp,.png,.webp',
    preserveAlpha: true,
    maxW: 640,
    maxH: 480,
    maxDataLen: MAX_BOARD_PART_DATA_URL_LEN,
    formatLabel: 'PNG/WEBP (с прозрачностью)',
    targetLabel: 'до 180 КБ, ratio 0.8–3.0',
  },
  checker: {
    allowedMimes: ['image/png', 'image/webp'],
    allowedExts: ['.png', '.webp'],
    accept: 'image/png,image/webp,.png,.webp',
    preserveAlpha: true,
    maxW: 192,
    maxH: 192,
    maxDataLen: MAX_CHECKER_PART_DATA_URL_LEN,
    formatLabel: 'PNG/WEBP (с прозрачностью)',
    targetLabel: 'квадрат, до 160 КБ',
  },
  dice_face: {
    allowedMimes: ['image/png', 'image/webp'],
    allowedExts: ['.png', '.webp'],
    accept: 'image/png,image/webp,.png,.webp',
    preserveAlpha: true,
    maxW: 128,
    maxH: 128,
    maxDataLen: MAX_DICE_FACE_DATA_URL_LEN,
    formatLabel: 'PNG/WEBP (с прозрачностью)',
    targetLabel: 'квадрат, до 64 КБ',
  },
};

function validatePartFileMeta(
  kind: PartKind,
  file: { name: string; type: string; size: number }
): { valid: boolean; error: string | null } {
  const spec = PART_SPECS[kind];
  const lowerName = (file.name ?? '').trim().toLowerCase();
  const lowerType = (file.type ?? '').trim().toLowerCase();

  if (lowerType.includes('svg') || lowerName.endsWith('.svg') || lowerName.endsWith('.svgz')) {
    return { valid: false, error: `Формат SVG запрещён. Допустимо: ${spec.formatLabel}.` };
  }
  if (lowerType === 'image/gif' || lowerName.endsWith('.gif')) {
    return { valid: false, error: `Формат GIF не поддерживается. Допустимо: ${spec.formatLabel}.` };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, error: 'Файл пустой или повреждён.' };
  }
  if (file.size > MAX_PREVIEW_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(2);
    return {
      valid: false,
      error: `Файл слишком большой (${mb} МБ). Максимум до сжатия — 1 МБ.`,
    };
  }
  const extAllowed = spec.allowedExts.some((ext) => lowerName.endsWith(ext));
  const mimeAllowed = spec.allowedMimes.includes(lowerType);
  if (lowerType) {
    if (!lowerType.startsWith('image/')) {
      return { valid: false, error: `Выбран не файл изображения. Допустимо: ${spec.formatLabel}.` };
    }
    if (!mimeAllowed) {
      return {
        valid: false,
        error: spec.preserveAlpha
          ? 'Разрешены только PNG и WEBP (JPG не поддерживает прозрачность).'
          : `Разрешены только ${spec.formatLabel}.`,
      };
    }
  } else if (!extAllowed) {
    return { valid: false, error: `Неподдерживаемый формат. Допустимо: ${spec.formatLabel}.` };
  }
  if (lowerName && lowerName.includes('.') && !extAllowed) {
    return { valid: false, error: `Допустимые расширения: ${spec.allowedExts.join(', ')}.` };
  }
  return { valid: true, error: null };
}

function compressPartImageToDataUrl(
  img: HTMLImageElement,
  kind: PartKind,
  sourceMime: string
): { dataUrl: string; formatLabel: string } {
  const spec = PART_SPECS[kind];
  const normalizedMime = sourceMime.toLowerCase();

  const renderAtScale = (
    maxW: number,
    maxH: number,
    outputMime: 'image/png' | 'image/webp' | 'image/jpeg',
    quality?: number
  ): string => {
    const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не удалось подготовить холст для сжатия изображения.');
    }
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return quality !== undefined
      ? canvas.toDataURL(outputMime, quality)
      : canvas.toDataURL(outputMime);
  };

  const candidates: Array<() => string> = spec.preserveAlpha
    ? [
        () => renderAtScale(spec.maxW, spec.maxH, 'image/webp', 0.86),
        () => renderAtScale(spec.maxW, spec.maxH, 'image/webp', 0.72),
        () =>
          renderAtScale(
            Math.round(spec.maxW * 0.82),
            Math.round(spec.maxH * 0.82),
            'image/webp',
            0.66
          ),
        () => renderAtScale(spec.maxW, spec.maxH, 'image/png'),
        () =>
          renderAtScale(
            Math.round(spec.maxW * 0.75),
            Math.round(spec.maxH * 0.75),
            'image/png'
          ),
      ]
    : [
        ...(normalizedMime === 'image/png'
          ? [() => renderAtScale(spec.maxW, spec.maxH, 'image/png')]
          : []),
        () => renderAtScale(spec.maxW, spec.maxH, 'image/webp', 0.84),
        () => renderAtScale(spec.maxW, spec.maxH, 'image/webp', 0.68),
        () =>
          renderAtScale(
            Math.round(spec.maxW * 0.78),
            Math.round(spec.maxH * 0.78),
            'image/jpeg',
            0.78
          ),
        () =>
          renderAtScale(
            Math.round(spec.maxW * 0.65),
            Math.round(spec.maxH * 0.65),
            'image/jpeg',
            0.68
          ),
      ];

  let last = '';
  for (const run of candidates) {
    const dataUrl = run();
    if (spec.preserveAlpha && dataUrl.startsWith('data:image/jpeg')) {
      continue;
    }
    if (!dataUrl.startsWith('data:image/')) continue;
    last = dataUrl;
    if (dataUrl.length <= spec.maxDataLen) {
      break;
    }
  }

  return {
    dataUrl: last,
    formatLabel: last.startsWith('data:image/webp')
      ? 'WEBP'
      : last.startsWith('data:image/png')
      ? 'PNG'
      : 'JPG',
  };
}

function processPartFile(
  file: File,
  kind: PartKind,
  onSuccess: (dataUrl: string, summary: string) => void,
  onError: (message: string) => void
): void {
  const metaCheck = validatePartFileMeta(kind, {
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (!metaCheck.valid) {
    onError(metaCheck.error ?? 'Неподходящий файл.');
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = typeof reader.result === 'string' ? reader.result : '';
    if (!dataUrl) {
      onError('Не удалось прочитать файл изображения.');
      return;
    }
    const img = new Image();
    img.onload = () => {
      const ratioCheck = validatePartAspectRatio(kind, img.naturalWidth, img.naturalHeight);
      if (!ratioCheck.valid) {
        onError(ratioCheck.error ?? 'Неподходящие пропорции изображения.');
        return;
      }
      try {
        const { dataUrl: compressed, formatLabel } = compressPartImageToDataUrl(
          img,
          kind,
          file.type || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/webp')
        );
        const spec = PART_SPECS[kind];
        if (!compressed || compressed.length > spec.maxDataLen) {
          onError(
            `После сжатия файл слишком большой (${Math.round((compressed?.length ?? 0) / 1024)} КБ, лимит ${Math.round(spec.maxDataLen / 1000)} КБ).`
          );
          return;
        }
        if (!isValidPartImageUrl(compressed, kind)) {
          onError(`Формат сжатого файла не соответствует требованиям (${spec.formatLabel}).`);
          return;
        }
        onSuccess(
          compressed,
          `OK: ${formatLabel}, ${img.naturalWidth}×${img.naturalHeight} → ${Math.max(1, Math.round(compressed.length / 1024))} КБ`
        );
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Ошибка обработки изображения.');
      }
    };
    img.onerror = () => {
      onError('Файл повреждён или не является корректным изображением.');
    };
    img.src = dataUrl;
  };
  reader.readAsDataURL(file);
}

interface UploadSlotCardProps {
  label: string;
  hint: string;
  kind: PartKind;
  value?: string;
  aspectClass?: string;
  testId: string;
  onUpload: (dataUrl: string, summary: string) => void;
  onClear: () => void;
  onFeedback: (msg: string, isError: boolean) => void;
}

const UploadSlotCard: React.FC<UploadSlotCardProps> = ({
  label,
  hint,
  kind,
  value,
  aspectClass = 'aspect-square',
  testId,
  onUpload,
  onClear,
  onFeedback,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const spec = PART_SPECS[kind];

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    processPartFile(
      file,
      kind,
      (dataUrl, summary) => {
        onUpload(dataUrl, summary);
        onFeedback(`${label}: ${summary}`, false);
      },
      (err) => {
        onFeedback(`${label}: ${err}`, true);
      }
    );
  };

  return (
    <div
      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 flex flex-col gap-2"
      data-testid={testId}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-semibold text-[var(--color-text)] truncate">
          {label}
        </span>
        {value && (
          <button
            type="button"
            onClick={onClear}
            title="Удалить файл"
            data-testid={`${testId}-clear`}
            className="p-0.5 rounded text-rose-300/80 hover:text-rose-200 hover:bg-rose-950/50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        data-testid={`${testId}-trigger`}
        className={`relative w-full ${aspectClass} max-h-32 rounded-lg border border-dashed ${
          value
            ? 'border-emerald-500/50 bg-[#1a120c]'
            : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] hover:border-[var(--color-accent)]'
        } overflow-hidden flex items-center justify-center transition cursor-pointer`}
      >
        {value ? (
          <img
            src={value}
            alt={label}
            className="w-full h-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 px-2 text-center">
            <Upload className="w-4 h-4 text-[var(--color-text-muted)]" />
            <span className="text-[10px] text-[var(--color-text-muted)] leading-tight">
              Загрузить
            </span>
          </div>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={spec.accept}
        onChange={handleFile}
        data-testid={`${testId}-input`}
        className="hidden"
      />

      <span className="text-[9px] text-[var(--color-text-dim)] leading-tight">
        {hint}
      </span>
    </div>
  );
};

export const AdminSkinEditor: React.FC<AdminSkinEditorProps> = ({
  draft,
  isEditing,
  idManuallyEdited,
  baseTheme,
  busy,
  error,
  onChangeDraft,
  onToggleIdManual,
  onSubmit,
  onCancel,
}) => {
  const [partFeedback, setPartFeedback] = useState<{ msg: string; isError: boolean } | null>(null);
  const [diceEditSide, setDiceEditSide] = useState<Player>('white');
  const [previewSide, setPreviewSide] = useState<Player>('white');
  const [previewDiceRolling, setPreviewDiceRolling] = useState(false);
  const [previewDiceNonce, setPreviewDiceNonce] = useState(0);
  const [previewShowHighlight, setPreviewShowHighlight] = useState(true);
  const [previewState, setPreviewState] = useState<GameState>(() =>
    buildThemePreviewBoardState()
  );
  const rollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rollTimerRef.current !== null) {
        window.clearTimeout(rollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setPartFeedback(null);
  }, [draft.category]);

  const handleFeedback = (msg: string, isError: boolean) => {
    setPartFeedback({ msg, isError });
  };

  const payloadBytes = useMemo(
    () =>
      estimateSkinPartsPayloadBytes({
        previewImageUrl: draft.previewImageUrl,
        boardParts: draft.category === 'board' ? draft.boardParts : undefined,
        checkerParts: draft.category === 'checkers' ? draft.checkerParts : undefined,
        diceParts: draft.category === 'dice' ? draft.diceParts : undefined,
      }),
    [draft]
  );
  const payloadKb = Math.round(payloadBytes / 1024);
  const maxKb = Math.round(MAX_TOTAL_SKIN_PARTS_BYTES / 1024);
  const payloadPercent = Math.min(100, Math.round((payloadBytes / MAX_TOTAL_SKIN_PARTS_BYTES) * 100));
  const payloadOverLimit = payloadBytes > MAX_TOTAL_SKIN_PARTS_BYTES;

  const updateBoardParts = (patch: Partial<BoardSkinParts>) => {
    onChangeDraft((prev) => ({
      ...prev,
      boardParts: { ...(prev.boardParts ?? {}), ...patch },
    }));
  };

  const updateCheckerParts = (patch: Partial<CheckerSkinParts>) => {
    onChangeDraft((prev) => ({
      ...prev,
      checkerParts: { ...(prev.checkerParts ?? {}), ...patch },
    }));
  };

  const updateDiceFace = (side: Player, face: DiceFaceKey, dataUrl: string | undefined) => {
    onChangeDraft((prev) => {
      const currentParts: DiceSkinParts = prev.diceParts ?? {};
      const key = side === 'white' ? 'whiteFaces' : 'blackFaces';
      const nextMap: DiceFacesMap = { ...(currentParts[key] ?? {}) };
      if (dataUrl) {
        nextMap[face] = dataUrl;
      } else {
        delete nextMap[face];
      }
      return {
        ...prev,
        diceParts: {
          ...currentParts,
          [key]: Object.keys(nextMap).length > 0 ? nextMap : undefined,
        },
      };
    });
  };

  const copyDiceSetToOther = () => {
    const srcKey = diceEditSide === 'white' ? 'whiteFaces' : 'blackFaces';
    const dstKey = diceEditSide === 'white' ? 'blackFaces' : 'whiteFaces';
    const srcMap = draft.diceParts?.[srcKey];
    if (!srcMap || Object.keys(srcMap).length === 0) {
      handleFeedback('Исходный набор пуст — нечего копировать.', true);
      return;
    }
    onChangeDraft((prev) => ({
      ...prev,
      diceParts: {
        ...(prev.diceParts ?? {}),
        [dstKey]: { ...srcMap },
      },
    }));
    handleFeedback(
      `Скопировано в ${diceEditSide === 'white' ? 'чёрные' : 'белые'} зары.`,
      false
    );
  };

  const clearDiceSet = () => {
    const key = diceEditSide === 'white' ? 'whiteFaces' : 'blackFaces';
    onChangeDraft((prev) => ({
      ...prev,
      diceParts: {
        ...(prev.diceParts ?? {}),
        [key]: undefined,
      },
    }));
    handleFeedback(
      `Набор «${diceEditSide === 'white' ? 'Белые' : 'Чёрные'}» очищен.`,
      false
    );
  };

  const updateField = <K extends keyof SkinItemDraft>(key: K, value: SkinItemDraft[K]) => {
    onChangeDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (!isEditing && !idManuallyEdited && (key === 'name' || key === 'category')) {
        const nextCat = (key === 'category' ? value : prev.category) as SkinCategory;
        const nextName = String(key === 'name' ? value : prev.name);
        if (nextName.trim()) {
          next.id = slugifySkinId(nextCat, nextName);
        }
      }
      return next;
    });
  };

  const handleTestDiceRoll = () => {
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    setPreviewState((prev) => ({
      ...prev,
      currentPlayer: previewSide,
      turnPhase: 'moving',
      dice: [d1, d2],
      diceSlots: [
        { value: d1, used: false },
        { value: d2, used: false },
      ],
    }));
    setPreviewDiceRolling(true);
    setPreviewDiceNonce((n) => n + 1);
    if (rollTimerRef.current !== null) {
      window.clearTimeout(rollTimerRef.current);
    }
    rollTimerRef.current = window.setTimeout(() => {
      setPreviewDiceRolling(false);
    }, 760);
  };

  const switchPreviewSide = (side: Player) => {
    setPreviewSide(side);
    setPreviewState((prev) => ({
      ...prev,
      currentPlayer: side,
    }));
  };

  // Build live preview theme & skinAssets (outer frameColor is ALWAYS pinned to baseTheme.frameColor!)
  const livePreviewTheme = useMemo<BoardThemeConfig>(() => {
    let next: BoardThemeConfig = { ...baseTheme };
    if (draft.category === 'board' && draft.boardPatch) {
      next = {
        ...next,
        ...draft.boardPatch,
        frameColor: baseTheme.frameColor,
        appBgColor: baseTheme.appBgColor,
        panelBgColor: baseTheme.panelBgColor,
        accentColor: baseTheme.accentColor,
      };
    }
    if (draft.category === 'checkers') {
      if (draft.checkerStyle) next = { ...next, checkerStyle: draft.checkerStyle };
      if (draft.checkerColors) next = { ...next, ...draft.checkerColors };
    }
    if (draft.category === 'dice' && draft.diceStyle) {
      next = { ...next, diceStyle: draft.diceStyle };
    }
    return next;
  }, [baseTheme, draft]);

  const liveSkinAssets = useMemo<ActiveSkinAssets>(() => {
    const bp = draft.category === 'board' ? draft.boardParts : undefined;
    const cp = draft.category === 'checkers' ? draft.checkerParts : undefined;
    const dp = draft.category === 'dice' ? draft.diceParts : undefined;
    return {
      boardId: draft.category === 'board' ? draft.id || 'preview_board' : 'board_default',
      boardImageUrl: draft.category === 'board' ? draft.previewImageUrl || undefined : undefined,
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
      boardImageSource: 'preview',
      checkersId: draft.category === 'checkers' ? draft.id || 'preview_checkers' : 'checkers_classic',
      checkerImageUrl: draft.category === 'checkers' ? draft.previewImageUrl || undefined : undefined,
      checkerWhiteImageUrl: cp?.whiteImageUrl,
      checkerBlackImageUrl: cp?.blackImageUrl,
      checkerImageSource: 'preview',
      diceId: draft.category === 'dice' ? draft.id || 'preview_dice' : 'dice_classic',
      diceImageUrl: draft.category === 'dice' ? draft.previewImageUrl || undefined : undefined,
      diceWhiteFaces: dp?.whiteFaces,
      diceBlackFaces: dp?.blackFaces,
      diceImageSource: 'preview',
    };
  }, [draft]);

  const livePreviewItem = useMemo<SkinCatalogItem>(
    () => ({
      id: draft.id || 'preview_skin',
      category: draft.category,
      name: draft.name.trim() || 'Название скина',
      description: draft.description.trim() || 'Краткое описание в одну строку',
      priceCoins: Math.max(0, Number.parseInt(String(draft.priceCoins || '0'), 10) || 0),
      currency: 'coins',
      isActive: draft.isActive,
      previewImageUrl: draft.previewImageUrl?.trim() || undefined,
      boardPatch: draft.boardPatch,
      boardParts: draft.boardParts,
      checkerParts: draft.checkerParts,
      diceParts: draft.diceParts,
      checkerStyle: draft.checkerStyle,
      checkerColors: draft.checkerColors,
      diceStyle: draft.diceStyle,
      previewSwatches: draft.previewSwatches,
    }),
    [draft]
  );

  const whiteDiceCount = Object.keys(draft.diceParts?.whiteFaces ?? {}).length;
  const blackDiceCount = Object.keys(draft.diceParts?.blackFaces ?? {}).length;
  const activeDiceMap =
    diceEditSide === 'white' ? draft.diceParts?.whiteFaces : draft.diceParts?.blackFaces;

  const barWidth = draft.boardParts?.barWidthPx ?? baseTheme.barWidthPx;
  const barOffset = draft.boardParts?.barOffsetPx ?? 0;
  const barColor = draft.boardParts?.barColor ?? baseTheme.barColor;
  const barOpacity = draft.boardParts?.barOpacity ?? 100;
  const showTrianglesLayer =
    draft.boardParts?.showTrianglesLayer !== undefined
      ? draft.boardParts.showTrianglesLayer
      : Boolean(draft.boardParts?.trianglesLayerImageUrl) || !draft.boardParts?.hideDefaultPoints;
  const showCheckerGlow =
    draft.boardParts?.showCheckerGlow !== undefined
      ? draft.boardParts.showCheckerGlow
      : true;
  const checkerGlowColor =
    draft.boardParts?.checkerGlowColor ?? DEFAULT_CHECKER_GLOW_COLOR;
  const checkerGlowIntensity =
    draft.boardParts?.checkerGlowIntensity ?? DEFAULT_CHECKER_GLOW_INTENSITY;
  const showMoveBadges = Boolean(draft.boardParts?.showMoveBadges);
  const grooveFallbackColor =
    draft.boardPatch?.grooveColor ?? baseTheme.grooveColor ?? DEFAULT_BORDER_GROOVE_COLOR;
  const grooveFallbackHeight =
    baseTheme.railGrooveHeightPx ?? DEFAULT_BORDER_GROOVE_HEIGHT_PX;
  const borderGrooveEnabled =
    draft.boardParts?.borderGroove !== undefined
      ? draft.boardParts.borderGroove.enabled
      : baseTheme.showRailGroove;
  const borderGrooveColor =
    draft.boardParts?.borderGroove?.color ?? grooveFallbackColor;
  const borderGrooveHeight =
    draft.boardParts?.borderGroove?.height ?? grooveFallbackHeight;
  const updateBorderGroove = (patch: Partial<BoardBorderGrooveConfig>) => {
    updateBoardParts({
      borderGroove: {
        enabled: borderGrooveEnabled,
        color: borderGrooveColor,
        height: borderGrooveHeight,
        ...patch,
      },
    });
  };
  const pointSlotsFallbackColor =
    draft.boardPatch?.evenPointColor ?? baseTheme.evenPointColor ?? DEFAULT_POINT_SLOTS_COLOR;
  const pointSlotsEnabled =
    draft.boardParts?.pointSlots !== undefined
      ? draft.boardParts.pointSlots.enabled
      : showTrianglesLayer;
  const pointSlotsColor =
    draft.boardParts?.pointSlots?.color ?? pointSlotsFallbackColor;
  const pointSlotsHeight =
    draft.boardParts?.pointSlots?.height ??
    baseTheme.triangleHeightPercent ??
    DEFAULT_POINT_SLOTS_HEIGHT;
  const [pointSlotsHexInput, setPointSlotsHexInput] = useState(pointSlotsColor);
  useEffect(() => {
    setPointSlotsHexInput(pointSlotsColor);
  }, [pointSlotsColor]);
  const updatePointSlots = (patch: Partial<BoardPointSlotsConfig>) => {
    updateBoardParts({
      pointSlots: {
        enabled: pointSlotsEnabled,
        color: pointSlotsColor,
        height: pointSlotsHeight,
        ...patch,
      },
    });
  };

  return (
    <form
      onSubmit={onSubmit}
      data-testid="admin-skin-editor"
      className="rounded-2xl border border-[var(--color-accent-border)] bg-[var(--color-surface-subtle)] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--color-border-subtle)]">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-[var(--color-text)]">
            {isEditing
              ? `Редактор скина: ${draft.id}`
              : 'Новый скин — сборка по частям с предпросмотром'}
          </h3>
          <p className="text-[11px] text-[var(--color-text-dim)] mt-0.5">
            Изменения видны справа в реальном времени. В магазин скин попадает только после нажатия «Сохранить».
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-1.5 rounded-lg border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
          aria-label="Закрыть редактор"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(360px,460px)_1fr] gap-5 items-start">
        {/* LEFT COLUMN: Controls & Part Uploaders */}
        <div className="space-y-4">
          {/* Basic Fields */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  Категория
                </label>
                <select
                  value={draft.category}
                  disabled={isEditing}
                  onChange={(e) => updateField('category', e.target.value as SkinCategory)}
                  data-testid="admin-shop-form-category"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] disabled:opacity-60 focus:outline-none focus:border-[var(--color-accent)]"
                >
                  <option value="board">Доски (нарды)</option>
                  <option value="checkers">Фишки (шашки)</option>
                  <option value="dice">Зары (кубики)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  Цена (жёлтые монеты)
                </label>
                <div className="relative">
                  <Coins className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-amber-400" />
                  <input
                    type="number"
                    min={0}
                    max={MAX_SKIN_PRICE_COINS}
                    step={1}
                    required
                    value={draft.priceCoins}
                    onChange={(e) => updateField('priceCoins', e.target.value)}
                    data-testid="admin-shop-form-price"
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                Название (до {MAX_SKIN_NAME_LEN} симв.)
              </label>
              <input
                type="text"
                maxLength={MAX_SKIN_NAME_LEN}
                required
                value={draft.name}
                onChange={(e) => updateField('name', e.target.value)}
                placeholder="Например: Сапфировый бархат"
                data-testid="admin-shop-form-name"
                className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_100px] gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  ID / ключ скина
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    required
                    readOnly={isEditing}
                    value={draft.id}
                    onChange={(e) => {
                      onToggleIdManual(true);
                      updateField('id', e.target.value);
                    }}
                    placeholder="board_sapphire_velvet"
                    data-testid="admin-shop-form-id"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono text-xs text-[var(--color-text)] read-only:opacity-60 focus:outline-none focus:border-[var(--color-accent)]"
                  />
                  {!isEditing && (
                    <button
                      type="button"
                      title="Сгенерировать ID из названия"
                      onClick={() => {
                        onToggleIdManual(false);
                        onChangeDraft((prev) => ({
                          ...prev,
                          id: slugifySkinId(prev.category, prev.name || 'custom'),
                        }));
                      }}
                      className="shrink-0 px-2 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  Сортировка
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={draft.sortOrder}
                  onChange={(e) => updateField('sortOrder', e.target.value)}
                  data-testid="admin-shop-form-sort"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                Краткое описание (в 1 строку, до {MAX_SKIN_DESC_LEN} симв.)
              </label>
              <input
                type="text"
                maxLength={MAX_SKIN_DESC_LEN}
                value={draft.description}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Изумрудные половины и резная инкрустация"
                data-testid="admin-shop-form-description"
                className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>
          </div>

          {/* CATEGORY: BOARD */}
          {draft.category === 'board' && (
            <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-3.5 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[var(--color-text)]">
                    Части доски (рамка остаётся постоянной)
                  </h4>
                  <p className="text-[10px] text-[var(--color-text-dim)] mt-0.5">
                    Внешняя деревянная рамка защищена и не затирается скином. Загружается только нутро.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <UploadSlotCard
                  label="Левая половина"
                  hint="PNG/WEBP/JPG до 180 КБ"
                  kind="board_half"
                  value={draft.boardParts?.leftHalfImageUrl}
                  aspectClass="aspect-[4/5]"
                  testId="editor-board-left"
                  onUpload={(url) => updateBoardParts({ leftHalfImageUrl: url })}
                  onClear={() => updateBoardParts({ leftHalfImageUrl: undefined })}
                  onFeedback={handleFeedback}
                />
                <UploadSlotCard
                  label="Правая половина"
                  hint="PNG/WEBP/JPG до 180 КБ"
                  kind="board_half"
                  value={draft.boardParts?.rightHalfImageUrl}
                  aspectClass="aspect-[4/5]"
                  testId="editor-board-right"
                  onUpload={(url) => updateBoardParts({ rightHalfImageUrl: url })}
                  onClear={() => updateBoardParts({ rightHalfImageUrl: undefined })}
                  onFeedback={handleFeedback}
                />
              </div>

              <UploadSlotCard
                label="Слой треугольников / пунктов (необязательно)"
                hint="PNG/WEBP с прозрачностью, поверх половин"
                kind="board_triangles"
                value={draft.boardParts?.trianglesLayerImageUrl}
                aspectClass="aspect-[16/7]"
                testId="editor-board-triangles"
                onUpload={(url) => updateBoardParts({ trianglesLayerImageUrl: url })}
                onClear={() => updateBoardParts({ trianglesLayerImageUrl: undefined })}
                onFeedback={handleFeedback}
              />

              {/* Separate Layer & Highlight Controls */}
              <div
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 space-y-3"
                data-testid="editor-layer-controls"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--color-text)]">
                    Слои и подсветка фишек
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateBoardParts({
                        showCheckerGlow: true,
                        checkerGlowColor: DEFAULT_CHECKER_GLOW_COLOR,
                        checkerGlowIntensity: DEFAULT_CHECKER_GLOW_INTENSITY,
                        showMoveBadges: false,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Сброс</span>
                  </button>
                </div>

                <label className="flex items-start gap-2.5 text-[11px] text-[var(--color-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showTrianglesLayer}
                    onChange={(e) =>
                      updateBoardParts({ showTrianglesLayer: e.target.checked })
                    }
                    data-testid="editor-board-show-triangles"
                    className="mt-0.5 w-3.5 h-3.5 accent-[var(--color-accent)] cursor-pointer"
                  />
                  <span>
                    <span className="block font-semibold text-[var(--color-text)]">
                      Показывать лучи (треугольники)
                    </span>
                    <span className="block text-[10px] text-[var(--color-text-dim)]">
                      Управляет только слоем пунктов (загруженным или стандартным). Половины доски и бар не затрагиваются.
                    </span>
                  </span>
                </label>

                <div className="border-t border-[var(--color-border-subtle)] pt-2.5 space-y-2.5">
                  <label className="flex items-start gap-2.5 text-[11px] text-[var(--color-text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showCheckerGlow}
                      onChange={(e) =>
                        updateBoardParts({ showCheckerGlow: e.target.checked })
                      }
                      data-testid="editor-board-show-glow"
                      className="mt-0.5 w-3.5 h-3.5 accent-[var(--color-accent)] cursor-pointer"
                    />
                    <span>
                      <span className="block font-semibold text-[var(--color-text)]">
                        Конус / подсветка фишек
                      </span>
                      <span className="block text-[10px] text-[var(--color-text-dim)]">
                        Мягкое свечение вокруг выбранной фишки и доступных ходов.
                      </span>
                    </span>
                  </label>

                  <div className={`space-y-2 ${showCheckerGlow ? '' : 'opacity-45 pointer-events-none'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-[var(--color-text-muted)]">
                        Цвет конуса подсветки
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-[var(--color-text-dim)] uppercase">
                          {checkerGlowColor}
                        </span>
                        <input
                          type="color"
                          value={checkerGlowColor}
                          onChange={(e) =>
                            updateBoardParts({ checkerGlowColor: e.target.value })
                          }
                          data-testid="editor-board-glow-color"
                          aria-label="Цвет конуса подсветки"
                          className="w-8 h-6 rounded border border-[var(--color-border)] bg-transparent cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5" data-testid="editor-board-glow-presets">
                      {CHECKER_GLOW_PRESETS.map((preset) => {
                        const active =
                          checkerGlowColor.toLowerCase() === preset.color.toLowerCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => updateBoardParts({ checkerGlowColor: preset.color })}
                            data-testid={`editor-glow-preset-${preset.id}`}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-medium transition cursor-pointer ${
                              active
                                ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-black/30 shrink-0"
                              style={{ backgroundColor: preset.color }}
                            />
                            <span>{preset.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px] text-[var(--color-text-muted)] mb-1">
                        <span>Мягкость / интенсивность</span>
                        <span className="font-mono text-[var(--color-text)]">
                          {checkerGlowIntensity}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={checkerGlowIntensity}
                        onChange={(e) =>
                          updateBoardParts({ checkerGlowIntensity: Number(e.target.value) })
                        }
                        data-testid="editor-board-glow-intensity"
                        className="w-full accent-[var(--color-accent)] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-[var(--color-border-subtle)] pt-2.5">
                  <label className="flex items-start gap-2.5 text-[11px] text-[var(--color-text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showMoveBadges}
                      onChange={(e) =>
                        updateBoardParts({ showMoveBadges: e.target.checked })
                      }
                      data-testid="editor-board-show-badges"
                      className="mt-0.5 w-3.5 h-3.5 accent-[var(--color-accent)] cursor-pointer"
                    />
                    <span>
                      <span className="block font-semibold text-[var(--color-text)]">
                        Показывать цифры шага (+3 / +5)
                      </span>
                      <span className="block text-[10px] text-[var(--color-text-dim)]">
                        По умолчанию выключено — без нагромождения цифр на подсказках.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              {/* Border Groove Controls */}
              <div
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 space-y-2.5"
                data-testid="editor-border-groove-controls"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--color-text)]">
                    Тёмная полоса-паз у борта
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBoardParts({ borderGroove: undefined })}
                    data-testid="editor-border-groove-reset"
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Сброс</span>
                  </button>
                </div>

                <label className="flex items-start gap-2.5 text-[11px] text-[var(--color-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={borderGrooveEnabled}
                    onChange={(e) =>
                      updateBorderGroove({ enabled: e.target.checked })
                    }
                    data-testid="editor-border-groove-enabled"
                    className="mt-0.5 w-3.5 h-3.5 accent-[var(--color-accent)] cursor-pointer"
                  />
                  <span>
                    <span className="block font-semibold text-[var(--color-text)]">
                      Включить полосу-паз
                    </span>
                    <span className="block text-[10px] text-[var(--color-text-dim)]">
                      Накладывается только на слой борта, не сдвигает лунки, фишки и бар.
                    </span>
                  </span>
                </label>

                <div
                  className={`space-y-2.5 ${
                    borderGrooveEnabled ? '' : 'opacity-45 pointer-events-none'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[var(--color-text-muted)]">
                      Цвет полосы-паза
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-[var(--color-text-dim)] uppercase">
                        {borderGrooveColor}
                      </span>
                      <input
                        type="color"
                        value={borderGrooveColor}
                        onChange={(e) =>
                          updateBorderGroove({ color: e.target.value })
                        }
                        data-testid="editor-border-groove-color"
                        aria-label="Цвет полосы-паза"
                        className="w-8 h-6 rounded border border-[var(--color-border)] bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap gap-1.5"
                    data-testid="editor-border-groove-presets"
                  >
                    {BORDER_GROOVE_PRESETS.map((preset) => {
                      const active =
                        borderGrooveColor.toLowerCase() === preset.color.toLowerCase();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => updateBorderGroove({ color: preset.color })}
                          data-testid={`editor-groove-preset-${preset.id}`}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-medium transition cursor-pointer ${
                            active
                              ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                              : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/20 shrink-0"
                            style={{ backgroundColor: preset.color }}
                          />
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div>
                    <div className="flex justify-between items-center text-[10px] text-[var(--color-text-muted)] mb-1">
                      <span>Высота / толщина паза</span>
                      <div className="inline-flex items-center gap-1.5">
                        <span className="font-mono text-[var(--color-text)]">
                          {borderGrooveHeight} px
                        </span>
                        {borderGrooveHeight !== grooveFallbackHeight && (
                          <button
                            type="button"
                            onClick={() =>
                              updateBorderGroove({ height: grooveFallbackHeight })
                            }
                            className="text-[9px] text-[var(--color-accent)] hover:underline cursor-pointer"
                          >
                            {grooveFallbackHeight}px
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={MIN_BORDER_GROOVE_HEIGHT_PX}
                      max={MAX_BORDER_GROOVE_HEIGHT_PX}
                      step={1}
                      value={borderGrooveHeight}
                      onChange={(e) =>
                        updateBorderGroove({ height: Number(e.target.value) })
                      }
                      data-testid="editor-border-groove-height"
                      className="w-full accent-[var(--color-accent)] cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Board Points (1–6) Unified Controls */}
              <div
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 space-y-2.5"
                data-testid="editor-point-slots-controls"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--color-text)]">
                    Лунки / пункты (1–6)
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBoardParts({ pointSlots: undefined })}
                    data-testid="editor-point-slots-reset"
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Сброс</span>
                  </button>
                </div>

                <label className="flex items-start gap-2.5 text-[11px] text-[var(--color-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pointSlotsEnabled}
                    onChange={(e) =>
                      updatePointSlots({ enabled: e.target.checked })
                    }
                    data-testid="editor-point-slots-enabled"
                    className="mt-0.5 w-3.5 h-3.5 accent-[var(--color-accent)] cursor-pointer"
                  />
                  <span>
                    <span className="block font-semibold text-[var(--color-text)]">
                      Лунки / пункты (1–6)
                    </span>
                    <span className="block text-[10px] text-[var(--color-text-dim)]">
                      Общее управление всеми 24 пунктами (левая и правая половины, верх и низ).
                    </span>
                  </span>
                </label>

                <div
                  className={`space-y-2.5 ${
                    pointSlotsEnabled ? '' : 'opacity-45 pointer-events-none'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[var(--color-text-muted)]">
                      Цвет лунок
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={pointSlotsHexInput}
                        maxLength={7}
                        spellCheck={false}
                        aria-label="HEX-цвет лунок (пунктов 1–6)"
                        data-testid="editor-point-slots-hex"
                        onChange={(e) => {
                          const raw = e.target.value;
                          setPointSlotsHexInput(raw);
                          const normalized = raw.trim().startsWith('#')
                            ? raw.trim()
                            : `#${raw.trim()}`;
                          if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
                            updatePointSlots({ color: normalized.toLowerCase() });
                          }
                        }}
                        onBlur={() => setPointSlotsHexInput(pointSlotsColor)}
                        className="w-[72px] px-1.5 py-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] font-mono text-[10px] uppercase text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                      />
                      <input
                        type="color"
                        value={pointSlotsColor}
                        onChange={(e) =>
                          updatePointSlots({ color: e.target.value })
                        }
                        data-testid="editor-point-slots-color"
                        aria-label="Выбрать цвет лунок (пунктов 1–6)"
                        className="w-8 h-6 rounded border border-[var(--color-border)] bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center text-[10px] text-[var(--color-text-muted)] mb-1">
                      <span>Высота / длина лунок</span>
                      <span className="font-mono text-[var(--color-text)]">
                        {pointSlotsHeight}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={MIN_POINT_SLOTS_HEIGHT}
                      max={MAX_POINT_SLOTS_HEIGHT}
                      step={2}
                      value={pointSlotsHeight}
                      onChange={(e) =>
                        updatePointSlots({ height: Number(e.target.value) })
                      }
                      data-testid="editor-point-slots-height"
                      className="w-full accent-[var(--color-accent)] cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Center Bar Seam Controls */}
              <div
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 space-y-2.5"
                data-testid="editor-bar-controls"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--color-text)]">
                    Центральный бар (стык половин)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateBoardParts({
                        barWidthPx: undefined,
                        barOffsetPx: undefined,
                        barColor: undefined,
                        barOpacity: undefined,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Сброс</span>
                  </button>
                </div>

                <div>
                  <div className="flex justify-between text-[10px] text-[var(--color-text-muted)] mb-1">
                    <span>Ширина бара</span>
                    <span className="font-mono text-[var(--color-text)]">{barWidth} px</span>
                  </div>
                  <input
                    type="range"
                    min={MIN_BAR_WIDTH_PX}
                    max={MAX_BAR_WIDTH_PX}
                    step={1}
                    value={barWidth}
                    onChange={(e) => updateBoardParts({ barWidthPx: Number(e.target.value) })}
                    data-testid="editor-bar-width"
                    className="w-full accent-[var(--color-accent)] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center text-[10px] text-[var(--color-text-muted)] mb-1">
                    <span>Смещение влево / вправо</span>
                    <div className="inline-flex items-center gap-1.5">
                      <span className="font-mono text-[var(--color-text)]">
                        {barOffset > 0 ? `+${barOffset}` : barOffset} px
                      </span>
                      {barOffset !== 0 && (
                        <button
                          type="button"
                          onClick={() => updateBoardParts({ barOffsetPx: 0 })}
                          className="text-[9px] text-[var(--color-accent)] hover:underline cursor-pointer"
                        >
                          0
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={MIN_BAR_OFFSET_PX}
                    max={MAX_BAR_OFFSET_PX}
                    step={1}
                    value={barOffset}
                    onChange={(e) => updateBoardParts({ barOffsetPx: Number(e.target.value) })}
                    data-testid="editor-bar-offset"
                    className="w-full accent-[var(--color-accent)] cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
                  <div>
                    <div className="flex justify-between text-[10px] text-[var(--color-text-muted)] mb-1">
                      <span>Непрозрачность</span>
                      <span className="font-mono text-[var(--color-text)]">{barOpacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={barOpacity}
                      onChange={(e) => updateBoardParts({ barOpacity: Number(e.target.value) })}
                      data-testid="editor-bar-opacity"
                      className="w-full accent-[var(--color-accent)] cursor-pointer"
                    />
                  </div>
                  <label className="flex flex-col items-center gap-1 text-[10px] text-[var(--color-text-muted)] cursor-pointer">
                    <span>Цвет</span>
                    <input
                      type="color"
                      value={barColor}
                      onChange={(e) => updateBoardParts({ barColor: e.target.value })}
                      data-testid="editor-bar-color"
                      className="w-9 h-7 rounded border border-[var(--color-border)] bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              {/* Interior Inlay Fallback Colors (NO frameColor!) */}
              <div className="space-y-1.5">
                <span className="block text-[10px] font-semibold text-[var(--color-text-muted)]">
                  Базовые цвета поля и лучей (если без картинок)
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['fieldColor', 'Поле'],
                      ['evenPointColor', 'Лучи 1'],
                      ['oddPointColor', 'Лучи 2'],
                      ['pointBorderColor', 'Контур'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex flex-col gap-1 text-[10px] text-[var(--color-text-dim)] cursor-pointer"
                    >
                      <span>{label}</span>
                      <input
                        type="color"
                        value={draft.boardPatch?.[key] ?? baseTheme[key]}
                        onChange={(e) =>
                          onChangeDraft((prev) => ({
                            ...prev,
                            boardPatch: { ...(prev.boardPatch ?? {}), [key]: e.target.value },
                          }))
                        }
                        className="w-full h-7 rounded border border-[var(--color-border)] bg-transparent cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* CATEGORY: CHECKERS */}
          {draft.category === 'checkers' && (
            <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-3.5 space-y-3.5">
              <div>
                <h4 className="text-xs font-bold text-[var(--color-text)]">
                  Фишки: белая и чёрная отдельно
                </h4>
                <p className="text-[10px] text-[var(--color-text-dim)] mt-0.5">
                  В магазине и каталоге обе фишки автоматически показываются парой.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <UploadSlotCard
                  label="Белая фишка"
                  hint="PNG/WEBP, квадрат, альфа"
                  kind="checker"
                  value={draft.checkerParts?.whiteImageUrl}
                  testId="editor-checker-white"
                  onUpload={(url) => updateCheckerParts({ whiteImageUrl: url })}
                  onClear={() => updateCheckerParts({ whiteImageUrl: undefined })}
                  onFeedback={handleFeedback}
                />
                <UploadSlotCard
                  label="Чёрная фишка"
                  hint="PNG/WEBP, квадрат, альфа"
                  kind="checker"
                  value={draft.checkerParts?.blackImageUrl}
                  testId="editor-checker-black"
                  onUpload={(url) => updateCheckerParts({ blackImageUrl: url })}
                  onClear={() => updateCheckerParts({ blackImageUrl: undefined })}
                  onFeedback={handleFeedback}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  Рельеф / стиль фишек
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {CHECKER_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateField('checkerStyle', opt.value)}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                        (draft.checkerStyle ?? 'classic') === opt.value
                          ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                          : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[10px] font-semibold text-[var(--color-text-muted)]">
                  Базовые цвета (рамка / запасной вид)
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['whiteCheckerColor', 'Бел. край'],
                      ['whiteCheckerInnerColor', 'Бел. центр'],
                      ['blackCheckerColor', 'Чёрн. край'],
                      ['blackCheckerInnerColor', 'Чёрн. центр'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex flex-col gap-1 text-[10px] text-[var(--color-text-dim)] cursor-pointer"
                    >
                      <span>{label}</span>
                      <input
                        type="color"
                        value={draft.checkerColors?.[key] ?? baseTheme[key]}
                        onChange={(e) =>
                          onChangeDraft((prev) => ({
                            ...prev,
                            checkerColors: {
                              ...(prev.checkerColors ?? {}),
                              [key]: e.target.value,
                            },
                          }))
                        }
                        className="w-full h-7 rounded border border-[var(--color-border)] bg-transparent cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* CATEGORY: DICE */}
          {draft.category === 'dice' && (
            <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-3.5 space-y-3.5">
              <div>
                <h4 className="text-xs font-bold text-[var(--color-text)]">
                  Грани кубиков (1–6 отдельно)
                </h4>
                <p className="text-[10px] text-[var(--color-text-dim)] mt-0.5">
                  Загрузите все 6 граней для белых и/или чёрных заров (PNG/WEBP, квадрат, до 64 КБ на грань).
                </p>
              </div>

              {/* Set switcher: White vs Black */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-1">
                {(
                  [
                    { side: 'white', label: 'Белые зары', count: whiteDiceCount },
                    { side: 'black', label: 'Чёрные зары', count: blackDiceCount },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.side}
                    type="button"
                    onClick={() => {
                      setDiceEditSide(item.side);
                      switchPreviewSide(item.side);
                    }}
                    data-testid={`editor-dice-side-${item.side}`}
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                      diceEditSide === item.side
                        ? 'bg-[var(--color-surface-active)] border border-[var(--color-accent-border)] text-[var(--color-text)]'
                        : 'border border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="font-mono text-[10px] opacity-80">{item.count}/6</span>
                  </button>
                ))}
              </div>

              {/* 3x2 Face Upload Grid */}
              <div className="grid grid-cols-3 gap-2">
                {DICE_FACE_KEYS.map((face) => (
                  <UploadSlotCard
                    key={`${diceEditSide}-${face}`}
                    label={`Грань ${face}`}
                    hint="1:1 PNG/WEBP"
                    kind="dice_face"
                    value={activeDiceMap?.[face]}
                    testId={`editor-dice-${diceEditSide}-face-${face}`}
                    onUpload={(url) => updateDiceFace(diceEditSide, face, url)}
                    onClear={() => updateDiceFace(diceEditSide, face, undefined)}
                    onFeedback={handleFeedback}
                  />
                ))}
              </div>

              {/* Set helper buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={copyDiceSetToOther}
                  data-testid="editor-dice-copy-set"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[11px] font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-text)] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>
                    Скопировать в {diceEditSide === 'white' ? 'чёрные' : 'белые'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={clearDiceSet}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[11px] text-rose-300/85 hover:text-rose-200 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Очистить набор</span>
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  Базовый материал 3D-кубиков
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {DICE_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateField('diceStyle', opt.value)}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                        (draft.diceStyle ?? 'classic') === opt.value
                          ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                          : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Upload feedback + Payload Meter */}
          {partFeedback && (
            <div
              role={partFeedback.isError ? 'alert' : 'status'}
              data-testid="editor-part-feedback"
              className={`rounded-xl border px-3 py-2 text-[11px] ${
                partFeedback.isError
                  ? 'border-rose-500/50 bg-rose-950/40 text-rose-100'
                  : 'border-emerald-500/45 bg-emerald-950/35 text-emerald-100'
              }`}
            >
              {partFeedback.msg}
            </div>
          )}

          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[var(--color-text-muted)]">Размер данных скина</span>
              <span
                className={`font-mono font-semibold ${
                  payloadOverLimit ? 'text-rose-300' : 'text-[var(--color-text)]'
                }`}
                data-testid="editor-payload-meter"
              >
                {payloadKb} / {maxKb} КБ
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-black/35 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  payloadOverLimit
                    ? 'bg-rose-500'
                    : payloadPercent > 80
                    ? 'bg-amber-400'
                    : 'bg-emerald-500'
                }`}
                style={{ width: `${payloadPercent}%` }}
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/55 bg-rose-950/45 px-3 py-2 text-xs text-rose-100"
            >
              {error}
            </div>
          )}

          {/* Active toggle + Save / Cancel */}
          <div className="flex flex-col gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => updateField('isActive', e.target.checked)}
                data-testid="admin-shop-form-active"
                className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
              />
              <span>Активен (показывать игрокам в магазине)</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy || payloadOverLimit}
                data-testid="admin-shop-form-save-btn"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs font-bold text-[var(--color-accent-text)] cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{isEditing ? 'Сохранить изменения' : 'Сохранить в магазин'}</span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="px-3.5 py-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text-secondary)] cursor-pointer"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Live Integrated Board Preview + Shop Row Preview */}
        <div className="space-y-3 xl:sticky xl:top-4">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--color-text)]">
                Живой предпросмотр на доске
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => switchPreviewSide('white')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      previewSide === 'white'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)]'
                        : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    Белые
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPreviewSide('black')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      previewSide === 'black'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)]'
                        : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    Чёрные
                  </button>
                </div>

                {draft.category === 'board' && (
                  <button
                    type="button"
                    onClick={() => setPreviewShowHighlight((v) => !v)}
                    data-testid="editor-toggle-preview-highlight"
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                      previewShowHighlight
                        ? 'border-[var(--color-accent-border)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {previewShowHighlight ? 'Подсветка: вкл' : 'Подсветка: выкл'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleTestDiceRoll}
                  data-testid="editor-test-dice-roll"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--color-accent-border)] bg-[var(--color-surface-active)] text-[11px] font-semibold text-[var(--color-text)] hover:brightness-110 cursor-pointer"
                >
                  <Dices className="w-3.5 h-3.5" />
                  <span>Тест броска заров</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-[#0e0a07] p-2 sm:p-3 overflow-hidden" data-testid="editor-live-board-preview">
              <BackgammonBoard
                state={previewState}
                viewerSide={previewSide}
                theme={livePreviewTheme}
                skinAssets={liveSkinAssets}
                previewMode
                legalSteps={
                  draft.category === 'board' && previewShowHighlight
                    ? PREVIEW_HIGHLIGHT_STEPS
                    : EMPTY_STEPS
                }
                moveOptionsForSelected={
                  draft.category === 'board' && previewShowHighlight
                    ? PREVIEW_HIGHLIGHT_OPTIONS
                    : EMPTY_OPTIONS
                }
                selectedSource={
                  draft.category === 'board' && previewShowHighlight ? 6 : null
                }
                isHumanTurn={draft.category === 'board' && previewShowHighlight}
                diceRolling={previewDiceRolling}
                diceRollNonce={previewDiceNonce}
                canClickBoardToRoll={false}
                onSelectSource={NOOP}
                onExecuteOption={NOOP}
                onBoardRoll={NOOP}
              />
            </div>
          </div>

          {/* Exact Shop Row Preview */}
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 space-y-2">
            <span className="block text-[11px] font-bold text-[var(--color-text-muted)]">
              Как будет выглядеть в магазине
            </span>
            <div className="flex items-center gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2.5">
              <SkinThumbnail item={livePreviewItem} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-[var(--color-text)]">
                    {livePreviewItem.name}
                  </span>
                  {draft.isActive && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300 shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-[var(--color-text-dim)]">
                  {livePreviewItem.description}
                </p>
              </div>
              <span className="shrink-0 rounded-lg border border-amber-400/35 bg-amber-950/35 px-2.5 py-1 text-[11px] font-bold text-amber-200">
                {livePreviewItem.priceCoins === 0
                  ? 'Бесплатно'
                  : formatShopCoins(livePreviewItem.priceCoins)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
};
