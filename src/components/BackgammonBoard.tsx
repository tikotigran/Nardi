import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_BOARD_THEME,
  adjustHexColor,
  deriveBoardSurfaceCssVars,
} from '../game/boardTheme';
import { BoardThemeConfig, GameState, MoveOption, MoveStep, Player } from '../game/types';
import { getBoardViewLayout } from '../game/boardView';
import {
  computeCheckerStackLayout,
  computePointCheckerGeometry,
} from '../game/stackLayout';
import { CheckerPiece } from './CheckerPiece';
import { DiceTray, DieFace } from './DiceTray';
import { useI18n } from '../i18n/I18nContext';

interface BackgammonBoardProps {
  state: GameState;
  viewerSide?: Player;
  theme?: BoardThemeConfig;
  previewMode?: boolean;
  legalSteps: MoveStep[];
  moveOptionsForSelected: MoveOption[];
  selectedSource: number | 'bar' | null;
  isHumanTurn: boolean;
  diceRolling: boolean;
  canClickBoardToRoll: boolean;
  onSelectSource: (source: number | 'bar') => void;
  onExecuteOption: (option: MoveOption) => void;
  onBoardRoll: () => void;
}

function buildPointSvgPath(params: {
  W: number;
  H: number;
  checkerRadius: number;
  cornerRadiusPx: number;
  triangleHeightPercent: number;
  isTop: boolean;
}): string {
  const { W, H, checkerRadius, cornerRadiusPx, triangleHeightPercent, isTop } = params;
  const cx = W / 2;
  const halfBase = Math.min(W / 2 - 0.85, Math.max(checkerRadius + 1.25, W * 0.43));
  const baseEdgeY = isTop ? 0.85 : H - 0.85;
  const hRatio = Math.max(0.65, Math.min(0.9, triangleHeightPercent / 100));
  const tipY = isTop ? Math.round(H * hRatio) : Math.round(H * (1 - hRatio));
  const cr = Math.max(0, Math.min(cornerRadiusPx, halfBase));

  if (cr <= 0.5) {
    return `M ${cx - halfBase} ${baseEdgeY} L ${cx + halfBase} ${baseEdgeY} L ${cx} ${tipY} Z`;
  }

  if (cr >= halfBase - 0.5) {
    const wellR = halfBase;
    const cy0 = isTop ? baseEdgeY + wellR : baseEdgeY - wellR;
    const distToTip = Math.max(wellR + 1, Math.abs(tipY - cy0));
    const sinTheta = wellR / distToTip;
    const cosTheta = Math.sqrt(Math.max(0, 1 - sinTheta * sinTheta));
    const tanDx = wellR * cosTheta;
    const tanDy = wellR * sinTheta;
    const tangentY = isTop ? cy0 + tanDy : cy0 - tanDy;

    return isTop
      ? `M ${cx - tanDx} ${tangentY} A ${wellR} ${wellR} 0 1 1 ${cx + tanDx} ${tangentY} L ${cx} ${tipY} Z`
      : `M ${cx - tanDx} ${tangentY} A ${wellR} ${wellR} 0 1 0 ${cx + tanDx} ${tangentY} L ${cx} ${tipY} Z`;
  }

  const dx = -halfBase;
  const dy = tipY - baseEdgeY;
  const len = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / len;
  const uy = dy / len;

  const rightBaseX = cx + halfBase;
  const leftBaseX = cx - halfBase;

  return `M ${leftBaseX + cr} ${baseEdgeY} L ${rightBaseX - cr} ${baseEdgeY} Q ${rightBaseX} ${baseEdgeY} ${
    rightBaseX + ux * cr
  } ${baseEdgeY + uy * cr} L ${cx} ${tipY} L ${leftBaseX - ux * cr} ${
    baseEdgeY + uy * cr
  } Q ${leftBaseX} ${baseEdgeY} ${leftBaseX + cr} ${baseEdgeY} Z`;
}

export const BackgammonBoard: React.FC<BackgammonBoardProps> = ({
  state,
  viewerSide = 'white',
  theme,
  previewMode = false,
  legalSteps,
  moveOptionsForSelected,
  selectedSource,
  isHumanTurn,
  diceRolling,
  canClickBoardToRoll,
  onSelectSource,
  onExecuteOption,
  onBoardRoll,
}) => {
  const { t } = useI18n();
  const resolvedTheme = theme ?? DEFAULT_BOARD_THEME;
  const boardCssVars = useMemo(
    () => deriveBoardSurfaceCssVars(resolvedTheme),
    [resolvedTheme]
  );

  const { points, bar, borneOff, currentPlayer, config, lastMove, turnPhase, openingRoll } =
    state;
  const boardLayout = getBoardViewLayout(config.mode, viewerSide);
  const topSide: Player = boardLayout.topBearOffSide;
  const bottomSide: Player = boardLayout.bottomBearOffSide;
  const svgUid = useId().replace(/:/g, '');

  const quadrantTopLeftRef = useRef<HTMLDivElement | null>(null);
  const [slotSize, setSlotSize] = useState<{ width: number; height: number }>({
    width: 56,
    height: 250,
  });

  useEffect(() => {
    const el = quadrantTopLeftRef.current;
    if (!el) return;

    const updateSize = () => {
      const w = el.clientWidth / 6;
      const h = el.clientHeight;
      if (w > 12 && h > 50) {
        setSlotSize((prev) =>
          Math.abs(prev.width - w) < 0.5 && Math.abs(prev.height - h) < 0.5
            ? prev
            : { width: w, height: h }
        );
      }
    };

    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateSize());
      ro.observe(el);
      return () => ro.disconnect();
    }

    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const geometry = useMemo(
    () =>
      computePointCheckerGeometry(slotSize.width, slotSize.height, {
        checkerSizePercent: resolvedTheme.checkerSizePercent,
        firstCheckerOffsetPx: resolvedTheme.firstCheckerOffsetPx,
        maxStackHeightPercent: resolvedTheme.maxStackHeightPercent,
      }),
    [
      resolvedTheme.checkerSizePercent,
      resolvedTheme.firstCheckerOffsetPx,
      resolvedTheme.maxStackHeightPercent,
      slotSize.height,
      slotSize.width,
    ]
  );

  const legalSources = new Set<number | 'bar'>(legalSteps.map((s) => s.from));

  const getOptionForTarget = (target: number | 'off'): MoveOption | undefined =>
    moveOptionsForSelected.find((opt) => opt.to === target);

  const renderRailNumberCell = (pointNum: number) => {
    const isWhiteHead = config.mode === 'long' && pointNum === 24;
    const isBlackHead = config.mode === 'long' && pointNum === 12;
    return (
      <div
        key={`num-${pointNum}`}
        className="flex items-center justify-center select-none"
      >
        <span
          className={`font-mono-tabular text-[9px] sm:text-[10px] leading-none ${
            isWhiteHead || isBlackHead
              ? 'text-[#f3d193] font-bold'
              : 'text-[#bfa37b]/85 font-semibold'
          }`}
        >
          {pointNum}
        </span>
      </div>
    );
  };

  const renderNumberRail = (leftPts: number[], rightPts: number[], position: 'top' | 'bottom') => (
    <div
      className={`shrink-0 h-4 sm:h-[18px] grid grid-cols-[6fr_clamp(5px,var(--board-bar-w,40px),28px)_6fr] sm:grid-cols-[6fr_clamp(5px,var(--board-bar-w,40px),34px)_6fr] md:grid-cols-[6fr_var(--board-bar-w,40px)_6fr] items-center ${
        position === 'top' ? 'pb-0.5' : 'pt-0.5'
      }`}
      aria-hidden="true"
    >
      <div className="grid grid-cols-6 h-full items-center">
        {leftPts.map(renderRailNumberCell)}
      </div>
      <div className="h-full" />
      <div className="grid grid-cols-6 h-full items-center">
        {rightPts.map(renderRailNumberCell)}
      </div>
    </div>
  );

  const oddTopStop = adjustHexColor(resolvedTheme.oddPointColor, 18);
  const oddMidStop = resolvedTheme.oddPointColor;
  const oddTipStop = adjustHexColor(resolvedTheme.oddPointColor, -20);

  const evenTopStop = adjustHexColor(resolvedTheme.evenPointColor, 18);
  const evenMidStop = resolvedTheme.evenPointColor;
  const evenTipStop = adjustHexColor(resolvedTheme.evenPointColor, -18);

  const renderPoint = (pointNum: number, isTop: boolean) => {
    const pt = points[pointNum];
    const isSourceLegal = isHumanTurn && legalSources.has(pointNum);
    const isSelected = selectedSource === pointNum;
    const targetOption = isHumanTurn ? getOptionForTarget(pointNum) : undefined;
    const isTargetLegal = Boolean(targetOption);
    const isOdd = pointNum % 2 === 1;
    const isLastDest = lastMove?.to === pointNum;

    const { pointWidth: W, pointHeight: H, checkerDiameter: D, basePad, maxStackHeight } =
      geometry;
    const R = D / 2;

    const pointPathD = buildPointSvgPath({
      W,
      H,
      checkerRadius: R,
      cornerRadiusPx: resolvedTheme.triangleCornerRadiusPx,
      triangleHeightPercent: resolvedTheme.triangleHeightPercent,
      isTop,
    });

    const stack = computeCheckerStackLayout({
      count: pt.count,
      checkerDiameter: D,
      maxStackHeight,
      stepPercent: resolvedTheme.checkerStepPercent,
    });

    const handleClick = () => {
      if (!isHumanTurn) return;
      if (targetOption) {
        onExecuteOption(targetOption);
        return;
      }
      if (isSourceLegal) {
        onSelectSource(pointNum);
      }
    };

    const ownerText =
      pt.count > 0
        ? `${pt.count} ${pt.owner === 'white' ? 'бел.' : 'чёрн.'}`
        : 'пусто';

    const ariaLabel = targetOption
      ? `Пункт ${pointNum}: пойти сюда (+${targetOption.totalDieValue})${
          targetOption.hitsCount > 0 ? ', со сбиванием' : ''
        }`
      : isSourceLegal
      ? `Пункт ${pointNum}: ${ownerText}, выбрать для хода`
      : `Пункт ${pointNum}: ${ownerText}`;

    const fillId = isOdd
      ? `${svgUid}-pt-odd-${isTop ? 't' : 'b'}`
      : `${svgUid}-pt-even-${isTop ? 't' : 'b'}`;
    const grainId = `${svgUid}-grain-${pointNum}`;

    const lastCheckerOffset =
      stack.offsets.length > 0 ? stack.offsets[stack.offsets.length - 1] : 0;
    const markerOffset =
      pt.count === 0
        ? basePad + Math.max(4, R * 0.45)
        : Math.min(maxStackHeight - 24, basePad + lastCheckerOffset + D * 0.72);

    return (
      <button
        key={pointNum}
        type="button"
        onClick={handleClick}
        disabled={!isSourceLegal && !isTargetLegal}
        data-point={pointNum}
        data-checker-count={pt.count}
        aria-label={ariaLabel}
        className={`relative z-[1] h-full w-full block overflow-visible group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5b869] ${
          isSourceLegal || isTargetLegal ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        {/* Clean Wooden Triangle Inlay with Rounded Base & Continuous Warm Chamfer */}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={fillId}
              x1="0"
              y1={isTop ? '0' : '1'}
              x2="0"
              y2={isTop ? '1' : '0'}
            >
              {isOdd ? (
                <>
                  <stop offset="0%" stopColor={oddTopStop} />
                  <stop offset="55%" stopColor={oddMidStop} />
                  <stop offset="100%" stopColor={oddTipStop} />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor={evenTopStop} />
                  <stop offset="55%" stopColor={evenMidStop} />
                  <stop offset="100%" stopColor={evenTipStop} />
                </>
              )}
            </linearGradient>
            <pattern
              id={grainId}
              width="12"
              height="48"
              patternUnits="userSpaceOnUse"
            >
              <line x1="2" y1="0" x2="2" y2="48" stroke="#180b04" strokeWidth="0.7" strokeOpacity="0.16" />
              <line x1="5.5" y1="0" x2="5.5" y2="48" stroke="#f5d5a7" strokeWidth="0.6" strokeOpacity="0.11" />
              <line x1="9.5" y1="0" x2="9.5" y2="48" stroke="#180b04" strokeWidth="0.8" strokeOpacity="0.14" />
            </pattern>
          </defs>

          {/* Clean wood-inlay triangle with rounded base */}
          <path
            d={pointPathD}
            fill={`url(#${fillId})`}
          />

          {/* Subtle vertical woodgrain overlay */}
          <path
            d={pointPathD}
            fill={`url(#${grainId})`}
          />

          {/* Continuous light warm bevel / chamfer along rounded base and sides */}
          <path
            d={pointPathD}
            fill="none"
            stroke={
              isTargetLegal
                ? '#4ade80'
                : isSelected
                ? '#f6d692'
                : resolvedTheme.pointBorderColor
            }
            strokeOpacity={isTargetLegal || isSelected ? 1 : 0.9}
            strokeWidth={isTargetLegal || isSelected ? 2.2 : 1.35}
            strokeLinejoin="round"
          />
        </svg>

        {/* All Checkers Stacked with Realistic Overlap & Increasing Z-Index */}
        {pt.count > 0 &&
          pt.owner &&
          stack.offsets.map((offset, idx) => {
            const isTopChecker = idx === pt.count - 1;
            const posStyle: React.CSSProperties = isTop
              ? {
                  top: `${basePad + offset}px`,
                  zIndex: 10 + idx,
                }
              : {
                  bottom: `${basePad + offset}px`,
                  zIndex: 10 + idx,
                };

            const pieceOuter =
              pt.owner === 'white'
                ? resolvedTheme.whiteCheckerColor
                : resolvedTheme.blackCheckerColor;
            const pieceInner =
              pt.owner === 'white'
                ? resolvedTheme.whiteCheckerInnerColor
                : resolvedTheme.blackCheckerInnerColor;

            return (
              <div
                key={idx}
                data-checker-idx={idx}
                style={posStyle}
                className="absolute left-1/2 -translate-x-1/2 flex justify-center pointer-events-none"
              >
                <CheckerPiece
                  owner={pt.owner as Player}
                  diameterPx={D}
                  shadowDirection={isTop ? 'up' : 'down'}
                  isSelectable={isTopChecker && isSourceLegal && !isSelected}
                  isSelected={isTopChecker && isSelected}
                  isLastMoved={isTopChecker && isLastDest}
                  outerColor={pieceOuter}
                  innerColor={pieceInner}
                  reliefDepth={resolvedTheme.checkerReliefDepth}
                  checkerStyle={resolvedTheme.checkerStyle}
                />
              </div>
            );
          })}

        {/* Legal Destination Marker (supports single & multi-step totals) */}
        {isTargetLegal && targetOption && (
          <div
            style={
              isTop
                ? { top: `${markerOffset}px`, zIndex: 35 }
                : { bottom: `${markerOffset}px`, zIndex: 35 }
            }
            className={`absolute left-1/2 -translate-x-1/2 min-w-[26px] h-6 sm:min-w-[28px] sm:h-7 px-1 rounded-full border-2 flex items-center justify-center text-[10px] font-mono-tabular font-bold shadow-md transition-transform group-hover:scale-110 pointer-events-none ${
              targetOption.hitsCount > 0
                ? 'bg-[#b91c1c]/95 border-[#fca5a5] text-white'
                : 'bg-[#15803d]/95 border-[#86efac] text-white'
            }`}
          >
            {targetOption.hitsCount > 0
              ? `+${targetOption.totalDieValue}!`
              : `+${targetOption.totalDieValue}`}
          </div>
        )}
      </button>
    );
  };

  const renderBarSlot = (side: Player) => {
    const canSelectSideBar =
      isHumanTurn && currentPlayer === side && legalSources.has('bar');
    const count = bar[side];
    const barDiameter = Math.max(16, Math.min(28, Math.round(geometry.checkerDiameter * 0.72)));
    const barStack = computeCheckerStackLayout({
      count,
      checkerDiameter: barDiameter,
      maxStackHeight: Math.max(64, Math.floor(geometry.pointHeight * 0.62)),
    });

    return (
      <button
        type="button"
        disabled={!canSelectSideBar}
        onClick={() => canSelectSideBar && onSelectSource('bar')}
        data-bar-side={side}
        data-checker-count={count}
        aria-label={side === 'black' ? `Бар чёрных: ${count}` : `Бар белых: ${count}`}
        className={`relative w-full flex-1 flex items-center justify-center py-1 px-0.5 rounded-lg transition-colors ${
          canSelectSideBar
            ? 'cursor-pointer ring-2 ring-[#e5b869] bg-[#e5b869]/10'
            : 'cursor-default'
        }`}
      >
        {count > 0 && (
          <div
            className="relative w-full"
            style={{ height: `${barStack.totalHeight}px` }}
          >
            {barStack.offsets.map((offset, idx) => {
              const isTopChecker = idx === count - 1;
              return (
                <div
                  key={idx}
                  style={{ top: `${offset}px`, zIndex: 10 + idx }}
                  className="absolute left-1/2 -translate-x-1/2 pointer-events-none"
                >
                  <CheckerPiece
                    owner={side}
                    diameterPx={barDiameter}
                    shadowDirection="down"
                    isSelectable={isTopChecker && canSelectSideBar && selectedSource !== 'bar'}
                    isSelected={isTopChecker && canSelectSideBar && selectedSource === 'bar'}
                    outerColor={
                      side === 'white'
                        ? resolvedTheme.whiteCheckerColor
                        : resolvedTheme.blackCheckerColor
                    }
                    innerColor={
                      side === 'white'
                        ? resolvedTheme.whiteCheckerInnerColor
                        : resolvedTheme.blackCheckerInnerColor
                    }
                    reliefDepth={resolvedTheme.checkerReliefDepth}
                    checkerStyle={resolvedTheme.checkerStyle}
                  />
                </div>
              );
            })}
          </div>
        )}
      </button>
    );
  };

  const isUltraNarrowBar = resolvedTheme.barWidthPx < 16;

  const renderBarSection = () => (
    <div
      className={`wood-bar border-[#1a0e07] flex flex-col items-center justify-between relative overflow-visible ${
        isUltraNarrowBar ? 'border-x py-2 px-0' : 'border-x-2 py-3 px-1'
      }`}
    >
      {/* Brass Hinge Top */}
      {!isUltraNarrowBar && (
        <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />
      )}

      {renderBarSlot(boardLayout.topBarSide)}

      {/* Center Label */}
      {!isUltraNarrowBar && (
        <span className="text-[9px] font-semibold tracking-widest uppercase text-[#9b7a52] select-none [writing-mode:vertical-rl] rotate-180">
          {t('boardBarLabel')}
        </span>
      )}

      {renderBarSlot(boardLayout.bottomBarSide)}

      {/* Brass Hinge Bottom */}
      {!isUltraNarrowBar && (
        <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />
      )}
    </div>
  );

  const bearOffOption = isHumanTurn ? getOptionForTarget('off') : undefined;

  const renderBearOffTray = (side: Player, position: 'top' | 'bottom') => {
    const canBearOffSide = Boolean(bearOffOption && currentPlayer === side);
    const count = borneOff[side];
    const sideLabel = side === 'white' ? t('whiteShort') : t('blackShort');
    const countColor = side === 'white' ? 'text-[#f3ead8]' : 'text-[#c7b192]';
    const checkerBarClass =
      side === 'white'
        ? 'bg-gradient-to-r from-[#f8f2e4] via-[#e2d3b8] to-[#c4b08e] border border-[#9d8763]/60'
        : 'bg-gradient-to-r from-[#2e2320] via-[#171210] to-[#0c0908] border border-[#4f3d37]/60';
    const ariaPrefix = side === 'white' ? t('white') : t('black');

    const countEl = (
      <span className={`font-mono-tabular text-[10px] sm:text-xs font-bold ${countColor}`}>
        {count}/15
      </span>
    );

    const labelEl = (
      <span className="text-[9px] sm:text-[10px] font-semibold text-[#9a8265]">
        {canBearOffSide && bearOffOption
          ? t('boardBearOffN', { n: bearOffOption.totalDieValue })
          : sideLabel}
      </span>
    );

    return (
      <button
        type="button"
        disabled={!canBearOffSide}
        onClick={() =>
          canBearOffSide && bearOffOption && onExecuteOption(bearOffOption)
        }
        data-testid={`bearoff-${side}`}
        data-tray-position={position}
        aria-label={`${ariaPrefix}: ${count} из 15${
          canBearOffSide && bearOffOption
            ? ` — нажмите, чтобы сбросить (+${bearOffOption.totalDieValue})`
            : ''
        }`}
        className={`flex-1 rounded-lg border p-1.5 flex flex-col items-center justify-between transition-all ${
          canBearOffSide
            ? 'bg-[#173620] border-[#4ade80] ring-2 ring-[#4ade80]/60 cursor-pointer hover:bg-[#1e462a]'
            : 'bg-[#1b1009] border-[#4b311d] cursor-default'
        }`}
      >
        {position === 'top' ? countEl : labelEl}
        <div
          className={`w-full flex-1 flex flex-col gap-0.5 py-1 overflow-hidden ${
            position === 'top' ? 'justify-start' : 'justify-end'
          }`}
        >
          {Array.from({ length: count }).map((_, i) => (
            <div key={i} className={`w-full h-1.5 sm:h-2 rounded-[2px] ${checkerBarClass}`} />
          ))}
        </div>
        {position === 'top' ? labelEl : countEl}
      </button>
    );
  };

  const renderHorizontalBearOffTray = (
    side: Player,
    position: 'top' | 'bottom'
  ) => {
    const canBearOffSide = Boolean(bearOffOption && currentPlayer === side);
    const count = borneOff[side];
    const sideLabel = side === 'white' ? t('whiteShort') : t('blackShort');
    const countColor = side === 'white' ? 'text-[#f3ead8]' : 'text-[#c7b192]';
    const checkerEdgeClass =
      side === 'white'
        ? 'bg-gradient-to-b from-[#f8f2e4] via-[#e2d3b8] to-[#c4b08e] border border-[#9d8763]/75'
        : 'bg-gradient-to-b from-[#3d302b] via-[#1c1513] to-[#0c0908] border border-[#655048]/75';
    const ariaPrefix = side === 'white' ? t('white') : t('black');

    return (
      <button
        type="button"
        disabled={!canBearOffSide}
        onClick={() =>
          canBearOffSide && bearOffOption && onExecuteOption(bearOffOption)
        }
        data-testid={`bearoff-mobile-${side}`}
        data-tray-position={position}
        aria-label={`${ariaPrefix}: ${count}/15${
          canBearOffSide && bearOffOption
            ? ` (+${bearOffOption.totalDieValue})`
            : ''
        }`}
        className={`md:hidden w-full min-h-[28px] px-2 py-0.5 rounded-lg border flex items-center justify-between gap-2 shrink-0 transition-all ${
          canBearOffSide
            ? 'bg-[#173620] border-[#4ade80] ring-2 ring-[#4ade80]/60 cursor-pointer hover:bg-[#1e462a]'
            : 'bg-[var(--app-panel-bg,#1b1009)]/95 border-[var(--app-panel-border,#4b311d)] cursor-default'
        }`}
      >
        <span className="inline-flex items-center gap-1 shrink-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              side === 'white'
                ? 'bg-[#f4ebd9] border border-[#a88e67]'
                : 'bg-[#1a1310] border border-[#725b4c]'
            }`}
          />
          <span
            className={`text-[10px] font-semibold whitespace-nowrap ${
              canBearOffSide ? 'text-[#bbf7d0]' : 'text-[#bfa98a]'
            }`}
          >
            {canBearOffSide && bearOffOption
              ? t('boardBearOffN', { n: bearOffOption.totalDieValue })
              : sideLabel}
          </span>
        </span>

        <div
          className="flex-1 min-w-0 flex items-center justify-center gap-[2px]"
          aria-hidden="true"
        >
          {Array.from({ length: 15 }).map((_, i) => (
            <div
              key={i}
              className={`flex-1 max-w-[10px] h-2.5 rounded-[2px] transition-colors ${
                i < count
                  ? checkerEdgeClass
                  : 'bg-[#120a05] border border-[#322013]/70'
              }`}
            />
          ))}
        </div>

        <span
          className={`font-mono-tabular text-[11px] font-bold shrink-0 ${countColor}`}
        >
          {count}/15
        </span>
      </button>
    );
  };

  const grooveHeight = resolvedTheme.showRailGroove
    ? Math.max(0, Math.round(resolvedTheme.railGrooveHeightPx))
    : 0;
  const boardContainerStyle = {
    ...boardCssVars,
    '--board-bar-w': `${resolvedTheme.barWidthPx}px`,
  } as React.CSSProperties;

  const mobileBoardMaxHeight =
    resolvedTheme.boardMaxHeightPercent >= 98
      ? 'none'
      : `${resolvedTheme.boardMaxHeightPercent}dvh`;
  const previewFieldMinHeightPx = Math.round(
    230 + resolvedTheme.boardMaxHeightPercent * 3.1
  );

  return (
    <div
      style={boardContainerStyle}
      className={`relative w-full max-w-[820px] flex-1 min-h-0 mx-auto flex flex-col ${
        previewMode ? 'gap-1 md:gap-0' : 'justify-center gap-1 md:gap-0'
      }`}
      data-testid="backgammon-board"
      data-rotated={boardLayout.rotated ? 'true' : 'false'}
    >
      {/* Mobile Top Horizontal Bear-off Tray (< 768px) */}
      {renderHorizontalBearOffTray(boardLayout.topBearOffSide, 'top')}

      {/* Wooden Board Frame */}
      <div
        style={
          {
            padding: `${resolvedTheme.frameWidthPx}px`,
            borderRadius: `${resolvedTheme.boardBorderRadiusPx}px`,
            '--board-max-h': mobileBoardMaxHeight,
          } as React.CSSProperties
        }
        className={`relative w-full flex-1 min-h-0 ${
          previewMode ? '' : 'max-h-[var(--board-max-h)] lg:max-h-none'
        } wood-frame shadow-[0_24px_65px_rgba(0,0,0,0.72)] border flex flex-col`}
      >
        {state.turnPhase === 'no_moves' && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4"
          >
            <div className="px-5 py-3 rounded-xl bg-[#1b110b]/95 border border-[#d4a359] text-[#faf2e4] font-semibold text-sm sm:text-base shadow-2xl">
              {t('boardNoMovesBanner')}
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[1fr_52px] lg:grid-cols-[1fr_58px] md:gap-2">
          {/* Playing Field Container */}
          <div className="flex flex-col h-full min-h-0">
            {resolvedTheme.showPointNumbers &&
              renderNumberRail(boardLayout.topLeft, boardLayout.topRight, 'top')}

            {/* Main Playing Field: Left 6 | Bar | Right 6 */}
            <div
              style={
                previewMode ? { minHeight: `${previewFieldMinHeightPx}px` } : undefined
              }
              className={`relative flex-1 ${
                previewMode ? '' : 'min-h-[200px] md:min-h-[340px] lg:min-h-0'
              } rounded-lg wood-field border-2 border-[#27160b] shadow-inner overflow-hidden grid grid-cols-[6fr_clamp(5px,var(--board-bar-w,40px),28px)_6fr] sm:grid-cols-[6fr_clamp(5px,var(--board-bar-w,40px),34px)_6fr] md:grid-cols-[6fr_var(--board-bar-w,40px)_6fr]`}
            >
              {/* Clean invisible clickable board area to roll dice without covering the center */}
              {canClickBoardToRoll && (
                <button
                  type="button"
                  onClick={onBoardRoll}
                  data-testid="board-roll-surface"
                  aria-label={
                    turnPhase === 'opening_roll'
                      ? t('boardClickOpening')
                      : t('boardClickRoll')
                  }
                  className="absolute inset-0 z-25 bg-transparent hover:bg-black/5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e5b869]"
                />
              )}

              {/* Left Quadrant (Opponent's Half for dice placement) */}
              <div className="relative grid grid-rows-2 h-full min-h-0" data-testid="quadrant-left">
                {grooveHeight > 0 && (
                  <>
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 z-0 wood-groove-top"
                      style={{ height: `${grooveHeight}px` }}
                      aria-hidden="true"
                    />
                    <div
                      className="pointer-events-none absolute inset-x-0 bottom-0 z-0 wood-groove-bottom"
                      style={{ height: `${grooveHeight}px` }}
                      aria-hidden="true"
                    />
                  </>
                )}
                <div
                  ref={quadrantTopLeftRef}
                  className="relative z-[1] grid grid-cols-6 h-full min-h-0 border-b border-[#b99c70]/45"
                  data-testid="quadrant-top-left"
                >
                  {boardLayout.topLeft.map((p) => renderPoint(p, true))}
                </div>
                <div
                  className="relative z-[1] grid grid-cols-6 h-full min-h-0"
                  data-testid="quadrant-bottom-left"
                >
                  {boardLayout.bottomLeft.map((p) => renderPoint(p, false))}
                </div>

              {/* On-Board Dice: Left Half (Opponent's roll or Opponent's opening die) */}
              {turnPhase === 'opening_roll' && openingRoll ? (
                (() => {
                  const leftDie =
                    topSide === 'white' ? openingRoll.whiteDie : openingRoll.blackDie;
                  if (leftDie === null && !openingRoll.isTie) return null;
                  return (
                    <div
                      className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center justify-center gap-1"
                      data-testid="board-opening-die-left"
                    >
                      {leftDie !== null && (
                        <DieFace
                          value={leftDie}
                          rolling={diceRolling}
                          onBoard
                          diceStyle={resolvedTheme.diceStyle}
                          tiltClass="-rotate-3"
                        />
                      )}
                      <span className="px-2 py-0.5 rounded bg-[#1b1008]/80 text-[10px] font-semibold text-[#ecdcc4] shadow">
                        {topSide === 'white' ? t('white') : t('black')}
                      </span>
                    </div>
                  );
                })()
              ) : (
                state.dice &&
                currentPlayer !== viewerSide && (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
                    data-testid="board-dice-left"
                  >
                    <DiceTray
                      dice={state.dice}
                      diceSlots={state.diceSlots}
                      rolling={diceRolling}
                      onBoard
                      diceStyle={resolvedTheme.diceStyle}
                    />
                  </div>
                )
              )}
            </div>

            {/* Center Bar */}
            {renderBarSection()}

            {/* Right Quadrant (Viewer's Half for dice placement) */}
            <div className="relative grid grid-rows-2 h-full min-h-0" data-testid="quadrant-right">
              {grooveHeight > 0 && (
                <>
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 z-0 wood-groove-top"
                    style={{ height: `${grooveHeight}px` }}
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 z-0 wood-groove-bottom"
                    style={{ height: `${grooveHeight}px` }}
                    aria-hidden="true"
                  />
                </>
              )}
              <div
                className="relative z-[1] grid grid-cols-6 h-full min-h-0 border-b border-[#b99c70]/45"
                data-testid="quadrant-top-right"
              >
                {boardLayout.topRight.map((p) => renderPoint(p, true))}
              </div>
              <div
                className="relative z-[1] grid grid-cols-6 h-full min-h-0"
                data-testid="quadrant-bottom-right"
              >
                {boardLayout.bottomRight.map((p) => renderPoint(p, false))}
              </div>

              {/* On-Board Dice: Right Half (Viewer's roll or Viewer's opening die) */}
              {turnPhase === 'opening_roll' && openingRoll ? (
                (() => {
                  const rightDie =
                    bottomSide === 'white'
                      ? openingRoll.whiteDie
                      : openingRoll.blackDie;
                  if (rightDie === null && !openingRoll.isTie) return null;
                  return (
                    <div
                      className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center justify-center gap-1"
                      data-testid="board-opening-die-right"
                    >
                      {rightDie !== null && (
                        <DieFace
                          value={rightDie}
                          rolling={diceRolling}
                          onBoard
                          diceStyle={resolvedTheme.diceStyle}
                          tiltClass="rotate-2"
                        />
                      )}
                      <span className="px-2 py-0.5 rounded bg-[#1b1008]/80 text-[10px] font-semibold text-[#ecdcc4] shadow">
                        {bottomSide === 'white' ? t('white') : t('black')}
                      </span>
                    </div>
                  );
                })()
              ) : (
                state.dice &&
                currentPlayer === viewerSide && (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
                    data-testid="board-dice-right"
                  >
                    <DiceTray
                      dice={state.dice}
                      diceSlots={state.diceSlots}
                      rolling={diceRolling}
                      onBoard
                      diceStyle={resolvedTheme.diceStyle}
                    />
                  </div>
                )
              )}
            </div>
            </div>
            {resolvedTheme.showPointNumbers &&
              renderNumberRail(boardLayout.bottomLeft, boardLayout.bottomRight, 'bottom')}
          </div>

          {/* Desktop/Tablet Right Side Bear-off Trays (>= 768px) */}
          <div
            className={`hidden md:flex flex-col gap-2 h-full ${
              previewMode ? 'min-h-[290px]' : 'min-h-[380px]'
            } lg:min-h-0 ${resolvedTheme.showPointNumbers ? 'py-4 sm:py-[18px]' : ''}`}
          >
            {renderBearOffTray(boardLayout.topBearOffSide, 'top')}
            {renderBearOffTray(boardLayout.bottomBearOffSide, 'bottom')}
          </div>
        </div>
      </div>

      {/* Mobile Bottom Horizontal Bear-off Tray (< 768px) */}
      {renderHorizontalBearOffTray(boardLayout.bottomBearOffSide, 'bottom')}
    </div>
  );
};
