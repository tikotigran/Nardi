import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIE_FACE_ORIENTATIONS,
  buildDiceThrowTrajectories,
  computeScaledDieSizePx,
  createSeededRng,
  deriveDiceSeed,
  generateNonOverlappingLandingSpots,
  getOrientationForDieValue,
  sampleDiceTrajectory,
} from './dicePhysics';

type Vec3 = [number, number, number];

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function rotateX(v: Vec3, deg: number): Vec3 {
  const r = degToRad(deg);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}

function rotateY(v: Vec3, deg: number): Vec3 {
  const r = degToRad(deg);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function rotateZ(v: Vec3, deg: number): Vec3 {
  const r = degToRad(deg);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}

// Local face normals matching the CSS 3D cube faces in DiceTray.tsx
const FACE_LOCAL_NORMALS: Record<number, Vec3> = {
  1: [0, 0, 1], // front
  6: [0, 0, -1], // back: rotateY(180)
  2: [1, 0, 0], // right: rotateY(90)
  5: [-1, 0, 0], // left: rotateY(-90)
  3: [0, -1, 0], // top: rotateX(90)
  4: [0, 1, 0], // bottom: rotateX(-90)
};

test('every die face 1..6 settles squarely facing +Z viewer at t=1 for all 3 animation types', () => {
  const types = ['bounce', 'spin', 'shake'] as const;
  for (const animationType of types) {
    for (let face = 1; face <= 6; face++) {
      const [traj] = buildDiceThrowTrajectories({
        values: [face],
        containerWidthPx: 260,
        containerHeightPx: 300,
        dieSizePx: 36,
        animationType,
      });

      const pose = sampleDiceTrajectory(traj, 1);
      assert.equal(pose.heightPx, 0);

      // CSS transform order: rotateZ(rz) rotateX(rx) rotateY(ry) applied to local face normal
      const localNormal = FACE_LOCAL_NORMALS[face];
      const afterY = rotateY(localNormal, pose.ry);
      const afterX = rotateX(afterY, pose.rx);
      const worldNormal = rotateZ(afterX, pose.rz);

      assert.ok(
        Math.abs(worldNormal[0]) < 1e-6 &&
          Math.abs(worldNormal[1]) < 1e-6 &&
          worldNormal[2] > 0.9999,
        `Face ${face} (${animationType}) must point straight +Z, got ${JSON.stringify(worldNormal)}`
      );
    }
  }
});

test('generateNonOverlappingLandingSpots enforces minimum separation and stays inside safe bounds across 200 throws', () => {
  const sizes = [
    { w: 165, h: 220, die: 32 }, // compact mobile / Telegram Mini App
    { w: 320, h: 360, die: 40 }, // desktop board half
  ];

  for (const { w, h, die } of sizes) {
    const minDist = die * 1.48;
    const seenPositions = new Set<string>();

    for (let i = 0; i < 100; i++) {
      const spots = generateNonOverlappingLandingSpots({
        count: 2,
        containerWidthPx: w,
        containerHeightPx: h,
        dieSizePx: die,
      });

      assert.equal(spots.length, 2);

      for (const s of spots) {
        assert.ok(s.xPct >= 15 && s.xPct <= 85, `xPct out of safe bounds: ${s.xPct}`);
        assert.ok(s.yPct >= 30 && s.yPct <= 70, `yPct out of safe bounds: ${s.yPct}`);
        assert.ok(s.angleZ >= -35 && s.angleZ <= 35, `angleZ out of range: ${s.angleZ}`);
      }

      const d = Math.hypot(
        ((spots[1].xPct - spots[0].xPct) / 100) * w,
        ((spots[1].yPct - spots[0].yPct) / 100) * h
      );
      assert.ok(
        d >= minDist - 0.5,
        `Dice overlapped on ${w}x${h}: dist=${d.toFixed(1)} < minDist=${minDist.toFixed(1)}`
      );

      seenPositions.add(`${Math.round(spots[0].xPct)},${Math.round(spots[0].yPct)}`);
    }

    // Must vary across throws rather than landing in a fixed spot
    assert.ok(seenPositions.size > 25, `Expected varied landing positions, got ${seenPositions.size}`);
  }
});

test('sampleDiceTrajectory exhibits flight lift, bounce decay, and dynamic shadow coupling', () => {
  const [traj] = buildDiceThrowTrajectories({
    values: [5],
    containerWidthPx: 260,
    containerHeightPx: 300,
    dieSizePx: 36,
    animationType: 'bounce',
    rng: () => 0.42,
  });

  const airPose = sampleDiceTrajectory(traj, 0.22);
  const bounce1Pose = sampleDiceTrajectory(traj, 0.58);
  const bounce2Pose = sampleDiceTrajectory(traj, 0.8);
  const restPose = sampleDiceTrajectory(traj, 1.0);

  // Airborne peak > bounce 1 > bounce 2 > 0 at rest
  assert.ok(airPose.heightPx > 25, `Expected clear air height, got ${airPose.heightPx}`);
  assert.ok(bounce1Pose.heightPx > 8, `Expected bounce 1 height, got ${bounce1Pose.heightPx}`);
  assert.ok(bounce1Pose.heightPx < airPose.heightPx);
  assert.ok(bounce2Pose.heightPx > 1 && bounce2Pose.heightPx < bounce1Pose.heightPx);
  assert.equal(restPose.heightPx, 0);

  // Dynamic shadow expands & softens when high in air, tightens on landing
  assert.ok(airPose.shadowBlurPx > restPose.shadowBlurPx);
  assert.ok(airPose.shadowOpacity < restPose.shadowOpacity);
  assert.ok(airPose.shadowOffsetY > restPose.shadowOffsetY);

  // Multiple full revolutions during throw
  assert.ok(Math.abs(traj.endRx - traj.startRx) >= 540);
  assert.ok(Math.abs(traj.endRy - traj.startRy) >= 540);
});

test('getOrientationForDieValue clamps out-of-range values safely', () => {
  assert.deepEqual(getOrientationForDieValue(0), DIE_FACE_ORIENTATIONS[1]);
  assert.deepEqual(getOrientationForDieValue(9), DIE_FACE_ORIENTATIONS[6]);
});

test('computeScaledDieSizePx scales monotonically across 60%-160% and respects container caps', () => {
  const smallDesktop = computeScaledDieSizePx({
    containerWidthPx: 340,
    containerHeightPx: 360,
    diceSizePercent: 60,
  });
  const stdDesktop = computeScaledDieSizePx({
    containerWidthPx: 340,
    containerHeightPx: 360,
    diceSizePercent: 100,
  });
  const largeDesktop = computeScaledDieSizePx({
    containerWidthPx: 340,
    containerHeightPx: 360,
    diceSizePercent: 160,
  });

  assert.equal(stdDesktop, 42);
  assert.ok(smallDesktop >= 18 && smallDesktop < stdDesktop);
  assert.ok(largeDesktop > stdDesktop && largeDesktop <= 72);

  const smallMobile = computeScaledDieSizePx({
    containerWidthPx: 170,
    containerHeightPx: 215,
    diceSizePercent: 60,
  });
  const stdMobile = computeScaledDieSizePx({
    containerWidthPx: 170,
    containerHeightPx: 215,
    diceSizePercent: 100,
  });
  const largeMobile = computeScaledDieSizePx({
    containerWidthPx: 170,
    containerHeightPx: 215,
    diceSizePercent: 160,
  });

  assert.ok(smallMobile >= 18 && smallMobile < stdMobile);
  assert.ok(largeMobile > stdMobile && largeMobile <= 68);
});

test('large dice (160%) never overlap and never clip board bounds across 200 mobile & desktop throws', () => {
  const cases = [
    { w: 170, h: 215, pct: 60 },
    { w: 170, h: 215, pct: 160 },
    { w: 240, h: 290, pct: 160 },
    { w: 340, h: 360, pct: 160 },
  ];

  for (const { w, h, pct } of cases) {
    const die = computeScaledDieSizePx({
      containerWidthPx: w,
      containerHeightPx: h,
      diceSizePercent: pct,
    });
    const halfRotated = die * 0.7;
    const minDist = die * 1.48;

    for (let i = 0; i < 60; i++) {
      const spots = generateNonOverlappingLandingSpots({
        count: 2,
        containerWidthPx: w,
        containerHeightPx: h,
        dieSizePx: die,
        rng: createSeededRng(i + pct * 100 + w),
      });

      assert.equal(spots.length, 2);
      for (const s of spots) {
        const cx = (s.xPct / 100) * w;
        const cy = (s.yPct / 100) * h;
        assert.ok(
          cx - halfRotated >= 0 && cx + halfRotated <= w,
          `Die (${die}px at ${pct}%) clipped X on ${w}x${h}: cx=${cx.toFixed(1)}`
        );
        assert.ok(
          cy - halfRotated >= 0 && cy + halfRotated <= h,
          `Die (${die}px at ${pct}%) clipped Y on ${w}x${h}: cy=${cy.toFixed(1)}`
        );
      }

      const d = Math.hypot(
        ((spots[1].xPct - spots[0].xPct) / 100) * w,
        ((spots[1].yPct - spots[0].yPct) / 100) * h
      );
      assert.ok(
        d >= minDist - 0.5,
        `Large dice (${die}px at ${pct}%) overlapped on ${w}x${h}: dist=${d.toFixed(1)} < ${minDist.toFixed(1)}`
      );
    }
  }
});

test('dynamic shadow offset and blur scale proportionally with die size', () => {
  const makeRestPose = (dieSizePx: number) => {
    const [traj] = buildDiceThrowTrajectories({
      values: [4],
      containerWidthPx: 300,
      containerHeightPx: 320,
      dieSizePx,
      animationType: 'bounce',
      rng: createSeededRng(77),
    });
    return {
      air: sampleDiceTrajectory(traj, 0.22),
      rest: sampleDiceTrajectory(traj, 1),
    };
  };

  const small = makeRestPose(22);
  const std = makeRestPose(36);
  const large = makeRestPose(64);

  assert.ok(small.rest.shadowBlurPx < std.rest.shadowBlurPx);
  assert.ok(std.rest.shadowBlurPx < large.rest.shadowBlurPx);
  assert.ok(small.rest.shadowOffsetY < std.rest.shadowOffsetY);
  assert.ok(std.rest.shadowOffsetY < large.rest.shadowOffsetY);
  assert.ok(small.air.shadowBlurPx < large.air.shadowBlurPx);
});

test('deriveDiceSeed produces deterministic distinct uint32 seeds for roll tuples', () => {
  const sA1 = deriveDiceSeed(10, 424242, 0);
  const sA2 = deriveDiceSeed(10, 424242, 0);
  const sB = deriveDiceSeed(10, 424243, 0);
  const sC = deriveDiceSeed(11, 424242, 0);
  const sD = deriveDiceSeed(10, 424242, 1);

  assert.equal(sA1, sA2);
  assert.ok(sA1 > 0 && Number.isInteger(sA1));
  assert.notEqual(sA1, sB);
  assert.notEqual(sA1, sC);
  assert.notEqual(sA1, sD);

  // Two clients using the same (moveSeq, diceSeed) get identical non-overlapping landing spots
  const spots1 = generateNonOverlappingLandingSpots({
    count: 2,
    containerWidthPx: 220,
    containerHeightPx: 260,
    dieSizePx: 36,
    rng: createSeededRng(deriveDiceSeed(0, 99999, 17)),
  });
  const spots2 = generateNonOverlappingLandingSpots({
    count: 2,
    containerWidthPx: 220,
    containerHeightPx: 260,
    dieSizePx: 36,
    rng: createSeededRng(deriveDiceSeed(0, 99999, 17)),
  });
  assert.deepEqual(spots1, spots2);
  const dist = Math.hypot(
    ((spots1[1].xPct - spots1[0].xPct) / 100) * 220,
    ((spots1[1].yPct - spots1[0].yPct) / 100) * 260
  );
  assert.ok(dist >= 36 * 1.55 - 0.5, `Expected guaranteed separation, got ${dist}`);
});
