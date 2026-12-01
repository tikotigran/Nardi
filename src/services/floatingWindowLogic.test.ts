import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampWindowPosition,
  computeDefaultFloatingPosition,
  computeDraggedPosition,
} from './floatingWindowLogic';

test('clampWindowPosition keeps floating window strictly within viewport margins', () => {
  assert.deepEqual(
    clampWindowPosition({
      x: -120,
      y: -50,
      width: 340,
      height: 420,
      viewportWidth: 1440,
      viewportHeight: 900,
      margin: 8,
    }),
    { x: 8, y: 8 }
  );

  assert.deepEqual(
    clampWindowPosition({
      x: 2000,
      y: 1200,
      width: 340,
      height: 420,
      viewportWidth: 1440,
      viewportHeight: 900,
      margin: 8,
    }),
    { x: 1092, y: 472 }
  );
});

test('computeDraggedPosition translates pointer delta accurately and clamps edges', () => {
  const next = computeDraggedPosition({
    startPos: { x: 800, y: 300 },
    startPointer: { x: 850, y: 315 },
    currentPointer: { x: 650, y: 195 },
    width: 340,
    height: 420,
    viewportWidth: 1440,
    viewportHeight: 900,
    margin: 8,
  });
  assert.deepEqual(next, { x: 600, y: 180 });

  const clampedNegative = computeDraggedPosition({
    startPos: { x: 40, y: 30 },
    startPointer: { x: 60, y: 45 },
    currentPointer: { x: -200, y: -150 },
    width: 340,
    height: 420,
    viewportWidth: 1440,
    viewportHeight: 900,
    margin: 8,
  });
  assert.deepEqual(clampedNegative, { x: 8, y: 8 });
});

test('computeDefaultFloatingPosition anchors above trigger and stays inside small mobile screens', () => {
  const desktop = computeDefaultFloatingPosition({
    width: 340,
    height: 420,
    viewportWidth: 1440,
    viewportHeight: 900,
    anchorRect: { left: 900, top: 820, right: 1020, bottom: 856 },
    margin: 8,
  });
  assert.deepEqual(desktop, { x: 680, y: 390 });

  const mobileLeft = computeDefaultFloatingPosition({
    width: 340,
    height: 420,
    viewportWidth: 390,
    viewportHeight: 844,
    anchorRect: { left: 120, top: 760, right: 240, bottom: 796 },
    margin: 8,
  });
  assert.deepEqual(mobileLeft, { x: 8, y: 330 });

  const mobileRight = computeDefaultFloatingPosition({
    width: 340,
    height: 420,
    viewportWidth: 390,
    viewportHeight: 844,
    anchorRect: { left: 270, top: 760, right: 386, bottom: 796 },
    margin: 8,
  });
  assert.deepEqual(mobileRight, { x: 42, y: 330 });
});
