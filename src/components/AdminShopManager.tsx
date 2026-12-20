import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Coins,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  MAX_PREVIEW_DATA_URL_LEN,
  MAX_SKIN_DESC_LEN,
  MAX_SKIN_NAME_LEN,
  MAX_SKIN_PRICE_COINS,
  PREVIEW_CATEGORY_SPECS,
  SKIN_CATALOG,
  SkinCatalogItem,
  SkinItemDraft,
  formatShopCoins,
  isValidPreviewImageUrl,
  slugifySkinId,
  validatePreviewAspectRatio,
  validatePreviewFileMeta,
  validateSkinItemDraft,
} from '../game/skinShop';
import { CheckerStyle, DiceStyle, SkinCategory } from '../game/types';
import {
  adminDeleteShopItem,
  adminSaveShopItem,
  adminSeedDefaultShopItems,
} from '../services/skinShopService';
import { SkinThumbnail } from './SkinShopModal';

interface AdminShopManagerProps {
  catalog: readonly SkinCatalogItem[];
  cloudDocsCount: number;
  cloudError: string | null;
  currentUid: string;
  currentEmail?: string | null;
  isFirebase: boolean;
  onCatalogUpdated: (items: SkinCatalogItem[]) => void;
}

type CategoryFilter = 'all' | SkinCategory;
type PreviewSourceMode = 'preset' | 'upload' | 'url';

const CATEGORY_LABELS: Record<SkinCategory, string> = {
  board: 'Доски',
  checkers: 'Фишки',
  dice: 'Зары',
};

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

const DEFAULT_BOARD_COLORS = {
  frameColor: '#24140d',
  barColor: '#1d100a',
  grooveColor: '#130a06',
  fieldColor: '#b99b72',
  evenPointColor: '#311d12',
  oddPointColor: '#7a3e1f',
  pointBorderColor: '#d8b37a',
};

const DEFAULT_CHECKER_COLORS = {
  whiteCheckerColor: '#f1e4cb',
  whiteCheckerInnerColor: '#e7d4b1',
  blackCheckerColor: '#2b211e',
  blackCheckerInnerColor: '#1d1614',
};

function compressImageToDataUrl(
  img: HTMLImageElement,
  category: SkinCategory,
  sourceMime: string
): { dataUrl: string; formatLabel: string } {
  const spec = PREVIEW_CATEGORY_SPECS[category];
  const preserveAlpha = spec.prefersAlpha;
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
    return quality !== undefined ? canvas.toDataURL(outputMime, quality) : canvas.toDataURL(outputMime);
  };

  if (preserveAlpha) {
    // Strictly PNG / WEBP only — NEVER convert checkers/dice to JPEG (keeps alpha transparency!)
    const attempts: Array<['image/png' | 'image/webp', number | undefined, number]> =
      normalizedMime === 'image/png'
        ? [
            ['image/png', undefined, 192],
            ['image/png', undefined, 144],
            ['image/webp', 0.9, 192],
            ['image/webp', 0.82, 160],
            ['image/webp', 0.72, 128],
            ['image/png', undefined, 96],
          ]
        : [
            ['image/webp', 0.9, 192],
            ['image/webp', 0.82, 160],
            ['image/webp', 0.72, 128],
            ['image/png', undefined, 96],
          ];

    let last = '';
    for (const [mime, q, size] of attempts) {
      const candidate = renderAtScale(size, size, mime, q);
      // Browsers that don't support canvas WebP encoding return image/png silently
      last = candidate;
      if (candidate.length <= MAX_PREVIEW_DATA_URL_LEN) {
        const usedFmt = candidate.startsWith('data:image/webp') ? 'WEBP' : 'PNG';
        return { dataUrl: candidate, formatLabel: usedFmt };
      }
    }
    return {
      dataUrl: last,
      formatLabel: last.startsWith('data:image/webp') ? 'WEBP' : 'PNG',
    };
  }

  // Board: PNG / WEBP / JPG allowed (horizontal)
  const boardAttempts: Array<['image/png' | 'image/webp' | 'image/jpeg', number | undefined, number, number]> =
    normalizedMime === 'image/png'
      ? [
          ['image/webp', 0.88, 288, 176],
          ['image/png', undefined, 240, 146],
          ['image/jpeg', 0.84, 288, 176],
          ['image/jpeg', 0.72, 240, 146],
        ]
      : normalizedMime === 'image/jpeg'
      ? [
          ['image/jpeg', 0.86, 288, 176],
          ['image/jpeg', 0.74, 240, 146],
          ['image/jpeg', 0.65, 216, 132],
        ]
      : [
          ['image/webp', 0.88, 288, 176],
          ['image/webp', 0.78, 240, 146],
          ['image/jpeg', 0.82, 288, 176],
          ['image/jpeg', 0.7, 240, 146],
        ];

  let last = '';
  for (const [mime, q, maxW, maxH] of boardAttempts) {
    const candidate = renderAtScale(maxW, maxH, mime, q);
    last = candidate;
    if (candidate.length <= MAX_PREVIEW_DATA_URL_LEN) {
      const usedFmt = candidate.startsWith('data:image/webp')
        ? 'WEBP'
        : candidate.startsWith('data:image/png')
        ? 'PNG'
        : 'JPG';
      return { dataUrl: candidate, formatLabel: usedFmt };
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

function createEmptyDraft(category: SkinCategory, nextSort: number): SkinItemDraft {
  return {
    id: '',
    category,
    name: '',
    description: '',
    priceCoins: '250',
    currency: 'coins',
    isActive: true,
    sortOrder: String(nextSort),
    previewImageUrl: '',
    isDefault: false,
    boardPatch: { ...DEFAULT_BOARD_COLORS },
    previewSwatches: [
      DEFAULT_BOARD_COLORS.frameColor,
      DEFAULT_BOARD_COLORS.fieldColor,
      DEFAULT_BOARD_COLORS.oddPointColor,
    ],
    checkerStyle: 'classic',
    checkerColors: { ...DEFAULT_CHECKER_COLORS },
    diceStyle: 'classic',
  };
}

function itemToDraft(item: SkinCatalogItem): SkinItemDraft {
  return {
    id: item.id,
    category: item.category,
    name: item.name,
    description: item.description,
    priceCoins: String(item.priceCoins),
    currency: 'coins',
    isActive: item.isActive !== false,
    sortOrder: String(item.sortOrder ?? 100),
    previewImageUrl: item.previewImageUrl ?? '',
    isDefault: Boolean(item.isDefault),
    boardPatch: {
      ...DEFAULT_BOARD_COLORS,
      ...(item.boardPatch ?? {}),
    },
    previewSwatches: item.previewSwatches
      ? [...item.previewSwatches]
      : [
          item.boardPatch?.frameColor ?? DEFAULT_BOARD_COLORS.frameColor,
          item.boardPatch?.fieldColor ?? DEFAULT_BOARD_COLORS.fieldColor,
          item.boardPatch?.oddPointColor ?? DEFAULT_BOARD_COLORS.oddPointColor,
        ],
    checkerStyle: item.checkerStyle ?? 'classic',
    checkerColors: {
      ...DEFAULT_CHECKER_COLORS,
      ...(item.checkerColors ?? {}),
    },
    diceStyle: item.diceStyle ?? 'classic',
  };
}

export const AdminShopManager: React.FC<AdminShopManagerProps> = ({
  catalog,
  cloudDocsCount,
  cloudError,
  currentUid,
  currentEmail,
  isFirebase,
  onCatalogUpdated,
}) => {
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seedBusy, setSeedBusy] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add / edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [idManuallyEdited, setIdManuallyEdited] = useState(false);
  const [draft, setDraft] = useState<SkinItemDraft>(() =>
    createEmptyDraft('board', 120)
  );
  const [previewMode, setPreviewMode] = useState<PreviewSourceMode>('preset');
  const [previewRatioError, setPreviewRatioError] = useState<string | null>(null);
  const [previewRatioOk, setPreviewRatioOk] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPriceDrafts((prev) => {
      const next = { ...prev };
      for (const item of catalog) {
        if (next[item.id] === undefined) {
          next[item.id] = String(item.priceCoins);
        }
      }
      return next;
    });
  }, [catalog]);

  const showNotice = (msg: string) => {
    setError(null);
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: catalog.length,
      board: 0,
      checkers: 0,
      dice: 0,
    };
    for (const item of catalog) {
      counts[item.category] += 1;
    }
    return counts;
  }, [catalog]);

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (filter !== 'all' && item.category !== filter) return false;
      if (!needle) return true;
      return (
        item.name.toLowerCase().includes(needle) ||
        item.id.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle)
      );
    });
  }, [catalog, filter, searchQuery]);

  const openAddForm = () => {
    const initialCategory: SkinCategory = filter === 'all' ? 'board' : filter;
    const maxSort = catalog.reduce((acc, item) => Math.max(acc, item.sortOrder ?? 0), 0);
    setEditingItemId(null);
    setIdManuallyEdited(false);
    setDraft(createEmptyDraft(initialCategory, maxSort + 10));
    setPreviewMode('preset');
    setPreviewRatioError(null);
    setPreviewRatioOk(null);
    setError(null);
    setFormOpen(true);
  };

  const openEditForm = (item: SkinCatalogItem) => {
    setEditingItemId(item.id);
    setIdManuallyEdited(true);
    setDraft(itemToDraft(item));
    if (item.previewImageUrl?.startsWith('data:image/')) {
      setPreviewMode('upload');
    } else if (item.previewImageUrl?.startsWith('https://')) {
      setPreviewMode('url');
    } else {
      setPreviewMode('preset');
    }
    setPreviewRatioError(null);
    setPreviewRatioOk(null);
    setError(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingItemId(null);
    setPreviewRatioError(null);
    setPreviewRatioOk(null);
  };

  const updateDraftField = <K extends keyof SkinItemDraft>(
    key: K,
    value: SkinItemDraft[K]
  ) => {
    let formatResetWarning: string | null = null;
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (!editingItemId && !idManuallyEdited && (key === 'name' || key === 'category')) {
        const nextCat = (key === 'category' ? value : prev.category) as SkinCategory;
        const nextName = String(key === 'name' ? value : prev.name);
        if (nextName.trim()) {
          next.id = slugifySkinId(nextCat, nextName);
        }
      }
      if (key === 'category' && prev.previewImageUrl?.trim()) {
        const nextCat = value as SkinCategory;
        if (!isValidPreviewImageUrl(prev.previewImageUrl, nextCat)) {
          next.previewImageUrl = '';
          formatResetWarning = `Текущее превью сброшено: для категории «${CATEGORY_LABELS[nextCat]}» допустимы только ${PREVIEW_CATEGORY_SPECS[nextCat].formatLabel}.`;
        }
      }
      return next;
    });
    if (key === 'category' || key === 'previewImageUrl') {
      setPreviewRatioError(formatResetWarning);
      setPreviewRatioOk(null);
    }
  };

  const handleImageFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const metaCheck = validatePreviewFileMeta(draft.category, {
      name: file.name,
      type: file.type,
      size: file.size,
    });
    if (!metaCheck.valid) {
      setPreviewRatioOk(null);
      setPreviewRatioError(metaCheck.error);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setPreviewRatioOk(null);
        setPreviewRatioError('Не удалось прочитать файл изображения.');
        return;
      }
      const img = new Image();
      img.onload = () => {
        const ratioCheck = validatePreviewAspectRatio(
          draft.category,
          img.naturalWidth,
          img.naturalHeight
        );
        if (!ratioCheck.valid) {
          setPreviewRatioOk(null);
          setPreviewRatioError(ratioCheck.error);
          return;
        }
        try {
          const { dataUrl: compressed, formatLabel } = compressImageToDataUrl(
            img,
            draft.category,
            file.type || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/webp')
          );
          if (compressed.length > MAX_PREVIEW_DATA_URL_LEN) {
            setPreviewRatioOk(null);
            setPreviewRatioError(
              `После сжатия файл всё ещё слишком большой (${Math.round(compressed.length / 1024)} КБ, лимит ${Math.round(MAX_PREVIEW_DATA_URL_LEN / 1000)} КБ). Используйте более простое изображение.`
            );
            return;
          }
          if (!isValidPreviewImageUrl(compressed, draft.category)) {
            setPreviewRatioOk(null);
            setPreviewRatioError(
              `Формат сжатого превью не соответствует категории (${PREVIEW_CATEGORY_SPECS[draft.category].formatLabel}).`
            );
            return;
          }
          setDraft((prev) => ({ ...prev, previewImageUrl: compressed }));
          setPreviewRatioError(null);
          setPreviewRatioOk(
            `OK: ${formatLabel}, ${img.naturalWidth}×${img.naturalHeight} (ratio ${ratioCheck.ratio.toFixed(2)}), сжато до ${Math.round(compressed.length / 1024)} КБ`
          );
        } catch (err) {
          setPreviewRatioOk(null);
          setPreviewRatioError(
            err instanceof Error ? err.message : 'Ошибка обработки изображения.'
          );
        }
      };
      img.onerror = () => {
        setPreviewRatioOk(null);
        setPreviewRatioError('Файл повреждён или не является корректным изображением.');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleCheckUrlAspectRatio = () => {
    const url = (draft.previewImageUrl ?? '').trim();
    if (!url.startsWith('https://')) {
      setPreviewRatioOk(null);
      setPreviewRatioError('Ссылка должна начинаться с https://');
      return;
    }
    if (!isValidPreviewImageUrl(url, draft.category)) {
      setPreviewRatioOk(null);
      setPreviewRatioError(
        `Недопустимый формат ссылки. Для категории «${CATEGORY_LABELS[draft.category]}» разрешено: ${PREVIEW_CATEGORY_SPECS[draft.category].formatLabel} (SVG и GIF запрещены).`
      );
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const ratioCheck = validatePreviewAspectRatio(
        draft.category,
        img.naturalWidth,
        img.naturalHeight
      );
      if (!ratioCheck.valid) {
        setPreviewRatioOk(null);
        setPreviewRatioError(ratioCheck.error);
      } else {
        setPreviewRatioError(null);
        setPreviewRatioOk(
          `OK: ${img.naturalWidth}×${img.naturalHeight} (ratio ${ratioCheck.ratio.toFixed(2)})`
        );
      }
    };
    img.onerror = () => {
      setPreviewRatioOk(null);
      setPreviewRatioError(
        'Не удалось проверить размеры по ссылке (возможно, сервер запрещает CORS). Проверьте пропорции вручную.'
      );
    };
    img.src = url;
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (
      previewMode === 'upload' &&
      draft.previewImageUrl &&
      previewRatioError &&
      !previewRatioError.startsWith('Текущее превью сброшено')
    ) {
      setError(previewRatioError);
      return;
    }

    const effectiveDraft: SkinItemDraft = {
      ...draft,
      previewImageUrl: previewMode === 'preset' ? '' : (draft.previewImageUrl ?? '').trim(),
      currency: 'coins',
    };

    const validation = validateSkinItemDraft(effectiveDraft);
    if (!validation.valid || !validation.sanitized) {
      setError(validation.errors.join(' '));
      return;
    }

    if (
      !editingItemId &&
      catalog.some((existing) => existing.id === validation.sanitized!.id)
    ) {
      setError(`Скин с ID «${validation.sanitized.id}» уже существует. Укажите другой ID.`);
      return;
    }

    setFormBusy(true);
    try {
      const res = await adminSaveShopItem({
        item: validation.sanitized,
        isNew: !editingItemId,
        isFirebase,
        adminUid: currentUid,
        adminEmail: currentEmail,
      });
      const nextCatalog = [
        ...catalog.filter((entry) => entry.id !== res.savedItem.id),
        res.savedItem,
      ].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
      onCatalogUpdated(nextCatalog);
      setPriceDrafts((prev) => ({
        ...prev,
        [res.savedItem.id]: String(res.savedItem.priceCoins),
      }));
      closeForm();
      showNotice(res.notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить скин.');
    } finally {
      setFormBusy(false);
    }
  };

  const handleInlinePriceSave = async (item: SkinCatalogItem) => {
    const raw = (priceDrafts[item.id] ?? String(item.priceCoins)).trim();
    const num = Number(raw);
    if (
      raw === '' ||
      !Number.isFinite(num) ||
      !Number.isInteger(num) ||
      num < 0 ||
      num > MAX_SKIN_PRICE_COINS
    ) {
      setError(
        `Цена для «${item.name}» должна быть целым числом от 0 до ${MAX_SKIN_PRICE_COINS.toLocaleString('ru-RU')}.`
      );
      return;
    }
    setBusyId(item.id);
    setError(null);
    try {
      const updated: SkinCatalogItem = {
        ...item,
        priceCoins: Math.trunc(num),
        currency: 'coins',
      };
      const res = await adminSaveShopItem({
        item: updated,
        isNew: false,
        isFirebase,
        adminUid: currentUid,
        adminEmail: currentEmail,
      });
      onCatalogUpdated(
        catalog.map((entry) => (entry.id === res.savedItem.id ? res.savedItem : entry))
      );
      setPriceDrafts((prev) => ({
        ...prev,
        [res.savedItem.id]: String(res.savedItem.priceCoins),
      }));
      showNotice(res.notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить цену.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (item: SkinCatalogItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      const updated: SkinCatalogItem = {
        ...item,
        isActive: item.isActive === false,
      };
      const res = await adminSaveShopItem({
        item: updated,
        isNew: false,
        isFirebase,
        adminUid: currentUid,
        adminEmail: currentEmail,
      });
      onCatalogUpdated(
        catalog.map((entry) => (entry.id === res.savedItem.id ? res.savedItem : entry))
      );
      showNotice(
        res.savedItem.isActive
          ? `Скин «${res.savedItem.name}» включён в магазине.`
          : `Скин «${res.savedItem.name}» скрыт из магазина.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось изменить статус.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteItem = async (item: SkinCatalogItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      const res = await adminDeleteShopItem({
        itemId: item.id,
        itemName: item.name,
        isFirebase,
        adminUid: currentUid,
        adminEmail: currentEmail,
      });
      const builtIn = SKIN_CATALOG.find((base) => base.id === item.id);
      if (builtIn) {
        onCatalogUpdated(
          catalog.map((entry) =>
            entry.id === item.id ? { ...builtIn, isActive: true, isCustom: false } : entry
          )
        );
        setPriceDrafts((prev) => ({ ...prev, [item.id]: String(builtIn.priceCoins) }));
      } else {
        onCatalogUpdated(catalog.filter((entry) => entry.id !== item.id));
      }
      setDeleteConfirmId(null);
      showNotice(res.notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить скин.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSeedDefaults = async () => {
    setSeedBusy(true);
    setError(null);
    try {
      const res = await adminSeedDefaultShopItems({
        isFirebase,
        adminUid: currentUid,
        adminEmail: currentEmail,
      });
      showNotice(res.notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось синхронизировать базовый каталог.');
    } finally {
      setSeedBusy(false);
    }
  };

  // Build live preview object matching SkinShopModal rendering identically
  const livePreviewItem: SkinCatalogItem = useMemo(() => {
    const parsedPrice = Number(draft.priceCoins);
    const safePrice =
      Number.isFinite(parsedPrice) && Number.isInteger(parsedPrice) && parsedPrice >= 0
        ? parsedPrice
        : 0;
    const swatches: [string, string, string] = [
      draft.boardPatch?.frameColor ?? DEFAULT_BOARD_COLORS.frameColor,
      draft.boardPatch?.fieldColor ?? DEFAULT_BOARD_COLORS.fieldColor,
      draft.boardPatch?.oddPointColor ?? DEFAULT_BOARD_COLORS.oddPointColor,
    ];
    return {
      id: draft.id.trim() || 'preview_skin',
      category: draft.category,
      name: draft.name.trim() || 'Название скина',
      description: draft.description.trim() || 'Краткое описание в одну строку',
      priceCoins: safePrice,
      currency: 'coins',
      isActive: draft.isActive,
      sortOrder: Number(draft.sortOrder) || 0,
      previewImageUrl:
        previewMode === 'preset' ? undefined : (draft.previewImageUrl ?? '').trim() || undefined,
      boardPatch: draft.category === 'board' ? draft.boardPatch : undefined,
      previewSwatches: draft.category === 'board' ? swatches : undefined,
      checkerStyle: draft.category === 'checkers' ? draft.checkerStyle : undefined,
      checkerColors: draft.category === 'checkers' ? draft.checkerColors : undefined,
      diceStyle: draft.category === 'dice' ? draft.diceStyle : undefined,
    };
  }, [draft, previewMode]);

  return (
    <section
      className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4"
      data-testid="admin-shop-panel"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[var(--color-accent)] shrink-0" />
            <h2 className="font-display text-xl font-bold text-[var(--color-text)]">
              Управление магазином скинов
            </h2>
          </div>
          <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
            Цены строго в жёлтых монетах (coins · shopCoinsBalance). Изменения сразу синхронизируются с витриной игроков.
            {isFirebase && (
              <span className="ml-1.5 font-mono-tabular text-[var(--color-text-muted)]">
                · В Firestore: {cloudDocsCount}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={seedBusy}
            onClick={() => void handleSeedDefaults()}
            data-testid="admin-shop-seed-btn"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap cursor-pointer"
          >
            {seedBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-accent)]" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            )}
            <span>Опубликовать базовые</span>
          </button>

          <button
            type="button"
            onClick={openAddForm}
            data-testid="admin-shop-add-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-xs font-bold text-[var(--color-accent-text)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Добавить скин</span>
          </button>
        </div>
      </div>

      {/* Banners */}
      {cloudError && (
        <div
          role="alert"
          data-testid="admin-shop-cloud-error"
          className="rounded-xl border border-amber-500/45 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100 break-words"
        >
          {cloudError}
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="admin-shop-error"
          className="rounded-xl border border-rose-500/45 bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-100 break-words"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          data-testid="admin-shop-notice"
          className="rounded-xl border border-emerald-500/45 bg-emerald-950/35 px-3.5 py-2.5 text-xs font-medium text-emerald-100"
        >
          {notice}
        </div>
      )}

      {/* Add / Edit Form */}
      {formOpen && (
        <form
          onSubmit={handleFormSubmit}
          data-testid="admin-shop-form"
          className="rounded-2xl border border-[var(--color-accent-border)] bg-[var(--color-surface-subtle)] p-4 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--color-border-subtle)]">
            <h3 className="text-sm font-bold text-[var(--color-text)]">
              {editingItemId ? `Редактирование: ${editingItemId}` : 'Новый товар в магазине'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              className="p-1 rounded-lg border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
              aria-label="Закрыть форму"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                Категория
              </label>
              <select
                value={draft.category}
                disabled={Boolean(editingItemId)}
                onChange={(e) => updateDraftField('category', e.target.value as SkinCategory)}
                data-testid="admin-shop-form-category"
                className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text)] disabled:opacity-60 focus:outline-none focus:border-[var(--color-accent)]"
              >
                <option value="board">Доски (нарды)</option>
                <option value="checkers">Фишки (шашки)</option>
                <option value="dice">Зары (кубики)</option>
              </select>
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
                onChange={(e) => updateDraftField('name', e.target.value)}
                placeholder="Например: Сапфировый бархат"
                data-testid="admin-shop-form-name"
                className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                ID / ключ скина
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  required
                  readOnly={Boolean(editingItemId)}
                  value={draft.id}
                  onChange={(e) => {
                    setIdManuallyEdited(true);
                    updateDraftField('id', e.target.value);
                  }}
                  placeholder="board_sapphire_velvet"
                  data-testid="admin-shop-form-id"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] font-mono text-xs text-[var(--color-text)] read-only:opacity-60 focus:outline-none focus:border-[var(--color-accent)]"
                />
                {!editingItemId && (
                  <button
                    type="button"
                    title="Сгенерировать ID из названия"
                    onClick={() => {
                      setIdManuallyEdited(false);
                      setDraft((prev) => ({
                        ...prev,
                        id: slugifySkinId(prev.category, prev.name || 'custom'),
                      }));
                    }}
                    className="px-2.5 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[11px] font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer shrink-0"
                  >
                    Auto
                  </button>
                )}
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                Краткое описание в 1 строку (до {MAX_SKIN_DESC_LEN} симв.)
              </label>
              <input
                type="text"
                maxLength={MAX_SKIN_DESC_LEN}
                value={draft.description}
                onChange={(e) => updateDraftField('description', e.target.value)}
                placeholder="Например: Глубокий синий фетр и матовая латунь"
                data-testid="admin-shop-form-desc"
                className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  Цена (🪙 coins)
                </label>
                <input
                  type="number"
                  min={0}
                  max={MAX_SKIN_PRICE_COINS}
                  step={1}
                  required
                  value={draft.priceCoins}
                  onChange={(e) => updateDraftField('priceCoins', e.target.value)}
                  data-testid="admin-shop-form-price"
                  className="w-full px-3 py-2 rounded-lg border border-amber-400/45 bg-[var(--color-surface)] font-mono-tabular text-xs font-bold text-amber-200 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1">
                  Порядок
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  required
                  value={draft.sortOrder}
                  onChange={(e) => updateDraftField('sortOrder', e.target.value)}
                  data-testid="admin-shop-form-sort"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] font-mono-tabular text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </div>
            </div>
          </div>

          {/* Preview source */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)]/80 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-semibold text-[var(--color-text-secondary)]">
                Превью товара · {CATEGORY_LABELS[draft.category]} ({PREVIEW_CATEGORY_SPECS[draft.category].renderSizeLabel})
              </div>
              <div className="inline-flex rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-0.5 text-[11px]">
                {(
                  [
                    { id: 'preset', label: 'Встроенное', Icon: ImageIcon },
                    { id: 'upload', label: 'Файл', Icon: Upload },
                    { id: 'url', label: 'URL', Icon: Link2 },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setPreviewMode(id);
                      setPreviewRatioError(null);
                      setPreviewRatioOk(null);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
                      previewMode === id
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div
              data-testid="admin-shop-preview-hint"
              className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--color-text-muted)] leading-snug"
            >
              Формат: <span className="font-semibold text-[var(--color-text-secondary)]">{PREVIEW_CATEGORY_SPECS[draft.category].formatLabel}</span>
              {' · '}Пропорции: <span className="font-semibold text-[var(--color-text-secondary)]">{PREVIEW_CATEGORY_SPECS[draft.category].aspectLabel}</span>
              {' · '}В списке: <span className="font-mono text-[var(--color-text-secondary)]">{PREVIEW_CATEGORY_SPECS[draft.category].renderSizeLabel}</span>
              {' · '}Лимит: <span className="font-semibold text-[var(--color-text-secondary)]">до 1 МБ</span> (SVG и GIF запрещены).
            </div>

            {previewMode === 'upload' && (
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={PREVIEW_CATEGORY_SPECS[draft.category].acceptAttr}
                  onChange={handleImageFileSelect}
                  data-testid="admin-shop-file-input"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="admin-shop-upload-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>Загрузить изображение</span>
                </button>
                {draft.previewImageUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      updateDraftField('previewImageUrl', '');
                      setPreviewRatioError(null);
                      setPreviewRatioOk(null);
                    }}
                    className="text-[11px] font-semibold text-rose-300 hover:underline cursor-pointer"
                  >
                    Очистить
                  </button>
                )}
              </div>
            )}

            {previewMode === 'url' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="url"
                  value={draft.previewImageUrl ?? ''}
                  onChange={(e) => updateDraftField('previewImageUrl', e.target.value)}
                  placeholder={
                    draft.category === 'board'
                      ? 'https://example.com/board-preview.webp'
                      : 'https://example.com/piece-preview.png'
                  }
                  data-testid="admin-shop-form-url"
                  className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                />
                <button
                  type="button"
                  onClick={handleCheckUrlAspectRatio}
                  className="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] cursor-pointer whitespace-nowrap"
                >
                  Проверить пропорции
                </button>
              </div>
            )}

            {previewRatioError && (
              <p
                role="alert"
                data-testid="admin-shop-preview-error"
                className="text-[11px] font-semibold text-rose-300"
              >
                {previewRatioError}
              </p>
            )}
            {previewRatioOk && (
              <p
                data-testid="admin-shop-preview-ok"
                className="text-[11px] font-semibold text-emerald-300"
              >
                {previewRatioOk}
              </p>
            )}
          </div>

          {/* Category-specific style overrides */}
          {draft.category === 'board' && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {(
                [
                  ['frameColor', 'Рамка'],
                  ['fieldColor', 'Поле'],
                  ['oddPointColor', 'Лучи 1'],
                  ['evenPointColor', 'Лучи 2'],
                  ['pointBorderColor', 'Обводка'],
                ] as const
              ).map(([fieldKey, label]) => (
                <label
                  key={fieldKey}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-2.5 py-1.5 text-[11px] text-[var(--color-text-secondary)]"
                >
                  <span>{label}</span>
                  <input
                    type="color"
                    value={draft.boardPatch?.[fieldKey] ?? DEFAULT_BOARD_COLORS[fieldKey]}
                    onChange={(e) => {
                      const nextPatch = {
                        ...(draft.boardPatch ?? DEFAULT_BOARD_COLORS),
                        [fieldKey]: e.target.value,
                      };
                      setDraft((prev) => ({
                        ...prev,
                        boardPatch: nextPatch,
                        previewSwatches: [
                          nextPatch.frameColor ?? DEFAULT_BOARD_COLORS.frameColor,
                          nextPatch.fieldColor ?? DEFAULT_BOARD_COLORS.fieldColor,
                          nextPatch.oddPointColor ?? DEFAULT_BOARD_COLORS.oddPointColor,
                        ],
                      }));
                    }}
                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                  />
                </label>
              ))}
            </div>
          )}

          {draft.category === 'checkers' && (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              <select
                value={draft.checkerStyle ?? 'classic'}
                onChange={(e) =>
                  updateDraftField('checkerStyle', e.target.value as CheckerStyle)
                }
                className="px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text)]"
              >
                {CHECKER_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {(
                [
                  ['whiteCheckerColor', 'Белая (внеш)'],
                  ['whiteCheckerInnerColor', 'Белая (центр)'],
                  ['blackCheckerColor', 'Чёрная (внеш)'],
                  ['blackCheckerInnerColor', 'Чёрная (центр)'],
                ] as const
              ).map(([fieldKey, label]) => (
                <label
                  key={fieldKey}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-2.5 py-1.5 text-[11px] text-[var(--color-text-secondary)]"
                >
                  <span className="truncate">{label}</span>
                  <input
                    type="color"
                    value={draft.checkerColors?.[fieldKey] ?? DEFAULT_CHECKER_COLORS[fieldKey]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        checkerColors: {
                          ...(prev.checkerColors ?? DEFAULT_CHECKER_COLORS),
                          [fieldKey]: e.target.value,
                        },
                      }))
                    }
                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer shrink-0"
                  />
                </label>
              ))}
            </div>
          )}

          {draft.category === 'dice' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[var(--color-text-muted)]">
                Стиль 3D-заров:
              </span>
              {DICE_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateDraftField('diceStyle', opt.value)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                    draft.diceStyle === opt.value
                      ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Live compact row preview (identical to SkinShopModal) */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[var(--color-text-muted)]">
              Предпросмотр строки в магазине игрока:
            </div>
            <div className="max-w-[540px] flex items-center gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-2.5 py-1.5 sm:gap-3 sm:px-3">
              <SkinThumbnail item={livePreviewItem} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-bold leading-snug text-[var(--color-text)]">
                  {livePreviewItem.name}
                </div>
                <div className="truncate text-[11px] leading-snug text-[var(--color-text-muted)]">
                  {livePreviewItem.description}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[11px] font-bold leading-none text-amber-200 whitespace-nowrap">
                  <Coins className="h-3 w-3 shrink-0" />
                  <span>
                    {livePreviewItem.priceCoins === 0
                      ? 'Бесплатно'
                      : formatShopCoins(livePreviewItem.priceCoins)}
                  </span>
                </span>
                <span className="inline-flex h-7 items-center rounded-lg border border-amber-400/75 bg-gradient-to-b from-amber-500 to-amber-700 px-2.5 text-[11px] font-bold text-[#1c1008]">
                  {livePreviewItem.priceCoins === 0 ? 'Надеть' : 'Купить'}
                </span>
              </div>
            </div>
          </div>

          {/* Active toggle + actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--color-border-subtle)]">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--color-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => updateDraftField('isActive', e.target.checked)}
                data-testid="admin-shop-form-active"
                className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
              />
              <span>Активен (показывать игрокам в магазине)</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeForm}
                className="px-3.5 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text-secondary)] cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={formBusy}
                data-testid="admin-shop-form-save-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs font-bold text-[var(--color-accent-text)] cursor-pointer"
              >
                {formBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{editingItemId ? 'Сохранить изменения' : 'Добавить в магазин'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filters + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-1 text-xs"
          role="tablist"
          aria-label="Фильтр категорий магазина"
        >
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'board', label: 'Доски' },
              { id: 'checkers', label: 'Фишки' },
              { id: 'dice', label: 'Зары' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              data-testid={`admin-shop-filter-${tab.id}`}
              className={`px-3 py-1.5 rounded-lg font-semibold leading-none transition whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? 'border border-[var(--color-accent-border)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                  : 'border border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              {tab.label} ({categoryCounts[tab.id]})
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--color-text-dim)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по названию или ID…"
            data-testid="admin-shop-search"
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
          />
        </div>
      </div>

      {/* Items List */}
      <div className="space-y-2" data-testid="admin-shop-list">
        {filteredItems.length === 0 ? (
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] py-10 text-center text-xs text-[var(--color-text-dim)]">
            По выбранному фильтру скинов нет.
          </div>
        ) : (
          filteredItems.map((item) => {
            const isBuiltIn = SKIN_CATALOG.some((base) => base.id === item.id);
            const isHidden = item.isActive === false;
            const isBusy = busyId === item.id;
            const priceDraft = priceDrafts[item.id] ?? String(item.priceCoins);
            const priceDirty = Number(priceDraft) !== item.priceCoins;
            const confirmingDelete = deleteConfirmId === item.id;

            return (
              <article
                key={item.id}
                data-testid={`admin-shop-row-${item.id}`}
                className={`flex flex-col lg:flex-row lg:items-center gap-2.5 rounded-xl border px-3 py-2 transition ${
                  isHidden
                    ? 'border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/70 opacity-75'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)]/40 hover:border-[var(--color-border-strong)]'
                }`}
              >
                {/* Identical compact preview to SkinShopModal */}
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <SkinThumbnail item={item} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-[13px] font-bold leading-snug text-[var(--color-text)]">
                        {item.name}
                      </h3>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--color-surface)] border border-[var(--color-border-subtle)] text-[10px] font-semibold text-[var(--color-text-muted)]">
                        {CATEGORY_LABELS[item.category]}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--color-text-dim)] truncate">
                        {item.id}
                      </span>
                      {isHidden && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-950/60 border border-rose-500/40 text-[10px] font-semibold text-rose-200">
                          Скрыт
                        </span>
                      )}
                    </div>
                    <p
                      className="truncate text-[11px] leading-snug text-[var(--color-text-muted)] mt-0.5"
                      title={item.description}
                    >
                      {item.description || '—'}
                    </p>
                  </div>
                </div>

                {/* Inline price edit + actions */}
                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2 py-1">
                    <Coins className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <input
                      type="number"
                      min={0}
                      max={MAX_SKIN_PRICE_COINS}
                      step={1}
                      aria-label={`Цена ${item.name}`}
                      value={priceDraft}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      data-testid={`admin-shop-price-input-${item.id}`}
                      className="w-20 bg-transparent font-mono-tabular text-xs font-bold text-amber-200 focus:outline-none text-right"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={isBusy || (!priceDirty && priceDraft !== '')}
                    onClick={() => void handleInlinePriceSave(item)}
                    data-testid={`admin-shop-price-save-${item.id}`}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold transition whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                      priceDirty
                        ? 'border-amber-400/75 bg-amber-500 text-[#1c1008] hover:brightness-105'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]'
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : priceDirty ? (
                      <Save className="w-3 h-3" />
                    ) : (
                      <Check className="w-3 h-3" />
                    )}
                    <span>Сохранить</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleActive(item)}
                    title={isHidden ? 'Включить в магазине' : 'Скрыть из магазина'}
                    data-testid={`admin-shop-toggle-${item.id}`}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50 ${
                      isHidden
                        ? 'border-emerald-500/45 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-950/60'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    {isHidden ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditForm(item)}
                    title="Редактировать"
                    data-testid={`admin-shop-edit-${item.id}`}
                    className="inline-flex h-8 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[var(--color-text-secondary)] hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  {confirmingDelete ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteItem(item)}
                        data-testid={`admin-shop-delete-confirm-${item.id}`}
                        className="inline-flex h-8 items-center rounded-lg border border-rose-500/60 bg-rose-700 px-2 text-[11px] font-bold text-white cursor-pointer"
                      >
                        {isBuiltIn ? 'Сбросить' : 'Удалить'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(null)}
                        className="inline-flex h-8 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[11px] text-[var(--color-text-muted)] cursor-pointer"
                      >
                        Отмена
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setDeleteConfirmId(item.id)}
                      title={
                        isBuiltIn
                          ? 'Сбросить облачную настройку к стандартной'
                          : 'Удалить скин'
                      }
                      data-testid={`admin-shop-delete-${item.id}`}
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-rose-300/80 hover:border-rose-500/50 hover:text-rose-200 cursor-pointer"
                    >
                      {isBuiltIn ? (
                        <RotateCcw className="w-3.5 h-3.5" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
};
