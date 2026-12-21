import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Coins,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DEFAULT_BOARD_THEME } from '../game/boardTheme';
import {
  MAX_SKIN_PRICE_COINS,
  SKIN_CATALOG,
  SkinCatalogItem,
  SkinItemDraft,
  formatShopCoins,
  validateSkinItemDraft,
} from '../game/skinShop';
import { BoardThemeConfig, SkinCategory } from '../game/types';
import {
  adminDeleteShopItem,
  adminSaveShopItem,
  adminSeedDefaultShopItems,
} from '../services/skinShopService';
import { AdminSkinEditor } from './AdminSkinEditor';
import { SkinThumbnail } from './SkinShopModal';

interface AdminShopManagerProps {
  catalog: readonly SkinCatalogItem[];
  cloudDocsCount: number;
  cloudError: string | null;
  currentUid: string;
  currentEmail?: string | null;
  isFirebase: boolean;
  boardTheme?: BoardThemeConfig;
  onCatalogUpdated: (items: SkinCatalogItem[]) => void;
}

type CategoryFilter = 'all' | SkinCategory;

const CATEGORY_LABELS: Record<SkinCategory, string> = {
  board: 'Доски',
  checkers: 'Фишки',
  dice: 'Зары',
};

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
    boardParts: item.boardParts ? { ...item.boardParts } : undefined,
    checkerParts: item.checkerParts ? { ...item.checkerParts } : undefined,
    diceParts: item.diceParts
      ? {
          whiteFaces: item.diceParts.whiteFaces ? { ...item.diceParts.whiteFaces } : undefined,
          blackFaces: item.diceParts.blackFaces ? { ...item.diceParts.blackFaces } : undefined,
        }
      : undefined,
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
  boardTheme,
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
  const [rulesCopyBusy, setRulesCopyBusy] = useState(false);
  const [rulesCopied, setRulesCopied] = useState(false);
  const [rulesFallbackText, setRulesFallbackText] = useState<string | null>(null);

  // Add / edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [idManuallyEdited, setIdManuallyEdited] = useState(false);
  const [draft, setDraft] = useState<SkinItemDraft>(() =>
    createEmptyDraft('board', 120)
  );
  const [formBusy, setFormBusy] = useState(false);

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
    setError(null);
    setFormOpen(true);
  };

  const openEditForm = (item: SkinCatalogItem) => {
    setEditingItemId(item.id);
    setIdManuallyEdited(true);
    setDraft(itemToDraft(item));
    setError(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingItemId(null);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const effectiveDraft: SkinItemDraft = {
      ...draft,
      previewImageUrl: (draft.previewImageUrl ?? '').trim(),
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

  const handleCopyFirestoreRules = async () => {
    setRulesCopyBusy(true);
    setRulesCopied(false);
    try {
      const mod = await import('../../firestore.rules?raw');
      const rulesText = typeof mod.default === 'string' ? mod.default : '';
      if (!rulesText.startsWith("rules_version = '2';")) {
        throw new Error('Не удалось загрузить корректный файл firestore.rules.');
      }
      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(rulesText);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied && typeof document !== 'undefined') {
        try {
          const ta = document.createElement('textarea');
          ta.value = rulesText;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          ta.style.top = '0';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          copied = document.execCommand('copy');
          document.body.removeChild(ta);
        } catch {
          copied = false;
        }
      }
      if (copied) {
        setRulesCopied(true);
        setRulesFallbackText(null);
        showNotice(
          'firestore.rules скопирован! В Firebase Console (inardi-df7fc → (default) → Rules) нажмите Ctrl+A → Delete → Ctrl+V → Publish.'
        );
        window.setTimeout(() => setRulesCopied(false), 3000);
      } else {
        setRulesFallbackText(rulesText);
        showNotice(
          'Выделите весь текст в поле ниже (Ctrl+A → Ctrl+C) и вставьте в Firebase Console → (default) → Rules.'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось прочитать файл firestore.rules.'
      );
    } finally {
      setRulesCopyBusy(false);
    }
  };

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
          {isFirebase && (
            <button
              type="button"
              disabled={rulesCopyBusy}
              onClick={() => void handleCopyFirestoreRules()}
              data-testid="admin-copy-firestore-rules-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/45 bg-amber-950/35 hover:bg-amber-900/45 disabled:opacity-50 text-xs font-semibold text-amber-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              {rulesCopyBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : rulesCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {rulesCopied ? 'Скопировано!' : 'Скопировать firestore.rules'}
              </span>
            </button>
          )}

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

      {rulesFallbackText !== null && (
        <div className="rounded-xl border border-amber-500/45 bg-amber-950/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-amber-100">
            <span className="font-semibold">
              Актуальный firestore.rules (нажмите внутри → Ctrl+A → Ctrl+C):
            </span>
            <button
              type="button"
              onClick={() => setRulesFallbackText(null)}
              className="px-2 py-0.5 rounded border border-amber-500/40 hover:bg-amber-900/40 text-[11px] cursor-pointer"
            >
              Закрыть
            </button>
          </div>
          <textarea
            readOnly
            value={rulesFallbackText}
            onFocus={(e) => e.currentTarget.select()}
            data-testid="admin-firestore-rules-textarea"
            className="w-full h-56 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 font-mono text-[11px] text-[var(--color-text)] focus:outline-none"
          />
        </div>
      )}

      {/* Add / Edit Modular Skin Editor */}
      {formOpen && (
        <AdminSkinEditor
          draft={draft}
          isEditing={Boolean(editingItemId)}
          idManuallyEdited={idManuallyEdited}
          baseTheme={boardTheme ?? DEFAULT_BOARD_THEME}
          busy={formBusy}
          error={error}
          onChangeDraft={setDraft}
          onToggleIdManual={setIdManuallyEdited}
          onSubmit={handleFormSubmit}
          onCancel={closeForm}
        />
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
