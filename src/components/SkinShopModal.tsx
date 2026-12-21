import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Coins,
  Palette,
  ShoppingBag,
  Wallet,
  X,
} from 'lucide-react';
import {
  SKIN_CATALOG,
  SkinCatalogItem,
  evaluateSkinPurchase,
  formatShopCoins,
} from '../game/skinShop';
import {
  EquippedSkinsState,
  ShopCurrency,
  SkinCategory,
} from '../game/types';
import { CheckerPiece } from './CheckerPiece';
import { DieFace } from './DiceTray';

interface SkinShopModalProps {
  isOpen: boolean;
  shopCoinsBalance: number; // Yellow coins — shop only
  roomCreditsBalance: number; // Kept for purchase evaluator compatibility
  ownedSkinIds: readonly string[];
  equippedSkins: EquippedSkinsState;
  catalog?: readonly SkinCatalogItem[];
  busy: boolean;
  error: string | null;
  notice: string | null;
  initialTab?: SkinCategory;
  onPurchaseSkin: (skinId: string, selectedCurrency: ShopCurrency) => Promise<void>;
  onEquipSkin: (category: SkinCategory, skinId: string) => Promise<void>;
  onOpenCoins: () => void;
  onClose: () => void;
}

const CATEGORY_TABS: readonly {
  id: SkinCategory;
  label: string;
}[] = [
  { id: 'board', label: 'Доски' },
  { id: 'checkers', label: 'Шашки' },
  { id: 'dice', label: 'Зары' },
];

export const SkinThumbnail: React.FC<{ item: SkinCatalogItem }> = ({ item }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [item.previewImageUrl, item.boardParts, item.checkerParts, item.diceParts]);

  if (item.category === 'board') {
    const bp = item.boardParts;
    const hasHalves = Boolean(bp?.leftHalfImageUrl || bp?.rightHalfImageUrl);
    if (hasHalves) {
      const barBg = bp?.barColor ?? '#1d100a';
      const barAlpha = (bp?.barOpacity ?? 100) / 100;
      const barW = Math.max(0, Math.min(10, Math.round((bp?.barWidthPx ?? 24) / 6)));
      return (
        <div
          className="relative flex h-[44px] w-[72px] shrink-0 overflow-hidden rounded-lg border-2 border-[#311c0f] bg-[#1a0e07] shadow-inner"
          data-testid={`skin-thumb-board-halves-${item.id}`}
        >
          <div className="relative flex-1 h-full overflow-hidden bg-[#2b1a0f]">
            {bp?.leftHalfImageUrl && (
              <img
                src={bp.leftHalfImageUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            )}
          </div>
          <div
            className="h-full shrink-0 z-10"
            style={{
              width: `${barW}px`,
              backgroundColor: barBg,
              opacity: barAlpha,
              transform: bp?.barOffsetPx
                ? `translateX(${Math.round(bp.barOffsetPx / 6)}px)`
                : undefined,
            }}
          />
          <div className="relative flex-1 h-full overflow-hidden bg-[#2b1a0f]">
            {bp?.rightHalfImageUrl && (
              <img
                src={bp.rightHalfImageUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            )}
          </div>
          {bp?.trianglesLayerImageUrl && (
            <img
              src={bp.trianglesLayerImageUrl}
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
          )}
        </div>
      );
    }
  }

  if (item.category === 'checkers') {
    const whiteUrl = item.checkerParts?.whiteImageUrl;
    const blackUrl = item.checkerParts?.blackImageUrl;
    if (whiteUrl || blackUrl) {
      return (
        <div
          className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/90"
          data-testid={`skin-thumb-checkers-pair-${item.id}`}
        >
          <div className="flex items-center -space-x-2">
            <CheckerPiece
              owner="white"
              diameterPx={22}
              outerColor={item.checkerColors?.whiteCheckerColor}
              innerColor={item.checkerColors?.whiteCheckerInnerColor}
              checkerStyle={item.checkerStyle ?? 'classic'}
              imageUrl={whiteUrl ?? item.previewImageUrl}
              dedicatedImage={Boolean(whiteUrl)}
            />
            <CheckerPiece
              owner="black"
              diameterPx={22}
              outerColor={item.checkerColors?.blackCheckerColor}
              innerColor={item.checkerColors?.blackCheckerInnerColor}
              checkerStyle={item.checkerStyle ?? 'classic'}
              imageUrl={blackUrl ?? item.previewImageUrl}
              dedicatedImage={Boolean(blackUrl)}
            />
          </div>
        </div>
      );
    }
  }

  if (item.category === 'dice') {
    const wFaces = item.diceParts?.whiteFaces;
    const bFaces = item.diceParts?.blackFaces;
    const hasFaces =
      Boolean(wFaces && Object.keys(wFaces).length > 0) ||
      Boolean(bFaces && Object.keys(bFaces).length > 0);
    if (hasFaces) {
      return (
        <div
          className="relative flex h-[48px] w-[48px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/90"
          data-testid={`skin-thumb-dice-faces-${item.id}`}
        >
          <div className="absolute left-0.5 top-0.5 origin-top-left scale-[0.66]">
            <DieFace
              value={6}
              compact
              diceStyle={item.diceStyle ?? 'classic'}
              diceFaceImages={wFaces ?? bFaces}
            />
          </div>
          <div className="absolute bottom-0.5 right-0.5 origin-bottom-right scale-[0.66]">
            <DieFace
              value={5}
              compact
              diceStyle={item.diceStyle ?? 'classic'}
              diceFaceImages={bFaces ?? wFaces}
            />
          </div>
        </div>
      );
    }
  }

  if (item.previewImageUrl && !imgFailed) {
    const handleThumbError = () => {
      setImgFailed(true);
      if (typeof console !== 'undefined') {
        console.warn('[skin:shop-thumb] Failed to load preview image:', {
          id: item.id,
          category: item.category,
          length: item.previewImageUrl?.length ?? 0,
        });
      }
    };
    if (item.category === 'board') {
      return (
        <div className="h-[44px] w-[72px] shrink-0 overflow-hidden rounded-lg border-2 border-[#311c0f] bg-black/30 shadow-inner">
          <img
            src={item.previewImageUrl}
            alt={item.name}
            onError={handleThumbError}
            className="h-full w-full object-cover"
          />
        </div>
      );
    }
    if (item.category === 'checkers') {
      // Legacy single checker image: still show combined pair (white + black)!
      return (
        <div className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/90">
          <div className="flex items-center -space-x-2">
            <CheckerPiece
              owner="white"
              diameterPx={22}
              outerColor={item.checkerColors?.whiteCheckerColor}
              innerColor={item.checkerColors?.whiteCheckerInnerColor}
              checkerStyle={item.checkerStyle ?? 'classic'}
              imageUrl={item.previewImageUrl}
            />
            <CheckerPiece
              owner="black"
              diameterPx={22}
              outerColor={item.checkerColors?.blackCheckerColor}
              innerColor={item.checkerColors?.blackCheckerInnerColor}
              checkerStyle={item.checkerStyle ?? 'classic'}
              imageUrl={item.previewImageUrl}
            />
          </div>
        </div>
      );
    }
    return (
      <div className="h-[48px] w-[48px] shrink-0 overflow-hidden rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/90">
        <img
          src={item.previewImageUrl}
          alt={item.name}
          onError={handleThumbError}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (item.category === 'board') {
    const [frame, field, point] = item.previewSwatches ?? ['#311c0f', '#d2b98e', '#804726'];
    return (
      <div
        className="flex h-[44px] w-[72px] shrink-0 items-center justify-center rounded-lg border border-black/45 p-1 shadow-inner"
        style={{ backgroundColor: frame }}
      >
        <div
          className="flex h-full w-full items-center justify-between overflow-hidden rounded-[4px] px-1"
          style={{ backgroundColor: field }}
        >
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-full w-2 opacity-95"
              style={{
                backgroundColor: idx % 2 === 0 ? point : frame,
                clipPath:
                  idx % 2 === 0
                    ? 'polygon(50% 0, 100% 100%, 0 100%)'
                    : 'polygon(0 0, 100% 0, 50% 100%)',
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (item.category === 'checkers') {
    return (
      <div className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/90">
        <div className="flex items-center -space-x-2">
          <CheckerPiece
            owner="white"
            diameterPx={22}
            outerColor={item.checkerColors?.whiteCheckerColor}
            innerColor={item.checkerColors?.whiteCheckerInnerColor}
            checkerStyle={item.checkerStyle ?? 'classic'}
          />
          <CheckerPiece
            owner="black"
            diameterPx={22}
            outerColor={item.checkerColors?.blackCheckerColor}
            innerColor={item.checkerColors?.blackCheckerInnerColor}
            checkerStyle={item.checkerStyle ?? 'classic'}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-[48px] w-[48px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/90">
      <div className="absolute left-0.5 top-0.5 origin-top-left scale-[0.66]">
        <DieFace value={6} compact diceStyle={item.diceStyle ?? 'classic'} />
      </div>
      <div className="absolute bottom-0.5 right-0.5 origin-bottom-right scale-[0.66]">
        <DieFace value={5} compact diceStyle={item.diceStyle ?? 'classic'} />
      </div>
    </div>
  );
};

export const SkinShopModal: React.FC<SkinShopModalProps> = ({
  isOpen,
  shopCoinsBalance,
  roomCreditsBalance,
  ownedSkinIds,
  equippedSkins,
  catalog,
  busy,
  error,
  notice,
  initialTab = 'board',
  onPurchaseSkin,
  onEquipSkin,
  onOpenCoins,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SkinCategory>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [initialTab, isOpen]);

  const ownedSet = useMemo(() => new Set(ownedSkinIds), [ownedSkinIds]);
  const effectiveCatalog = catalog ?? SKIN_CATALOG;

  const itemsInCategory = useMemo(
    () =>
      effectiveCatalog.filter(
        (item) => item.category === activeTab && item.isActive !== false
      ),
    [activeTab, effectiveCatalog]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skin-shop-modal-title"
      data-testid="skin-shop-modal"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[86vh] w-full max-w-[580px] flex-col overflow-hidden rounded-2xl border border-[var(--color-border-strong)] bg-gradient-to-b from-[var(--color-surface-elevated)] via-[var(--color-surface)] to-[var(--color-bg-deep)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Compact Header */}
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--color-border-subtle)] px-3.5 py-2.5 sm:px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/50 bg-amber-500/15 text-amber-300">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="skin-shop-modal-title"
                className="font-serif text-base font-bold leading-tight text-[var(--color-text)] sm:text-lg"
              >
                Магазин
              </h2>
              <p className="truncate text-[11px] leading-tight text-[var(--color-text-muted)]">
                Оплата только жёлтыми монетами (coins)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть магазин"
            data-testid="skin-shop-close-btn"
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1 text-[var(--color-text-secondary)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Compact Balance Bar + Category Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/90 px-3.5 py-2 sm:px-4">
          <div
            className="flex items-center gap-2 min-w-0"
            data-testid="shop-coins-balance-card"
          >
            <Coins className="h-4 w-4 shrink-0 text-amber-300" />
            <span
              className="font-mono text-sm font-bold text-amber-200 tabular-nums sm:text-base"
              data-testid="shop-coins-balance-value"
            >
              {formatShopCoins(shopCoinsBalance)}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenCoins}
            data-testid="shop-open-coins-btn"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-900/40 px-2.5 text-[11px] font-bold text-amber-100 transition hover:bg-amber-900/65 cursor-pointer whitespace-nowrap"
          >
            <Wallet className="h-3 w-3 shrink-0" />
            <span>Купить монеты</span>
          </button>
        </div>

        <div className="flex items-center border-b border-[var(--color-border-subtle)] px-3.5 py-1.5 sm:px-4">
          <div className="inline-flex rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-0.5 text-[11px]">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                data-testid={`shop-tab-${tab.id}`}
                className={`rounded-md px-2.5 py-1 font-semibold leading-none transition whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? 'border border-[var(--color-accent-border)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                    : 'border border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Compact Scrollable List with Thin Scrollbar */}
        <div
          className="flex-1 overflow-y-auto px-3 py-2 sm:px-4 sm:py-2.5 space-y-1.5 theme-scrollbar"
          data-testid="shop-items-list"
        >
          {error && (
            <div
              role="alert"
              data-testid="shop-error-banner"
              className="mb-1.5 rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 text-[11px] font-medium text-rose-100 break-words"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              data-testid="shop-notice-banner"
              className="mb-1.5 rounded-lg border border-emerald-500/45 bg-emerald-950/35 px-3 py-2 text-[11px] font-medium text-emerald-100"
            >
              {notice}
            </div>
          )}

          {itemsInCategory.length === 0 && (
            <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)]/70 px-4 py-8 text-center text-xs text-[var(--color-text-muted)]">
              В этой категории пока нет доступных товаров.
            </div>
          )}

          {itemsInCategory.map((item) => {
            const isFree = Boolean(item.isDefault || item.priceCoins === 0);
            const isOwned = isFree || ownedSet.has(item.id);
            const isEquipped = equippedSkins[item.category] === item.id;
            const check = evaluateSkinPurchase({
              skinId: item.id,
              selectedCurrency: 'coins',
              shopCoinsBalance,
              roomCreditsBalance,
              ownedSkinIds,
              catalog: effectiveCatalog,
            });

            return (
              <article
                key={item.id}
                data-testid={`skin-card-${item.id}`}
                data-currency="coins"
                className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5 transition sm:gap-3 sm:px-3 ${
                  isEquipped
                    ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)]/95 hover:border-[var(--color-border-strong)]'
                }`}
              >
                {/* Left: Compact Preview Thumbnail */}
                <SkinThumbnail item={item} />

                {/* Center: Title + 1-line Description */}
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[13px] font-bold leading-snug text-[var(--color-text)]">
                    {item.name}
                  </h3>
                  <p
                    className="truncate text-[11px] leading-snug text-[var(--color-text-muted)]"
                    title={item.description}
                  >
                    {item.description}
                  </p>
                </div>

                {/* Right: Price + Single Compact Action Button */}
                <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                  <span
                    data-testid={`skin-currency-indicator-${item.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-amber-200 whitespace-nowrap sm:text-[11px]"
                  >
                    <Coins className="h-2.5 w-2.5 shrink-0 sm:h-3 sm:w-3" />
                    <span>{isFree ? 'Бесплатно' : formatShopCoins(item.priceCoins)}</span>
                  </span>

                  {isOwned ? (
                    <button
                      type="button"
                      disabled={busy || isEquipped}
                      onClick={() => void onEquipSkin(item.category, item.id)}
                      data-testid={`skin-equip-btn-${item.id}`}
                      className={`inline-flex h-7 items-center justify-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold leading-none whitespace-nowrap transition ${
                        isEquipped
                          ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200 cursor-default'
                          : 'border-[var(--color-accent-border)] bg-[var(--color-surface-elevated)] text-[var(--color-accent)] hover:bg-[var(--color-surface-hover)] cursor-pointer'
                      }`}
                    >
                      {isEquipped ? (
                        <>
                          <Check className="h-3 w-3 shrink-0" />
                          <span>Надето</span>
                        </>
                      ) : (
                        <>
                          <Palette className="h-3 w-3 shrink-0" />
                          <span>Надеть</span>
                        </>
                      )}
                    </button>
                  ) : check.allowed ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onPurchaseSkin(item.id, 'coins')}
                      data-testid={`skin-buy-btn-${item.id}`}
                      className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-amber-400/75 bg-gradient-to-b from-amber-500 to-amber-700 px-2.5 text-[11px] font-bold leading-none text-[#1c1008] whitespace-nowrap transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                    >
                      <span>Купить</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      data-testid={`skin-buy-btn-${item.id}`}
                      className="inline-flex h-7 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2 text-[10px] font-semibold leading-none text-[var(--color-text-dim)] whitespace-nowrap cursor-not-allowed sm:text-[11px]"
                    >
                      Не хватает {check.missingCoins.toLocaleString('ru-RU')}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};
