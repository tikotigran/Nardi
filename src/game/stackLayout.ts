export interface PointCheckerGeometry {
  pointWidth: number;
  pointHeight: number;
  checkerDiameter: number;
  basePad: number;
  maxStackHeight: number;
}

export interface CheckerStackLayout {
  count: number;
  checkerDiameter: number;
  stepY: number;
  totalHeight: number;
  offsets: number[];
}

export interface PointCheckerGeometryOptions {
  checkerSizePercent?: number;
  firstCheckerOffsetPx?: number;
  maxStackHeightPercent?: number;
}

export function computePointCheckerGeometry(
  pointWidth: number,
  pointHeight: number,
  options?: PointCheckerGeometryOptions
): PointCheckerGeometry {
  const safeW = Number.isFinite(pointWidth) && pointWidth > 0 ? pointWidth : 56;
  const safeH = Number.isFinite(pointHeight) && pointHeight > 0 ? pointHeight : 250;

  const sizePct =
    typeof options?.checkerSizePercent === 'number' && Number.isFinite(options.checkerSizePercent)
      ? Math.max(70, Math.min(105, options.checkerSizePercent))
      : 82;
  const offsetPx =
    typeof options?.firstCheckerOffsetPx === 'number' && Number.isFinite(options.firstCheckerOffsetPx)
      ? Math.max(0, Math.min(15, Math.round(options.firstCheckerOffsetPx)))
      : 2;
  const maxStackPct =
    typeof options?.maxStackHeightPercent === 'number' &&
    Number.isFinite(options.maxStackHeightPercent)
      ? Math.max(60, Math.min(95, options.maxStackHeightPercent))
      : null;

  // Default 82% caps at 44px on wide boards; higher theme sizes scale smoothly up to 105% of column width.
  const maxCap = sizePct > 82 ? Math.round(44 * (sizePct / 82)) : 44;
  const widthCap = sizePct > 98 ? Math.round(safeW * (sizePct / 100)) : Math.floor(safeW - 2);
  const rawDiameter = Math.min(safeW * (sizePct / 100), safeH * 0.28, maxCap);
  const checkerDiameter = Math.max(14, Math.min(widthCap, Math.round(rawDiameter)));
  const basePad = offsetPx;
  const rawMaxStackHeight =
    maxStackPct !== null
      ? Math.floor(safeH * (maxStackPct / 100) - basePad)
      : Math.floor(safeH - basePad - 6);
  const maxStackHeight = Math.max(checkerDiameter, rawMaxStackHeight);

  return {
    pointWidth: safeW,
    pointHeight: safeH,
    checkerDiameter,
    basePad,
    maxStackHeight,
  };
}

export function computeCheckerStackLayout(params: {
  count: number;
  checkerDiameter: number;
  maxStackHeight: number;
  stepPercent?: number;
}): CheckerStackLayout {
  const count = Math.max(0, Math.floor(params.count));
  const checkerDiameter = Math.max(12, params.checkerDiameter);
  const maxStackHeight = Math.max(checkerDiameter, params.maxStackHeight);
  const stepRatio =
    typeof params.stepPercent === 'number' && Number.isFinite(params.stepPercent)
      ? Math.max(0.25, Math.min(0.95, params.stepPercent / 100))
      : 0.31;

  if (count === 0) {
    return {
      count: 0,
      checkerDiameter,
      stepY: 0,
      totalHeight: 0,
      offsets: [],
    };
  }

  if (count === 1) {
    return {
      count: 1,
      checkerDiameter,
      stepY: 0,
      totalHeight: checkerDiameter,
      offsets: [0],
    };
  }

  const fitStep = Math.max(1.5, (maxStackHeight - checkerDiameter) / (count - 1));
  const nominalMaxStep = checkerDiameter * stepRatio;
  const stepY = Math.min(nominalMaxStep, fitStep);

  const offsets = Array.from({ length: count }, (_, idx) =>
    Math.round(idx * stepY * 100) / 100
  );
  const totalHeight = Math.round((offsets[count - 1] + checkerDiameter) * 100) / 100;

  return {
    count,
    checkerDiameter,
    stepY: Math.round(stepY * 100) / 100,
    totalHeight,
    offsets,
  };
}
