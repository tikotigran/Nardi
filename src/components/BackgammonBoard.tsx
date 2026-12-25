import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DEFAULT_BOARD_THEME,
  adjustHexColor,
  computeBoardLayoutMetrics,
  deriveBoardSurfaceCssVars,
  hexToRgba,
} from '../game/boardTheme';
import {
  CheckerFlightSpec,
  detectCheckerFlights,
} from '../game/checkerAnimation';
import {
  CheckerPieceIdentity,
  createCheckerRoster,
  reconcileCheckerRoster,
} from '../game/checkerRoster';
import {
  buildCheckerMoveSoundKey,
  hasBoardPiecesChanged,
} from '../game/soundEventGuard';
import {
  ActiveSkinAssets,
  DEFAULT_CHECKER_GLOW_COLOR,
  DEFAULT_CHECKER_GLOW_INTENSITY,
  DEFAULT_HIT_GLOW_COLOR,
  DiceFaceKey,
  DiceFacesMap,
  describeSkinImageSource,
} from '../game/skinShop';
import { preloadSkinAssets } from '../game/skinImagePreloader';
import {
  BoardThemeConfig,
  CheckerStyle,
  GameState,
  MoveOption,
  MoveStep,
  Player,
} from '../game/types';
import { getBoardViewLayout } from '../game/boardView';
import {
  computeCheckerStackLayout,
  computePointCheckerGeometry,
} from '../game/stackLayout';
import { CheckerPiece } from './CheckerPiece';
import { PersistentBoardDice } from './DiceTray';
import { useI18n } from '../i18n/I18nContext';

interface BackgammonBoardProps {
  state: GameState;
  viewerSide?: Player;
  theme?: BoardThemeConfig;
  skinAssets?: ActiveSkinAssets;
  preferThemeBarWidth?: boolean;
  layoutMode?: 'auto' | 'desktop' | 'mobile';
  previewMode?: boolean;
  legalSteps: MoveStep[];
  moveOptionsForSelected: MoveOption[];
  selectedSource: number | 'bar' | null;
  isHumanTurn: boolean;
  diceRolling: boolean;
  diceRollNonce?: number;
  roundResetNonce?: number;
  openingDiceRolling?: { white: boolean; black: boolean };
  openingDiceNonce?: { white: number; black: number };
  canClickBoardToRoll: boolean;
  onSelectSource: (source: number | 'bar') => void;
  onExecuteOption: (option: MoveOption) => void;
  onBoardRoll: () => void;
  onAnimatingChange?: (animating: boolean) => void;
  onCheckerLanded?: (info: {
    flights: CheckerFlightSpec[];
    isHit: boolean;
    isBearOff: boolean;
  }) => void;
}

interface SlotRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface BoardSlotRects {
  points: Record<number, SlotRect>;
  bar: Record<Player, SlotRect>;
  bearOff: Record<Player, SlotRect>;
  leftHalf: SlotRect | null;
  rightHalf: SlotRect | null;
}

interface QueuedFlightStep {
  flights: CheckerFlightSpec[];
  targetState: GameState;
  moveSoundKey: string;
}

interface RosterViewState {
  roster: CheckerPieceIdentity[];
  movingIds: Set<string>;
  durationMs: number;
  animate: boolean;
  batchSeq: number;
}

function rectsAlmostEqual(a: SlotRect | null | undefined, b: SlotRect | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

function boardSlotRectsEqual(a: BoardSlotRects | null, b: BoardSlotRects | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (!rectsAlmostEqual(a.leftHalf, b.leftHalf)) return false;
  if (!rectsAlmostEqual(a.rightHalf, b.rightHalf)) return false;
  if (!rectsAlmostEqual(a.bar.white, b.bar.white)) return false;
  if (!rectsAlmostEqual(a.bar.black, b.bar.black)) return false;
  if (!rectsAlmostEqual(a.bearOff.white, b.bearOff.white)) return false;
  if (!rectsAlmostEqual(a.bearOff.black, b.bearOff.black)) return false;
  for (let p = 1; p <= 24; p++) {
    if (!rectsAlmostEqual(a.points[p], b.points[p])) return false;
  }
  return true;
}

function buildMergedDiceFaces(
  primary?: DiceFacesMap,
  fallback?: DiceFacesMap
): DiceFacesMap | undefined {
  if (!primary && !fallback) return undefined;
  const merged: DiceFacesMap = {};
  let hasAny = false;
  const keys: DiceFaceKey[] = ['1', '2', '3', '4', '5', '6'];
  for (const k of keys) {
    const val = primary?.[k] ?? fallback?.[k];
    if (val) {
      merged[k] = val;
      hasAny = true;
    }
  }
  return hasAny ? merged : undefined;
}

function getPointSlotPalette(hex: string): {
  evenColor: string;
  oddColor: string;
  borderColor: string;
} {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toLowerCase() : '#3b2416';
  const r = parseInt(safeHex.slice(1, 3), 16);
  const g = parseInt(safeHex.slice(3, 5), 16);
  const b = parseInt(safeHex.slice(5, 7), 16);
  const brightness = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isBright = brightness >= 0.45;
  return {
    evenColor: safeHex,
    oddColor: adjustHexColor(safeHex, isBright ? -24 : 26),
    borderColor: adjustHexColor(safeHex, isBright ? -34 : 36),
  };
}

function buildPointSvgPath(params: {
  W: number;
  H: number;
  checkerRadius: number;
  cornerRadiusPx: number;
  triangleHeightPercent: number;
  isTop: boolean;
  allowFullHeightRange?: boolean;
}): string {
  const {
    W,
    H,
    checkerRadius,
    cornerRadiusPx,
    triangleHeightPercent,
    isTop,
    allowFullHeightRange = false,
  } = params;
  const cx = W / 2;
  const halfBase = W / 2;
  const baseEdgeY = isTop ? 0 : H;
  const hRatio = allowFullHeightRange
    ? Math.max(0.05, Math.min(1, triangleHeightPercent / 100))
    : Math.max(0.65, Math.min(0.9, triangleHeightPercent / 100));
  const rawTipY = isTop ? Math.round(H * hRatio) : Math.round(H * (1 - hRatio));
  const tipY = isTop
    ? Math.max(baseEdgeY + 4, Math.min(H - 1, rawTipY))
    : Math.min(baseEdgeY - 4, Math.max(1, rawTipY));
  const maxAllowedCr = allowFullHeightRange
    ? Math.min(halfBase, Math.max(0, Math.abs(tipY - baseEdgeY) * 0.45))
    : halfBase;
  const cr = Math.max(0, Math.min(cornerRadiusPx, maxAllowedCr));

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

interface BoardTriangleDefsProps {
  svgUid: string;
  oddColor: string;
  evenColor: string;
}

const BoardTriangleDefs: React.FC<BoardTriangleDefsProps> = React.memo(
  ({ svgUid, oddColor, evenColor }) => {
    const oddTopStop = adjustHexColor(oddColor, 18);
    const oddTipStop = adjustHexColor(oddColor, -20);
    const evenTopStop = adjustHexColor(evenColor, 18);
    const evenTipStop = adjustHexColor(evenColor, -18);

    return (
      <svg
        width="0"
        height="0"
        className="pointer-events-none absolute overflow-hidden"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${svgUid}-pt-odd-t`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={oddTopStop} />
            <stop offset="55%" stopColor={oddColor} />
            <stop offset="100%" stopColor={oddTipStop} />
          </linearGradient>
          <linearGradient id={`${svgUid}-pt-odd-b`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor={oddTopStop} />
            <stop offset="55%" stopColor={oddColor} />
            <stop offset="100%" stopColor={oddTipStop} />
          </linearGradient>
          <linearGradient id={`${svgUid}-pt-even-t`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={evenTopStop} />
            <stop offset="55%" stopColor={evenColor} />
            <stop offset="100%" stopColor={evenTipStop} />
          </linearGradient>
          <linearGradient id={`${svgUid}-pt-even-b`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor={evenTopStop} />
            <stop offset="55%" stopColor={evenColor} />
            <stop offset="100%" stopColor={evenTipStop} />
          </linearGradient>
          <pattern
            id={`${svgUid}-grain`}
            width="12"
            height="48"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="2"
              y1="0"
              x2="2"
              y2="48"
              stroke="#180b04"
              strokeWidth="0.7"
              strokeOpacity="0.16"
            />
            <line
              x1="5.5"
              y1="0"
              x2="5.5"
              y2="48"
              stroke="#f5d5a7"
              strokeWidth="0.6"
              strokeOpacity="0.11"
            />
            <line
              x1="9.5"
              y1="0"
              x2="9.5"
              y2="48"
              stroke="#180b04"
              strokeWidth="0.8"
              strokeOpacity="0.14"
            />
          </pattern>
        </defs>
      </svg>
    );
  }
);
BoardTriangleDefs.displayName = 'BoardTriangleDefs';

interface PointTriangleSvgProps {
  pointNum: number;
  svgUid: string;
  isOdd: boolean;
  isTop: boolean;
  W: number;
  H: number;
  pointPathD: string;
  pointBorderColor: string;
  pointSlotColor: string;
  pointSlotHeight: number;
  shouldHideDefaultPoints: boolean;
}

const PointTriangleSvg: React.FC<PointTriangleSvgProps> = React.memo(
  ({
    pointNum,
    svgUid,
    isOdd,
    isTop,
    W,
    H,
    pointPathD,
    pointBorderColor,
    pointSlotColor,
    pointSlotHeight,
    shouldHideDefaultPoints,
  }) => {
    const fillId = isOdd
      ? `${svgUid}-pt-odd-${isTop ? 't' : 'b'}`
      : `${svgUid}-pt-even-${isTop ? 't' : 'b'}`;
    const grainId = `${svgUid}-grain`;
    const isVisible = !shouldHideDefaultPoints;

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        data-testid={`point-slot-${pointNum}`}
        data-point-slot-visible={isVisible ? 'true' : 'false'}
        data-point-slot-color={pointSlotColor}
        data-point-slot-height={pointSlotHeight}
        style={{ opacity: isVisible ? 1 : 0 }}
        className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden"
        aria-hidden="true"
      >
        <path d={pointPathD} fill={`url(#${fillId})`} />
        <path d={pointPathD} fill={`url(#${grainId})`} />
        <path
          d={pointPathD}
          fill="none"
          stroke={pointBorderColor}
          strokeOpacity={0.9}
          strokeWidth={1.35}
          strokeLinejoin="round"
        />
      </svg>
    );
  }
);
PointTriangleSvg.displayName = 'PointTriangleSvg';

interface BoardPointButtonProps {
  pointNum: number;
  isTop: boolean;
  count: number;
  owner: Player | null;
  isSourceLegal: boolean;
  isTargetLegal: boolean;
  targetDieValue: number | null;
  targetIsHit: boolean;
  svgUid: string;
  W: number;
  H: number;
  pointPathD: string;
  pointBorderColor: string;
  pointSlotColor: string;
  pointSlotHeight: number;
  shouldHideDefaultPoints: boolean;
  onPointClick: (pointNum: number) => void;
}

const BoardPointButton: React.FC<BoardPointButtonProps> = React.memo(
  ({
    pointNum,
    isTop,
    count,
    owner,
    isSourceLegal,
    isTargetLegal,
    targetDieValue,
    targetIsHit,
    svgUid,
    W,
    H,
    pointPathD,
    pointBorderColor,
    pointSlotColor,
    pointSlotHeight,
    shouldHideDefaultPoints,
    onPointClick,
  }) => {
    const isOdd = pointNum % 2 === 1;
    const ownerText =
      count > 0 ? `${count} ${owner === 'white' ? 'бел.' : 'чёрн.'}` : 'пусто';

    const ariaLabel =
      isTargetLegal && targetDieValue !== null
        ? `Пункт ${pointNum}: пойти сюда (+${targetDieValue})${
            targetIsHit ? ', со сбиванием' : ''
          }`
        : isSourceLegal
        ? `Пункт ${pointNum}: ${ownerText}, выбрать для хода`
        : `Пункт ${pointNum}: ${ownerText}`;

    return (
      <button
        type="button"
        onClick={() => onPointClick(pointNum)}
        disabled={!isSourceLegal && !isTargetLegal}
        data-point={pointNum}
        data-checker-count={count}
        aria-label={ariaLabel}
        className={`relative z-[1] h-full w-full block overflow-visible group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5b869] ${
          isSourceLegal || isTargetLegal ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        <PointTriangleSvg
          pointNum={pointNum}
          svgUid={svgUid}
          isOdd={isOdd}
          isTop={isTop}
          W={W}
          H={H}
          pointPathD={pointPathD}
          pointBorderColor={pointBorderColor}
          pointSlotColor={pointSlotColor}
          pointSlotHeight={pointSlotHeight}
          shouldHideDefaultPoints={shouldHideDefaultPoints}
        />
      </button>
    );
  }
);
BoardPointButton.displayName = 'BoardPointButton';

interface BoardNumberRailProps {
  leftPts: number[];
  rightPts: number[];
  position: 'top' | 'bottom';
  isLongMode: boolean;
  layoutMode?: 'auto' | 'desktop' | 'mobile';
}

const BoardNumberRail: React.FC<BoardNumberRailProps> = React.memo(
  ({ leftPts, rightPts, position, isLongMode, layoutMode = 'auto' }) => {
    const barColsClass =
      layoutMode === 'desktop'
        ? 'grid-cols-[6fr_var(--board-bar-w,40px)_6fr]'
        : layoutMode === 'mobile'
          ? 'grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),28px)_6fr]'
          : 'grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),28px)_6fr] sm:grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),34px)_6fr] md:grid-cols-[6fr_var(--board-bar-w,40px)_6fr]';
    const heightClass =
      layoutMode === 'mobile'
        ? 'h-4'
        : layoutMode === 'desktop'
          ? 'h-[18px]'
          : 'h-4 sm:h-[18px]';
    return (
    <div
      className={`shrink-0 ${heightClass} grid ${barColsClass} items-center ${
        position === 'top' ? 'pb-0.5' : 'pt-0.5'
      }`}
      aria-hidden="true"
    >
      <div className="grid grid-cols-6 h-full items-center">
        {leftPts.map((pointNum) => {
          const isHead = isLongMode && (pointNum === 24 || pointNum === 12);
          return (
            <div
              key={`num-${pointNum}`}
              className="flex items-center justify-center select-none"
            >
              <span
                className={`font-mono-tabular text-[9px] sm:text-[10px] leading-none ${
                  isHead
                    ? 'text-[#f3d193] font-bold'
                    : 'text-[#bfa37b]/85 font-semibold'
                }`}
              >
                {pointNum}
              </span>
            </div>
          );
        })}
      </div>
      <div className="h-full" />
      <div className="grid grid-cols-6 h-full items-center">
        {rightPts.map((pointNum) => {
          const isHead = isLongMode && (pointNum === 24 || pointNum === 12);
          return (
            <div
              key={`num-${pointNum}`}
              className="flex items-center justify-center select-none"
            >
              <span
                className={`font-mono-tabular text-[9px] sm:text-[10px] leading-none ${
                  isHead
                    ? 'text-[#f3d193] font-bold'
                    : 'text-[#bfa37b]/85 font-semibold'
                }`}
              >
                {pointNum}
              </span>
            </div>
          );
        })}
      </div>
    </div>
    );
  }
);
BoardNumberRail.displayName = 'BoardNumberRail';

interface BoardBorderGrooveLayerProps {
  half: 'left' | 'right';
  visible: boolean;
  heightPx: number;
  color: string;
}

const BoardBorderGrooveLayer: React.FC<BoardBorderGrooveLayerProps> = React.memo(
  ({ half, visible, heightPx, color }) => {
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#1e1109';
    const grooveLight = adjustHexColor(safeColor, 12);
    const grooveDark = adjustHexColor(safeColor, -12);
    const active = visible && heightPx > 0;
    const clampedHeight = active ? Math.max(0, Math.min(40, Math.round(heightPx))) : 0;

    return (
      <>
        <div
          key="groove-top"
          data-testid={`board-groove-${half}-top`}
          data-groove-visible={active ? 'true' : 'false'}
          data-groove-color={safeColor}
          data-groove-height={clampedHeight}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-0 wood-groove-top"
          style={{
            height: `${clampedHeight}px`,
            opacity: active ? 1 : 0,
            background: `linear-gradient(0deg, ${grooveDark} 0%, ${grooveLight} 26%, ${safeColor} 70%, ${grooveDark} 100%)`,
          }}
        />
        <div
          key="groove-bottom"
          data-testid={`board-groove-${half}-bottom`}
          data-groove-visible={active ? 'true' : 'false'}
          data-groove-color={safeColor}
          data-groove-height={clampedHeight}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-0 wood-groove-bottom"
          style={{
            height: `${clampedHeight}px`,
            opacity: active ? 1 : 0,
            background: `linear-gradient(180deg, ${grooveDark} 0%, ${grooveLight} 26%, ${safeColor} 70%, ${grooveDark} 100%)`,
          }}
        />
      </>
    );
  }
);
BoardBorderGrooveLayer.displayName = 'BoardBorderGrooveLayer';

interface PersistentCheckerSlotProps {
  id: string;
  owner: Player;
  locKey: string;
  stackIndex: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  zIndex: number;
  diameterPx: number;
  shadowDirection: 'up' | 'down';
  isSelectable: boolean;
  isSelected: boolean;
  isLastMoved: boolean;
  isMoving: boolean;
  animate: boolean;
  durationMs: number;
  outerColor: string;
  innerColor: string;
  reliefDepth: number;
  checkerStyle: CheckerStyle;
  imageUrl?: string;
  dedicatedImage: boolean;
  glowEnabled: boolean;
  glowColor: string;
  glowIntensity: number;
  positioned: boolean;
}

const PersistentCheckerSlot: React.FC<PersistentCheckerSlotProps> = React.memo(
  ({
    id,
    owner,
    locKey,
    stackIndex,
    x,
    y,
    scale,
    opacity,
    zIndex,
    diameterPx,
    shadowDirection,
    isSelectable,
    isSelected,
    isLastMoved,
    isMoving,
    animate,
    durationMs,
    outerColor,
    innerColor,
    reliefDepth,
    checkerStyle,
    imageUrl,
    dedicatedImage,
    glowEnabled,
    glowColor,
    glowIntensity,
    positioned,
  }) => {
    const half = diameterPx / 2;
    const outerTransform = positioned
      ? `translate3d(${(x - half).toFixed(2)}px, ${(y - half).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
      : 'translate3d(0px, 0px, 0) scale(0.8)';

    const transition =
      animate && positioned
        ? `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${durationMs}ms ease`
        : 'none';

    return (
      <div
        data-checker-id={id}
        data-checker-idx={stackIndex}
        data-checker-loc={locKey}
        data-checker-owner={owner}
        data-testid={isMoving ? 'flying-checker' : undefined}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: `${diameterPx}px`,
          height: `${diameterPx}px`,
          transform: outerTransform,
          opacity: positioned ? opacity : 0,
          zIndex,
          transition,
          backfaceVisibility: 'hidden',
          WebkitBackfaceVisibility: 'hidden',
          willChange: 'transform, opacity',
          pointerEvents: 'none',
        }}
      >
        <div
          className={isMoving ? 'animate-checker-flight-lift' : undefined}
          style={
            isMoving
              ? ({ '--checker-flight-ms': `${durationMs}ms` } as React.CSSProperties)
              : undefined
          }
        >
          <CheckerPiece
            owner={owner}
            diameterPx={diameterPx}
            shadowDirection={shadowDirection}
            isSelectable={isSelectable}
            isSelected={isSelected}
            isLastMoved={isLastMoved}
            outerColor={outerColor}
            innerColor={innerColor}
            reliefDepth={reliefDepth}
            checkerStyle={checkerStyle}
            imageUrl={imageUrl}
            dedicatedImage={dedicatedImage}
            glowEnabled={glowEnabled}
            glowColor={glowColor}
            glowIntensity={glowIntensity}
          />
        </div>
      </div>
    );
  }
);
PersistentCheckerSlot.displayName = 'PersistentCheckerSlot';

const BackgammonBoardComponent: React.FC<BackgammonBoardProps> = ({
  state,
  viewerSide = 'white',
  theme,
  skinAssets,
  preferThemeBarWidth = false,
  layoutMode = 'auto',
  previewMode = false,
  legalSteps,
  moveOptionsForSelected,
  selectedSource,
  isHumanTurn,
  diceRolling,
  diceRollNonce = 0,
  roundResetNonce = 0,
  openingDiceRolling,
  openingDiceNonce,
  canClickBoardToRoll,
  onSelectSource,
  onExecuteOption,
  onBoardRoll,
  onAnimatingChange,
  onCheckerLanded,
}) => {
  const { t } = useI18n();
  const resolvedTheme = theme ?? DEFAULT_BOARD_THEME;
  const boardImageUrl = skinAssets?.boardImageUrl;
  const boardLeftImageUrl = skinAssets?.boardLeftImageUrl;
  const boardRightImageUrl = skinAssets?.boardRightImageUrl;
  const boardTrianglesImageUrl = skinAssets?.boardTrianglesImageUrl;
  const checkerImageUrl = skinAssets?.checkerImageUrl;
  const checkerWhiteImageUrl = skinAssets?.checkerWhiteImageUrl;
  const checkerBlackImageUrl = skinAssets?.checkerBlackImageUrl;
  const diceImageUrl = skinAssets?.diceImageUrl;
  const diceWhiteFaces = skinAssets?.diceWhiteFaces;
  const diceBlackFaces = skinAssets?.diceBlackFaces;

  const [failedBoardUrl, setFailedBoardUrl] = useState<string | null>(null);
  const [failedLeftUrl, setFailedLeftUrl] = useState<string | null>(null);
  const [failedRightUrl, setFailedRightUrl] = useState<string | null>(null);
  const [failedTrianglesUrl, setFailedTrianglesUrl] = useState<string | null>(null);

  const boardImgFailed = Boolean(boardImageUrl && failedBoardUrl === boardImageUrl);
  const leftImgFailed = Boolean(boardLeftImageUrl && failedLeftUrl === boardLeftImageUrl);
  const rightImgFailed = Boolean(boardRightImageUrl && failedRightUrl === boardRightImageUrl);
  const trianglesImgFailed = Boolean(
    boardTrianglesImageUrl && failedTrianglesUrl === boardTrianglesImageUrl
  );

  useEffect(() => {
    void preloadSkinAssets(skinAssets);
  }, [skinAssets]);

  const useCustomLeftHalf = Boolean(boardLeftImageUrl && !leftImgFailed);
  const useCustomRightHalf = Boolean(boardRightImageUrl && !rightImgFailed);
  const useCustomHalves = useCustomLeftHalf || useCustomRightHalf;
  const useCustomTrianglesImage = Boolean(boardTrianglesImageUrl && !trianglesImgFailed);
  const useBakedPointsArt = Boolean(useCustomHalves && skinAssets?.boardHideDefaultPoints);
  const explicitPointSlots = skinAssets?.boardPointSlots;
  const hasExplicitPointSlots = explicitPointSlots !== undefined;
  const pointSlotsColor =
    explicitPointSlots?.color && /^#[0-9a-fA-F]{6}$/.test(explicitPointSlots.color)
      ? explicitPointSlots.color.toLowerCase()
      : resolvedTheme.evenPointColor.toLowerCase();
  const pointSlotsHeight = hasExplicitPointSlots
    ? Math.max(0, Math.min(100, Math.round(explicitPointSlots.height)))
    : resolvedTheme.triangleHeightPercent;
  const pointSlotsActive = Boolean(
    hasExplicitPointSlots && explicitPointSlots.enabled && pointSlotsHeight > 0
  );
  const pointSlotsPalette = useMemo(
    () => (hasExplicitPointSlots ? getPointSlotPalette(pointSlotsColor) : null),
    [hasExplicitPointSlots, pointSlotsColor]
  );
  const effectiveOddPointColor = pointSlotsPalette
    ? pointSlotsPalette.oddColor
    : resolvedTheme.oddPointColor;
  const effectiveEvenPointColor = pointSlotsPalette
    ? pointSlotsPalette.evenColor
    : resolvedTheme.evenPointColor;
  const effectivePointBorderColor = pointSlotsPalette
    ? pointSlotsPalette.borderColor
    : resolvedTheme.pointBorderColor;
  const effectiveTriangleHeightPercent = hasExplicitPointSlots
    ? pointSlotsHeight
    : resolvedTheme.triangleHeightPercent;

  const effectiveShowTrianglesLayer =
    skinAssets?.boardShowTrianglesLayer !== undefined
      ? skinAssets.boardShowTrianglesLayer
      : useCustomTrianglesImage
      ? true
      : !useBakedPointsArt;
  const renderCustomTrianglesImage = hasExplicitPointSlots
    ? false
    : Boolean(useCustomTrianglesImage && effectiveShowTrianglesLayer);
  const shouldHideDefaultPoints = hasExplicitPointSlots
    ? !pointSlotsActive
    : !effectiveShowTrianglesLayer || renderCustomTrianglesImage;
  const effectiveShowCheckerGlow =
    skinAssets?.boardShowCheckerGlow !== undefined
      ? skinAssets.boardShowCheckerGlow
      : true;
  const effectiveCheckerGlowColor =
    skinAssets?.boardCheckerGlowColor && /^#[0-9a-fA-F]{6}$/.test(skinAssets.boardCheckerGlowColor)
      ? skinAssets.boardCheckerGlowColor
      : DEFAULT_CHECKER_GLOW_COLOR;
  const effectiveCheckerGlowIntensity =
    skinAssets?.boardCheckerGlowIntensity !== undefined
      ? Math.max(0, Math.min(100, skinAssets.boardCheckerGlowIntensity))
      : DEFAULT_CHECKER_GLOW_INTENSITY;
  const effectiveShowMoveBadges = Boolean(
    skinAssets?.boardShowMoveBadges ?? resolvedTheme.showMoveBadges
  );
  const glowFactor = effectiveShowCheckerGlow
    ? Math.max(0, Math.min(1, effectiveCheckerGlowIntensity / 100))
    : 0;
  const useCustomBoardImage = Boolean(!useCustomHalves && boardImageUrl && !boardImgFailed);

  const effectiveBarWidth =
    !preferThemeBarWidth && skinAssets?.boardBarWidthPx !== undefined
      ? skinAssets.boardBarWidthPx
      : resolvedTheme.barWidthPx;
  const effectiveBarOffset = skinAssets?.boardBarOffsetPx ?? 0;
  const effectiveBarColor = skinAssets?.boardBarColor;
  const effectiveBarOpacity =
    skinAssets?.boardBarOpacity !== undefined ? skinAssets.boardBarOpacity : 100;

  const customBarStyle = useMemo<React.CSSProperties | undefined>(() => {
    const style: React.CSSProperties = {};
    if (effectiveBarOffset !== 0) {
      style.transform = `translateX(${effectiveBarOffset}px)`;
    }
    if (effectiveBarColor && /^#[0-9a-fA-F]{6}$/.test(effectiveBarColor)) {
      const r = parseInt(effectiveBarColor.slice(1, 3), 16);
      const g = parseInt(effectiveBarColor.slice(3, 5), 16);
      const b = parseInt(effectiveBarColor.slice(5, 7), 16);
      const a = Math.max(0, Math.min(1, effectiveBarOpacity / 100));
      style.background = `rgba(${r}, ${g}, ${b}, ${a})`;
      style.borderColor = `rgba(${Math.max(0, r - 28)}, ${Math.max(0, g - 28)}, ${Math.max(
        0,
        b - 28
      )}, ${Math.min(1, a + 0.15)})`;
    } else if (effectiveBarOpacity < 100) {
      style.opacity = Math.max(0, Math.min(1, effectiveBarOpacity / 100));
    }
    return Object.keys(style).length > 0 ? style : undefined;
  }, [effectiveBarColor, effectiveBarOffset, effectiveBarOpacity]);

  // Stable memoized dice face maps keyed by individual URL values (never recreate object on renders)
  const w1 = diceWhiteFaces?.['1'];
  const w2 = diceWhiteFaces?.['2'];
  const w3 = diceWhiteFaces?.['3'];
  const w4 = diceWhiteFaces?.['4'];
  const w5 = diceWhiteFaces?.['5'];
  const w6 = diceWhiteFaces?.['6'];
  const b1 = diceBlackFaces?.['1'];
  const b2 = diceBlackFaces?.['2'];
  const b3 = diceBlackFaces?.['3'];
  const b4 = diceBlackFaces?.['4'];
  const b5 = diceBlackFaces?.['5'];
  const b6 = diceBlackFaces?.['6'];

  const stableWhiteDiceFaces = useMemo(
    () => buildMergedDiceFaces(diceWhiteFaces, diceBlackFaces),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [w1, w2, w3, w4, w5, w6, b1, b2, b3, b4, b5, b6]
  );

  const boardCssVars = useMemo(
    () => deriveBoardSurfaceCssVars(resolvedTheme),
    [resolvedTheme]
  );

  const boardRootRef = useRef<HTMLDivElement | null>(null);
  const quadrantTopLeftRef = useRef<HTMLDivElement | null>(null);
  const leftHalfRef = useRef<HTMLDivElement | null>(null);
  const rightHalfRef = useRef<HTMLDivElement | null>(null);

  const [slotSize, setSlotSize] = useState<{ width: number; height: number }>({
    width: 56,
    height: 250,
  });
  const [boardSlotRects, setBoardSlotRects] = useState<BoardSlotRects | null>(null);
  const [containerBounds, setContainerBounds] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const boardLayout = getBoardViewLayout(state.config.mode, viewerSide);
  const topSide: Player = boardLayout.topBearOffSide;
  const bottomSide: Player = boardLayout.bottomBearOffSide;
  const svgUid = useId().replace(/:/g, '');

  const measureBoardGeometry = useCallback(() => {
    const qEl = quadrantTopLeftRef.current;
    if (qEl) {
      const w = qEl.clientWidth / 6;
      const h = qEl.clientHeight;
      if (w > 12 && h > 50) {
        setSlotSize((prev) =>
          Math.abs(prev.width - w) < 0.5 && Math.abs(prev.height - h) < 0.5
            ? prev
            : { width: w, height: h }
        );
      }
    }

    const root = boardRootRef.current;
    if (!root) return;
    const rootRect = root.getBoundingClientRect();
    if (rootRect.width <= 0 || rootRect.height <= 0) return;

    const toRel = (el: Element | null): SlotRect | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      return {
        left: r.left - rootRect.left,
        top: r.top - rootRect.top,
        width: r.width,
        height: r.height,
      };
    };

    const points: Record<number, SlotRect> = {};
    const ptNodes = root.querySelectorAll('[data-point]');
    ptNodes.forEach((node) => {
      const num = Number(node.getAttribute('data-point'));
      if (Number.isFinite(num) && num >= 1 && num <= 24) {
        const rel = toRel(node);
        if (rel) points[num] = rel;
      }
    });

    const barWhite = toRel(root.querySelector('[data-bar-side="white"]')) ?? {
      left: rootRect.width / 2,
      top: rootRect.height * 0.65,
      width: 0,
      height: 0,
    };
    const barBlack = toRel(root.querySelector('[data-bar-side="black"]')) ?? {
      left: rootRect.width / 2,
      top: rootRect.height * 0.35,
      width: 0,
      height: 0,
    };

    const pickTray = (side: Player): SlotRect => {
      const desktop = toRel(root.querySelector(`[data-testid="bearoff-${side}"]`));
      if (desktop) return desktop;
      const mobile = toRel(root.querySelector(`[data-testid="bearoff-mobile-${side}"]`));
      if (mobile) return mobile;
      return { left: rootRect.width - 28, top: rootRect.height / 2, width: 0, height: 0 };
    };

    const nextRects: BoardSlotRects = {
      points,
      bar: { white: barWhite, black: barBlack },
      bearOff: { white: pickTray('white'), black: pickTray('black') },
      leftHalf: toRel(leftHalfRef.current),
      rightHalf: toRel(rightHalfRef.current),
    };

    setBoardSlotRects((prev) => (boardSlotRectsEqual(prev, nextRects) ? prev : nextRects));
  }, []);

  useLayoutEffect(() => {
    const updateContainerBounds = () => {
      if (previewMode) return;
      const parent = boardRootRef.current?.parentElement;
      if (!parent) return;
      const w = parent.clientWidth;
      let h = parent.clientHeight;
      if (layoutMode === 'mobile') {
        const mainEl = parent.closest('main');
        if (mainEl) {
          const mainStyle = getComputedStyle(mainEl);
          const padY =
            (parseFloat(mainStyle.paddingTop) || 0) +
            (parseFloat(mainStyle.paddingBottom) || 0);
          let otherH = 0;
          const collectHeight = (container: Element) => {
            for (const child of Array.from(container.children)) {
              if (child === parent || child.classList.contains('hidden')) continue;
              const cs = getComputedStyle(child);
              if (cs.position === 'absolute' || cs.position === 'fixed' || cs.display === 'none') {
                continue;
              }
              if (cs.display === 'contents') {
                collectHeight(child);
                continue;
              }
              otherH += (child as HTMLElement).getBoundingClientRect().height;
            }
          };
          collectHeight(mainEl);
          const availInMain = Math.floor(mainEl.clientHeight - padY - otherH - 8);
          if (availInMain > 0) {
            h = availInMain;
          }
        }
      }
      if (w > 0 && h > 0) {
        setContainerBounds((prev) =>
          prev && Math.abs(prev.width - w) < 1 && Math.abs(prev.height - h) < 1
            ? prev
            : { width: w, height: h }
        );
      }
    };

    updateContainerBounds();
    measureBoardGeometry();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        updateContainerBounds();
        measureBoardGeometry();
      });
      if (boardRootRef.current) ro.observe(boardRootRef.current);
      if (boardRootRef.current?.parentElement) {
        ro.observe(boardRootRef.current.parentElement);
      }
      if (layoutMode === 'mobile') {
        const mainEl = boardRootRef.current?.parentElement?.closest('main');
        if (mainEl) ro.observe(mainEl);
      }
      if (quadrantTopLeftRef.current) ro.observe(quadrantTopLeftRef.current);
      return () => ro.disconnect();
    }

    const onResize = () => {
      updateContainerBounds();
      measureBoardGeometry();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [
    measureBoardGeometry,
    boardLayout.rotated,
    effectiveBarWidth,
    effectiveBarOffset,
    resolvedTheme.frameWidthPx,
    resolvedTheme.showPointNumbers,
    resolvedTheme.boardMaxHeightPercent,
    resolvedTheme.borneOffTrayHeight,
    previewMode,
    layoutMode,
  ]);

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

  const topPointsSet = useMemo(
    () => new Set<number>([...boardLayout.topLeft, ...boardLayout.topRight]),
    [boardLayout.topLeft, boardLayout.topRight]
  );

  // Visual state + persistent 30-checker roster for zero-remount smooth GPU transitions
  const [displayedPiecesState, setDisplayedPiecesState] = useState<GameState>(state);
  const [rosterView, setRosterView] = useState<RosterViewState>(() => ({
    roster: createCheckerRoster(state),
    movingIds: new Set<string>(),
    durationMs: resolvedTheme.checkerAnimationDurationMs,
    animate: false,
    batchSeq: 0,
  }));

  const [reshufflePulseSeq, setReshufflePulseSeq] = useState(0);
  const prevRoundResetNonceRef = useRef<number>(roundResetNonce);
  const prevPropStateRef = useRef<GameState>(state);
  const latestPropStateRef = useRef<GameState>(state);
  const rosterRef = useRef<CheckerPieceIdentity[]>(rosterView.roster);
  rosterRef.current = rosterView.roster;
  const flightQueueRef = useRef<QueuedFlightStep[]>([]);
  const isBatchRunningRef = useRef(false);
  const lastClaimedMoveSoundKeyRef = useRef<string | null>(null);
  const lastPlayedMoveSoundKeyRef = useRef<string | null>(null);
  const flightTimerRef = useRef<number | null>(null);
  const animationDurationRef = useRef(resolvedTheme.checkerAnimationDurationMs);
  animationDurationRef.current = resolvedTheme.checkerAnimationDurationMs;
  const onCheckerLandedRef = useRef(onCheckerLanded);
  onCheckerLandedRef.current = onCheckerLanded;
  latestPropStateRef.current = state;

  const emitCheckerLandedOnce = useCallback(
    (
      moveSoundKey: string,
      info: { flights: CheckerFlightSpec[]; isHit: boolean; isBearOff: boolean }
    ) => {
      if (lastPlayedMoveSoundKeyRef.current === moveSoundKey) {
        return;
      }
      lastPlayedMoveSoundKeyRef.current = moveSoundKey;
      onCheckerLandedRef.current?.(info);
    },
    []
  );

  const clearFlightTimer = useCallback(() => {
    if (flightTimerRef.current !== null) {
      window.clearTimeout(flightTimerRef.current);
      flightTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearFlightTimer();
    };
  }, [clearFlightTimer]);

  const startNextQueuedBatch = useCallback(() => {
    clearFlightTimer();

    while (flightQueueRef.current.length > 0) {
      const nextStep = flightQueueRef.current.shift()!;
      const transition = reconcileCheckerRoster(rosterRef.current, nextStep.targetState);
      rosterRef.current = transition.roster;
      setDisplayedPiecesState(nextStep.targetState);

      const isHit =
        nextStep.flights.some((f) => Boolean(f.isHitFlight)) ||
        Boolean(nextStep.targetState.lastMove?.isHit);
      const isBearOff =
        nextStep.flights.some((f) => f.to === 'off') ||
        nextStep.targetState.lastMove?.to === 'off';

      const maxDuration = nextStep.flights.reduce(
        (acc, item) => Math.max(acc, item.durationMs),
        100
      );

      if (nextStep.flights.length === 0 || transition.movedIds.size === 0) {
        setRosterView((prev) => ({
          roster: transition.roster,
          movingIds: new Set<string>(),
          durationMs: maxDuration,
          animate: false,
          batchSeq: prev.batchSeq + 1,
        }));
        emitCheckerLandedOnce(nextStep.moveSoundKey, {
          flights: nextStep.flights,
          isHit,
          isBearOff,
        });
        continue;
      }

      isBatchRunningRef.current = true;
      setRosterView((prev) => ({
        roster: transition.roster,
        movingIds: transition.movedIds,
        durationMs: maxDuration,
        animate: true,
        batchSeq: prev.batchSeq + 1,
      }));

      flightTimerRef.current = window.setTimeout(() => {
        isBatchRunningRef.current = false;
        emitCheckerLandedOnce(nextStep.moveSoundKey, {
          flights: nextStep.flights,
          isHit,
          isBearOff,
        });
        if (flightQueueRef.current.length > 0) {
          startNextQueuedBatch();
        } else {
          const latest = latestPropStateRef.current;
          const settled = reconcileCheckerRoster(rosterRef.current, latest);
          rosterRef.current = settled.roster;
          setDisplayedPiecesState(latest);
          setRosterView((prev) => ({
            roster: settled.roster,
            movingIds: new Set<string>(),
            durationMs: prev.durationMs,
            animate: false,
            batchSeq: prev.batchSeq + 1,
          }));
        }
      }, maxDuration + 24);

      return;
    }

    isBatchRunningRef.current = false;
    const latest = latestPropStateRef.current;
    const settled = reconcileCheckerRoster(rosterRef.current, latest);
    rosterRef.current = settled.roster;
    setDisplayedPiecesState(latest);
    setRosterView((prev) => ({
      roster: settled.roster,
      movingIds: new Set<string>(),
      durationMs: prev.durationMs,
      animate: false,
      batchSeq: prev.batchSeq + 1,
    }));
  }, [clearFlightTimer, emitCheckerLandedOnce]);

  useEffect(() => {
    const prev = prevPropStateRef.current;
    prevPropStateRef.current = state;
    const roundNonceChanged = roundResetNonce !== prevRoundResetNonceRef.current;
    prevRoundResetNonceRef.current = roundResetNonce;

    const isResetTransition =
      roundNonceChanged ||
      state.config.mode !== prev.config.mode ||
      state.turnNumber < prev.turnNumber ||
      state.turnNumber - prev.turnNumber > 1;

    // Reset / new round / mode change -> smoothly reshuffle on same-mode round reset
    if (isResetTransition) {
      clearFlightTimer();
      flightQueueRef.current = [];
      isBatchRunningRef.current = false;
      lastClaimedMoveSoundKeyRef.current = null;
      lastPlayedMoveSoundKeyRef.current = null;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const shouldAnimateReshuffle =
        !prefersReducedMotion &&
        state.config.mode === prev.config.mode &&
        (roundNonceChanged || state.turnNumber < prev.turnNumber);

      if (shouldAnimateReshuffle) {
        const reconciled = reconcileCheckerRoster(rosterRef.current, state);
        const reshuffleDurationMs = 560;
        const movingIds = new Set<string>(reconciled.roster.map((p) => p.id));
        rosterRef.current = reconciled.roster;
        setDisplayedPiecesState(state);
        setReshufflePulseSeq((s) => s + 1);
        setRosterView((prevView) => ({
          roster: reconciled.roster,
          movingIds,
          durationMs: reshuffleDurationMs,
          animate: true,
          batchSeq: prevView.batchSeq + 1,
        }));
        flightTimerRef.current = window.setTimeout(() => {
          flightTimerRef.current = null;
          setRosterView((prevView) => ({
            ...prevView,
            movingIds: new Set<string>(),
            animate: false,
            durationMs: animationDurationRef.current,
          }));
        }, reshuffleDurationMs + 40);
        return;
      }

      const freshRoster = createCheckerRoster(state);
      rosterRef.current = freshRoster;
      setDisplayedPiecesState(state);
      setRosterView((prevView) => ({
        roster: freshRoster,
        movingIds: new Set<string>(),
        durationMs: animationDurationRef.current,
        animate: false,
        batchSeq: prevView.batchSeq + 1,
      }));
      return;
    }

    // Ignore Firestore snapshot echoes / metadata updates where no checkers actually moved
    if (!hasBoardPiecesChanged(prev, state)) {
      if (!isBatchRunningRef.current && flightQueueRef.current.length === 0) {
        setDisplayedPiecesState(state);
      }
      return;
    }

    const moveSoundKey = buildCheckerMoveSoundKey(state);
    if (
      moveSoundKey === lastClaimedMoveSoundKeyRef.current ||
      moveSoundKey === lastPlayedMoveSoundKeyRef.current
    ) {
      if (!isBatchRunningRef.current && flightQueueRef.current.length === 0) {
        const reconciled = reconcileCheckerRoster(rosterRef.current, state);
        rosterRef.current = reconciled.roster;
        setDisplayedPiecesState(state);
        setRosterView((prevView) => ({
          roster: reconciled.roster,
          movingIds: new Set<string>(),
          durationMs: prevView.durationMs,
          animate: false,
          batchSeq: prevView.batchSeq + 1,
        }));
      }
      return;
    }
    lastClaimedMoveSoundKeyRef.current = moveSoundKey;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      const reducedFlights = detectCheckerFlights(
        prev,
        state,
        animationDurationRef.current
      );
      clearFlightTimer();
      flightQueueRef.current = [];
      isBatchRunningRef.current = false;
      const reconciled = reconcileCheckerRoster(rosterRef.current, state);
      rosterRef.current = reconciled.roster;
      setDisplayedPiecesState(state);
      setRosterView((prevView) => ({
        roster: reconciled.roster,
        movingIds: new Set<string>(),
        durationMs: animationDurationRef.current,
        animate: false,
        batchSeq: prevView.batchSeq + 1,
      }));
      if (reducedFlights.length > 0 || state.lastMove) {
        emitCheckerLandedOnce(moveSoundKey, {
          flights: reducedFlights,
          isHit:
            reducedFlights.some((f) => Boolean(f.isHitFlight)) ||
            Boolean(state.lastMove?.isHit),
          isBearOff:
            reducedFlights.some((f) => f.to === 'off') ||
            state.lastMove?.to === 'off',
        });
      }
      return;
    }

    const flights = detectCheckerFlights(
      prev,
      state,
      animationDurationRef.current
    );

    if (flights.length === 0) {
      if (state.lastMove) {
        emitCheckerLandedOnce(moveSoundKey, {
          flights: [],
          isHit: Boolean(state.lastMove.isHit),
          isBearOff: state.lastMove.to === 'off',
        });
      }
      if (!isBatchRunningRef.current && flightQueueRef.current.length === 0) {
        const reconciled = reconcileCheckerRoster(rosterRef.current, state);
        rosterRef.current = reconciled.roster;
        setDisplayedPiecesState(state);
        setRosterView((prevView) => ({
          roster: reconciled.roster,
          movingIds: new Set<string>(),
          durationMs: prevView.durationMs,
          animate: false,
          batchSeq: prevView.batchSeq + 1,
        }));
      }
      return;
    }

    flightQueueRef.current.push({
      flights,
      targetState: state,
      moveSoundKey,
    });

    if (!isBatchRunningRef.current) {
      startNextQueuedBatch();
    }
  }, [clearFlightTimer, emitCheckerLandedOnce, roundResetNonce, startNextQueuedBatch, state]);

  const isAnimating = rosterView.movingIds.size > 0;

  useEffect(() => {
    onAnimatingChange?.(isAnimating);
  }, [isAnimating, onAnimatingChange]);

  const effectiveIsHumanTurn = isHumanTurn && !isAnimating;
  const { points, bar, borneOff, lastMove } = displayedPiecesState;
  const { currentPlayer, config, turnPhase, openingRoll } = state;

  const legalSources = useMemo(
    () => new Set<number | 'bar'>(legalSteps.map((s) => s.from)),
    [legalSteps]
  );

  const optionByTargetMap = useMemo(() => {
    const map = new Map<number | 'off', MoveOption>();
    for (const opt of moveOptionsForSelected) {
      if (!map.has(opt.to)) {
        map.set(opt.to, opt);
      }
    }
    return map;
  }, [moveOptionsForSelected]);

  // Keep latest click handlers in refs so memoized BoardPointButton instances stay stable
  const clickStateRef = useRef({
    effectiveIsHumanTurn,
    legalSources,
    optionByTargetMap,
    onExecuteOption,
    onSelectSource,
  });
  clickStateRef.current = {
    effectiveIsHumanTurn,
    legalSources,
    optionByTargetMap,
    onExecuteOption,
    onSelectSource,
  };

  const handlePointClick = useCallback((pointNum: number) => {
    const ctx = clickStateRef.current;
    if (!ctx.effectiveIsHumanTurn) return;
    const targetOption = ctx.optionByTargetMap.get(pointNum);
    if (targetOption) {
      ctx.onExecuteOption(targetOption);
      return;
    }
    if (ctx.legalSources.has(pointNum)) {
      ctx.onSelectSource(pointNum);
    }
  }, []);

  const topPointPathD = useMemo(
    () =>
      buildPointSvgPath({
        W: geometry.pointWidth,
        H: geometry.pointHeight,
        checkerRadius: geometry.checkerDiameter / 2,
        cornerRadiusPx: resolvedTheme.triangleCornerRadiusPx,
        triangleHeightPercent: effectiveTriangleHeightPercent,
        isTop: true,
        allowFullHeightRange: hasExplicitPointSlots,
      }),
    [
      geometry.checkerDiameter,
      geometry.pointHeight,
      geometry.pointWidth,
      resolvedTheme.triangleCornerRadiusPx,
      effectiveTriangleHeightPercent,
      hasExplicitPointSlots,
    ]
  );

  const bottomPointPathD = useMemo(
    () =>
      buildPointSvgPath({
        W: geometry.pointWidth,
        H: geometry.pointHeight,
        checkerRadius: geometry.checkerDiameter / 2,
        cornerRadiusPx: resolvedTheme.triangleCornerRadiusPx,
        triangleHeightPercent: effectiveTriangleHeightPercent,
        isTop: false,
        allowFullHeightRange: hasExplicitPointSlots,
      }),
    [
      geometry.checkerDiameter,
      geometry.pointHeight,
      geometry.pointWidth,
      resolvedTheme.triangleCornerRadiusPx,
      effectiveTriangleHeightPercent,
      hasExplicitPointSlots,
    ]
  );

  const renderPoint = (pointNum: number, isTop: boolean) => {
    const pt = points[pointNum];
    const isSourceLegal = effectiveIsHumanTurn && legalSources.has(pointNum);
    const targetOption = effectiveIsHumanTurn
      ? optionByTargetMap.get(pointNum)
      : undefined;

    return (
      <BoardPointButton
        key={pointNum}
        pointNum={pointNum}
        isTop={isTop}
        count={pt.count}
        owner={pt.owner}
        isSourceLegal={isSourceLegal}
        isTargetLegal={Boolean(targetOption)}
        targetDieValue={targetOption ? targetOption.totalDieValue : null}
        targetIsHit={Boolean(targetOption && targetOption.hitsCount > 0)}
        svgUid={svgUid}
        W={geometry.pointWidth}
        H={geometry.pointHeight}
        pointPathD={isTop ? topPointPathD : bottomPointPathD}
        pointBorderColor={effectivePointBorderColor}
        pointSlotColor={pointSlotsColor}
        pointSlotHeight={effectiveTriangleHeightPercent}
        shouldHideDefaultPoints={shouldHideDefaultPoints}
        onPointClick={handlePointClick}
      />
    );
  };

  const renderBarSlot = (side: Player) => {
    const canSelectSideBar =
      effectiveIsHumanTurn && currentPlayer === side && legalSources.has('bar');
    const count = bar[side];

    return (
      <button
        type="button"
        disabled={!canSelectSideBar}
        onClick={() => canSelectSideBar && onSelectSource('bar')}
        data-bar-side={side}
        data-checker-count={count}
        aria-label={side === 'black' ? `Бар чёрных: ${count}` : `Бар белых: ${count}`}
        style={
          canSelectSideBar && glowFactor > 0.01
            ? {
                boxShadow: `inset 0 0 0 1.5px ${hexToRgba(effectiveCheckerGlowColor, 0.45 + glowFactor * 0.35)}, 0 0 10px ${hexToRgba(effectiveCheckerGlowColor, 0.22 * glowFactor)}`,
                backgroundColor: hexToRgba(effectiveCheckerGlowColor, 0.1 + 0.08 * glowFactor),
              }
            : undefined
        }
        className={`relative w-full flex-1 flex items-center justify-center py-1 px-0.5 rounded-lg transition-colors ${
          canSelectSideBar ? 'cursor-pointer' : 'cursor-default'
        }`}
      />
    );
  };

  const isZeroBar = effectiveBarWidth <= 0;
  const isUltraNarrowBar = effectiveBarWidth < 16;

  const renderBarSection = () => (
    <div
      style={customBarStyle}
      data-testid="board-center-bar"
      data-bar-width={effectiveBarWidth}
      data-bar-offset={effectiveBarOffset}
      data-bar-opacity={effectiveBarOpacity}
      className={`wood-bar border-[color:var(--board-bar-border,#1a0e07)] flex flex-col items-center justify-between relative z-[5] overflow-visible ${
        isZeroBar
          ? 'border-x-0 p-0'
          : isUltraNarrowBar
          ? 'border-x py-2 px-0'
          : 'border-x-2 py-3 px-1'
      }`}
    >
      {!isUltraNarrowBar && (
        <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />
      )}

      {!isZeroBar && renderBarSlot(boardLayout.topBarSide)}

      {!isUltraNarrowBar && (
        <span className="text-[9px] font-semibold tracking-widest uppercase text-[#9b7a52] select-none [writing-mode:vertical-rl] rotate-180">
          {t('boardBarLabel')}
        </span>
      )}

      {!isZeroBar && renderBarSlot(boardLayout.bottomBarSide)}

      {!isUltraNarrowBar && (
        <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />
      )}
    </div>
  );

  const bearOffOption = effectiveIsHumanTurn ? optionByTargetMap.get('off') : undefined;

  const renderBearOffTray = (side: Player, position: 'top' | 'bottom') => {
    const canBearOffSide = Boolean(bearOffOption && currentPlayer === side);
    const count = borneOff[side];
    const sideLabel = side === 'white' ? t('whiteShort') : t('blackShort');
    const countColor = side === 'white' ? 'text-[#f3ead8]' : 'text-[#c7b192]';
    const sideOuter =
      side === 'white'
        ? resolvedTheme.whiteCheckerColor
        : resolvedTheme.blackCheckerColor;
    const sideInner =
      side === 'white'
        ? resolvedTheme.whiteCheckerInnerColor
        : resolvedTheme.blackCheckerInnerColor;
    const checkerBarStyle: React.CSSProperties = {
      background: `linear-gradient(90deg, ${adjustHexColor(
        sideOuter,
        side === 'white' ? 12 : 16
      )} 0%, ${sideInner} 52%, ${adjustHexColor(sideOuter, -28)} 100%)`,
      border: `1px solid ${adjustHexColor(sideOuter, side === 'white' ? -42 : 32)}`,
    };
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
        key={`bearoff-${side}`}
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
        style={
          canBearOffSide
            ? {
                backgroundColor: hexToRgba(effectiveCheckerGlowColor, glowFactor > 0.01 ? 0.16 + 0.1 * glowFactor : 0.1),
                borderColor: hexToRgba(effectiveCheckerGlowColor, glowFactor > 0.01 ? 0.55 + 0.3 * glowFactor : 0.42),
                boxShadow:
                  glowFactor > 0.01
                    ? `0 0 10px ${hexToRgba(effectiveCheckerGlowColor, 0.25 * glowFactor)}, inset 0 0 8px ${hexToRgba(effectiveCheckerGlowColor, 0.12 * glowFactor)}`
                    : undefined,
              }
            : undefined
        }
        className={`flex-1 rounded-lg border p-1.5 flex flex-col items-center justify-between transition-colors ${
          canBearOffSide
            ? 'cursor-pointer hover:brightness-110'
            : 'bg-[var(--board-tray-bg,#1b1009)] border-[color:var(--board-tray-border,#4b311d)] cursor-default'
        }`}
      >
        {position === 'top' ? countEl : labelEl}
        <div
          className={`w-full flex-1 flex flex-col gap-0.5 py-1 overflow-hidden ${
            position === 'top' ? 'justify-start' : 'justify-end'
          }`}
        >
          {Array.from({ length: count }).map((_, i) => (
            <div
              key={i}
              style={checkerBarStyle}
              className="w-full h-1.5 sm:h-2 rounded-[2px]"
            />
          ))}
        </div>
        {position === 'top' ? labelEl : countEl}
      </button>
    );
  };

  const renderCombinedMobileBearOffStrip = (trayHeightOverride?: number | null) => {
    const canBearWhite = Boolean(bearOffOption && currentPlayer === 'white');
    const canBearBlack = Boolean(bearOffOption && currentPlayer === 'black');
    const opponentSide: Player = viewerSide === 'white' ? 'black' : 'white';
    const leftSide: Player = opponentSide;
    const rightSide: Player = viewerSide;
    const displayedCount = canBearWhite
      ? borneOff.white
      : canBearBlack
      ? borneOff.black
      : borneOff[viewerSide];
    const visibilityClass =
      layoutMode === 'desktop'
        ? 'hidden'
        : layoutMode === 'mobile'
        ? 'flex'
        : 'flex md:hidden';

    const baseTrayHeight = Math.max(
      24,
      Math.min(72, Math.round(resolvedTheme.borneOffTrayHeight ?? 40))
    );
    const trayHeight = trayHeightOverride ?? baseTrayHeight;
    const slotHeight = Math.max(16, trayHeight - 10);
    const ribHeight = Math.max(12, slotHeight - 4);
    const ribWidth = Math.max(4, Math.min(8.5, Math.round(ribHeight * 0.28 * 10) / 10));

    const renderRibs = (side: Player, count: number, align: 'left' | 'right') => {
      const isWhite = side === 'white';
      const outer = isWhite
        ? resolvedTheme.whiteCheckerColor
        : resolvedTheme.blackCheckerColor;
      const inner = isWhite
        ? resolvedTheme.whiteCheckerInnerColor
        : resolvedTheme.blackCheckerInnerColor;

      return (
        <div
          style={{ height: `${ribHeight}px` }}
          className={`flex items-center ${
            align === 'left' ? 'justify-start' : 'justify-end'
          } gap-[1px] w-full overflow-hidden`}
          aria-hidden="true"
        >
          {Array.from({ length: count }).map((_, i) => (
            <span
              key={i}
              style={{
                width: `${ribWidth}px`,
                maxWidth: `${ribWidth}px`,
                height: `${Math.max(10, ribHeight - 1)}px`,
                background: isWhite
                  ? `linear-gradient(180deg, ${adjustHexColor(outer, 14)} 0%, ${inner} 50%, ${adjustHexColor(outer, -32)} 100%)`
                  : `linear-gradient(180deg, ${adjustHexColor(outer, 28)} 0%, ${inner} 48%, ${adjustHexColor(outer, -16)} 100%)`,
                borderColor: adjustHexColor(outer, isWhite ? -46 : 38),
                boxShadow: isWhite
                  ? 'inset 0 1px 0 rgba(255,255,255,0.65), 1px 0 1px rgba(0,0,0,0.35)'
                  : 'inset 0 1px 0 rgba(255,255,255,0.18), -1px 0 1px rgba(0,0,0,0.55)',
              }}
              className="min-w-[3.5px] flex-1 rounded-[2px] border shrink"
            />
          ))}
        </div>
      );
    };

    const renderSlot = (side: Player, canBear: boolean, align: 'left' | 'right') => {
      const count = borneOff[side];
      const ariaPrefix = side === 'white' ? t('white') : t('black');
      const alignClass = align === 'left' ? 'justify-start' : 'justify-end';

      return (
        <button
          type="button"
          disabled={!canBear}
          onClick={() => canBear && bearOffOption && onExecuteOption(bearOffOption)}
          data-testid={`bearoff-mobile-${side}`}
          data-tray-slot={align}
          data-tray-owner={side === viewerSide ? 'player' : 'opponent'}
          data-tray-position="bottom"
          aria-label={`${ariaPrefix}: ${count}/15${
            canBear && bearOffOption ? ` (+${bearOffOption.totalDieValue})` : ''
          }`}
          style={{
            height: `${slotHeight}px`,
            ...(canBear
              ? {
                  borderColor: hexToRgba(
                    effectiveCheckerGlowColor,
                    glowFactor > 0.01 ? 0.65 + 0.25 * glowFactor : 0.55
                  ),
                  backgroundColor: 'rgba(0, 0, 0, 0.42)',
                  boxShadow: `0 0 8px ${hexToRgba(
                    effectiveCheckerGlowColor,
                    glowFactor > 0.01 ? 0.35 * glowFactor : 0.22
                  )}, inset 0 1px 4px rgba(0,0,0,0.62)`,
                }
              : {
                  borderColor: 'rgba(255, 255, 255, 0.08)',
                  backgroundColor: 'rgba(0, 0, 0, 0.34)',
                  boxShadow:
                    'inset 0 1px 3px rgba(0,0,0,0.58), inset 0 -1px 0 rgba(255,255,255,0.05)',
                }),
          }}
          className={`flex-1 min-w-0 px-[3px] rounded-[4px] border flex items-center ${alignClass} transition-[border-color,background-color,box-shadow,filter] duration-150 ${
            canBear ? 'cursor-pointer hover:brightness-110' : 'cursor-default'
          }`}
        >
          {renderRibs(side, count, align)}
        </button>
      );
    };

    const stripBaseColor = resolvedTheme.frameColor;
    const stripTopColor = adjustHexColor(stripBaseColor, 8);
    const stripBottomColor = adjustHexColor(stripBaseColor, -12);
    const stripBorderColor = adjustHexColor(stripBaseColor, 26);

    return (
      <div
        data-testid="bearoff-mobile-strip"
        data-tray-height={trayHeight}
        style={{
          height: `${trayHeight}px`,
          background: `linear-gradient(180deg, ${stripTopColor} 0%, ${stripBaseColor} 52%, ${stripBottomColor} 100%)`,
          borderColor: stripBorderColor,
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.09), inset 0 -1px 0 rgba(0,0,0,0.42), 0 4px 12px rgba(0,0,0,0.48)',
          borderBottomLeftRadius: `${Math.max(4, Math.min(10, resolvedTheme.boardBorderRadiusPx))}px`,
          borderBottomRightRadius: `${Math.max(4, Math.min(10, resolvedTheme.boardBorderRadiusPx))}px`,
        }}
        className={`${visibilityClass} w-full px-1.5 border items-center justify-between gap-2 shrink-0`}
      >
        {renderSlot(leftSide, leftSide === 'white' ? canBearWhite : canBearBlack, 'left')}

        <span
          className={`text-[11px] font-medium tracking-[0.01em] whitespace-nowrap shrink-0 leading-none ${
            canBearWhite || canBearBlack ? 'text-[#f6e2b3] font-semibold' : 'text-white/85'
          }`}
        >
          {t('boardBorneOffLabel', { count: displayedCount })}
        </span>

        {renderSlot(rightSide, rightSide === 'white' ? canBearWhite : canBearBlack, 'right')}
      </div>
    );
  };

  // Precompute stack layouts once per point / bar for deterministic placement
  const { checkerDiameter: D, basePad, maxStackHeight } = geometry;
  const barDiameter = Math.max(16, Math.min(28, Math.round(D * 0.72)));
  const barMaxHeight = Math.max(64, Math.floor(geometry.pointHeight * 0.62));

  const pointStackOffsets = useMemo(() => {
    const out: Record<number, number[]> = {};
    for (let p = 1; p <= 24; p++) {
      const count = points[p]?.count ?? 0;
      if (count > 0) {
        out[p] = computeCheckerStackLayout({
          count,
          checkerDiameter: D,
          maxStackHeight,
          stepPercent: resolvedTheme.checkerStepPercent,
        }).offsets;
      } else {
        out[p] = [];
      }
    }
    return out;
  }, [D, maxStackHeight, points, resolvedTheme.checkerStepPercent]);

  const barStacks = useMemo(
    () => ({
      white: computeCheckerStackLayout({
        count: bar.white,
        checkerDiameter: barDiameter,
        maxStackHeight: barMaxHeight,
      }),
      black: computeCheckerStackLayout({
        count: bar.black,
        checkerDiameter: barDiameter,
        maxStackHeight: barMaxHeight,
      }),
    }),
    [bar.black, bar.white, barDiameter, barMaxHeight]
  );

  const explicitBorderGroove = skinAssets?.boardBorderGroove;
  const grooveEnabled =
    explicitBorderGroove !== undefined
      ? explicitBorderGroove.enabled
      : resolvedTheme.showRailGroove;
  const grooveColor =
    explicitBorderGroove?.color && /^#[0-9a-fA-F]{6}$/.test(explicitBorderGroove.color)
      ? explicitBorderGroove.color
      : resolvedTheme.grooveColor;
  const grooveHeight = grooveEnabled
    ? Math.max(
        0,
        Math.min(40, Math.round(explicitBorderGroove?.height ?? resolvedTheme.railGrooveHeightPx))
      )
    : 0;
  const showLeftGroove = Boolean(
    grooveEnabled && grooveHeight > 0 && (explicitBorderGroove !== undefined || !useCustomLeftHalf)
  );
  const showRightGroove = Boolean(
    grooveEnabled && grooveHeight > 0 && (explicitBorderGroove !== undefined || !useCustomRightHalf)
  );
  const innerFieldRadiusPx = Math.max(
    0,
    resolvedTheme.boardBorderRadiusPx - resolvedTheme.frameWidthPx - 1
  );

  const isForcedMobile = layoutMode === 'mobile';
  const isForcedDesktop = layoutMode === 'desktop';

  const layoutMetrics = useMemo(
    () =>
      computeBoardLayoutMetrics(
        resolvedTheme,
        isForcedDesktop ? 'desktop' : 'mobile'
      ),
    [resolvedTheme, isForcedDesktop]
  );

  const liveFit = useMemo(() => {
    if (previewMode || !containerBounds) return null;
    const availW = containerBounds.width;
    const availH = containerBounds.height;
    if (availW <= 0 || availH <= 0) return null;

    if (isForcedMobile) {
      const baseTray = Math.max(
        24,
        Math.min(72, Math.round(resolvedTheme.borneOffTrayHeight ?? 40))
      );
      const gapPx = 2;
      const frameOverheadPx =
        resolvedTheme.frameWidthPx * 2 +
        2 +
        (resolvedTheme.showPointNumbers ? 36 : 0);
      const idealTotalH = layoutMetrics.frameHeightPx + gapPx + baseTray;
      if (availH >= idealTotalH) {
        return {
          maxWidthPx: Math.min(820, availW),
          heightPx: null as number | null,
          mobileFieldHeightPx: null as number | null,
          mobileTrayHeightPx: baseTray,
        };
      }
      const scale = Math.max(0.55, Math.min(1, availH / idealTotalH));
      const fittedTray = Math.max(24, Math.round(baseTray * scale));
      const fittedFieldH = Math.max(
        180,
        Math.floor(availH - gapPx - fittedTray - frameOverheadPx)
      );
      const widthCapForAspect = Math.round(
        fittedFieldH * 1.62 + resolvedTheme.frameWidthPx * 2 + 6
      );
      return {
        maxWidthPx: Math.min(820, availW, Math.max(260, widthCapForAspect)),
        heightPx: availH,
        mobileFieldHeightPx: fittedFieldH,
        mobileTrayHeightPx: fittedTray,
      };
    }

    // Desktop / tablet layout (with right-side bear-off trays): fit width & height simultaneously
    const maxWFromHeight = Math.round(availH * 1.62);
    const maxWidthPx = Math.min(820, availW, Math.max(320, maxWFromHeight));
    const heightPx = Math.min(availH, Math.round(maxWidthPx / 1.38));
    return {
      maxWidthPx,
      heightPx,
      mobileFieldHeightPx: null as number | null,
      mobileTrayHeightPx: null as number | null,
    };
  }, [
    containerBounds,
    isForcedMobile,
    layoutMetrics.frameHeightPx,
    previewMode,
    resolvedTheme.borneOffTrayHeight,
    resolvedTheme.frameWidthPx,
    resolvedTheme.showPointNumbers,
  ]);

  const liveMobileTrayHeight = liveFit?.mobileTrayHeightPx ?? null;

  const boardContainerStyle = useMemo(
    () =>
      ({
        ...boardCssVars,
        ...layoutMetrics.cssVars,
        '--board-bar-w': `${effectiveBarWidth}px`,
        ...(liveFit?.mobileFieldHeightPx !== null &&
        liveFit?.mobileFieldHeightPx !== undefined
          ? { '--board-field-height': `${liveFit.mobileFieldHeightPx}px` }
          : {}),
        ...(liveFit
          ? {
              maxWidth: `${liveFit.maxWidthPx}px`,
              maxHeight: '100%',
              ...(liveFit.heightPx !== null
                ? { height: `${liveFit.heightPx}px` }
                : {}),
            }
          : {}),
      }) as React.CSSProperties,
    [boardCssVars, effectiveBarWidth, layoutMetrics.cssVars, liveFit]
  );

  const whiteCheckerImage = checkerWhiteImageUrl ?? checkerImageUrl;
  const blackCheckerImage = checkerBlackImageUrl ?? checkerImageUrl;
  const hasDedicatedWhiteChecker = Boolean(checkerWhiteImageUrl);
  const hasDedicatedBlackChecker = Boolean(checkerBlackImageUrl);

  const isLongMode = config.mode === 'long';

  const rootGapClass = isForcedMobile
    ? 'gap-[2px]'
    : isForcedDesktop
      ? 'gap-0'
      : 'gap-[2px] md:gap-0';
  const useMobileUnifiedSizing = isForcedMobile;
  const rootFlexClass =
    previewMode && isForcedDesktop
      ? ''
      : isForcedMobile || liveFit
        ? 'flex-none min-h-0 max-h-full justify-center'
        : 'flex-1 min-h-0 max-h-full justify-center';
  const frameFlexClass = useMobileUnifiedSizing
    ? 'flex-none min-h-0 max-h-full'
    : previewMode
      ? ''
      : 'flex-1 min-h-0 max-h-full';
  const frameMaxHeightClass = useMobileUnifiedSizing
    ? ''
    : previewMode
      ? ''
      : 'max-h-full';
  const frameGridClass = isForcedMobile
    ? 'grid-cols-1'
    : isForcedDesktop
      ? 'grid-cols-[1fr_52px] gap-2'
      : 'grid-cols-1 md:grid-cols-[1fr_52px] lg:grid-cols-[1fr_58px] md:gap-2';
  const fieldBarColsClass = isForcedMobile
    ? 'grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),28px)_6fr]'
    : isForcedDesktop
      ? 'grid-cols-[6fr_var(--board-bar-w,40px)_6fr]'
      : 'grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),28px)_6fr] sm:grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),34px)_6fr] md:grid-cols-[6fr_var(--board-bar-w,40px)_6fr]';
  const desktopTrayVisibilityClass = isForcedMobile
    ? 'hidden'
    : isForcedDesktop
      ? 'flex'
      : 'hidden md:flex';
  const fieldHeightStyle: React.CSSProperties | undefined = useMobileUnifiedSizing
    ? {
        height: 'var(--board-field-height)',
        maxHeight: '100%',
        width: '100%',
      }
    : previewMode
      ? { minHeight: 'var(--board-field-height)' }
      : undefined;
  const fieldHeightClass = useMobileUnifiedSizing
    ? 'flex-none w-full min-h-[200px] max-h-full'
    : previewMode
      ? 'flex-1'
      : 'flex-1 min-h-0';

  return (
    <div
      ref={boardRootRef}
      style={boardContainerStyle}
      className={`relative w-full max-w-[820px] ${rootFlexClass} mx-auto flex flex-col ${rootGapClass}`}
      data-testid="backgammon-board"
      data-layout-mode={layoutMode}
      data-board-height-mode={layoutMetrics.isMaxHeightMode ? 'max' : 'custom'}
      data-rotated={boardLayout.rotated ? 'true' : 'false'}
      data-animating={isAnimating ? 'true' : 'false'}
    >
      {/* Shared SVG gradients & woodgrain pattern (single instance instead of 24x duplicates) */}
      <BoardTriangleDefs
        svgUid={svgUid}
        oddColor={effectiveOddPointColor}
        evenColor={effectiveEvenPointColor}
      />

      {/* Wooden Board Frame */}
      <div
        style={{
          padding: `${resolvedTheme.frameWidthPx}px`,
          borderRadius: `${resolvedTheme.boardBorderRadiusPx}px`,
        }}
        className={`relative w-full ${frameFlexClass} ${frameMaxHeightClass} wood-frame shadow-[0_24px_65px_rgba(0,0,0,0.72)] border flex flex-col`}
      >
        <div className={`flex-1 min-h-0 grid ${frameGridClass}`}>
          {/* Playing Field Container */}
          <div
            className={`flex flex-col ${
              useMobileUnifiedSizing ? '' : 'h-full'
            } min-h-0`}
          >
            {resolvedTheme.showPointNumbers && (
              <BoardNumberRail
                leftPts={boardLayout.topLeft}
                rightPts={boardLayout.topRight}
                position="top"
                isLongMode={isLongMode}
                layoutMode={layoutMode}
              />
            )}

            {/* Main Playing Field: Left 6 | Bar | Right 6 */}
            <div
              style={{
                ...fieldHeightStyle,
                borderRadius: `${innerFieldRadiusPx}px`,
              }}
              data-board-skin={skinAssets?.boardId ?? 'board_default'}
              data-board-skin-image={
                useCustomHalves
                  ? 'halves'
                  : useCustomBoardImage
                  ? 'custom'
                  : boardImgFailed
                  ? 'fallback'
                  : 'preset'
              }
              className={`relative ${fieldHeightClass} w-full wood-field border-0 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.16),inset_0_2px_8px_rgba(0,0,0,0.34)] overflow-hidden grid ${fieldBarColsClass}`}
            >
              {useCustomBoardImage && boardImageUrl && (
                <>
                  <img
                    src={boardImageUrl}
                    alt=""
                    draggable={false}
                    loading="eager"
                    decoding="sync"
                    data-testid="board-custom-skin-image"
                    onError={() => {
                      setFailedBoardUrl(boardImageUrl);
                      if (typeof console !== 'undefined') {
                        console.warn(
                          '[skin:board] Failed to load custom image, falling back to preset:',
                          {
                            boardId: skinAssets?.boardId,
                            source: describeSkinImageSource(boardImageUrl),
                          }
                        );
                      }
                    }}
                    style={{
                      transform: 'translate3d(0, 0, 0)',
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                    }}
                    className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.08)_0%,rgba(0,0,0,0.34)_100%)]"
                  />
                </>
              )}
              {renderCustomTrianglesImage && boardTrianglesImageUrl && (
                <img
                  src={boardTrianglesImageUrl}
                  alt=""
                  draggable={false}
                  loading="eager"
                  decoding="sync"
                  data-testid="board-triangles-layer-image"
                  onError={() => {
                    setFailedTrianglesUrl(boardTrianglesImageUrl);
                    if (typeof console !== 'undefined') {
                      console.warn('[skin:board] Failed to load triangles layer:', {
                        boardId: skinAssets?.boardId,
                        source: describeSkinImageSource(boardTrianglesImageUrl),
                      });
                    }
                  }}
                  style={{
                    transform: 'translate3d(0, 0, 0)',
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                  }}
                  className="pointer-events-none absolute inset-0 z-[1] h-full w-full object-fill"
                />
              )}
              {/* Clean invisible clickable board area to roll dice */}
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
                  className="absolute inset-0 z-[10] bg-transparent hover:bg-black/5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e5b869]"
                />
              )}

              {/* Left Quadrant */}
              <div
                ref={leftHalfRef}
                className="relative z-[2] grid grid-rows-2 h-full min-h-0"
                data-testid="quadrant-left"
              >
                {useCustomLeftHalf && boardLeftImageUrl && (
                  <img
                    src={boardLeftImageUrl}
                    alt=""
                    draggable={false}
                    loading="eager"
                    decoding="sync"
                    data-testid="board-left-half-image"
                    onError={() => {
                      setFailedLeftUrl(boardLeftImageUrl);
                      if (typeof console !== 'undefined') {
                        console.warn('[skin:board] Failed to load left half image:', {
                          boardId: skinAssets?.boardId,
                          source: describeSkinImageSource(boardLeftImageUrl),
                        });
                      }
                    }}
                    style={{
                      transform: 'translate3d(0, 0, 0)',
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                    }}
                    className={`pointer-events-none absolute inset-0 z-0 h-full w-full ${
                      useBakedPointsArt ? 'object-fill' : 'object-cover'
                    }`}
                  />
                )}
                <BoardBorderGrooveLayer
                  key="border-groove-left"
                  half="left"
                  visible={showLeftGroove}
                  heightPx={grooveHeight}
                  color={grooveColor}
                />
                {!useBakedPointsArt && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-1/2 z-[1] h-px bg-[#b99c70]/45"
                  />
                )}
                <div
                  ref={quadrantTopLeftRef}
                  className="relative z-[1] grid grid-cols-6 h-full min-h-0"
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
              </div>

              {/* Center Bar */}
              {renderBarSection()}

              {/* Right Quadrant */}
              <div
                ref={rightHalfRef}
                className="relative z-[2] grid grid-rows-2 h-full min-h-0"
                data-testid="quadrant-right"
              >
                {useCustomRightHalf && boardRightImageUrl && (
                  <img
                    src={boardRightImageUrl}
                    alt=""
                    draggable={false}
                    loading="eager"
                    decoding="sync"
                    data-testid="board-right-half-image"
                    onError={() => {
                      setFailedRightUrl(boardRightImageUrl);
                      if (typeof console !== 'undefined') {
                        console.warn('[skin:board] Failed to load right half image:', {
                          boardId: skinAssets?.boardId,
                          source: describeSkinImageSource(boardRightImageUrl),
                        });
                      }
                    }}
                    style={{
                      transform: 'translate3d(0, 0, 0)',
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                    }}
                    className={`pointer-events-none absolute inset-0 z-0 h-full w-full ${
                      useBakedPointsArt ? 'object-fill' : 'object-cover'
                    }`}
                  />
                )}
                <BoardBorderGrooveLayer
                  key="border-groove-right"
                  half="right"
                  visible={showRightGroove}
                  heightPx={grooveHeight}
                  color={grooveColor}
                />
                {!useBakedPointsArt && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-1/2 z-[1] h-px bg-[#b99c70]/45"
                  />
                )}
                <div
                  className="relative z-[1] grid grid-cols-6 h-full min-h-0"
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
              </div>
            </div>

            {resolvedTheme.showPointNumbers && (
              <BoardNumberRail
                leftPts={boardLayout.bottomLeft}
                rightPts={boardLayout.bottomRight}
                position="bottom"
                isLongMode={isLongMode}
                layoutMode={layoutMode}
              />
            )}
          </div>

          {/* Desktop/Tablet Right Side Bear-off Trays (>= 768px or forced desktop) */}
          <div
            className={`${desktopTrayVisibilityClass} flex-col gap-2 h-full ${
              previewMode ? 'min-h-[290px]' : 'min-h-0'
            } ${
              resolvedTheme.showPointNumbers
                ? isForcedDesktop
                  ? 'py-[18px]'
                  : 'py-4 sm:py-[18px]'
                : ''
            }`}
          >
            {renderBearOffTray(boardLayout.topBearOffSide, 'top')}
            {renderBearOffTray(boardLayout.bottomBearOffSide, 'bottom')}
          </div>
        </div>
      </div>

      {/* Mobile Single Thin Horizontal Wood Bear-off Strip (< 768px) */}
      {renderCombinedMobileBearOffStrip(liveMobileTrayHeight)}

      {/* Persistent 30-Checker Layer: all 30 <img> elements stay mounted forever and move via GPU transform */}
      <div
        style={{
          transform: 'translate3d(0, 0, 0)',
          backfaceVisibility: 'hidden',
          WebkitBackfaceVisibility: 'hidden',
        }}
        className={`pointer-events-none absolute inset-0 z-[15] overflow-visible${
          reshufflePulseSeq > 0 && rosterView.movingIds.size > 0
            ? ' animate-board-reshuffle'
            : ''
        }`}
        data-testid="checker-piece-layer"
        data-reshuffling={reshufflePulseSeq > 0 && rosterView.movingIds.size > 0 ? 'true' : 'false'}
        aria-hidden="true"
      >
        {rosterView.roster.map((piece) => {
          const isWhite = piece.owner === 'white';
          const outerColor = isWhite
            ? resolvedTheme.whiteCheckerColor
            : resolvedTheme.blackCheckerColor;
          const innerColor = isWhite
            ? resolvedTheme.whiteCheckerInnerColor
            : resolvedTheme.blackCheckerInnerColor;
          const imageUrl = isWhite ? whiteCheckerImage : blackCheckerImage;
          const dedicatedImage = isWhite
            ? hasDedicatedWhiteChecker
            : hasDedicatedBlackChecker;

          let x = 0;
          let y = 0;
          let scale = 1;
          let opacity = 1;
          let zIndex = 10 + piece.stackIndex;
          let shadowDirection: 'up' | 'down' = 'down';
          let isSelectable = false;
          let isSelected = false;
          let isLastMoved = false;
          const isMoving = rosterView.movingIds.has(piece.id);

          if (boardSlotRects) {
            if (typeof piece.loc === 'number') {
              const rect = boardSlotRects.points[piece.loc];
              const pt = points[piece.loc];
              const offsets = pointStackOffsets[piece.loc];
              if (rect && pt) {
                const isTop = topPointsSet.has(piece.loc);
                const offset =
                  offsets[Math.min(piece.stackIndex, Math.max(0, offsets.length - 1))] ?? 0;
                x = rect.left + rect.width / 2;
                y = isTop
                  ? rect.top + basePad + offset + D / 2
                  : rect.top + rect.height - basePad - offset - D / 2;
                shadowDirection = isTop ? 'up' : 'down';
                const isTopChecker = piece.stackIndex === pt.count - 1;
                const isSourceLegal = effectiveIsHumanTurn && legalSources.has(piece.loc);
                isSelected =
                  isTopChecker && !isAnimating && selectedSource === piece.loc;
                isSelectable = isTopChecker && isSourceLegal && !isSelected;
                isLastMoved =
                  isTopChecker && !isAnimating && lastMove?.to === piece.loc;
              } else {
                opacity = 0;
              }
            } else if (piece.loc === 'bar') {
              const rect = boardSlotRects.bar[piece.owner];
              const barStack = barStacks[piece.owner];
              const count = bar[piece.owner];
              if (rect && rect.width > 0 && rect.height > 0) {
                const offset =
                  barStack.offsets[
                    Math.min(piece.stackIndex, Math.max(0, barStack.offsets.length - 1))
                  ] ?? 0;
                x = rect.left + rect.width / 2;
                y =
                  rect.top +
                  (rect.height - barStack.totalHeight) / 2 +
                  offset +
                  barDiameter / 2;
                scale = D > 0 ? barDiameter / D : 0.72;
                const isTopChecker = piece.stackIndex === count - 1;
                const canSelectSideBar =
                  effectiveIsHumanTurn &&
                  currentPlayer === piece.owner &&
                  legalSources.has('bar');
                isSelected =
                  isTopChecker && canSelectSideBar && selectedSource === 'bar';
                isSelectable =
                  isTopChecker && canSelectSideBar && selectedSource !== 'bar';
              } else {
                opacity = 0;
              }
            } else {
              // Borne off: keep mounted with opacity 0 over bear-off tray so <img> never unmounts
              const tray = boardSlotRects.bearOff[piece.owner];
              x = tray.left + tray.width / 2;
              y = tray.top + tray.height / 2;
              scale = 0.72;
              opacity = 0;
              zIndex = 5;
            }
          }

          if (isMoving) {
            zIndex = 60;
          } else if (isSelected) {
            zIndex = 35;
          }

          return (
            <PersistentCheckerSlot
              key={piece.id}
              id={piece.id}
              owner={piece.owner}
              locKey={String(piece.loc)}
              stackIndex={piece.stackIndex}
              x={x}
              y={y}
              scale={scale}
              opacity={opacity}
              zIndex={zIndex}
              diameterPx={D}
              shadowDirection={shadowDirection}
              isSelectable={isSelectable}
              isSelected={isSelected}
              isLastMoved={isLastMoved}
              isMoving={isMoving}
              animate={rosterView.animate}
              durationMs={rosterView.durationMs}
              outerColor={outerColor}
              innerColor={innerColor}
              reliefDepth={resolvedTheme.checkerReliefDepth}
              checkerStyle={resolvedTheme.checkerStyle}
              imageUrl={imageUrl}
              dedicatedImage={dedicatedImage}
              glowEnabled={effectiveShowCheckerGlow}
              glowColor={effectiveCheckerGlowColor}
              glowIntensity={effectiveCheckerGlowIntensity}
              positioned={boardSlotRects !== null}
            />
          );
        })}
      </div>

      {/* Legal Destination Ghost Hint Layer (above resting checkers, below dice) */}
      {effectiveIsHumanTurn && boardSlotRects && moveOptionsForSelected.length > 0 && (
        <div
          style={{
            transform: 'translate3d(0, 0, 0)',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
          className="pointer-events-none absolute inset-0 z-[20] overflow-visible"
          data-testid="move-hint-layer"
          aria-hidden="true"
        >
          {moveOptionsForSelected.map((targetOption) => {
            if (typeof targetOption.to !== 'number') return null;
            const pointNum = targetOption.to;
            const rect = boardSlotRects.points[pointNum];
            if (!rect) return null;
            const isTop = topPointsSet.has(pointNum);
            const pt = points[pointNum];
            const isHitTarget = targetOption.hitsCount > 0;
            const ghostLandingOffset = isHitTarget
              ? 0
              : (() => {
                  const nextStack = computeCheckerStackLayout({
                    count: pt.count + 1,
                    checkerDiameter: D,
                    maxStackHeight,
                    stepPercent: resolvedTheme.checkerStepPercent,
                  });
                  return nextStack.offsets[nextStack.offsets.length - 1] ?? 0;
                })();
            const x = rect.left + rect.width / 2 - D / 2;
            const y = isTop
              ? rect.top + basePad + ghostLandingOffset
              : rect.top + rect.height - basePad - ghostLandingOffset - D;
            const ghostOuter =
              currentPlayer === 'white'
                ? resolvedTheme.whiteCheckerColor
                : resolvedTheme.blackCheckerColor;
            const ghostInner =
              currentPlayer === 'white'
                ? resolvedTheme.whiteCheckerInnerColor
                : resolvedTheme.blackCheckerInnerColor;
            const ghostImageUrl =
              currentPlayer === 'white' ? whiteCheckerImage : blackCheckerImage;
            const ghostDedicated =
              currentPlayer === 'white'
                ? hasDedicatedWhiteChecker
                : hasDedicatedBlackChecker;

            return (
              <div
                key={`hint-${pointNum}`}
                data-testid="move-hint-checker"
                data-hint-point={pointNum}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: `${D}px`,
                  height: `${D}px`,
                  transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`,
                }}
                className="flex items-center justify-center pointer-events-none"
              >
                <CheckerPiece
                  owner={currentPlayer}
                  diameterPx={D}
                  shadowDirection={isTop ? 'up' : 'down'}
                  isGhostHint
                  isHitHint={isHitTarget}
                  outerColor={ghostOuter}
                  innerColor={ghostInner}
                  reliefDepth={resolvedTheme.checkerReliefDepth}
                  checkerStyle={resolvedTheme.checkerStyle}
                  imageUrl={ghostImageUrl}
                  dedicatedImage={ghostDedicated}
                  glowEnabled={effectiveShowCheckerGlow}
                  glowColor={effectiveCheckerGlowColor}
                  glowIntensity={effectiveCheckerGlowIntensity}
                />
                {effectiveShowMoveBadges && (
                  <span
                    data-testid="move-hint-badge"
                    style={{
                      backgroundColor: isHitTarget
                        ? hexToRgba(DEFAULT_HIT_GLOW_COLOR, 0.92)
                        : '#2a2219',
                      borderColor: isHitTarget
                        ? hexToRgba('#f2c2b8', 0.72)
                        : hexToRgba(effectiveCheckerGlowColor, 0.78),
                      color: '#f8f2e6',
                    }}
                    className={`absolute ${
                      isTop ? '-bottom-1.5' : '-top-1.5'
                    } -right-1.5 min-w-[20px] h-[18px] px-1 rounded-full border flex items-center justify-center text-[9px] font-mono-tabular font-bold shadow-md`}
                  >
                    {isHitTarget
                      ? `+${targetOption.totalDieValue}!`
                      : `+${targetOption.totalDieValue}`}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Persistent 2-Dice Overlay Layer: die-0 and die-1 stay mounted across rolls & turn changes, always light/white skin */}
      {boardSlotRects?.leftHalf &&
        boardSlotRects?.rightHalf &&
        (() => {
          const isOpening = turnPhase === 'opening_roll' && Boolean(openingRoll);
          const hasTurnDice = !isOpening && Boolean(state.dice);
          const diceMode: 'hidden' | 'opening' | 'turn' = isOpening
            ? 'opening'
            : hasTurnDice
            ? 'turn'
            : 'hidden';
          const isDouble = Boolean(state.dice && state.dice[0] === state.dice[1]);
          const doubleUsedMask =
            hasTurnDice && isDouble && state.diceSlots.length === 4
              ? state.diceSlots.map((s) => (s.used ? '1' : '0')).join('')
              : '';

          let die0Value = 1;
          let die0Used = false;
          let die0Visible = false;
          let die0Rolling = false;
          let die0RollNonce = diceRollNonce;

          let die1Value = 1;
          let die1Used = false;
          let die1Visible = false;
          let die1Rolling = false;
          let die1RollNonce = diceRollNonce;

          let openingLeftLabel: string | undefined;
          let openingRightLabel: string | undefined;

          if (isOpening && openingRoll) {
            const leftVal =
              topSide === 'white' ? openingRoll.whiteDie : openingRoll.blackDie;
            const rightVal =
              bottomSide === 'white' ? openingRoll.whiteDie : openingRoll.blackDie;
            die0Value = leftVal ?? 1;
            die0Visible = leftVal !== null;
            die0Rolling = openingDiceRolling ? openingDiceRolling[topSide] : diceRolling;
            die0RollNonce = openingDiceNonce ? openingDiceNonce[topSide] : diceRollNonce;

            die1Value = rightVal ?? 1;
            die1Visible = rightVal !== null;
            die1Rolling = openingDiceRolling ? openingDiceRolling[bottomSide] : diceRolling;
            die1RollNonce = openingDiceNonce ? openingDiceNonce[bottomSide] : diceRollNonce;

            if (leftVal !== null || openingRoll.isTie) {
              openingLeftLabel = topSide === 'white' ? t('white') : t('black');
            }
            if (rightVal !== null || openingRoll.isTie) {
              openingRightLabel = bottomSide === 'white' ? t('white') : t('black');
            }
          } else if (state.dice) {
            die0Value = state.diceSlots[0]?.value ?? state.dice[0];
            die1Value = state.diceSlots[1]?.value ?? state.dice[1];
            die0Used = isDouble
              ? state.diceSlots.every((s) => s.used)
              : Boolean(state.diceSlots[0]?.used);
            die1Used = isDouble
              ? state.diceSlots.filter((s) => !s.used).length <= 1
              : Boolean(state.diceSlots[1]?.used);
            die0Visible = true;
            die1Visible = true;
            die0Rolling = diceRolling;
            die1Rolling = diceRolling;
          }

          return (
            <PersistentBoardDice
              leftRect={boardSlotRects.leftHalf}
              rightRect={boardSlotRects.rightHalf}
              mode={diceMode}
              throwFromSide={currentPlayer === viewerSide ? 'right' : 'left'}
              die0Value={die0Value}
              die0Used={die0Used}
              die0Visible={die0Visible}
              die0Rolling={die0Rolling}
              die0RollNonce={die0RollNonce}
              die1Value={die1Value}
              die1Used={die1Used}
              die1Visible={die1Visible}
              die1Rolling={die1Rolling}
              die1RollNonce={die1RollNonce}
              doubleUsedMask={doubleUsedMask}
              openingLeftLabel={openingLeftLabel}
              openingRightLabel={openingRightLabel}
              diceStyle={resolvedTheme.diceStyle}
              diceImageUrl={diceImageUrl}
              diceFaceImages={stableWhiteDiceFaces}
              diceSizePercent={resolvedTheme.diceSizePercent}
              diceSeed={state.diceSeed ?? null}
              moveSeq={state.moveSeq ?? 0}
              diceAnimationType={resolvedTheme.diceAnimationType}
              diceAnimationDurationMs={resolvedTheme.diceAnimationDurationMs}
            />
          );
        })()}
    </div>
  );
};

export const BackgammonBoard = React.memo(BackgammonBoardComponent);
BackgammonBoard.displayName = 'BackgammonBoard';
