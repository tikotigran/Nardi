import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBoardViewLayout,
  mapVisualToCanonicalPoint,
  shouldRotateBoardForViewer,
} from './boardView';

test('shouldRotateBoardForViewer rotates for Black in both Long Narde and Short Backgammon', () => {
  assert.equal(shouldRotateBoardForViewer('long', 'black'), true);
  assert.equal(shouldRotateBoardForViewer('long', 'white'), false);
  assert.equal(shouldRotateBoardForViewer('short', 'black'), true);
  assert.equal(shouldRotateBoardForViewer('short', 'white'), false);
});

test('mapVisualToCanonicalPoint performs involutions for Long Narde (180 deg) and Short Backgammon', () => {
  for (let slot = 1; slot <= 24; slot++) {
    assert.equal(mapVisualToCanonicalPoint(slot, false, 'long'), slot);
    assert.equal(mapVisualToCanonicalPoint(slot, false, 'short'), slot);

    const mappedLong = mapVisualToCanonicalPoint(slot, true, 'long');
    assert.ok(mappedLong >= 1 && mappedLong <= 24);
    assert.equal(mapVisualToCanonicalPoint(mappedLong, true, 'long'), slot);

    const mappedShort = mapVisualToCanonicalPoint(slot, true, 'short');
    assert.ok(mappedShort >= 1 && mappedShort <= 24);
    assert.equal(mapVisualToCanonicalPoint(mappedShort, true, 'short'), slot);
  }

  // Long Narde: visual top-right corner (slot 24) holds Black head (point 12)
  assert.equal(mapVisualToCanonicalPoint(24, true, 'long'), 12);
  // Long Narde: visual bottom-left corner (slot 12) holds White head (point 24)
  assert.equal(mapVisualToCanonicalPoint(12, true, 'long'), 24);
  // Long Narde: visual bottom-right corner (slot 1) holds point 13 (last point of Black home)
  assert.equal(mapVisualToCanonicalPoint(1, true, 'long'), 13);

  // Short Backgammon: visual bottom-right corner (slot 1) holds point 24 (Black home)
  assert.equal(mapVisualToCanonicalPoint(1, true, 'short'), 24);
  // Short Backgammon: visual top-right corner (slot 24) holds point 1 (Black start / White home)
  assert.equal(mapVisualToCanonicalPoint(24, true, 'short'), 1);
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

test('getBoardViewLayout for Short Backgammon Black puts Black home (19..24) bottom-right and White home (6..1) top-right', () => {
  const layout = getBoardViewLayout('short', 'black');
  assert.equal(layout.rotated, true);
  assert.deepEqual(layout.topLeft, [12, 11, 10, 9, 8, 7]);
  assert.deepEqual(layout.topRight, [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(layout.bottomLeft, [13, 14, 15, 16, 17, 18]);
  assert.deepEqual(layout.bottomRight, [19, 20, 21, 22, 23, 24]);
  assert.equal(layout.topBearOffSide, 'white');
  assert.equal(layout.bottomBearOffSide, 'black');
  assert.equal(layout.topBarSide, 'white');
  assert.equal(layout.bottomBarSide, 'black');
});

test('getBoardViewLayout for White preserves standard coordinates in both modes', () => {
  const whiteLong = getBoardViewLayout('long', 'white');
  assert.equal(whiteLong.rotated, false);
  assert.deepEqual(whiteLong.topLeft, [13, 14, 15, 16, 17, 18]);
  assert.deepEqual(whiteLong.topRight, [19, 20, 21, 22, 23, 24]);
  assert.deepEqual(whiteLong.bottomLeft, [12, 11, 10, 9, 8, 7]);
  assert.deepEqual(whiteLong.bottomRight, [6, 5, 4, 3, 2, 1]);
  assert.equal(whiteLong.topBearOffSide, 'black');
  assert.equal(whiteLong.bottomBearOffSide, 'white');

  const whiteShort = getBoardViewLayout('short', 'white');
  assert.equal(whiteShort.rotated, false);
  assert.deepEqual(whiteShort.topRight, [19, 20, 21, 22, 23, 24]);
  assert.deepEqual(whiteShort.bottomRight, [6, 5, 4, 3, 2, 1]);
  assert.equal(whiteShort.bottomBearOffSide, 'white');
});
