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

test('computeCheckerStackLayout uses compact ~31% fish-scale diameter step for 2-6 checkers', () => {
  const diameter = 40;
  const maxStackHeight = 250;

  for (const count of [2, 3, 4, 5, 6]) {
    const layout = computeCheckerStackLayout({
      count,
      checkerDiameter: diameter,
      maxStackHeight,
    });
    assert.equal(layout.offsets.length, count);
    assert.equal(layout.stepY, 12.4); // 31% of 40px
    assert.equal(layout.offsets[0], 0);
    assert.ok(layout.totalHeight <= maxStackHeight);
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
  assert.equal(head15.stepY, 10); // compressed from 13.02px to (182 - 42) / 14 = 10px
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
