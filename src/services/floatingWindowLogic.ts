export interface FloatingWindowPoint {
  x: number;
  y: number;
}

export interface FloatingWindowBoundsInput {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}

export function clampWindowPosition(
  input: FloatingWindowBoundsInput
): FloatingWindowPoint {
  const margin = Math.max(0, input.margin ?? 8);
  const maxX = Math.max(margin, input.viewportWidth - input.width - margin);
  const maxY = Math.max(margin, input.viewportHeight - input.height - margin);

  const clampedX = Math.round(Math.min(maxX, Math.max(margin, input.x)));
  const clampedY = Math.round(Math.min(maxY, Math.max(margin, input.y)));

  return { x: clampedX, y: clampedY };
}

export function computeDraggedPosition(params: {
  startPos: FloatingWindowPoint;
  startPointer: FloatingWindowPoint;
  currentPointer: FloatingWindowPoint;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}): FloatingWindowPoint {
  const dx = params.currentPointer.x - params.startPointer.x;
  const dy = params.currentPointer.y - params.startPointer.y;

  return clampWindowPosition({
    x: params.startPos.x + dx,
    y: params.startPos.y + dy,
    width: params.width,
    height: params.height,
    viewportWidth: params.viewportWidth,
    viewportHeight: params.viewportHeight,
    margin: params.margin,
  });
}

export function computeDefaultFloatingPosition(params: {
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  anchorRect?: { left: number; top: number; right: number; bottom: number } | null;
  margin?: number;
}): FloatingWindowPoint {
  const margin = Math.max(0, params.margin ?? 8);
  const rawX = params.anchorRect
    ? params.anchorRect.right - params.width
    : params.viewportWidth - params.width - 20;
  const rawY = params.anchorRect
    ? params.anchorRect.top - params.height - 10
    : params.viewportHeight - params.height - 72;

  return clampWindowPosition({
    x: rawX,
    y: rawY,
    width: params.width,
    height: params.height,
    viewportWidth: params.viewportWidth,
    viewportHeight: params.viewportHeight,
    margin,
  });
}
