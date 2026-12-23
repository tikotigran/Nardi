import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCheckerStackLayout,
  computePointCheckerGeometry,
} from './stackLayout';

test('computePointCheckerGeometry keeps checker within column width and half-height bounds', () => {
  const desktop = computePointCheckerGeometry(57, 260);
  assert.equal(desktop.checkerDiameter, 44);
  assert.ok(desktop.checkerDiameter <= desktop.pointWidth - 2);
  assert.ok(desktop.maxStackHeight < desktop.pointHeight);

  const mobile = computePointCheckerGeometry(27, 175);
  assert.ok(mobile.checkerDiameter >= 16 && mobile.checkerDiameter <= 25);
  assert.ok(mobile.maxStackHeight <= 167);
});

test('computeCheckerStackLayout places 1-5 checkers without overlap (step = diameter)', () => {
  const diameter = 24;
  const maxStackHeight = 195;

  const one = computeCheckerStackLayout({
    count: 1,
    checkerDiameter: diameter,
    maxStackHeight,
  });
  assert.deepEqual(one.offsets, [0]);
  assert.equal(one.stepY, 0);
  assert.equal(one.totalHeight, diameter);

  for (const count of [2, 3, 4, 5]) {
    const layout = computeCheckerStackLayout({
      count,
      checkerDiameter: diameter,
      maxStackHeight,
    });
    assert.equal(layout.offsets.length, count);
    assert.equal(layout.stepY, diameter);
    assert.equal(layout.offsets[0], 0);
    assert.equal(layout.offsets[count - 1], (count - 1) * diameter);
    assert.equal(layout.totalHeight, count * diameter);
  }
});

test('computeCheckerStackLayout compresses 6-15 checkers uniformly within maxStackHeight', () => {
  const diameter = 24;
  const maxStackHeight = 195;

  for (let count = 6; count <= 15; count += 1) {
    const expectedStep = Math.min(diameter, (maxStackHeight - diameter) / (count - 1));
    const layout = computeCheckerStackLayout({
      count,
      checkerDiameter: diameter,
      maxStackHeight,
    });
    assert.equal(layout.offsets.length, count);
    assert.equal(layout.offsets[0], 0);
    assert.equal(layout.stepY, Math.round(expectedStep * 100) / 100);
    assert.ok(layout.totalHeight <= maxStackHeight + 0.05);
    for (let i = 1; i < layout.offsets.length; i += 1) {
      assert.ok(layout.offsets[i] > layout.offsets[i - 1]);
    }
  }
});

test('computeCheckerStackLayout dynamically compresses 15 checkers on tight heights without overflow', () => {
  const diameter = 42;
  const tightHeight = 182;

  const head15 = computeCheckerStackLayout({
    count: 15,
    checkerDiameter: diameter,
    maxStackHeight: tightHeight,
  });

  assert.equal(head15.offsets.length, 15);
  assert.equal(head15.offsets[0], 0);
  assert.equal(head15.stepY, 10); // (182 - 42) / 14 = 10px
  assert.ok(head15.totalHeight <= tightHeight + 0.01);

  // Strictly monotonic overlap
  for (let i = 1; i < head15.offsets.length; i += 1) {
    assert.ok(head15.offsets[i] > head15.offsets[i - 1]);
  }
});

test('computeCheckerStackLayout prevents overflow even on compact mobile height', () => {
  const mobileGeo = computePointCheckerGeometry(28, 170);
  const stack15 = computeCheckerStackLayout({
    count: 15,
    checkerDiameter: mobileGeo.checkerDiameter,
    maxStackHeight: mobileGeo.maxStackHeight,
  });

  assert.equal(stack15.offsets.length, 15);
  assert.ok(stack15.totalHeight <= mobileGeo.maxStackHeight + 0.05);
  assert.ok(stack15.stepY > 0);
});
