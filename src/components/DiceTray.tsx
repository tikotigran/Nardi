import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DiceFramePose,
  DiceThrowTrajectory,
  buildDiceThrowTrajectories,
  computeScaledDieSizePx,
  createSeededRng,
  deriveDiceSeed,
  sampleDiceTrajectory,
} from '../game/dicePhysics';
import { DiceFaceKey, DiceFacesMap, describeSkinImageSource } from '../game/skinShop';
import { preloadImageUrl } from '../game/skinImagePreloader';
import { DiceAnimationType, DiceStyle, DieSlot } from '../game/types';

export interface DiceFaceProps {
  value: number;
  used?: boolean;
  rolling?: boolean;
  compact?: boolean;
  onBoard?: boolean;
  tiltClass?: string;
  diceStyle?: DiceStyle;
  diceImageUrl?: string;
  diceFaceImages?: DiceFacesMap;
  diceSizePercent?: number;
  diceAnimationType?: DiceAnimationType;
  diceAnimationDurationMs?: number;
  rollNonce?: number;
  dieIndex?: number;
  throwFromSide?: 'left' | 'right';
}

const PIP_POSITIONS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

interface FaceSpec {
  faceValue: number;
  baseTransform: (halfPx: number) => string;
  shadeOverlay: string;
}

// Standard opposite-faces-sum-to-7 layout matching DIE_FACE_ORIENTATIONS in dicePhysics.ts
const CUBE_FACES: readonly FaceSpec[] = [
  {
    faceValue: 1,
    baseTransform: (h) => `rotateY(0deg) translateZ(${h}px)`,
    shadeOverlay: 'rgba(255, 255, 255, 0.03)',
  },
  {
    faceValue: 6,
    baseTransform: (h) => `rotateY(180deg) translateZ(${h}px)`,
    shadeOverlay: 'rgba(0, 0, 0, 0.04)',
  },
  {
    faceValue: 2,
    baseTransform: (h) => `rotateY(90deg) translateZ(${h}px)`,
    shadeOverlay: 'rgba(0, 0, 0, 0.07)',
  },
  {
    faceValue: 5,
    baseTransform: (h) => `rotateY(-90deg) translateZ(${h}px)`,
    shadeOverlay: 'rgba(255, 255, 255, 0.05)',
  },
  {
    faceValue: 3,
    baseTransform: (h) => `rotateX(90deg) translateZ(${h}px)`,
    shadeOverlay: 'rgba(255, 255, 255, 0.06)',
  },
  {
    faceValue: 4,
    baseTransform: (h) => `rotateX(-90deg) translateZ(${h}px)`,
    shadeOverlay: 'rgba(0, 0, 0, 0.1)',
  },
];

function getDiceMaterial(diceStyle: DiceStyle) {
  if (diceStyle === 'dark_gold') {
    return {
      faceBg:
        'linear-gradient(145deg, #322720 0%, #1c1511 55%, #0e0a08 100%)',
      faceBorder: '1px solid rgba(196, 150, 74, 0.85)',
      faceInsetShadow:
        'inset 0 1px 2px rgba(247, 212, 134, 0.34), inset 0 -2px 4px rgba(0, 0, 0, 0.72)',
      coreColor: '#15100d',
      radiusPct: '18%',
      pipBg: (faceValue: number) => (faceValue === 1 ? '#fbbf24' : '#f3d285'),
      pipShadow:
        '0 0 3px rgba(244, 203, 120, 0.55), inset 0 -1px 1px rgba(120, 74, 16, 0.65)',
      showDimple: false,
    };
  }

  if (diceStyle === 'tactile_3d') {
    return {
      faceBg:
        'linear-gradient(145deg, #ffffff 0%, #eef2f7 56%, #d0d8e4 100%)',
      faceBorder: '1px solid rgba(132, 144, 162, 0.85)',
      faceInsetShadow:
        'inset 0 2px 3px rgba(255, 255, 255, 0.96), inset 0 -2px 4px rgba(84, 96, 114, 0.42)',
      coreColor: '#cbd3df',
      radiusPct: '22%',
      pipBg: (faceValue: number) => (faceValue === 1 ? '#dc2626' : '#111827'),
      pipShadow:
        'inset 0 1.5px 2px rgba(0, 0, 0, 0.75), 0 0.5px 0 rgba(255, 255, 255, 0.8)',
      showDimple: true,
    };
  }

  return {
    faceBg:
      'linear-gradient(145deg, #fdf9f1 0%, #f0e4ce 58%, #d7c4a4 100%)',
    faceBorder: '1px solid rgba(146, 119, 82, 0.82)',
    faceInsetShadow:
      'inset 0 1.5px 2px rgba(255, 255, 255, 0.92), inset 0 -2px 4px rgba(105, 76, 44, 0.36)',
    coreColor: '#d9c6a5',
    radiusPct: '18%',
    pipBg: (faceValue: number) => (faceValue === 1 ? '#8b261d' : '#1f1510'),
    pipShadow:
      'inset 0 1.2px 1.6px rgba(0, 0, 0, 0.68), 0 0.5px 0 rgba(255, 255, 255, 0.5)',
    showDimple: false,
  };
}

function applyPoseToElements(
  carrierEl: HTMLDivElement | null,
  cubeEl: HTMLDivElement | null,
  shadowEl: HTMLDivElement | null,
  pose: DiceFramePose,
  used: boolean,
  dieSizePx: number,
  visible: boolean = true
): void {
  if (carrierEl) {
    const liftY = -pose.heightPx * 0.28;
    const liftZ = pose.heightPx * 1.15;
    const airScale = 1 + (pose.heightPx / Math.max(20, dieSizePx)) * 0.16;
    const finalScale = used ? airScale * 0.92 : airScale;
    carrierEl.style.left = `${pose.xPct.toFixed(2)}%`;
    carrierEl.style.top = `${pose.yPct.toFixed(2)}%`;
    carrierEl.style.transform = `translate3d(-50%, -50%, 0) translate3d(0px, ${liftY.toFixed(
      2
    )}px, ${liftZ.toFixed(2)}px) scale(${finalScale.toFixed(4)})`;
    carrierEl.style.opacity = visible
      ? String(used ? pose.opacity * 0.44 : pose.opacity)
      : '0';
  }

  if (cubeEl) {
    cubeEl.style.transform = `rotateZ(${pose.rz.toFixed(
      2
    )}deg) rotateX(${pose.rx.toFixed(2)}deg) rotateY(${pose.ry.toFixed(2)}deg)`;
  }

  if (shadowEl) {
    shadowEl.style.left = `${pose.xPct.toFixed(2)}%`;
    shadowEl.style.top = `${pose.yPct.toFixed(2)}%`;
    shadowEl.style.transform = `translate3d(-50%, -50%, 0) translate3d(${pose.shadowOffsetX.toFixed(
      2
    )}px, ${pose.shadowOffsetY.toFixed(2)}px, 0) rotate(${pose.rz.toFixed(
      2
    )}deg) scale(${(used ? pose.shadowScale * 0.88 : pose.shadowScale).toFixed(4)})`;
    shadowEl.style.filter = `blur(${pose.shadowBlurPx.toFixed(2)}px)`;
    shadowEl.style.opacity = visible
      ? String(used ? pose.shadowOpacity * 0.45 : pose.shadowOpacity)
      : '0';
  }
}

interface Die3DInstanceProps {
  dieId?: string;
  value: number;
  used: boolean;
  dieSizePx: number;
  diceStyle: DiceStyle;
  diceImageUrl?: string;
  diceFaceImages?: DiceFacesMap;
  diceAnimationType: DiceAnimationType;
  rolling: boolean;
  trajectory: DiceThrowTrajectory;
  carrierRef: (el: HTMLDivElement | null) => void;
  cubeRef: (el: HTMLDivElement | null) => void;
  shadowRef: (el: HTMLDivElement | null) => void;
}

function getDiceFacesSignature(faces?: DiceFacesMap): string {
  if (!faces) return '';
  return [
    faces['1'] ?? '',
    faces['2'] ?? '',
    faces['3'] ?? '',
    faces['4'] ?? '',
    faces['5'] ?? '',
    faces['6'] ?? '',
  ].join('\n');
}

const Die3DInstance: React.FC<Die3DInstanceProps> = React.memo(({
  dieId,
  value,
  used,
  dieSizePx,
  diceStyle,
  diceImageUrl,
  diceFaceImages,
  diceAnimationType,
  rolling,
  trajectory,
  carrierRef,
  cubeRef,
  shadowRef,
}) => {
  const [failedLegacyUrl, setFailedLegacyUrl] = useState<string | null>(null);
  const [failedFaceUrls, setFailedFaceUrls] = useState<Partial<Record<DiceFaceKey, string>>>({});

  const facesSignature = getDiceFacesSignature(diceFaceImages);

  useEffect(() => {
    if (diceImageUrl) {
      void preloadImageUrl(diceImageUrl);
    }
  }, [diceImageUrl]);

  useEffect(() => {
    if (!facesSignature) return;
    for (const url of facesSignature.split('\n')) {
      if (url) void preloadImageUrl(url);
    }
  }, [facesSignature]);

  const imgFailed = Boolean(diceImageUrl && failedLegacyUrl === diceImageUrl);
  const hasPerFaceImages = Boolean(facesSignature && facesSignature.replace(/\n/g, '').length > 0);
  const useCustomImage = hasPerFaceImages || Boolean(diceImageUrl && !imgFailed);
  const mat = getDiceMaterial(diceStyle);
  const halfPx = dieSizePx / 2;
  const pipSizePx = Math.max(3.6, Math.round(dieSizePx * 0.195 * 10) / 10);

  const handleFaceImgError = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const faceKey = e.currentTarget.dataset.faceKey as DiceFaceKey | undefined;
      const src = e.currentTarget.dataset.faceSrc;
      if (faceKey && src) {
        setFailedFaceUrls((prev) => (prev[faceKey] === src ? prev : { ...prev, [faceKey]: src }));
        if (typeof console !== 'undefined') {
          console.warn('[skin:dice] Failed to load custom face image:', {
            face: faceKey,
            source: describeSkinImageSource(src),
          });
        }
        return;
      }
      if (diceImageUrl) {
        setFailedLegacyUrl(diceImageUrl);
        if (typeof console !== 'undefined') {
          console.warn('[skin:dice] Failed to load custom image, falling back to preset:', {
            source: describeSkinImageSource(diceImageUrl),
          });
        }
      }
    },
    [diceImageUrl]
  );

  return (
    <>
      {/* Dynamic ground shadow that scales, shifts, and softens with throw height & die size */}
      <div
        ref={shadowRef}
        aria-hidden="true"
        data-testid="die-3d-shadow"
        className="pointer-events-none absolute rounded-[24%]"
        style={{
          width: `${dieSizePx}px`,
          height: `${dieSizePx}px`,
          background:
            'radial-gradient(ellipse at center, rgba(10, 5, 2, 0.82) 0%, rgba(12, 6, 2, 0.46) 58%, rgba(12, 6, 2, 0) 100%)',
          willChange: 'transform, opacity, filter',
        }}
      />

      {/* 3D Die Carrier (position + height lift) */}
      <div
        ref={carrierRef}
        data-testid="die-3d"
        data-die-id={dieId}
        data-die-value={value}
        data-die-size-px={dieSizePx}
        data-dice-style={diceStyle}
        data-skin-image={useCustomImage ? 'custom' : imgFailed ? 'fallback' : 'preset'}
        data-dice-animation={diceAnimationType}
        data-dice-rolling={rolling ? 'true' : 'false'}
        data-land-x={trajectory.endXPct.toFixed(1)}
        data-land-y={trajectory.endYPct.toFixed(1)}
        data-land-angle={trajectory.endRz.toFixed(1)}
        className={`pointer-events-none absolute select-none transition-[filter] duration-150 ${
          used ? 'grayscale-[45%]' : ''
        }`}
        style={{
          width: `${dieSizePx}px`,
          height: `${dieSizePx}px`,
          transformStyle: 'preserve-3d',
          willChange: 'transform, opacity',
        }}
        aria-label={`Кубик ${value}${used ? ' (использован)' : ''}`}
      >
        {/* 6-Face CSS 3D Cube */}
        <div
          ref={cubeRef}
          className="dice-3d-cube"
          style={{
            width: `${dieSizePx}px`,
            height: `${dieSizePx}px`,
          }}
        >
          {/* Solid internal core planes prevent corner gaps on rounded faces */}
          <div
            aria-hidden="true"
            className="dice-3d-core"
            style={{
              backgroundColor: hasPerFaceImages ? 'rgba(20, 20, 22, 0.92)' : mat.coreColor,
              transform: 'translateZ(0px)',
            }}
          />
          <div
            aria-hidden="true"
            className="dice-3d-core"
            style={{
              backgroundColor: hasPerFaceImages ? 'rgba(20, 20, 22, 0.92)' : mat.coreColor,
              transform: 'rotateX(90deg)',
            }}
          />
          <div
            aria-hidden="true"
            className="dice-3d-core"
            style={{
              backgroundColor: hasPerFaceImages ? 'rgba(20, 20, 22, 0.92)' : mat.coreColor,
              transform: 'rotateY(90deg)',
            }}
          />

          {CUBE_FACES.map((face) => {
            const pips = PIP_POSITIONS[face.faceValue] || PIP_POSITIONS[1];
            const pipColor = mat.pipBg(face.faceValue);
            const faceKey = String(face.faceValue) as DiceFaceKey;
            const faceUrlCandidate = diceFaceImages?.[faceKey];
            const dedicatedFaceUrl =
              faceUrlCandidate && failedFaceUrls[faceKey] !== faceUrlCandidate
                ? faceUrlCandidate
                : undefined;
            const legacyFaceUrl =
              !dedicatedFaceUrl && diceImageUrl && !imgFailed ? diceImageUrl : undefined;
            const activeFaceUrl = dedicatedFaceUrl ?? legacyFaceUrl;
            const showPips = !dedicatedFaceUrl;
            return (
              <div
                key={face.faceValue}
                className="dice-3d-face"
                data-die-face={face.faceValue}
                data-face-custom={dedicatedFaceUrl ? 'true' : 'false'}
                style={{
                  background: dedicatedFaceUrl ? 'transparent' : mat.faceBg,
                  border: dedicatedFaceUrl ? 'none' : mat.faceBorder,
                  borderRadius: dedicatedFaceUrl ? '10%' : mat.radiusPct,
                  boxShadow: dedicatedFaceUrl ? 'none' : mat.faceInsetShadow,
                  transform: face.baseTransform(halfPx),
                  overflow: 'hidden',
                }}
              >
                {activeFaceUrl && (
                  <img
                    src={activeFaceUrl}
                    alt=""
                    draggable={false}
                    loading="eager"
                    decoding="sync"
                    data-face-key={dedicatedFaceUrl ? faceKey : undefined}
                    data-face-src={dedicatedFaceUrl}
                    onError={handleFaceImgError}
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                    style={{ borderRadius: dedicatedFaceUrl ? '10%' : mat.radiusPct }}
                  />
                )}

                {/* Directional 3D face shading */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    borderRadius: dedicatedFaceUrl ? '10%' : mat.radiusPct,
                    backgroundColor: activeFaceUrl
                      ? dedicatedFaceUrl
                        ? 'rgba(0, 0, 0, 0.04)'
                        : 'rgba(0, 0, 0, 0.14)'
                      : face.shadeOverlay,
                  }}
                />

                {!activeFaceUrl && mat.showDimple && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-[10%] rounded-full border border-[#bcc5d3]/65 bg-gradient-to-br from-white/50 to-transparent"
                  />
                )}

                {showPips &&
                  pips.map(([px, py], pIdx) => (
                    <span
                      key={pIdx}
                      className="absolute rounded-full -translate-x-1/2 -translate-y-1/2"
                      style={{
                        left: `${px}%`,
                        top: `${py}%`,
                        width: `${pipSizePx}px`,
                        height: `${pipSizePx}px`,
                        background: legacyFaceUrl
                          ? face.faceValue === 1
                            ? '#fef08a'
                            : '#ffffff'
                          : pipColor,
                        boxShadow: legacyFaceUrl
                          ? '0 0 0 1px rgba(18, 12, 8, 0.85), 0 1px 3px rgba(0, 0, 0, 0.9)'
                          : mat.pipShadow,
                      }}
                    />
                  ))}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
});
Die3DInstance.displayName = 'Die3DInstance';

interface Dice3DStageProps {
  items: Array<{ value: number; used: boolean }>;
  rolling: boolean;
  diceStyle: DiceStyle;
  diceImageUrl?: string;
  diceFaceImages?: DiceFacesMap;
  diceSizePercent: number;
  diceAnimationType: DiceAnimationType;
  diceAnimationDurationMs: number;
  rollNonce: number;
  throwFromSide: 'left' | 'right';
  doubleSlots?: DieSlot[];
  caption?: string;
}

const Dice3DStage: React.FC<Dice3DStageProps> = React.memo(({
  items,
  rolling,
  diceStyle,
  diceImageUrl,
  diceFaceImages,
  diceSizePercent,
  diceAnimationType,
  diceAnimationDurationMs,
  rollNonce,
  throwFromSide,
  doubleSlots,
  caption,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const carrierRefs = useRef<Array<HTMLDivElement | null>>([]);
  const cubeRefs = useRef<Array<HTMLDivElement | null>>([]);
  const shadowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const refSettersRef = useRef<
    Array<{
      carrier: (el: HTMLDivElement | null) => void;
      cube: (el: HTMLDivElement | null) => void;
      shadow: (el: HTMLDivElement | null) => void;
    }>
  >([]);
  const getRefSetters = (idx: number) => {
    let entry = refSettersRef.current[idx];
    if (!entry) {
      entry = {
        carrier: (el) => {
          carrierRefs.current[idx] = el;
        },
        cube: (el) => {
          cubeRefs.current[idx] = el;
        },
        shadow: (el) => {
          shadowRefs.current[idx] = el;
        },
      };
      refSettersRef.current[idx] = entry;
    }
    return entry;
  };
  const rafRef = useRef<number | null>(null);

  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: 220,
    h: 260,
  });

  const activeAnimRef = useRef<{
    rollKey: string;
    startTime: number;
    finished: boolean;
  }>({ rollKey: '', startTime: 0, finished: false });

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setStageSize((prev) =>
          Math.abs(prev.w - rect.width) < 2 && Math.abs(prev.h - rect.height) < 2
            ? prev
            : { w: rect.width, h: rect.height }
        );
      }
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Responsive 3D die size scaled by admin diceSizePercent (60..160) & safe container limits
  const dieSizePx = useMemo(
    () =>
      computeScaledDieSizePx({
        containerWidthPx: stageSize.w,
        containerHeightPx: stageSize.h,
        diceSizePercent,
      }),
    [diceSizePercent, stageSize.h, stageSize.w]
  );

  const valuesKey = items.map((it) => it.value).join(',');
  // Regenerate fresh random seed on every new rollNonce or dice value set
  const rollKey = rollNonce > 0 ? `roll-${rollNonce}-${valuesKey}` : `idle-${valuesKey}`;
  const rollSeedRef = useRef<{ key: string; seed: number }>({
    key: '',
    seed: 1,
  });
  if (rollSeedRef.current.key !== rollKey) {
    rollSeedRef.current = {
      key: rollKey,
      seed: Math.floor(Math.random() * 0x7fffffff) || 1,
    };
  }
  const rollSeed = rollSeedRef.current.seed;

  const trajectories = useMemo(() => {
    const el = stageRef.current;
    const rect = el?.getBoundingClientRect();
    const w = rect && rect.width > 40 ? rect.width : stageSize.w;
    const h = rect && rect.height > 40 ? rect.height : stageSize.h;
    return buildDiceThrowTrajectories({
      values: items.map((it) => it.value),
      containerWidthPx: w,
      containerHeightPx: h,
      dieSizePx,
      animationType: diceAnimationType,
      throwFromSide,
      rng: createSeededRng(rollSeed),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollSeed, dieSizePx, stageSize.w, stageSize.h, diceAnimationType, throwFromSide]);

  const usedFlagsRef = useRef<boolean[]>(items.map((it) => it.used));
  usedFlagsRef.current = items.map((it) => it.used);

  // Drive silky-smooth 60fps 3D physics directly on GPU-composited transforms (no per-frame React re-renders)
  useLayoutEffect(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const applyAtProgress = (progress: number) => {
      trajectories.forEach((traj, idx) => {
        const pose = sampleDiceTrajectory(traj, progress);
        applyPoseToElements(
          carrierRefs.current[idx] ?? null,
          cubeRefs.current[idx] ?? null,
          shadowRefs.current[idx] ?? null,
          pose,
          Boolean(usedFlagsRef.current[idx]),
          traj.dieSizePx
        );
      });
    };

    if (!rolling || prefersReducedMotion) {
      activeAnimRef.current = { rollKey, startTime: 0, finished: true };
      applyAtProgress(1);
      return;
    }

    if (
      activeAnimRef.current.rollKey === rollKey &&
      activeAnimRef.current.finished
    ) {
      applyAtProgress(1);
      return;
    }

    const durationMs = Math.max(400, Math.min(2500, Math.round(diceAnimationDurationMs)));
    let startTime: number;
    if (
      activeAnimRef.current.rollKey === rollKey &&
      activeAnimRef.current.startTime > 0
    ) {
      // Continue seamlessly across mid-roll layout measurements without restarting from frame 0
      startTime = activeAnimRef.current.startTime;
    } else {
      startTime = performance.now();
      activeAnimRef.current = { rollKey, startTime, finished: false };
    }

    const initialProgress = Math.min(1, Math.max(0, (performance.now() - startTime) / durationMs));
    applyAtProgress(initialProgress);
    if (initialProgress >= 1) {
      activeAnimRef.current = { rollKey, startTime, finished: true };
      return;
    }

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, Math.max(0, elapsed / durationMs));
      applyAtProgress(progress);
      if (progress < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        activeAnimRef.current = { rollKey, startTime, finished: true };
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [diceAnimationDurationMs, rollKey, rolling, trajectories]);

  // Update used-state dimming immediately without moving landed dice
  useEffect(() => {
    if (rolling) return;
    trajectories.forEach((traj, idx) => {
      const pose = sampleDiceTrajectory(traj, 1);
      applyPoseToElements(
        carrierRefs.current[idx] ?? null,
        cubeRefs.current[idx] ?? null,
        shadowRefs.current[idx] ?? null,
        pose,
        Boolean(items[idx]?.used),
        traj.dieSizePx
      );
    });
  }, [items, rolling, trajectories]);

  return (
    <div
      ref={stageRef}
      className="dice-3d-stage pointer-events-none relative w-full h-full overflow-visible"
      data-testid="dice-tray"
      data-dice-animation={diceAnimationType}
      data-dice-rolling={rolling ? 'true' : 'false'}
    >
      {items.map((item, idx) => {
        const traj = trajectories[idx];
        if (!traj) return null;
        const setters = getRefSetters(idx);
        return (
          <Die3DInstance
            key={`die-${idx}`}
            dieId={`die-${idx}`}
            value={item.value}
            used={item.used}
            dieSizePx={dieSizePx}
            diceStyle={diceStyle}
            diceImageUrl={diceImageUrl}
            diceFaceImages={diceFaceImages}
            diceAnimationType={diceAnimationType}
            rolling={rolling}
            trajectory={traj}
            carrierRef={setters.carrier}
            cubeRef={setters.cube}
            shadowRef={setters.shadow}
          />
        );
      })}

      {/* Compact doubles indicator tucked below the central scatter zone */}
      {doubleSlots && doubleSlots.length === 4 && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[23%] inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-[var(--color-surface)]/80 border border-[var(--color-border-strong)]/80 shadow-md"
          aria-label="Ходы дубля"
          data-testid="dice-doubles-indicator"
        >
          {doubleSlots.map((slot, i) => (
            <span
              key={i}
              className={`w-2 h-2 rounded-full transition-opacity ${
                slot.used
                  ? 'bg-[var(--color-text-dim)]/45'
                  : 'bg-[var(--color-accent)] shadow-[0_0_4px_var(--color-accent-soft)]'
              }`}
            />
          ))}
        </div>
      )}

      {/* Optional opening-roll side caption */}
      {caption && (
        <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[25%]">
          <span className="px-2 py-0.5 rounded bg-[var(--color-surface)]/85 border border-[var(--color-border-subtle)] text-[10px] font-semibold text-[var(--color-text)] shadow">
            {caption}
          </span>
        </div>
      )}
    </div>
  );
});
Dice3DStage.displayName = 'Dice3DStage';

const DieFaceComponent: React.FC<DiceFaceProps> = ({
  value,
  used = false,
  rolling = false,
  compact = false,
  onBoard = false,
  tiltClass = '',
  diceStyle = 'classic',
  diceImageUrl,
  diceFaceImages,
  diceSizePercent = 100,
  diceAnimationType = 'bounce',
  diceAnimationDurationMs = 750,
  rollNonce = 0,
  throwFromSide = 'right',
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const faceKey = String(value) as DiceFaceKey;
  const dedicatedFaceUrl = diceFaceImages?.[faceKey];
  const candidateUrl = dedicatedFaceUrl ?? diceImageUrl;
  const imgFailed = Boolean(candidateUrl && failedUrl === candidateUrl);

  const stageItems = useMemo(() => [{ value, used }], [value, used]);

  // On-board opening roll die renders as a full 6-face 3D tumbling cube
  if (onBoard) {
    return (
      <Dice3DStage
        items={stageItems}
        rolling={rolling}
        diceStyle={diceStyle}
        diceImageUrl={diceImageUrl}
        diceFaceImages={diceFaceImages}
        diceSizePercent={diceSizePercent}
        diceAnimationType={diceAnimationType}
        diceAnimationDurationMs={diceAnimationDurationMs}
        rollNonce={rollNonce}
        throwFromSide={throwFromSide}
      />
    );
  }

  // Compact static preview die (used in Admin Design / Shop thumbnail swatches)
  const activeUrl = !imgFailed ? dedicatedFaceUrl ?? diceImageUrl : undefined;
  const useCustomImage = Boolean(activeUrl);
  const isDedicated = Boolean(!imgFailed && dedicatedFaceUrl);
  const mat = getDiceMaterial(diceStyle);
  const pips = PIP_POSITIONS[value] || PIP_POSITIONS[1];
  const sizeClass = compact ? 'w-8 h-8' : 'w-8 h-8 sm:w-9 sm:h-9';
  const radiusClass = diceStyle === 'tactile_3d' ? 'rounded-xl' : 'rounded-lg';

  return (
    <div
      data-dice-style={diceStyle}
      data-skin-image={useCustomImage ? 'custom' : imgFailed ? 'fallback' : 'preset'}
      data-dice-animation={diceAnimationType}
      data-dice-rolling={rolling ? 'true' : 'false'}
      className={`relative overflow-hidden ${radiusClass} select-none ${sizeClass} ${tiltClass} ${
        used ? 'opacity-40 scale-90 grayscale-[40%]' : 'opacity-100 scale-100'
      }`}
      style={{
        background: isDedicated ? 'transparent' : mat.faceBg,
        border: isDedicated ? 'none' : mat.faceBorder,
        boxShadow: isDedicated
          ? '0 4px 10px rgba(0,0,0,0.48)'
          : `${mat.faceInsetShadow}, 0 4px 10px rgba(0,0,0,0.48)`,
      }}
      aria-label={`Кубик ${value}${used ? ' (использован)' : ''}`}
    >
      {useCustomImage && activeUrl && (
        <img
          src={activeUrl}
          alt=""
          draggable={false}
          loading="eager"
          decoding="sync"
          onError={() => {
            setFailedUrl(activeUrl);
            if (typeof console !== 'undefined') {
              console.warn('[skin:dice] Failed to load compact die image, falling back to preset:', {
                source: describeSkinImageSource(activeUrl),
              });
            }
          }}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
      )}
      {!useCustomImage && mat.showDimple && (
        <span
          aria-hidden="true"
          className="absolute inset-[10%] rounded-full border border-[#bcc5d3]/65 bg-gradient-to-br from-white/50 to-transparent pointer-events-none"
        />
      )}
      {!isDedicated &&
        pips.map(([x, y], idx) => (
          <span
            key={idx}
            className="absolute w-1.5 h-1.5 rounded-full -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${x}%`,
              top: `${y}%`,
              background: useCustomImage ? (value === 1 ? '#fef08a' : '#ffffff') : mat.pipBg(value),
              boxShadow: useCustomImage
                ? '0 0 0 1px rgba(18, 12, 8, 0.85), 0 1px 2px rgba(0, 0, 0, 0.9)'
                : mat.pipShadow,
            }}
          />
        ))}
    </div>
  );
};

export const DieFace = React.memo(DieFaceComponent);
DieFace.displayName = 'DieFace';

interface DiceTrayProps {
  dice: [number, number] | null;
  diceSlots: DieSlot[];
  rolling: boolean;
  onBoard?: boolean;
  diceStyle?: DiceStyle;
  diceImageUrl?: string;
  diceFaceImages?: DiceFacesMap;
  diceSizePercent?: number;
  diceAnimationType?: DiceAnimationType;
  diceAnimationDurationMs?: number;
  rollNonce?: number;
  throwFromSide?: 'left' | 'right';
}

const DiceTrayComponent: React.FC<DiceTrayProps> = ({
  dice,
  diceSlots,
  rolling,
  onBoard = false,
  diceStyle = 'classic',
  diceImageUrl,
  diceFaceImages,
  diceSizePercent = 100,
  diceAnimationType = 'bounce',
  diceAnimationDurationMs = 750,
  rollNonce = 0,
  throwFromSide = 'right',
}) => {
  const isDouble = Boolean(dice && dice[0] === dice[1]);
  const v0 = dice ? (isDouble ? diceSlots[0]?.value ?? dice[0] : diceSlots[0]?.value ?? dice[0]) : 0;
  const v1 = dice ? (isDouble ? diceSlots[1]?.value ?? dice[1] : diceSlots[1]?.value ?? dice[1]) : 0;
  const u0 = dice
    ? isDouble
      ? diceSlots.every((s) => s.used)
      : Boolean(diceSlots[0]?.used)
    : false;
  const u1 = dice
    ? isDouble
      ? diceSlots.filter((s) => !s.used).length <= 1
      : Boolean(diceSlots[1]?.used)
    : false;

  const boardItems = useMemo(
    () => [
      { value: v0, used: u0 },
      { value: v1, used: u1 },
    ],
    [v0, u0, v1, u1]
  );

  if (!dice) {
    return null;
  }

  if (onBoard) {
    return (
      <Dice3DStage
        items={boardItems}
        rolling={rolling}
        diceStyle={diceStyle}
        diceImageUrl={diceImageUrl}
        diceFaceImages={diceFaceImages}
        diceSizePercent={diceSizePercent}
        diceAnimationType={diceAnimationType}
        diceAnimationDurationMs={diceAnimationDurationMs}
        rollNonce={rollNonce}
        throwFromSide={throwFromSide}
        doubleSlots={isDouble ? diceSlots : undefined}
      />
    );
  }

  return (
    <div
      className="inline-flex items-center gap-2"
      data-testid="dice-tray"
      data-dice-animation={diceAnimationType}
      data-dice-rolling={rolling ? 'true' : 'false'}
    >
      {(isDouble ? boardItems : diceSlots).map((slot, idx) => (
        <DieFace
          key={idx}
          value={slot.value}
          used={slot.used}
          rolling={rolling}
          diceStyle={diceStyle}
          diceImageUrl={diceImageUrl}
          diceFaceImages={diceFaceImages}
          diceAnimationType={diceAnimationType}
          diceAnimationDurationMs={diceAnimationDurationMs}
          rollNonce={rollNonce}
          dieIndex={idx}
        />
      ))}
    </div>
  );
};

export const DiceTray = React.memo(DiceTrayComponent);
DiceTray.displayName = 'DiceTray';

export interface PersistentBoardDiceRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PersistentBoardDiceProps {
  leftRect: PersistentBoardDiceRect;
  rightRect: PersistentBoardDiceRect;
  mode: 'hidden' | 'opening' | 'turn';
  throwFromSide: 'left' | 'right';
  die0Value: number;
  die0Used: boolean;
  die0Visible: boolean;
  die0Rolling: boolean;
  die0RollNonce: number;
  die1Value: number;
  die1Used: boolean;
  die1Visible: boolean;
  die1Rolling: boolean;
  die1RollNonce: number;
  doubleUsedMask: string; // e.g. '' or '0011'
  openingLeftLabel?: string;
  openingRightLabel?: string;
  diceStyle: DiceStyle;
  diceImageUrl?: string;
  diceFaceImages?: DiceFacesMap;
  diceSizePercent: number;
  diceAnimationType: DiceAnimationType;
  diceAnimationDurationMs: number;
  diceSeed?: number | null;
  moveSeq?: number;
}

const PersistentBoardDiceComponent: React.FC<PersistentBoardDiceProps> = ({
  leftRect,
  rightRect,
  mode,
  throwFromSide,
  die0Value,
  die0Used,
  die0Visible,
  die0Rolling,
  die0RollNonce,
  die1Value,
  die1Used,
  die1Visible,
  die1Rolling,
  die1RollNonce,
  doubleUsedMask,
  openingLeftLabel,
  openingRightLabel,
  diceStyle,
  diceImageUrl,
  diceFaceImages,
  diceSizePercent,
  diceAnimationType,
  diceAnimationDurationMs,
  diceSeed,
  moveSeq,
}) => {
  const carrierRefs = useRef<Array<HTMLDivElement | null>>([null, null]);
  const cubeRefs = useRef<Array<HTMLDivElement | null>>([null, null]);
  const shadowRefs = useRef<Array<HTMLDivElement | null>>([null, null]);
  const refSettersRef = useRef<
    Array<{
      carrier: (el: HTMLDivElement | null) => void;
      cube: (el: HTMLDivElement | null) => void;
      shadow: (el: HTMLDivElement | null) => void;
    }>
  >([]);
  const getRefSetters = (idx: number) => {
    let entry = refSettersRef.current[idx];
    if (!entry) {
      entry = {
        carrier: (el) => {
          carrierRefs.current[idx] = el;
        },
        cube: (el) => {
          cubeRefs.current[idx] = el;
        },
        shadow: (el) => {
          shadowRefs.current[idx] = el;
        },
      };
      refSettersRef.current[idx] = entry;
    }
    return entry;
  };

  const rafRef = useRef<Array<number | null>>([null, null]);
  const animStateRef = useRef<
    Array<{ rollKey: string; startTime: number; finished: boolean }>
  >([
    { rollKey: '', startTime: 0, finished: true },
    { rollKey: '', startTime: 0, finished: true },
  ]);
  const seedRef = useRef<Array<{ key: string; seed: number }>>([
    { key: '', seed: 11 },
    { key: '', seed: 29 },
  ]);
  const playedRollKeysRef = useRef<Array<string>>([]);
  const hasPlayedRollKey = (key: string) =>
    key.length > 0 && playedRollKeysRef.current.includes(key);
  const markPlayedRollKey = (key: string) => {
    if (!key) return;
    const list = playedRollKeysRef.current;
    if (list.includes(key)) return;
    list.push(key);
    if (list.length > 48) {
      list.splice(0, list.length - 48);
    }
  };

  const die0Rect =
    mode === 'opening' ? leftRect : throwFromSide === 'left' ? leftRect : rightRect;
  const die1Rect =
    mode === 'opening' ? rightRect : throwFromSide === 'left' ? leftRect : rightRect;

  const die0Side: 'left' | 'right' = mode === 'opening' ? 'left' : throwFromSide;
  const die1Side: 'left' | 'right' = mode === 'opening' ? 'right' : throwFromSide;

  const die0SizePx = useMemo(
    () =>
      computeScaledDieSizePx({
        containerWidthPx: die0Rect.width,
        containerHeightPx: die0Rect.height,
        diceSizePercent,
      }),
    [diceSizePercent, die0Rect.height, die0Rect.width]
  );

  const die1SizePx = useMemo(
    () =>
      computeScaledDieSizePx({
        containerWidthPx: die1Rect.width,
        containerHeightPx: die1Rect.height,
        diceSizePercent,
      }),
    [diceSizePercent, die1Rect.height, die1Rect.width]
  );

  const safeV0 = Math.max(1, Math.min(6, Math.round(die0Value) || 1));
  const safeV1 = Math.max(1, Math.min(6, Math.round(die1Value) || 1));

  const hasServerSeed =
    typeof diceSeed === 'number' && Number.isFinite(diceSeed) && diceSeed > 0;

  // Turn roll key stays stable across checker moves/undos (moveSeq changes on moves, diceSeed only on new rolls)
  const turnRollKey =
    mode === 'turn'
      ? hasServerSeed
        ? `turn-s${Math.round(diceSeed!)}-${safeV0}-${safeV1}`
        : `turn-${throwFromSide}-${die0RollNonce}-${safeV0}-${safeV1}`
      : '';
  // Opening dice stay independent so die 0 never jumps or replays when die 1 arrives
  const die0Key =
    mode === 'opening'
      ? `open0-${die0RollNonce}-${safeV0}`
      : mode === 'turn'
      ? turnRollKey
      : `hidden0-${safeV0}`;
  const die1Key =
    mode === 'opening'
      ? `open1-${die1RollNonce}-${safeV1}`
      : mode === 'turn'
      ? turnRollKey
      : `hidden1-${safeV1}`;

  if (seedRef.current[0].key !== die0Key) {
    seedRef.current[0] = {
      key: die0Key,
      seed:
        mode === 'turn' && hasServerSeed
          ? deriveDiceSeed(0, diceSeed, safeV0 * 7 + safeV1)
          : deriveDiceSeed(die0RollNonce, hasServerSeed ? diceSeed : moveSeq ?? 0, safeV0 * 13 + 1),
    };
  }
  if (seedRef.current[1].key !== die1Key) {
    seedRef.current[1] = {
      key: die1Key,
      seed:
        mode === 'turn' && hasServerSeed
          ? deriveDiceSeed(0, diceSeed, safeV0 * 7 + safeV1 + 97)
          : deriveDiceSeed(die1RollNonce, hasServerSeed ? diceSeed : moveSeq ?? 0, safeV1 * 17 + 2),
    };
  }
  const seed0 = seedRef.current[0].seed;
  const seed1 = seedRef.current[1].seed;

  const trajectories = useMemo(() => {
    if (mode === 'turn') {
      const pair = buildDiceThrowTrajectories({
        values: [safeV0, safeV1],
        containerWidthPx: die0Rect.width,
        containerHeightPx: die0Rect.height,
        dieSizePx: die0SizePx,
        animationType: diceAnimationType,
        throwFromSide,
        rng: createSeededRng(seed0),
      });
      return [pair[0], pair[1]] as const;
    }

    const t0 = buildDiceThrowTrajectories({
      values: [safeV0],
      containerWidthPx: die0Rect.width,
      containerHeightPx: die0Rect.height,
      dieSizePx: die0SizePx,
      animationType: diceAnimationType,
      throwFromSide: 'left',
      rng: createSeededRng(seed0),
    })[0];

    const t1 = buildDiceThrowTrajectories({
      values: [safeV1],
      containerWidthPx: die1Rect.width,
      containerHeightPx: die1Rect.height,
      dieSizePx: die1SizePx,
      animationType: diceAnimationType,
      throwFromSide: 'right',
      rng: createSeededRng(seed1),
    })[0];

    return [t0, t1] as const;
  }, [
    diceAnimationType,
    die0Rect.height,
    die0Rect.width,
    die0SizePx,
    die1Rect.height,
    die1Rect.width,
    die1SizePx,
    mode,
    safeV0,
    safeV1,
    seed0,
    seed1,
    throwFromSide,
  ]);

  const liveFlagsRef = useRef([
    { used: die0Used, visible: die0Visible },
    { used: die1Used, visible: die1Visible },
  ]);
  liveFlagsRef.current = [
    { used: die0Used, visible: die0Visible },
    { used: die1Used, visible: die1Visible },
  ];

  // Drive GPU-composited 3D roll animation independently per persistent die
  useLayoutEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const specs = [
      { idx: 0, rolling: die0Rolling, visible: die0Visible, key: die0Key, traj: trajectories[0] },
      { idx: 1, rolling: die1Rolling, visible: die1Visible, key: die1Key, traj: trajectories[1] },
    ];

    const durationMs = Math.max(400, Math.min(2500, Math.round(diceAnimationDurationMs)));

    for (const s of specs) {
      const existingRaf = rafRef.current[s.idx];
      if (existingRaf !== null) {
        window.cancelAnimationFrame(existingRaf);
        rafRef.current[s.idx] = null;
      }

      const applyProgress = (progress: number) => {
        const pose = sampleDiceTrajectory(s.traj, progress);
        const flags = liveFlagsRef.current[s.idx];
        applyPoseToElements(
          carrierRefs.current[s.idx] ?? null,
          cubeRefs.current[s.idx] ?? null,
          shadowRefs.current[s.idx] ?? null,
          pose,
          flags.used,
          s.traj.dieSizePx,
          flags.visible
        );
      };

      if (!s.visible || !s.rolling || prefersReducedMotion) {
        animStateRef.current[s.idx] = { rollKey: s.key, startTime: 0, finished: true };
        applyProgress(1);
        continue;
      }

      const playedId = `${s.idx}:${s.key}`;
      const anim = animStateRef.current[s.idx];
      if ((anim.rollKey === s.key && anim.finished) || hasPlayedRollKey(playedId)) {
        animStateRef.current[s.idx] = { rollKey: s.key, startTime: 0, finished: true };
        applyProgress(1);
        continue;
      }

      const startTime =
        anim.rollKey === s.key && anim.startTime > 0 ? anim.startTime : performance.now();
      animStateRef.current[s.idx] = { rollKey: s.key, startTime, finished: false };

      const initialProgress = Math.min(
        1,
        Math.max(0, (performance.now() - startTime) / durationMs)
      );
      applyProgress(initialProgress);
      if (initialProgress >= 1) {
        animStateRef.current[s.idx] = { rollKey: s.key, startTime, finished: true };
        markPlayedRollKey(playedId);
        continue;
      }

      const step = (now: number) => {
        const progress = Math.min(1, Math.max(0, (now - startTime) / durationMs));
        applyProgress(progress);
        if (progress < 1) {
          rafRef.current[s.idx] = window.requestAnimationFrame(step);
        } else {
          animStateRef.current[s.idx] = { rollKey: s.key, startTime, finished: true };
          markPlayedRollKey(playedId);
          rafRef.current[s.idx] = null;
        }
      };

      rafRef.current[s.idx] = window.requestAnimationFrame(step);
    }

    return () => {
      for (let i = 0; i < 2; i++) {
        const r = rafRef.current[i];
        if (r !== null) {
          window.cancelAnimationFrame(r);
          rafRef.current[i] = null;
        }
      }
    };
  }, [
    diceAnimationDurationMs,
    die0Key,
    die0Rolling,
    die0Visible,
    die1Key,
    die1Rolling,
    die1Visible,
    trajectories,
  ]);

  // Update used/visibility state immediately without restarting landed dice animation
  useEffect(() => {
    const entries = [
      { idx: 0, rolling: die0Rolling, used: die0Used, visible: die0Visible, traj: trajectories[0] },
      { idx: 1, rolling: die1Rolling, used: die1Used, visible: die1Visible, traj: trajectories[1] },
    ];
    for (const e of entries) {
      if (e.rolling && e.visible) continue;
      const pose = sampleDiceTrajectory(e.traj, 1);
      applyPoseToElements(
        carrierRefs.current[e.idx] ?? null,
        cubeRefs.current[e.idx] ?? null,
        shadowRefs.current[e.idx] ?? null,
        pose,
        e.used,
        e.traj.dieSizePx,
        e.visible
      );
    }
  }, [die0Rolling, die0Used, die0Visible, die1Rolling, die1Used, die1Visible, trajectories]);

  const setters0 = getRefSetters(0);
  const setters1 = getRefSetters(1);
  const activeTurnRect = throwFromSide === 'left' ? leftRect : rightRect;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-[25] overflow-visible"
      data-testid="persistent-dice-layer"
      data-dice-mode={mode}
    >
      {/* Semantic region marker preserving test selectors without remounting the dice */}
      {mode === 'turn' && (die0Visible || die1Visible) && (
        <div
          className="pointer-events-none absolute"
          data-testid={throwFromSide === 'left' ? 'board-dice-left' : 'board-dice-right'}
          style={{
            width: `${activeTurnRect.width}px`,
            height: `${activeTurnRect.height}px`,
            transform: `translate3d(${activeTurnRect.left.toFixed(2)}px, ${activeTurnRect.top.toFixed(2)}px, 0)`,
          }}
        >
          {doubleUsedMask.length === 4 && (
            <div
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[23%] inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-[var(--color-surface)]/80 border border-[var(--color-border-strong)]/80 shadow-md"
              aria-label="Ходы дубля"
              data-testid="dice-doubles-indicator"
            >
              {doubleUsedMask.split('').map((flag, i) => (
                <span
                  key={i}
                  className={`w-2 h-2 rounded-full transition-opacity ${
                    flag === '1'
                      ? 'bg-[var(--color-text-dim)]/45'
                      : 'bg-[var(--color-accent)] shadow-[0_0_4px_var(--color-accent-soft)]'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {mode === 'opening' && openingLeftLabel && (
        <div
          className="pointer-events-none absolute"
          data-testid="board-opening-die-left"
          style={{
            width: `${leftRect.width}px`,
            height: `${leftRect.height}px`,
            transform: `translate3d(${leftRect.left.toFixed(2)}px, ${leftRect.top.toFixed(2)}px, 0)`,
          }}
        >
          <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[23%] px-2 py-0.5 rounded bg-[#1b1008]/82 text-[10px] font-semibold text-[#ecdcc4] shadow">
            {openingLeftLabel}
          </span>
        </div>
      )}

      {mode === 'opening' && openingRightLabel && (
        <div
          className="pointer-events-none absolute"
          data-testid="board-opening-die-right"
          style={{
            width: `${rightRect.width}px`,
            height: `${rightRect.height}px`,
            transform: `translate3d(${rightRect.left.toFixed(2)}px, ${rightRect.top.toFixed(2)}px, 0)`,
          }}
        >
          <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[23%] px-2 py-0.5 rounded bg-[#1b1008]/82 text-[10px] font-semibold text-[#ecdcc4] shadow">
            {openingRightLabel}
          </span>
        </div>
      )}

      {/* Permanent Die 0 (never unmounts across rolls or turn switches) */}
      <div
        key="die-0-stage"
        className="dice-3d-stage pointer-events-none absolute top-0 left-0 overflow-visible"
        data-die-stage="die-0"
        data-die-side={die0Side}
        style={{
          width: `${die0Rect.width}px`,
          height: `${die0Rect.height}px`,
          transform: `translate3d(${die0Rect.left.toFixed(2)}px, ${die0Rect.top.toFixed(2)}px, 0)`,
        }}
      >
        <Die3DInstance
          key="die-0"
          dieId="die-0"
          value={safeV0}
          used={die0Used}
          dieSizePx={die0SizePx}
          diceStyle={diceStyle}
          diceImageUrl={diceImageUrl}
          diceFaceImages={diceFaceImages}
          diceAnimationType={diceAnimationType}
          rolling={die0Rolling && die0Visible}
          trajectory={trajectories[0]}
          carrierRef={setters0.carrier}
          cubeRef={setters0.cube}
          shadowRef={setters0.shadow}
        />
      </div>

      {/* Permanent Die 1 (never unmounts across rolls or turn switches) */}
      <div
        key="die-1-stage"
        className="dice-3d-stage pointer-events-none absolute top-0 left-0 overflow-visible"
        data-die-stage="die-1"
        data-die-side={die1Side}
        style={{
          width: `${die1Rect.width}px`,
          height: `${die1Rect.height}px`,
          transform: `translate3d(${die1Rect.left.toFixed(2)}px, ${die1Rect.top.toFixed(2)}px, 0)`,
        }}
      >
        <Die3DInstance
          key="die-1"
          dieId="die-1"
          value={safeV1}
          used={die1Used}
          dieSizePx={die1SizePx}
          diceStyle={diceStyle}
          diceImageUrl={diceImageUrl}
          diceFaceImages={diceFaceImages}
          diceAnimationType={diceAnimationType}
          rolling={die1Rolling && die1Visible}
          trajectory={trajectories[1]}
          carrierRef={setters1.carrier}
          cubeRef={setters1.cube}
          shadowRef={setters1.shadow}
        />
      </div>
    </div>
  );
};

export const PersistentBoardDice = React.memo(PersistentBoardDiceComponent);
PersistentBoardDice.displayName = 'PersistentBoardDice';

