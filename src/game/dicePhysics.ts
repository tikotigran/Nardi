import { DiceAnimationType } from './types';

export interface CubeFaceOrientation {
  rx: number;
  ry: number;
}

export interface DiceLandingSpot {
  /** Horizontal center position as percentage (0..100) of the half-board container */
  xPct: number;
  /** Vertical center position as percentage (0..100) of the half-board container */
  yPct: number;
  /** Resting rotation around Z axis in degrees (-35..+35) */
  angleZ: number;
}

export interface DiceThrowTrajectory {
  dieIndex: number;
  value: number;
  dieSizePx: number;
  startXPct: number;
  startYPct: number;
  endXPct: number;
  endYPct: number;
  startRx: number;
  startRy: number;
  startRz: number;
  endRx: number;
  endRy: number;
  endRz: number;
  peakHeightPx: number;
  bounce1Ratio: number;
  bounce2Ratio: number;
  staggerRatio: number;
  animationType: DiceAnimationType;
}

export interface DiceFramePose {
  xPct: number;
  yPct: number;
  heightPx: number;
  rx: number;
  ry: number;
  rz: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowScale: number;
  shadowBlurPx: number;
  shadowOpacity: number;
  opacity: number;
}

/**
 * Exact CSS Euler angles (rotateX then rotateY) that bring each face (1..6)
 * of our standard opposite-sum-7 cube squarely to the +Z top/front plane.
 *
 * Cube face placement (half-size H):
 *   1 (front):  rotateY(0deg)   translateZ(H) -> rx=0,   ry=0
 *   6 (back):   rotateY(180deg) translateZ(H) -> rx=0,   ry=180
 *   2 (right):  rotateY(90deg)  translateZ(H) -> rx=0,   ry=-90
 *   5 (left):   rotateY(-90deg) translateZ(H) -> rx=0,   ry=90
 *   3 (top):    rotateX(90deg)  translateZ(H) -> rx=-90, ry=0
 *   4 (bottom): rotateX(-90deg) translateZ(H) -> rx=90,  ry=0
 */
export const DIE_FACE_ORIENTATIONS: Record<number, CubeFaceOrientation> = {
  1: { rx: 0, ry: 0 },
  2: { rx: 0, ry: -90 },
  3: { rx: -90, ry: 0 },
  4: { rx: 90, ry: 0 },
  5: { rx: 0, ry: 90 },
  6: { rx: 0, ry: 180 },
};

export function getOrientationForDieValue(value: number): CubeFaceOrientation {
  const clamped = Math.max(1, Math.min(6, Math.round(value)));
  return DIE_FACE_ORIENTATIONS[clamped] ?? DIE_FACE_ORIENTATIONS[1];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(min + rng() * (max - min + 1));
}

/**
 * Deterministic mulberry32 PRNG for keeping live-preview dice positions stable
 * while smoothly dragging the size slider, while every new roll uses a fresh random seed.
 */
export function createSeededRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure deterministic uint32 seed derived from (moveSeq, diceSeed, salt).
 * Guarantees identical roll trajectories and landing spots across re-renders
 * and between both clients in an online match.
 */
export function deriveDiceSeed(
  moveSeq: number | null | undefined,
  diceSeed: number | null | undefined,
  salt = 0
): number {
  let h = 0x811c9dc5;
  const inputs = [
    (Number.isFinite(moveSeq) ? Math.floor(moveSeq as number) : 0) >>> 0,
    (Number.isFinite(diceSeed) ? Math.floor(diceSeed as number) : 0) >>> 0,
    (Number.isFinite(salt) ? Math.floor(salt) : 0) >>> 0,
  ];
  for (const val of inputs) {
    h ^= val;
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) || 1;
}

/**
 * Computes responsive 3D die pixel size scaled by admin `diceSizePercent` (60..160, default 100),
 * bounded safely to the half-board dimensions so two rotated cubes always fit without overlap.
 */
export function computeScaledDieSizePx(params: {
  containerWidthPx: number;
  containerHeightPx: number;
  diceSizePercent?: number;
}): number {
  const safeW = Math.max(110, params.containerWidthPx);
  const safeH = Math.max(140, params.containerHeightPx);
  const pct = clamp(params.diceSizePercent ?? 100, 60, 160);
  const minDim = Math.min(safeW, safeH);
  const baseDiePx = clamp(Math.round(minDim * 0.165), 30, 42);
  const scaledDiePx = Math.round(baseDiePx * (pct / 100));
  const maxSafeForContainer = Math.max(
    24,
    Math.floor(Math.min(safeW * 0.4, safeH * 0.34, 72))
  );
  return clamp(scaledDiePx, 18, maxSafeForContainer);
}

/**
 * Generates randomized non-overlapping landing positions (xPct, yPct) and Z angles
 * inside the safe open wooden corridor of a half-board container.
 * Dynamically adapts safe margins and separation to `dieSizePx` so small and large
 * dice never overlap and never leave the board bounds.
 */
export function generateNonOverlappingLandingSpots(params: {
  count: number;
  containerWidthPx: number;
  containerHeightPx: number;
  dieSizePx: number;
  rng?: () => number;
}): DiceLandingSpot[] {
  const {
    count,
    containerWidthPx,
    containerHeightPx,
    dieSizePx,
    rng = Math.random,
  } = params;

  const safeW = Math.max(110, containerWidthPx);
  const safeH = Math.max(140, containerHeightPx);
  const safeDie = Math.max(16, Math.min(80, dieSizePx));

  // Rotated cube (+35deg) half-extent from center to corner is ~0.70 * size; add 3D bevel margin
  const halfExtentPx = safeDie * 0.72;
  const marginXPx = halfExtentPx + 4;
  const minXPct = clamp((marginXPx / safeW) * 100 + 2, 16, 44);
  const maxXPct = 100 - minXPct;

  // Minimum center-to-center distance so rotated 3D cubes never touch or overlap
  const minDistPx = safeDie * 1.55;

  // Hard vertical bounds keep the rotated cube strictly inside the half-board frame
  const hardMinYPct = clamp(((halfExtentPx + 6) / safeH) * 100, 14, 44);
  // Preferred open middle wood corridor between top and bottom triangles
  const preferredMinYPct = clamp(Math.max(32, hardMinYPct + 10), hardMinYPct, 44);

  let minYPct = preferredMinYPct;
  if (count > 1) {
    const spanX = Math.max(0, ((maxXPct - minXPct) / 100) * safeW);
    const prefSpanY = Math.max(0, ((100 - 2 * preferredMinYPct) / 100) * safeH);
    const targetDiag = minDistPx * 1.22;
    if (Math.hypot(spanX, prefSpanY) < targetDiag) {
      const neededSpanY = Math.sqrt(Math.max(0, targetDiag * targetDiag - spanX * spanX));
      const neededMinYPct = ((safeH - neededSpanY) / 2 / safeH) * 100;
      minYPct = clamp(neededMinYPct, hardMinYPct, preferredMinYPct);
    }
  }
  const maxYPct = 100 - minYPct;

  // For the standard pair of dice, use two guaranteed separated horizontal slot zones
  // (flipped & jittered by RNG) so dice never overlap even on tight viewports or doubles.
  if (count === 2) {
    const swapSides = rng() > 0.5;
    const minDistPctX = (minDistPx / safeW) * 100;
    const spanXPct = maxXPct - minXPct;
    const maxSlotMargin = Math.max(0, (spanXPct - minDistPctX) / 2);

    let slot0X: number;
    let slot1X: number;
    let slot0Y: number;
    let slot1Y: number;

    if (spanXPct >= minDistPctX) {
      // Wide enough horizontally: place die 0 in left slot, die 1 in right slot (with guaranteed center gap)
      const leftMin = minXPct;
      const leftMax = Math.min(50 - minDistPctX * 0.42, minXPct + maxSlotMargin);
      const rightMax = maxXPct;
      const rightMin = Math.max(50 + minDistPctX * 0.42, maxXPct - maxSlotMargin);

      // Jitter inside each non-overlapping slot while keeping the full safe corridor varied
      const leftX = randRange(rng, leftMin, Math.max(leftMin, Math.min(leftMax, rightMax - minDistPctX)));
      const guaranteedRightMin = clamp(leftX + minDistPctX, rightMin, rightMax);
      const rightX = randRange(rng, guaranteedRightMin, Math.max(guaranteedRightMin, rightMax));

      slot0X = swapSides ? rightX : leftX;
      slot1X = swapSides ? leftX : rightX;
      slot0Y = randRange(rng, minYPct, maxYPct);
      slot1Y = randRange(rng, minYPct, maxYPct);
    } else {
      // Very narrow half-board: place diagonally across opposite corners inside safe bounds
      const flipY = rng() > 0.5;
      const leftX = randRange(rng, minXPct, Math.min(maxXPct, minXPct + Math.max(2, spanXPct * 0.25)));
      const rightX = randRange(rng, Math.max(minXPct, maxXPct - Math.max(2, spanXPct * 0.25)), maxXPct);
      const topY = minYPct;
      const bottomY = maxYPct;
      slot0X = swapSides ? rightX : leftX;
      slot1X = swapSides ? leftX : rightX;
      slot0Y = flipY ? bottomY : topY;
      slot1Y = flipY ? topY : bottomY;
    }

    const spots: DiceLandingSpot[] = [
      {
        xPct: clamp(slot0X, minXPct, maxXPct),
        yPct: clamp(slot0Y, minYPct, maxYPct),
        angleZ: Math.round(randRange(rng, -35, 35) * 10) / 10,
      },
      {
        xPct: clamp(slot1X, minXPct, maxXPct),
        yPct: clamp(slot1Y, minYPct, maxYPct),
        angleZ: Math.round(randRange(rng, -35, 35) * 10) / 10,
      },
    ];

    // Hard final safety separation guard
    const p0x = (spots[0].xPct / 100) * safeW;
    const p0y = (spots[0].yPct / 100) * safeH;
    const p1x = (spots[1].xPct / 100) * safeW;
    const p1y = (spots[1].yPct / 100) * safeH;
    const dist = Math.hypot(p1x - p0x, p1y - p0y);
    if (dist < minDistPx) {
      const leftFirst = spots[0].xPct <= spots[1].xPct;
      const flipY = spots[0].yPct > spots[1].yPct;
      spots[0].xPct = leftFirst ? minXPct : maxXPct;
      spots[1].xPct = leftFirst ? maxXPct : minXPct;
      spots[0].yPct = flipY ? maxYPct : minYPct;
      spots[1].yPct = flipY ? minYPct : maxYPct;
    }

    return spots;
  }

  const spots: DiceLandingSpot[] = [];

  for (let i = 0; i < count; i++) {
    let chosen: DiceLandingSpot | null = null;

    for (let attempt = 0; attempt < 80; attempt++) {
      const xPct = randRange(rng, minXPct, maxXPct);
      const yPct = randRange(rng, minYPct, maxYPct);
      const xPx = (xPct / 100) * safeW;
      const yPx = (yPct / 100) * safeH;

      const collides = spots.some((other) => {
        const ox = (other.xPct / 100) * safeW;
        const oy = (other.yPct / 100) * safeH;
        return Math.hypot(xPx - ox, yPx - oy) < minDistPx;
      });

      if (!collides) {
        chosen = {
          xPct,
          yPct,
          angleZ: Math.round(randRange(rng, -35, 35) * 10) / 10,
        };
        break;
      }
    }

    if (!chosen) {
      const dir = rng() > 0.5 ? 1 : -1;
      const baseAngle = randRange(rng, -0.55, 0.55);
      const sepX = Math.cos(baseAngle) * (minDistPx * 0.58) * (i === 0 ? -dir : dir);
      const sepY = Math.sin(baseAngle) * (minDistPx * 0.58) * (i === 0 ? -dir : dir);
      const cx = safeW * 0.5 + sepX;
      const cy = safeH * 0.5 + sepY;
      chosen = {
        xPct: clamp((cx / safeW) * 100, minXPct, maxXPct),
        yPct: clamp((cy / safeH) * 100, minYPct, maxYPct),
        angleZ: Math.round(randRange(rng, -35, 35) * 10) / 10,
      };
    }

    spots.push(chosen);
  }

  return spots;
}

/**
 * Generates realistic 3D throw trajectories for 1 or 2 dice:
 * - Launches from outside/edge of the half-board
 * - Spins multiple full 360° revolutions across X, Y, and Z
 * - Ends strictly face-up on `value` at the non-overlapping landing spot & random Z angle
 */
export function buildDiceThrowTrajectories(params: {
  values: number[];
  containerWidthPx: number;
  containerHeightPx: number;
  dieSizePx: number;
  animationType: DiceAnimationType;
  throwFromSide?: 'left' | 'right';
  rng?: () => number;
}): DiceThrowTrajectory[] {
  const {
    values,
    containerWidthPx,
    containerHeightPx,
    dieSizePx,
    animationType,
    throwFromSide = 'right',
    rng = Math.random,
  } = params;

  const safeDie = Math.max(16, Math.min(80, dieSizePx));
  const sizeScale = safeDie / 36;
  const heightScale = Math.pow(sizeScale, 0.55);

  const spots = generateNonOverlappingLandingSpots({
    count: values.length,
    containerWidthPx,
    containerHeightPx,
    dieSizePx: safeDie,
    rng,
  });

  return values.map((value, idx) => {
    const spot = spots[idx] ?? { xPct: 50, yPct: 50, angleZ: 0 };
    const target = getOrientationForDieValue(value);

    // Full 360° multi-axis revolutions tuned to the chosen animation preset
    const xTurns =
      animationType === 'spin'
        ? randInt(rng, 3, 5)
        : animationType === 'shake'
        ? randInt(rng, 2, 4)
        : randInt(rng, 2, 4);
    const yTurns =
      animationType === 'spin'
        ? randInt(rng, 3, 5)
        : animationType === 'shake'
        ? randInt(rng, 2, 4)
        : randInt(rng, 2, 3);
    const zTurns =
      animationType === 'spin'
        ? randInt(rng, 2, 3)
        : animationType === 'shake'
        ? randInt(rng, 1, 2)
        : randInt(rng, 1, 2);

    const xDir = rng() > 0.5 ? 1 : -1;
    const yDir = throwFromSide === 'right' ? -1 : 1;
    const zDir = rng() > 0.5 ? 1 : -1;

    // Launch point off toward the throw side & slightly offset vertically so dice arc naturally onto the wood
    const launchSpread = animationType === 'spin' ? 32 : animationType === 'shake' ? 40 : 48;
    const startXPct =
      throwFromSide === 'right'
        ? clamp(spot.xPct + randRange(rng, launchSpread * 0.75, launchSpread * 1.15), 76, 118)
        : clamp(spot.xPct - randRange(rng, launchSpread * 0.75, launchSpread * 1.15), -18, 24);
    const startYPct = clamp(
      spot.yPct + randRange(rng, -24, 26) + (idx === 0 ? -6 : 6),
      14,
      86
    );

    const endRx = target.rx + xDir * xTurns * 360;
    const endRy = target.ry + yDir * yTurns * 360;
    const endRz = spot.angleZ + zDir * zTurns * 360;

    // Random initial pose in mid-air before first impact
    const startRx = target.rx + randRange(rng, -135, 135);
    const startRy = target.ry + randRange(rng, -135, 135);
    const startRz = spot.angleZ + randRange(rng, -110, 110);

    const rawPeakHeightPx =
      animationType === 'spin'
        ? randRange(rng, 64, 84)
        : animationType === 'shake'
        ? randRange(rng, 38, 52)
        : randRange(rng, 58, 76);
    const peakHeightPx = rawPeakHeightPx * heightScale;

    const bounce1Ratio =
      animationType === 'spin'
        ? 0.24
        : animationType === 'shake'
        ? 0.42
        : 0.36;

    const bounce2Ratio =
      animationType === 'spin'
        ? 0.08
        : animationType === 'shake'
        ? 0.18
        : 0.12;

    const staggerRatio = idx === 0 ? 0 : randRange(rng, 0.04, 0.09);

    return {
      dieIndex: idx,
      value,
      dieSizePx: safeDie,
      startXPct,
      startYPct,
      endXPct: spot.xPct,
      endYPct: spot.yPct,
      startRx,
      startRy,
      startRz,
      endRx,
      endRy,
      endRz,
      peakHeightPx,
      bounce1Ratio,
      bounce2Ratio,
      staggerRatio,
      animationType,
    };
  });
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function easeOutQuart(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv * inv;
}

/**
 * Evaluates a die's 3D position, height, Euler rotation, and size-proportional dynamic shadow
 * at normalized roll progress `globalProgress` in [0, 1].
 *
 * Physics phases:
 *   0.00 -> 0.44 : Airborne throw arc (parabolic height, rapid 3-axis spin)
 *   0.44 -> 0.72 : First board impact & bounce (decaying height & angular velocity)
 *   0.72 -> 0.88 : Second light board hop & wood roll
 *   0.88 -> 1.00 : Smooth tip-over & final settle onto exact target face at (endX, endY, angleZ)
 */
export function sampleDiceTrajectory(
  traj: DiceThrowTrajectory,
  globalProgress: number
): DiceFramePose {
  const raw = clamp(globalProgress, 0, 1);
  // Apply subtle stagger so the two dice don't move in robotic lockstep
  const denom = Math.max(0.2, 1 - traj.staggerRatio);
  const u = clamp((raw - traj.staggerRatio) / denom, 0, 1);

  const safeDie = Math.max(16, Math.min(80, traj.dieSizePx || 36));
  const sizeScale = safeDie / 36;
  const restOffsetX = 3 * sizeScale;
  const restOffsetY = 4 * sizeScale;
  const restBlurPx = 4.5 * sizeScale;

  if (u >= 1) {
    return {
      xPct: traj.endXPct,
      yPct: traj.endYPct,
      heightPx: 0,
      rx: traj.endRx,
      ry: traj.endRy,
      rz: traj.endRz,
      shadowOffsetX: restOffsetX,
      shadowOffsetY: restOffsetY,
      shadowScale: 0.96,
      shadowBlurPx: restBlurPx,
      shadowOpacity: 0.54,
      opacity: 1,
    };
  }

  // Horizontal & vertical board travel: decelerates realistically with wood friction
  const travelEase = easeOutCubic(u);
  const lateralArc = Math.sin(u * Math.PI) * (traj.dieIndex === 0 ? -4.5 : 4.5) * (1 - u);
  const xPct = traj.startXPct + (traj.endXPct - traj.startXPct) * travelEase;
  const yPct = traj.startYPct + (traj.endYPct - traj.startYPct) * travelEase + lateralArc;

  // Multi-bounce vertical height z(u) above the wooden board
  let heightPx = 0;
  if (u < 0.44) {
    // Airborne launch arc: starts elevated at hand height and arcs cleanly down to impact at u=0.44
    const p = u / 0.44;
    const arc = Math.sin(p * Math.PI);
    const launchLift = (1 - p) * 0.32;
    heightPx = traj.peakHeightPx * Math.max(0, arc * 0.92 + launchLift);
  } else if (u < 0.72) {
    // First bounce off the wooden surface
    const p = (u - 0.44) / 0.28;
    heightPx = traj.peakHeightPx * traj.bounce1Ratio * Math.sin(p * Math.PI);
  } else if (u < 0.88) {
    // Second lighter hop
    const p = (u - 0.72) / 0.16;
    heightPx = traj.peakHeightPx * traj.bounce2Ratio * Math.sin(p * Math.PI);
  } else {
    // Settled on the wooden surface, finishing gentle face alignment
    heightPx = 0;
  }

  // Angular tumble decays naturally through bounces and eases cleanly into exact target face
  const rotEase =
    traj.animationType === 'spin'
      ? easeOutQuart(u)
      : traj.animationType === 'shake'
      ? easeOutCubic(u)
      : 0.55 * easeOutCubic(u) + 0.45 * easeOutQuart(u);

  // Subtle rock wobble during bounce impacts that vanishes completely as u -> 1
  const settleDamp = Math.pow(1 - u, 2.2);
  const wobbleX =
    traj.animationType === 'shake'
      ? Math.sin(u * Math.PI * 10) * 18 * settleDamp
      : Math.sin(u * Math.PI * 5) * 9 * settleDamp;
  const wobbleY =
    traj.animationType === 'shake'
      ? Math.cos(u * Math.PI * 9) * 16 * settleDamp
      : Math.cos(u * Math.PI * 4.5) * 8 * settleDamp;

  const rx = traj.startRx + (traj.endRx - traj.startRx) * rotEase + wobbleX;
  const ry = traj.startRy + (traj.endRy - traj.startRy) * rotEase + wobbleY;
  const rz = traj.startRz + (traj.endRz - traj.startRz) * rotEase;

  // Dynamic shadow coupled directly to height above the wooden board and scaled proportionally to die size
  const normalizedLift = heightPx / safeDie;
  const shadowOffsetX = restOffsetX + heightPx * 0.28;
  const shadowOffsetY = restOffsetY + heightPx * 0.36;
  const shadowScale = 0.96 + normalizedLift * 0.245;
  const shadowBlurPx =
    restBlurPx + heightPx * (0.24 * clamp(sizeScale, 0.7, 1.45));
  const shadowOpacity = clamp(0.54 - normalizedLift * 0.17, 0.16, 0.56);
  const opacity = u < 0.08 ? 0.35 + (u / 0.08) * 0.65 : 1;

  return {
    xPct,
    yPct,
    heightPx,
    rx,
    ry,
    rz,
    shadowOffsetX,
    shadowOffsetY,
    shadowScale,
    shadowBlurPx,
    shadowOpacity,
    opacity,
  };
}
