import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DiceFramePose,
  DiceThrowTrajectory,
  buildDiceThrowTrajectories,
  computeScaledDieSizePx,
  createSeededRng,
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
  dieSizePx: number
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
    carrierEl.style.opacity = String(used ? pose.opacity * 0.44 : pose.opacity);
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
    shadowEl.style.opacity = String(
      used ? pose.shadowOpacity * 0.45 : pose.shadowOpacity
    );
  }
}

interface Die3DInstanceProps {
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

const Die3DInstance: React.FC<Die3DInstanceProps> = ({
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
  const [imgFailed, setImgFailed] = useState(false);
  const [failedFaces, setFailedFaces] = useState<Partial<Record<DiceFaceKey, boolean>>>({});

  useEffect(() => {
    setImgFailed(false);
    if (diceImageUrl) {
      preloadImageUrl(diceImageUrl);
    }
  }, [diceImageUrl]);

  useEffect(() => {
    setFailedFaces({});
    if (diceFaceImages) {
      for (const url of Object.values(diceFaceImages)) {
        if (url) preloadImageUrl(url);
      }
    }
  }, [diceFaceImages]);

  const hasPerFaceImages = Boolean(
    diceFaceImages && Object.values(diceFaceImages).some((v) => Boolean(v))
  );
  const useCustomImage = hasPerFaceImages || Boolean(diceImageUrl && !imgFailed);
  const mat = getDiceMaterial(diceStyle);
  const halfPx = dieSizePx / 2;
  const pipSizePx = Math.max(3.6, Math.round(dieSizePx * 0.195 * 10) / 10);

  const handleImageError = (faceKey?: DiceFaceKey) => {
    if (faceKey) {
      setFailedFaces((prev) => ({ ...prev, [faceKey]: true }));
      if (typeof console !== 'undefined') {
        console.warn('[skin:dice] Failed to load custom face image:', {
          face: faceKey,
          source: describeSkinImageSource(diceFaceImages?.[faceKey]),
        });
      }
      return;
    }
    setImgFailed(true);
    if (typeof console !== 'undefined') {
      console.warn('[skin:dice] Failed to load custom image, falling back to preset:', {
        source: describeSkinImageSource(diceImageUrl),
      });
    }
  };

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
            const dedicatedFaceUrl =
              diceFaceImages?.[faceKey] && !failedFaces[faceKey]
                ? diceFaceImages[faceKey]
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
                    onError={() => handleImageError(dedicatedFaceUrl ? faceKey : undefined)}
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
};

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

const Dice3DStage: React.FC<Dice3DStageProps> = ({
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
        return (
          <Die3DInstance
            key={idx}
            value={item.value}
            used={item.used}
            dieSizePx={dieSizePx}
            diceStyle={diceStyle}
            diceImageUrl={diceImageUrl}
            diceFaceImages={diceFaceImages}
            diceAnimationType={diceAnimationType}
            rolling={rolling}
            trajectory={traj}
            carrierRef={(el) => {
              carrierRefs.current[idx] = el;
            }}
            cubeRef={(el) => {
              cubeRefs.current[idx] = el;
            }}
            shadowRef={(el) => {
              shadowRefs.current[idx] = el;
            }}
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
};

export const DieFace: React.FC<DiceFaceProps> = ({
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
  const [imgFailed, setImgFailed] = useState(false);
  const faceKey = String(value) as DiceFaceKey;
  const dedicatedFaceUrl = diceFaceImages?.[faceKey];

  useEffect(() => {
    setImgFailed(false);
  }, [diceImageUrl, dedicatedFaceUrl]);

  // On-board opening roll die renders as a full 6-face 3D tumbling cube
  if (onBoard) {
    return (
      <Dice3DStage
        items={[{ value, used }]}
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
            setImgFailed(true);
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

export const DiceTray: React.FC<DiceTrayProps> = ({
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
  if (!dice) {
    return null;
  }

  const isDouble = dice[0] === dice[1];

  if (onBoard) {
    const items = isDouble
      ? [
          {
            value: diceSlots[0]?.value ?? dice[0],
            used: diceSlots.every((s) => s.used),
          },
          {
            value: diceSlots[1]?.value ?? dice[1],
            used: diceSlots.filter((s) => !s.used).length <= 1,
          },
        ]
      : diceSlots.slice(0, 2).map((slot) => ({
          value: slot.value,
          used: slot.used,
        }));

    return (
      <Dice3DStage
        items={items}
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
      {(isDouble
        ? [
            {
              value: diceSlots[0]?.value ?? dice[0],
              used: diceSlots.every((s) => s.used),
            },
            {
              value: diceSlots[1]?.value ?? dice[1],
              used: diceSlots.filter((s) => !s.used).length <= 1,
            },
          ]
        : diceSlots
      ).map((slot, idx) => (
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
