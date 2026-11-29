import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBoardViewLayout,
  mapVisualToCanonicalPoint,
  shouldRotateBoardForViewer,
} from './boardView';

test('shouldRotateBoardForViewer rotates only for Long Narde when viewer is Black', () => {
  assert.equal(shouldRotateBoardForViewer('long', 'black'), true);
  assert.equal(shouldRotateBoardForViewer('long', 'white'), false);
  assert.equal(shouldRotateBoardForViewer('short', 'black'), false);
  assert.equal(shouldRotateBoardForViewer('short', 'white'), false);
});

test('mapVisualToCanonicalPoint performs a 180-degree involution without mirroring', () => {
  for (let slot = 1; slot <= 24; slot++) {
    assert.equal(mapVisualToCanonicalPoint(slot, false), slot);
    const mapped = mapVisualToCanonicalPoint(slot, true);
    assert.ok(mapped >= 1 && mapped <= 24);
    assert.equal(mapVisualToCanonicalPoint(mapped, true), slot);
  }

  // Visual top-right corner (slot 24) holds Black head (point 12)
  assert.equal(mapVisualToCanonicalPoint(24, true), 12);
  // Visual bottom-left corner (slot 12) holds White head (point 24)
  assert.equal(mapVisualToCanonicalPoint(12, true), 24);
  // Visual bottom-right corner (slot 1) holds point 13 (last point of Black home)
  assert.equal(mapVisualToCanonicalPoint(1, true), 13);
});

test('getBoardViewLayout for Long Narde Black puts Black head top-right and Black home bottom-right', () => {
  const layout = getBoardViewLayout('long', 'black');
  assert.equal(layout.rotated, true);
  assert.deepEqual(layout.topLeft, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(layout.topRight, [7, 8, 9, 10, 11, 12]);
  assert.deepEqual(layout.bottomLeft, [24, 23, 22, 21, 20, 19]);
  assert.deepEqual(layout.bottomRight, [18, 17, 16, 15, 14, 13]);
  assert.equal(layout.topBearOffSide, 'white');
  assert.equal(layout.bottomBearOffSide, 'black');
  assert.equal(layout.topBarSide, 'white');
  assert.equal(layout.bottomBarSide, 'black');
});

test('getBoardViewLayout for White or Short Backgammon preserves standard coordinates', () => {
  const whiteLong = getBoardViewLayout('long', 'white');
  assert.equal(whiteLong.rotated, false);
  assert.deepEqual(whiteLong.topLeft, [13, 14, 15, 16, 17, 18]);
  assert.deepEqual(whiteLong.topRight, [19, 20, 21, 22, 23, 24]);
  assert.deepEqual(whiteLong.bottomLeft, [12, 11, 10, 9, 8, 7]);
  assert.deepEqual(whiteLong.bottomRight, [6, 5, 4, 3, 2, 1]);
  assert.equal(whiteLong.topBearOffSide, 'black');
  assert.equal(whiteLong.bottomBearOffSide, 'white');

  const blackShort = getBoardViewLayout('short', 'black');
  assert.equal(blackShort.rotated, false);
  assert.deepEqual(blackShort.topRight, [19, 20, 21, 22, 23, 24]);
  assert.equal(blackShort.bottomBearOffSide, 'white');
});
