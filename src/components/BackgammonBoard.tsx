import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_BOARD_THEME,
  adjustHexColor,
  deriveBoardSurfaceCssVars,
} from '../game/boardTheme';
import {
  CheckerFlightSpec,
  CheckerLocation,
  buildHiddenCheckerSlots,
  detectCheckerFlights,
} from '../game/checkerAnimation';
import {
  buildCheckerMoveSoundKey,
  hasBoardPiecesChanged,
} from '../game/soundEventGuard';
import { ActiveSkinAssets, describeSkinImageSource } from '../game/skinShop';
import { preloadSkinAssets } from '../game/skinImagePreloader';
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
  skinAssets?: ActiveSkinAssets;
  previewMode?: boolean;
  legalSteps: MoveStep[];
  moveOptionsForSelected: MoveOption[];
  selectedSource: number | 'bar' | null;
  isHumanTurn: boolean;
  diceRolling: boolean;
  diceRollNonce?: number;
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

interface RenderedFlightItem {
  spec: CheckerFlightSpec;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  diameterPx: number;
}

interface ActiveFlightBatch {
  id: string;
  items: RenderedFlightItem[];
  hiddenSlots: Map<string, number>;
  durationMs: number;
}

interface QueuedFlightStep {
  flights: CheckerFlightSpec[];
  prevState: GameState;
  targetState: GameState;
  moveSoundKey: string;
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
  skinAssets,
  previewMode = false,
  legalSteps,
  moveOptionsForSelected,
  selectedSource,
  isHumanTurn,
  diceRolling,
  diceRollNonce = 0,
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
  const [boardImgFailed, setBoardImgFailed] = useState(false);
  const [leftImgFailed, setLeftImgFailed] = useState(false);
  const [rightImgFailed, setRightImgFailed] = useState(false);
  const [trianglesImgFailed, setTrianglesImgFailed] = useState(false);

  useEffect(() => {
    setBoardImgFailed(false);
  }, [boardImageUrl]);

  useEffect(() => {
    setLeftImgFailed(false);
  }, [boardLeftImageUrl]);

  useEffect(() => {
    setRightImgFailed(false);
  }, [boardRightImageUrl]);

  useEffect(() => {
    setTrianglesImgFailed(false);
  }, [boardTrianglesImageUrl]);

  useEffect(() => {
    preloadSkinAssets(skinAssets);
  }, [skinAssets]);

  const useCustomLeftHalf = Boolean(boardLeftImageUrl && !leftImgFailed);
  const useCustomRightHalf = Boolean(boardRightImageUrl && !rightImgFailed);
  const useCustomHalves = useCustomLeftHalf || useCustomRightHalf;
  const useCustomTrianglesImage = Boolean(boardTrianglesImageUrl && !trianglesImgFailed);
  const useBakedPointsArt = Boolean(useCustomHalves && skinAssets?.boardHideDefaultPoints);
  const shouldHideDefaultPoints = useCustomTrianglesImage || useBakedPointsArt;
  const useCustomBoardImage = Boolean(!useCustomHalves && boardImageUrl && !boardImgFailed);

  const effectiveBarWidth =
    skinAssets?.boardBarWidthPx !== undefined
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
      style.borderColor = `rgba(${Math.max(0, r - 28)}, ${Math.max(0, g - 28)}, ${Math.max(0, b - 28)}, ${Math.min(1, a + 0.15)})`;
    } else if (effectiveBarOpacity < 100) {
      style.opacity = Math.max(0, Math.min(1, effectiveBarOpacity / 100));
    }
    return Object.keys(style).length > 0 ? style : undefined;
  }, [effectiveBarColor, effectiveBarOffset, effectiveBarOpacity]);

  const resolveDiceFacesForSide = useCallback(
    (side: Player) => {
      const primary = side === 'white' ? diceWhiteFaces : diceBlackFaces;
      const fallback = side === 'white' ? diceBlackFaces : diceWhiteFaces;
      if (!primary && !fallback) return undefined;
      return { ...(fallback ?? {}), ...(primary ?? {}) };
    },
    [diceBlackFaces, diceWhiteFaces]
  );

  const boardCssVars = useMemo(
    () => deriveBoardSurfaceCssVars(resolvedTheme),
    [resolvedTheme]
  );

  const boardRootRef = useRef<HTMLDivElement | null>(null);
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

  const boardLayout = getBoardViewLayout(state.config.mode, viewerSide);
  const topSide: Player = boardLayout.topBearOffSide;
  const bottomSide: Player = boardLayout.bottomBearOffSide;
  const svgUid = useId().replace(/:/g, '');

  const topPointsSet = useMemo(
    () => new Set<number>([...boardLayout.topLeft, ...boardLayout.topRight]),
    [boardLayout.topLeft, boardLayout.topRight]
  );

  // Visual state queue for smooth sequential checker flight animations
  const [displayedPiecesState, setDisplayedPiecesState] = useState<GameState>(state);
  const [activeFlightBatch, setActiveFlightBatch] = useState<ActiveFlightBatch | null>(
    null
  );
  const [flightMoved, setFlightMoved] = useState(false);

  const prevPropStateRef = useRef<GameState>(state);
  const latestPropStateRef = useRef<GameState>(state);
  const flightQueueRef = useRef<QueuedFlightStep[]>([]);
  const isBatchRunningRef = useRef(false);
  const lastClaimedMoveSoundKeyRef = useRef<string | null>(null);
  const lastPlayedMoveSoundKeyRef = useRef<string | null>(null);
  const flightTimerRef = useRef<number | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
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

  const clearFlightTimers = useCallback(() => {
    if (flightTimerRef.current !== null) {
      window.clearTimeout(flightTimerRef.current);
      flightTimerRef.current = null;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearFlightTimers();
    };
  }, [clearFlightTimers]);

  const measureLocationCenter = useCallback(
    (
      loc: CheckerLocation,
      owner: Player,
      stackIndex: number,
      totalCountAtLoc: number
    ): { x: number; y: number; diameterPx: number } | null => {
      const root = boardRootRef.current;
      if (!root) return null;
      const rootRect = root.getBoundingClientRect();
      if (rootRect.width <= 0 || rootRect.height <= 0) return null;

      const { checkerDiameter: D, basePad, maxStackHeight } = geometry;

      if (typeof loc === 'number') {
        const ptEl = root.querySelector(
          `[data-point="${loc}"]`
        ) as HTMLElement | null;
        if (!ptEl) return null;
        const rect = ptEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const isTop = topPointsSet.has(loc);
        const stack = computeCheckerStackLayout({
          count: Math.max(1, totalCountAtLoc),
          checkerDiameter: D,
          maxStackHeight,
          stepPercent: resolvedTheme.checkerStepPercent,
        });
        const offset =
          stack.offsets[Math.min(stackIndex, stack.offsets.length - 1)] ?? 0;
        const x = rect.left - rootRect.left + rect.width / 2;
        const y = isTop
          ? rect.top - rootRect.top + basePad + offset + D / 2
          : rect.bottom - rootRect.top - basePad - offset - D / 2;
        return { x, y, diameterPx: D };
      }

      if (loc === 'bar') {
        const barEl = root.querySelector(
          `[data-bar-side="${owner}"]`
        ) as HTMLElement | null;
        if (!barEl) return null;
        const rect = barEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const barDiameter = Math.max(16, Math.min(28, Math.round(D * 0.72)));
        return {
          x: rect.left - rootRect.left + rect.width / 2,
          y: rect.top - rootRect.top + rect.height / 2,
          diameterPx: barDiameter,
        };
      }

      // Bear-off tray: pick whichever (desktop or mobile) is currently visible
      const desktopTray = root.querySelector(
        `[data-testid="bearoff-${owner}"]`
      ) as HTMLElement | null;
      const mobileTray = root.querySelector(
        `[data-testid="bearoff-mobile-${owner}"]`
      ) as HTMLElement | null;
      const candidates = [desktopTray, mobileTray];
      for (const el of candidates) {
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return {
            x: rect.left - rootRect.left + rect.width / 2,
            y: rect.top - rootRect.top + rect.height / 2,
            diameterPx: Math.max(18, Math.round(D * 0.85)),
          };
        }
      }
      return null;
    },
    [geometry, resolvedTheme.checkerStepPercent, topPointsSet]
  );

  const startNextQueuedBatch = useCallback(() => {
    clearFlightTimers();

    while (flightQueueRef.current.length > 0) {
      const nextStep = flightQueueRef.current.shift()!;
      const renderedItems: RenderedFlightItem[] = [];

      for (const spec of nextStep.flights) {
        const srcTotal =
          typeof spec.from === 'number'
            ? nextStep.prevState.points[spec.from]?.count ?? 1
            : spec.from === 'bar'
            ? nextStep.prevState.bar[spec.owner]
            : nextStep.prevState.borneOff[spec.owner];
        const dstTotal =
          typeof spec.to === 'number'
            ? nextStep.targetState.points[spec.to]?.count ?? 1
            : spec.to === 'bar'
            ? nextStep.targetState.bar[spec.owner]
            : nextStep.targetState.borneOff[spec.owner];

        const fromPos = measureLocationCenter(
          spec.from,
          spec.owner,
          spec.sourceStackIndex,
          Math.max(1, srcTotal)
        );
        const toPos = measureLocationCenter(
          spec.to,
          spec.owner,
          spec.destStackIndex,
          Math.max(1, dstTotal)
        );
        if (!fromPos || !toPos) continue;
        renderedItems.push({
          spec,
          fromX: fromPos.x,
          fromY: fromPos.y,
          toX: toPos.x,
          toY: toPos.y,
          diameterPx: Math.max(fromPos.diameterPx, toPos.diameterPx),
        });
      }

      setDisplayedPiecesState(nextStep.targetState);

      const isHit =
        nextStep.flights.some((f) => Boolean(f.isHitFlight)) ||
        Boolean(nextStep.targetState.lastMove?.isHit);
      const isBearOff =
        nextStep.flights.some((f) => f.to === 'off') ||
        nextStep.targetState.lastMove?.to === 'off';

      if (renderedItems.length === 0) {
        emitCheckerLandedOnce(nextStep.moveSoundKey, {
          flights: nextStep.flights,
          isHit,
          isBearOff,
        });
        continue;
      }

      isBatchRunningRef.current = true;
      const maxDuration = renderedItems.reduce(
        (acc, item) => Math.max(acc, item.spec.durationMs),
        100
      );
      const batchId = renderedItems.map((i) => i.spec.id).join('_');

      setFlightMoved(false);
      setActiveFlightBatch({
        id: batchId,
        items: renderedItems,
        hiddenSlots: buildHiddenCheckerSlots(nextStep.flights),
        durationMs: maxDuration,
      });

      raf1Ref.current = window.requestAnimationFrame(() => {
        raf2Ref.current = window.requestAnimationFrame(() => {
          setFlightMoved(true);
        });
      });

      flightTimerRef.current = window.setTimeout(() => {
        setActiveFlightBatch(null);
        setFlightMoved(false);
        isBatchRunningRef.current = false;
        emitCheckerLandedOnce(nextStep.moveSoundKey, {
          flights: nextStep.flights,
          isHit,
          isBearOff,
        });
        if (flightQueueRef.current.length > 0) {
          startNextQueuedBatch();
        } else {
          setDisplayedPiecesState(latestPropStateRef.current);
        }
      }, maxDuration + 24);

      return;
    }

    isBatchRunningRef.current = false;
    setActiveFlightBatch(null);
    setFlightMoved(false);
    setDisplayedPiecesState(latestPropStateRef.current);
  }, [clearFlightTimers, emitCheckerLandedOnce, measureLocationCenter]);

  useEffect(() => {
    const prev = prevPropStateRef.current;
    prevPropStateRef.current = state;

    // Reset / new round / mode change -> snap cleanly without stale flights or sound keys
    if (
      state.config.mode !== prev.config.mode ||
      state.turnNumber < prev.turnNumber ||
      state.turnNumber - prev.turnNumber > 1
    ) {
      clearFlightTimers();
      flightQueueRef.current = [];
      isBatchRunningRef.current = false;
      lastClaimedMoveSoundKeyRef.current = null;
      lastPlayedMoveSoundKeyRef.current = null;
      setActiveFlightBatch(null);
      setFlightMoved(false);
      setDisplayedPiecesState(state);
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
        setDisplayedPiecesState(state);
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
      clearFlightTimers();
      flightQueueRef.current = [];
      isBatchRunningRef.current = false;
      setActiveFlightBatch(null);
      setDisplayedPiecesState(state);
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
      // Pieces moved in a bulk jump (e.g., lagged multi-move snapshot): play at most once
      if (state.lastMove) {
        emitCheckerLandedOnce(moveSoundKey, {
          flights: [],
          isHit: Boolean(state.lastMove.isHit),
          isBearOff: state.lastMove.to === 'off',
        });
      }
      if (!isBatchRunningRef.current && flightQueueRef.current.length === 0) {
        setDisplayedPiecesState(state);
      }
      return;
    }

    flightQueueRef.current.push({
      flights,
      prevState: prev,
      targetState: state,
      moveSoundKey,
    });

    if (!isBatchRunningRef.current) {
      startNextQueuedBatch();
    }
  }, [
    clearFlightTimers,
    emitCheckerLandedOnce,
    previewMode,
    startNextQueuedBatch,
    state,
  ]);

  const isAnimating = activeFlightBatch !== null;

  useEffect(() => {
    onAnimatingChange?.(isAnimating);
  }, [isAnimating, onAnimatingChange]);

  const effectiveIsHumanTurn = isHumanTurn && !isAnimating;
  const { points, bar, borneOff, lastMove } = displayedPiecesState;
  const { currentPlayer, config, turnPhase, openingRoll } = state;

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
      className={`shrink-0 h-4 sm:h-[18px] grid grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),28px)_6fr] sm:grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),34px)_6fr] md:grid-cols-[6fr_var(--board-bar-w,40px)_6fr] items-center ${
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
    const isSourceLegal = effectiveIsHumanTurn && legalSources.has(pointNum);
    const isSelected = !isAnimating && selectedSource === pointNum;
    const targetOption = effectiveIsHumanTurn ? getOptionForTarget(pointNum) : undefined;
    const isTargetLegal = Boolean(targetOption);
    const isOdd = pointNum % 2 === 1;
    const isLastDest = !isAnimating && lastMove?.to === pointNum;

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
      if (!effectiveIsHumanTurn) return;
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

    const isHitTarget = Boolean(targetOption && targetOption.hitsCount > 0);
    const ghostLandingOffset = (() => {
      if (!isTargetLegal || !targetOption) return 0;
      if (isHitTarget) return 0;
      const nextStack = computeCheckerStackLayout({
        count: pt.count + 1,
        checkerDiameter: D,
        maxStackHeight,
        stepPercent: resolvedTheme.checkerStepPercent,
      });
      return nextStack.offsets[nextStack.offsets.length - 1] ?? 0;
    })();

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

          {/* Clean wood-inlay triangle with rounded base (hidden when custom triangles layer or baked half art is active) */}
          {!shouldHideDefaultPoints && (
            <>
              <path
                d={pointPathD}
                fill={`url(#${fillId})`}
              />

              {/* Subtle vertical woodgrain overlay */}
              <path
                d={pointPathD}
                fill={`url(#${grainId})`}
              />
            </>
          )}

          {/* Subtle wooden point border (never draws neon yellow/green triangle highlight outlines) */}
          {!shouldHideDefaultPoints && (
            <path
              d={pointPathD}
              fill="none"
              stroke={resolvedTheme.pointBorderColor}
              strokeOpacity={0.9}
              strokeWidth={1.35}
              strokeLinejoin="round"
            />
          )}
        </svg>

        {/* All Checkers Stacked with Realistic Overlap & Increasing Z-Index */}
        {pt.count > 0 &&
          pt.owner &&
          (() => {
            const hiddenAtPoint =
              activeFlightBatch?.hiddenSlots.get(`pt:${pointNum}:${pt.owner}`) ?? 0;
            return stack.offsets.map((offset, idx) => {
              if (idx >= pt.count - hiddenAtPoint) {
                return null;
              }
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
                  imageUrl={
                    pt.owner === 'white'
                      ? checkerWhiteImageUrl ?? checkerImageUrl
                      : checkerBlackImageUrl ?? checkerImageUrl
                  }
                  dedicatedImage={Boolean(
                    pt.owner === 'white' ? checkerWhiteImageUrl : checkerBlackImageUrl
                  )}
                />
              </div>
            );
          });
        })()}

        {/* Legal Destination Ghost Checker Hint (matches current player's equipped checker skin) */}
        {isTargetLegal && targetOption && (() => {
          const ghostOuter =
            currentPlayer === 'white'
              ? resolvedTheme.whiteCheckerColor
              : resolvedTheme.blackCheckerColor;
          const ghostInner =
            currentPlayer === 'white'
              ? resolvedTheme.whiteCheckerInnerColor
              : resolvedTheme.blackCheckerInnerColor;
          const ghostImageUrl =
            currentPlayer === 'white'
              ? checkerWhiteImageUrl ?? checkerImageUrl
              : checkerBlackImageUrl ?? checkerImageUrl;
          const ghostDedicated = Boolean(
            currentPlayer === 'white' ? checkerWhiteImageUrl : checkerBlackImageUrl
          );
          return (
            <div
              data-testid="move-hint-checker"
              data-hint-point={pointNum}
              style={
                isTop
                  ? { top: `${basePad + ghostLandingOffset}px`, zIndex: 35 }
                  : { bottom: `${basePad + ghostLandingOffset}px`, zIndex: 35 }
              }
              className="absolute left-1/2 -translate-x-1/2 flex items-center justify-center pointer-events-none transition-transform duration-150 group-hover:scale-105"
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
              />
              <span
                data-testid="move-hint-badge"
                className={`absolute ${
                  isTop ? '-bottom-1.5' : '-top-1.5'
                } -right-1.5 min-w-[20px] h-[18px] px-1 rounded-full border flex items-center justify-center text-[9px] font-mono-tabular font-bold shadow-md ${
                  isHitTarget
                    ? 'bg-[#b91c1c] border-[#fca5a5] text-white'
                    : 'bg-[#15803d] border-[#86efac] text-white'
                }`}
              >
                {isHitTarget
                  ? `+${targetOption.totalDieValue}!`
                  : `+${targetOption.totalDieValue}`}
              </span>
            </div>
          );
        })()}
      </button>
    );
  };

  const renderBarSlot = (side: Player) => {
    const canSelectSideBar =
      effectiveIsHumanTurn && currentPlayer === side && legalSources.has('bar');
    const count = bar[side];
    const hiddenAtBar = activeFlightBatch?.hiddenSlots.get(`bar:${side}`) ?? 0;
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
            ? 'cursor-pointer ring-2 ring-[#22c55e]/85 bg-[#22c55e]/10'
            : 'cursor-default'
        }`}
      >
        {count > 0 && (
          <div
            className="relative w-full"
            style={{ height: `${barStack.totalHeight}px` }}
          >
            {barStack.offsets.map((offset, idx) => {
              if (idx >= count - hiddenAtBar) {
                return null;
              }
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
                    imageUrl={
                      side === 'white'
                        ? checkerWhiteImageUrl ?? checkerImageUrl
                        : checkerBlackImageUrl ?? checkerImageUrl
                    }
                    dedicatedImage={Boolean(
                      side === 'white' ? checkerWhiteImageUrl : checkerBlackImageUrl
                    )}
                  />
                </div>
              );
            })}
          </div>
        )}
      </button>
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
      {/* Brass Hinge Top */}
      {!isUltraNarrowBar && (
        <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />
      )}

      {!isZeroBar && renderBarSlot(boardLayout.topBarSide)}

      {/* Center Label */}
      {!isUltraNarrowBar && (
        <span className="text-[9px] font-semibold tracking-widest uppercase text-[#9b7a52] select-none [writing-mode:vertical-rl] rotate-180">
          {t('boardBarLabel')}
        </span>
      )}

      {!isZeroBar && renderBarSlot(boardLayout.bottomBarSide)}

      {/* Brass Hinge Bottom */}
      {!isUltraNarrowBar && (
        <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />
      )}
    </div>
  );

  const bearOffOption = effectiveIsHumanTurn ? getOptionForTarget('off') : undefined;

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
      background: `linear-gradient(90deg, ${adjustHexColor(sideOuter, side === 'white' ? 12 : 16)} 0%, ${sideInner} 52%, ${adjustHexColor(sideOuter, -28)} 100%)`,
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

  const renderHorizontalBearOffTray = (
    side: Player,
    position: 'top' | 'bottom'
  ) => {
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
    const checkerEdgeStyle: React.CSSProperties = {
      background: `linear-gradient(180deg, ${adjustHexColor(sideOuter, side === 'white' ? 12 : 16)} 0%, ${sideInner} 52%, ${adjustHexColor(sideOuter, -28)} 100%)`,
      border: `1px solid ${adjustHexColor(sideOuter, side === 'white' ? -42 : 32)}`,
    };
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
            : 'bg-[var(--board-tray-bg,#1b1009)]/95 border-[color:var(--board-tray-border,#4b311d)] cursor-default'
        }`}
      >
        <span className="inline-flex items-center gap-1 shrink-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor: sideOuter,
              border: `1px solid ${adjustHexColor(sideOuter, side === 'white' ? -42 : 32)}`,
            }}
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
              style={i < count ? checkerEdgeStyle : undefined}
              className={`flex-1 max-w-[10px] h-2.5 rounded-[2px] transition-colors ${
                i < count
                  ? ''
                  : 'bg-[var(--board-tray-bg,#120a05)] border border-[color:var(--board-tray-border,#322013)]/70'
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
    '--board-bar-w': `${effectiveBarWidth}px`,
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
      ref={boardRootRef}
      style={boardContainerStyle}
      className={`relative w-full max-w-[820px] flex-1 min-h-0 mx-auto flex flex-col ${
        previewMode ? 'gap-1 md:gap-0' : 'justify-center gap-1 md:gap-0'
      }`}
      data-testid="backgammon-board"
      data-rotated={boardLayout.rotated ? 'true' : 'false'}
      data-animating={isAnimating ? 'true' : 'false'}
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
              className={`relative flex-1 ${
                previewMode ? '' : 'min-h-[200px] md:min-h-[340px] lg:min-h-0'
              } rounded-lg wood-field border-2 border-[color:var(--board-groove-border,#27160b)] shadow-inner overflow-hidden grid grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),28px)_6fr] sm:grid-cols-[6fr_clamp(0px,var(--board-bar-w,40px),34px)_6fr] md:grid-cols-[6fr_var(--board-bar-w,40px)_6fr]`}
            >
              {useCustomBoardImage && boardImageUrl && (
                <>
                  <img
                    src={boardImageUrl}
                    alt=""
                    draggable={false}
                    data-testid="board-custom-skin-image"
                    onError={() => {
                      setBoardImgFailed(true);
                      if (typeof console !== 'undefined') {
                        console.warn('[skin:board] Failed to load custom image, falling back to preset:', {
                          boardId: skinAssets?.boardId,
                          source: describeSkinImageSource(boardImageUrl),
                        });
                      }
                    }}
                    className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.08)_0%,rgba(0,0,0,0.34)_100%)]"
                  />
                </>
              )}
              {useCustomTrianglesImage && boardTrianglesImageUrl && (
                <img
                  src={boardTrianglesImageUrl}
                  alt=""
                  draggable={false}
                  data-testid="board-triangles-layer-image"
                  onError={() => {
                    setTrianglesImgFailed(true);
                    if (typeof console !== 'undefined') {
                      console.warn('[skin:board] Failed to load triangles layer:', {
                        boardId: skinAssets?.boardId,
                        source: describeSkinImageSource(boardTrianglesImageUrl),
                      });
                    }
                  }}
                  className="pointer-events-none absolute inset-0 z-[1] h-full w-full object-fill"
                />
              )}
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
              <div className="relative z-[2] grid grid-rows-2 h-full min-h-0" data-testid="quadrant-left">
                {useCustomLeftHalf && boardLeftImageUrl && (
                  <img
                    src={boardLeftImageUrl}
                    alt=""
                    draggable={false}
                    data-testid="board-left-half-image"
                    onError={() => {
                      setLeftImgFailed(true);
                      if (typeof console !== 'undefined') {
                        console.warn('[skin:board] Failed to load left half image:', {
                          boardId: skinAssets?.boardId,
                          source: describeSkinImageSource(boardLeftImageUrl),
                        });
                      }
                    }}
                    className={`pointer-events-none absolute inset-0 z-0 h-full w-full ${
                      useBakedPointsArt ? 'object-fill' : 'object-cover'
                    }`}
                  />
                )}
                {grooveHeight > 0 && !useCustomLeftHalf && (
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
                  className={`relative z-[1] grid grid-cols-6 h-full min-h-0 ${
                    useBakedPointsArt ? '' : 'border-b border-[#b99c70]/45'
                  }`}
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
                      className="pointer-events-none absolute inset-0 z-20"
                      data-testid="board-opening-die-left"
                    >
                      {leftDie !== null && (
                        <DieFace
                          value={leftDie}
                          rolling={
                            openingDiceRolling
                              ? openingDiceRolling[topSide]
                              : diceRolling
                          }
                          onBoard
                          throwFromSide="left"
                          diceStyle={resolvedTheme.diceStyle}
                          diceImageUrl={diceImageUrl}
                          diceFaceImages={resolveDiceFacesForSide(topSide)}
                          diceSizePercent={resolvedTheme.diceSizePercent}
                          diceAnimationType={resolvedTheme.diceAnimationType}
                          diceAnimationDurationMs={resolvedTheme.diceAnimationDurationMs}
                          rollNonce={
                            openingDiceNonce
                              ? openingDiceNonce[topSide]
                              : diceRollNonce
                          }
                          dieIndex={0}
                        />
                      )}
                      <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[23%] px-2 py-0.5 rounded bg-[#1b1008]/82 text-[10px] font-semibold text-[#ecdcc4] shadow">
                        {topSide === 'white' ? t('white') : t('black')}
                      </span>
                    </div>
                  );
                })()
              ) : (
                state.dice &&
                currentPlayer !== viewerSide && (
                  <div
                    className="pointer-events-none absolute inset-0 z-20"
                    data-testid="board-dice-left"
                  >
                    <DiceTray
                      dice={state.dice}
                      diceSlots={state.diceSlots}
                      rolling={diceRolling}
                      onBoard
                      throwFromSide="left"
                      diceStyle={resolvedTheme.diceStyle}
                      diceImageUrl={diceImageUrl}
                      diceFaceImages={resolveDiceFacesForSide(currentPlayer)}
                      diceSizePercent={resolvedTheme.diceSizePercent}
                      diceAnimationType={resolvedTheme.diceAnimationType}
                      diceAnimationDurationMs={resolvedTheme.diceAnimationDurationMs}
                      rollNonce={diceRollNonce}
                    />
                  </div>
                )
              )}
            </div>

            {/* Center Bar */}
            {renderBarSection()}

            {/* Right Quadrant (Viewer's Half for dice placement) */}
            <div className="relative z-[2] grid grid-rows-2 h-full min-h-0" data-testid="quadrant-right">
              {useCustomRightHalf && boardRightImageUrl && (
                <img
                  src={boardRightImageUrl}
                  alt=""
                  draggable={false}
                  data-testid="board-right-half-image"
                  onError={() => {
                    setRightImgFailed(true);
                    if (typeof console !== 'undefined') {
                      console.warn('[skin:board] Failed to load right half image:', {
                        boardId: skinAssets?.boardId,
                        source: describeSkinImageSource(boardRightImageUrl),
                      });
                    }
                  }}
                  className={`pointer-events-none absolute inset-0 z-0 h-full w-full ${
                    useBakedPointsArt ? 'object-fill' : 'object-cover'
                  }`}
                />
              )}
              {grooveHeight > 0 && !useCustomRightHalf && (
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
                className={`relative z-[1] grid grid-cols-6 h-full min-h-0 ${
                  useBakedPointsArt ? '' : 'border-b border-[#b99c70]/45'
                }`}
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
                      className="pointer-events-none absolute inset-0 z-20"
                      data-testid="board-opening-die-right"
                    >
                      {rightDie !== null && (
                        <DieFace
                          value={rightDie}
                          rolling={
                            openingDiceRolling
                              ? openingDiceRolling[bottomSide]
                              : diceRolling
                          }
                          onBoard
                          throwFromSide="right"
                          diceStyle={resolvedTheme.diceStyle}
                          diceImageUrl={diceImageUrl}
                          diceFaceImages={resolveDiceFacesForSide(bottomSide)}
                          diceSizePercent={resolvedTheme.diceSizePercent}
                          diceAnimationType={resolvedTheme.diceAnimationType}
                          diceAnimationDurationMs={resolvedTheme.diceAnimationDurationMs}
                          rollNonce={
                            openingDiceNonce
                              ? openingDiceNonce[bottomSide]
                              : diceRollNonce
                          }
                          dieIndex={1}
                        />
                      )}
                      <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[23%] px-2 py-0.5 rounded bg-[#1b1008]/82 text-[10px] font-semibold text-[#ecdcc4] shadow">
                        {bottomSide === 'white' ? t('white') : t('black')}
                      </span>
                    </div>
                  );
                })()
              ) : (
                state.dice &&
                currentPlayer === viewerSide && (
                  <div
                    className="pointer-events-none absolute inset-0 z-20"
                    data-testid="board-dice-right"
                  >
                    <DiceTray
                      dice={state.dice}
                      diceSlots={state.diceSlots}
                      rolling={diceRolling}
                      onBoard
                      throwFromSide="right"
                      diceStyle={resolvedTheme.diceStyle}
                      diceImageUrl={diceImageUrl}
                      diceFaceImages={resolveDiceFacesForSide(currentPlayer)}
                      diceSizePercent={resolvedTheme.diceSizePercent}
                      diceAnimationType={resolvedTheme.diceAnimationType}
                      diceAnimationDurationMs={resolvedTheme.diceAnimationDurationMs}
                      rollNonce={diceRollNonce}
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

      {/* Smooth Flying Checker Overlay Layer */}
      {activeFlightBatch && activeFlightBatch.items.length > 0 && (
        <div
          key={activeFlightBatch.id}
          className="pointer-events-none absolute inset-0 z-40 overflow-visible"
          data-testid="checker-flight-layer"
          aria-hidden="true"
        >
          {activeFlightBatch.items.map((item) => {
            const half = item.diameterPx / 2;
            const targetX = flightMoved ? item.toX - half : item.fromX - half;
            const targetY = flightMoved ? item.toY - half : item.fromY - half;
            const outerColor =
              item.spec.owner === 'white'
                ? resolvedTheme.whiteCheckerColor
                : resolvedTheme.blackCheckerColor;
            const innerColor =
              item.spec.owner === 'white'
                ? resolvedTheme.whiteCheckerInnerColor
                : resolvedTheme.blackCheckerInnerColor;

            return (
              <div
                key={item.spec.id}
                data-testid="flying-checker"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: `${item.diameterPx}px`,
                  height: `${item.diameterPx}px`,
                  transform: `translate3d(${targetX}px, ${targetY}px, 0)`,
                  transition: flightMoved
                    ? `transform ${item.spec.durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
                    : 'none',
                  willChange: 'transform',
                }}
              >
                <div
                  className={flightMoved ? 'animate-checker-flight-lift' : ''}
                  style={
                    {
                      '--checker-flight-ms': `${item.spec.durationMs}ms`,
                    } as React.CSSProperties
                  }
                >
                  <CheckerPiece
                    owner={item.spec.owner}
                    diameterPx={item.diameterPx}
                    outerColor={outerColor}
                    innerColor={innerColor}
                    reliefDepth={resolvedTheme.checkerReliefDepth}
                    checkerStyle={resolvedTheme.checkerStyle}
                    imageUrl={
                      item.spec.owner === 'white'
                        ? checkerWhiteImageUrl ?? checkerImageUrl
                        : checkerBlackImageUrl ?? checkerImageUrl
                    }
                    dedicatedImage={Boolean(
                      item.spec.owner === 'white'
                        ? checkerWhiteImageUrl
                        : checkerBlackImageUrl
                    )}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
