import { isValidCheckerSoundUrl, isValidDiceSoundUrl } from '../game/boardTheme';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let activeDiceSoundUrl = '';
let activeCheckerSoundUrl = '';
let activeDiceDurationMs = 750;
let audioUnlockInitialized = false;
let lastDiceSoundAtMs = 0;
let lastCheckerSoundAtMs = 0;
let dicePlaySeq = 0;
let checkerPlaySeq = 0;
let activeDiceStopper: (() => void) | null = null;
let activeCheckerStopper: (() => void) | null = null;

const decodedAudioCache = new Map<string, AudioBuffer>();
const pendingDecodeMap = new Map<string, Promise<AudioBuffer | null>>();

function clampDiceDurationMs(ms?: number): number {
  const n = typeof ms === 'number' && Number.isFinite(ms) ? ms : activeDiceDurationMs;
  return Math.max(400, Math.min(2500, Math.round(n)));
}

export function stopActiveDiceSound(): void {
  dicePlaySeq += 1;
  if (activeDiceStopper) {
    try {
      activeDiceStopper();
    } catch {
      // Ignore cleanup errors
    }
    activeDiceStopper = null;
  }
}

function stopActiveCheckerHtmlAudio(): void {
  if (activeCheckerStopper) {
    try {
      activeCheckerStopper();
    } catch {
      // Ignore cleanup errors
    }
    activeCheckerStopper = null;
  }
}

export function setActiveDiceDurationMs(ms?: number | null): void {
  if (typeof ms === 'number' && Number.isFinite(ms)) {
    activeDiceDurationMs = clampDiceDurationMs(ms);
  }
}

export function getActiveDiceDurationMs(): number {
  return activeDiceDurationMs;
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ||
    null
  );
}

function getContext(): AudioContext | null {
  const Ctx = getAudioContextConstructor();
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function withRunningContext(ctx: AudioContext, playFn: () => void): void {
  if (ctx.state === 'running') {
    playFn();
    return;
  }
  try {
    const res = ctx.resume();
    if (res && typeof res.then === 'function') {
      res
        .then(() => {
          if (ctx.state === 'running') {
            playFn();
          }
        })
        .catch(() => {});
    }
  } catch {
    // Ignore autoplay errors before user gesture
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.35);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Unlocks WebAudio on iOS Safari, Android Chrome, and Telegram Mini App WKWebView.
 * Must be invoked synchronously inside a user gesture handler or via initAudioUnlock().
 */
export function unlockAudioNow(): void {
  const ctx = getContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const silent = ctx.createBuffer(1, 1, Math.max(8000, ctx.sampleRate || 22050));
    const src = ctx.createBufferSource();
    src.buffer = silent;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore autoplay errors before user interaction
  }
}

export function initAudioUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (audioUnlockInitialized) return () => {};
  audioUnlockInitialized = true;

  const handleGesture = () => {
    const needsResume = !audioCtx || audioCtx.state !== 'running';
    if (needsResume) {
      unlockAudioNow();
    }
    if (activeDiceSoundUrl && audioCtx && audioCtx.state === 'running') {
      void preloadCustomDiceSound(activeDiceSoundUrl);
    }
    if (activeCheckerSoundUrl && audioCtx && audioCtx.state === 'running') {
      void preloadCustomCheckerSound(activeCheckerSoundUrl);
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible' && audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  };

  window.addEventListener('pointerdown', handleGesture, {
    capture: true,
    passive: true,
  });
  window.addEventListener('touchstart', handleGesture, {
    capture: true,
    passive: true,
  });
  window.addEventListener('click', handleGesture, {
    capture: true,
    passive: true,
  });
  window.addEventListener('keydown', handleGesture, {
    capture: true,
    passive: true,
  });
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    window.removeEventListener('pointerdown', handleGesture, true);
    window.removeEventListener('touchstart', handleGesture, true);
    window.removeEventListener('click', handleGesture, true);
    window.removeEventListener('keydown', handleGesture, true);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    audioUnlockInitialized = false;
  };
}

export function setActiveDiceSoundUrl(url?: string | null): void {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  activeDiceSoundUrl =
    trimmed && isValidDiceSoundUrl(trimmed) ? trimmed : '';
  if (activeDiceSoundUrl && audioCtx && audioCtx.state === 'running') {
    void preloadCustomDiceSound(activeDiceSoundUrl);
  }
}

export function getActiveDiceSoundUrl(): string {
  return activeDiceSoundUrl;
}

export function setActiveCheckerSoundUrl(url?: string | null): void {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  activeCheckerSoundUrl =
    trimmed && isValidCheckerSoundUrl(trimmed) ? trimmed : '';
  if (activeCheckerSoundUrl && audioCtx && audioCtx.state === 'running') {
    void preloadCustomCheckerSound(activeCheckerSoundUrl);
  }
}

export function getActiveCheckerSoundUrl(): string {
  return activeCheckerSoundUrl;
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const base64 = dataUrl.slice(commaIdx + 1);
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return null;
  }
}

async function decodeCustomAudioBuffer(
  ctx: AudioContext,
  url: string
): Promise<AudioBuffer | null> {
  const cached = decodedAudioCache.get(url);
  if (cached) return cached;

  const existingPromise = pendingDecodeMap.get(url);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<AudioBuffer | null> => {
    try {
      let arrayBuffer: ArrayBuffer | null = null;
      if (url.toLowerCase().startsWith('data:audio/')) {
        arrayBuffer = dataUrlToArrayBuffer(url);
      } else if (typeof fetch === 'function') {
        const resp = await fetch(url, { mode: 'cors' });
        if (!resp.ok) return null;
        arrayBuffer = await resp.arrayBuffer();
      }
      if (!arrayBuffer) return null;
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
      if (decodedAudioCache.size > 6) {
        const firstKey = decodedAudioCache.keys().next().value;
        if (firstKey) decodedAudioCache.delete(firstKey);
      }
      decodedAudioCache.set(url, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      pendingDecodeMap.delete(url);
    }
  })();

  pendingDecodeMap.set(url, task);
  return task;
}

export async function preloadCustomDiceSound(url: string): Promise<boolean> {
  const trimmed = url.trim();
  if (!trimmed || !isValidDiceSoundUrl(trimmed)) return false;
  const ctx = getContext();
  if (!ctx) return false;
  const decoded = await decodeCustomAudioBuffer(ctx, trimmed);
  return Boolean(decoded);
}

export async function preloadCustomCheckerSound(url: string): Promise<boolean> {
  const trimmed = url.trim();
  if (!trimmed || !isValidCheckerSoundUrl(trimmed)) return false;
  const ctx = getContext();
  if (!ctx) return false;
  const decoded = await decodeCustomAudioBuffer(ctx, trimmed);
  return Boolean(decoded);
}

/**
 * Plays a decoded AudioBuffer for the exact requested duration:
 * - Loops seamlessly if the audio clip is shorter than durationMs
 * - Trims cleanly with a smooth fade-out right as the dice animation completes
 */
function playDecodedBufferForDuration(
  ctx: AudioContext,
  buffer: AudioBuffer,
  durationMs: number
): void {
  stopActiveDiceSound();

  const totalSec = clampDiceDurationMs(durationMs) / 1000;
  const fadeSec = Math.min(0.11, Math.max(0.045, totalSec * 0.16));
  const now = ctx.currentTime + 0.004;

  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buffer;

  if (buffer.duration > 0.06 && buffer.duration < totalSec - 0.02) {
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = buffer.duration;
  }

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.85, now + 0.015);
  gain.gain.setValueAtTime(0.85, Math.max(now + 0.02, now + totalSec - fadeSec));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + totalSec);

  src.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + totalSec + 0.02);

  let stopped = false;
  const stopFn = () => {
    if (stopped) return;
    stopped = true;
    try {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      src.stop(t + 0.05);
    } catch {
      // Already stopped
    }
  };

  activeDiceStopper = stopFn;
  src.onended = () => {
    if (activeDiceStopper === stopFn) {
      activeDiceStopper = null;
    }
  };
}

/**
 * Fallback HTMLAudioElement playback synchronized to durationMs:
 * loops if clip is shorter, smoothly fades out and pauses right at durationMs.
 */
function playHtmlAudioFallback(
  url: string,
  durationMs: number,
  onFailure: () => void
): void {
  if (typeof Audio === 'undefined') {
    onFailure();
    return;
  }
  stopActiveDiceSound();
  const totalMs = clampDiceDurationMs(durationMs);

  try {
    const audio = new Audio(url);
    audio.volume = 0.85;
    audio.loop = true;
    audio.preload = 'auto';

    let fadeIntervalId: number | null = null;
    let stopTimeoutId: number | null = null;
    let fadeStartTimeoutId: number | null = null;
    let stopped = false;

    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      if (fadeStartTimeoutId !== null) window.clearTimeout(fadeStartTimeoutId);
      if (fadeIntervalId !== null) window.clearInterval(fadeIntervalId);
      if (stopTimeoutId !== null) window.clearTimeout(stopTimeoutId);
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore
      }
      if (activeDiceStopper === cleanup) {
        activeDiceStopper = null;
      }
    };

    activeDiceStopper = cleanup;

    const fadeMs = Math.min(110, Math.round(totalMs * 0.16));
    const fadeStartMs = Math.max(40, totalMs - fadeMs);

    fadeStartTimeoutId = window.setTimeout(() => {
      const steps = 6;
      const stepMs = Math.max(12, Math.floor(fadeMs / steps));
      let step = 0;
      fadeIntervalId = window.setInterval(() => {
        step += 1;
        audio.volume = Math.max(0, 0.85 * (1 - step / steps));
        if (step >= steps && fadeIntervalId !== null) {
          window.clearInterval(fadeIntervalId);
          fadeIntervalId = null;
        }
      }, stepMs);
    }, fadeStartMs);

    stopTimeoutId = window.setTimeout(() => {
      cleanup();
    }, totalMs);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      void playPromise.catch(() => {
        cleanup();
        onFailure();
      });
    }
  } catch {
    onFailure();
  }
}

function playWoodTap(
  ctx: AudioContext,
  startTime: number,
  freq: number,
  gainPeak: number,
  duration: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, startTime);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(70, freq * 0.42),
    startTime + duration
  );

  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq * 1.4, startTime);
  filter.Q.setValueAtTime(2.2, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.01);
}

function playDiceImpact(
  ctx: AudioContext,
  masterOut: AudioNode,
  noise: AudioBuffer,
  startTime: number,
  intensity: number,
  woodBodyHz: number,
  clickHz: number,
  panValue: number
): void {
  const destination: AudioNode =
    typeof ctx.createStereoPanner === 'function'
      ? (() => {
          const panner = ctx.createStereoPanner();
          panner.pan.setValueAtTime(
            Math.max(-0.55, Math.min(0.55, panValue)),
            startTime
          );
          panner.connect(masterOut);
          return panner;
        })()
      : masterOut;

  // 1. Crisp acrylic/bone impact click transient (filtered noise burst)
  const clickSrc = ctx.createBufferSource();
  clickSrc.buffer = noise;
  const clickFilter = ctx.createBiquadFilter();
  clickFilter.type = 'bandpass';
  clickFilter.frequency.setValueAtTime(clickHz, startTime);
  clickFilter.Q.setValueAtTime(2.6, startTime);

  const clickGain = ctx.createGain();
  const clickDur = 0.014 + Math.random() * 0.008;
  clickGain.gain.setValueAtTime(0.0001, startTime);
  clickGain.gain.linearRampToValueAtTime(0.32 * intensity, startTime + 0.0018);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, startTime + clickDur);

  clickSrc.connect(clickFilter);
  clickFilter.connect(clickGain);
  clickGain.connect(destination);
  clickSrc.start(startTime, Math.random() * 0.2, clickDur + 0.01);

  // 2. Hardwood surface knock (high-mid wood resonance)
  const surfaceSrc = ctx.createBufferSource();
  surfaceSrc.buffer = noise;
  const surfaceFilter = ctx.createBiquadFilter();
  surfaceFilter.type = 'bandpass';
  surfaceFilter.frequency.setValueAtTime(woodBodyHz * 2.15, startTime);
  surfaceFilter.Q.setValueAtTime(5.2, startTime);

  const surfaceGain = ctx.createGain();
  const surfaceDur = 0.032 + Math.random() * 0.012;
  surfaceGain.gain.setValueAtTime(0.0001, startTime);
  surfaceGain.gain.linearRampToValueAtTime(
    0.26 * intensity,
    startTime + 0.0025
  );
  surfaceGain.gain.exponentialRampToValueAtTime(
    0.0001,
    startTime + surfaceDur
  );

  surfaceSrc.connect(surfaceFilter);
  surfaceFilter.connect(surfaceGain);
  surfaceGain.connect(destination);
  surfaceSrc.start(startTime, Math.random() * 0.2, surfaceDur + 0.01);

  // 3. Hollow wooden backgammon board cavity thump
  const bodyOsc = ctx.createOscillator();
  bodyOsc.type = 'triangle';
  bodyOsc.frequency.setValueAtTime(woodBodyHz, startTime);
  bodyOsc.frequency.exponentialRampToValueAtTime(
    Math.max(120, woodBodyHz * 0.52),
    startTime + 0.042
  );

  const bodyFilter = ctx.createBiquadFilter();
  bodyFilter.type = 'bandpass';
  bodyFilter.frequency.setValueAtTime(woodBodyHz * 1.15, startTime);
  bodyFilter.Q.setValueAtTime(3.0, startTime);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(0.18 * intensity, startTime + 0.003);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.048);

  bodyOsc.connect(bodyFilter);
  bodyFilter.connect(bodyGain);
  bodyGain.connect(destination);
  bodyOsc.start(startTime);
  bodyOsc.stop(startTime + 0.055);
}

/**
 * Realistic synthesized wooden backgammon dice throw dynamically paced to durationMs:
 * - Initial hand-shake/cup brush
 * - Continuous tumbling & wooden board bounces across the entire durationMs
 * - Natural settling taps right before the animation finishes with smooth fade-out
 */
export function playSynthesizedDiceRoll(
  ctx: AudioContext,
  durationMs: number = activeDiceDurationMs
): void {
  stopActiveDiceSound();

  const totalSec = clampDiceDurationMs(durationMs) / 1000;
  const fadeSec = Math.min(0.1, Math.max(0.045, totalSec * 0.14));
  const now = ctx.currentTime + 0.005;
  const noise = getNoiseBuffer(ctx);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(1.0, now);
  masterGain.gain.setValueAtTime(1.0, Math.max(now + 0.02, now + totalSec - fadeSec));
  masterGain.gain.exponentialRampToValueAtTime(0.0001, now + totalSec);
  masterGain.connect(ctx.destination);

  let stopped = false;
  const stopFn = () => {
    if (stopped) return;
    stopped = true;
    try {
      const t = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(t);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), t);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    } catch {
      // Ignore
    }
  };
  activeDiceStopper = stopFn;

  // Soft toss/cup rattle brush right before landing
  const brushSrc = ctx.createBufferSource();
  brushSrc.buffer = noise;
  const brushFilter = ctx.createBiquadFilter();
  brushFilter.type = 'bandpass';
  brushFilter.frequency.setValueAtTime(2100, now);
  brushFilter.Q.setValueAtTime(1.8, now);
  const brushGain = ctx.createGain();
  brushGain.gain.setValueAtTime(0.0001, now);
  brushGain.gain.linearRampToValueAtTime(0.055, now + 0.018);
  brushGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.062);
  brushSrc.connect(brushFilter);
  brushFilter.connect(brushGain);
  brushGain.connect(masterGain);
  brushSrc.start(now, Math.random() * 0.15, 0.07);

  // Schedule two interleaved dice trajectories spanning [0.02s .. totalSec - 0.045s]
  const usableSpan = Math.max(0.28, totalSec - 0.055);
  const scheduleDie = (offset: number, panBase: number, bodyBase: number, clickBase: number) => {
    let elapsed = offset;
    let stepIdx = 0;
    while (elapsed < usableSpan) {
      const progress = Math.min(1, elapsed / usableSpan);
      // Strong first impacts, rolling middle clatter, gentle settle near end
      const amp =
        stepIdx === 0
          ? 0.96
          : Math.max(0.12, 0.78 * Math.pow(1 - progress, 0.85) + 0.08 * Math.sin(stepIdx * 1.9));
      const pitch = 0.93 + Math.random() * 0.14;
      const bodyHz = (bodyBase + progress * 220) * pitch;
      const clickHz = (clickBase + progress * 900) * pitch;
      const jitter = (Math.random() - 0.5) * 0.012;
      playDiceImpact(
        ctx,
        masterGain,
        noise,
        Math.max(now, now + elapsed + jitter),
        amp,
        bodyHz,
        clickHz,
        panBase + (Math.random() - 0.5) * 0.16
      );
      // Spacing: crisp faster clatter mid-roll, slightly tighter settle ticks near end
      const gap =
        stepIdx === 0
          ? Math.min(0.115, 0.072 + usableSpan * 0.03)
          : progress < 0.72
          ? 0.068 + Math.random() * 0.048
          : 0.048 + Math.random() * 0.03;
      elapsed += gap;
      stepIdx += 1;
    }
  };

  scheduleDie(0.022, -0.2, 505, 3200);
  scheduleDie(0.058, 0.2, 470, 2950);

  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      if (activeDiceStopper === stopFn) {
        activeDiceStopper = null;
      }
    }, Math.round(totalSec * 1000) + 60);
  }
}

export function playDiceRollSound(
  muted: boolean,
  customSoundUrl?: string | null,
  options?: { bypassDedupe?: boolean; durationMs?: number }
): void {
  if (muted) return;

  const nowMs = Date.now();
  if (!options?.bypassDedupe && nowMs - lastDiceSoundAtMs < 180) {
    return;
  }
  lastDiceSoundAtMs = nowMs;

  const seq = ++dicePlaySeq;
  const resolvedDurationMs = clampDiceDurationMs(options?.durationMs);
  const resolvedUrl =
    typeof customSoundUrl === 'string'
      ? customSoundUrl.trim()
      : activeDiceSoundUrl;
  const ctx = getContext();

  if (resolvedUrl && isValidDiceSoundUrl(resolvedUrl)) {
    const fallbackToSynth = () => {
      if (seq !== dicePlaySeq) return;
      const fallbackCtx = getContext();
      if (fallbackCtx) {
        withRunningContext(fallbackCtx, () => {
          playSynthesizedDiceRoll(fallbackCtx, resolvedDurationMs);
        });
      }
    };

    if (ctx) {
      const cached = decodedAudioCache.get(resolvedUrl);
      if (cached) {
        withRunningContext(ctx, () => {
          playDecodedBufferForDuration(ctx, cached, resolvedDurationMs);
        });
        return;
      }

      void decodeCustomAudioBuffer(ctx, resolvedUrl).then((buffer) => {
        if (seq !== dicePlaySeq) return;
        if (buffer) {
          withRunningContext(ctx, () => {
            playDecodedBufferForDuration(ctx, buffer, resolvedDurationMs);
          });
        } else {
          playHtmlAudioFallback(resolvedUrl, resolvedDurationMs, fallbackToSynth);
        }
      });
      return;
    }

    playHtmlAudioFallback(resolvedUrl, resolvedDurationMs, fallbackToSynth);
    return;
  }

  if (!ctx) return;
  withRunningContext(ctx, () => {
    playSynthesizedDiceRoll(ctx, resolvedDurationMs);
  });
}

export function previewDiceRollSound(
  customSoundUrl?: string | null,
  durationMs?: number
): void {
  unlockAudioNow();
  playDiceRollSound(false, customSoundUrl ?? '', {
    bypassDedupe: true,
    durationMs: clampDiceDurationMs(durationMs),
  });
}

/**
 * Realistic wooden backgammon checker clack ("щёлк" о деревянную доску):
 * - Crisp hardwood click transient
 * - Warm wooden checker rim resonance
 * - Hollow wooden backgammon board thump
 */
function playWoodenCheckerClack(
  ctx: AudioContext,
  startTime: number,
  intensity = 1,
  pitchScale = 1
): void {
  const noise = getNoiseBuffer(ctx);

  // 1. Crisp hardwood contact snap ("щёлк")
  const snapSrc = ctx.createBufferSource();
  snapSrc.buffer = noise;
  const snapFilter = ctx.createBiquadFilter();
  snapFilter.type = 'bandpass';
  snapFilter.frequency.setValueAtTime(2750 * pitchScale, startTime);
  snapFilter.Q.setValueAtTime(3.1, startTime);

  const snapGain = ctx.createGain();
  snapGain.gain.setValueAtTime(0.0001, startTime);
  snapGain.gain.linearRampToValueAtTime(0.42 * intensity, startTime + 0.0018);
  snapGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.017);

  snapSrc.connect(snapFilter);
  snapFilter.connect(snapGain);
  snapGain.connect(ctx.destination);
  snapSrc.start(startTime, Math.random() * 0.2, 0.024);

  // 2. Hardwood checker rim resonance
  const rimSrc = ctx.createBufferSource();
  rimSrc.buffer = noise;
  const rimFilter = ctx.createBiquadFilter();
  rimFilter.type = 'bandpass';
  rimFilter.frequency.setValueAtTime(1260 * pitchScale, startTime);
  rimFilter.Q.setValueAtTime(5.4, startTime);

  const rimGain = ctx.createGain();
  rimGain.gain.setValueAtTime(0.0001, startTime);
  rimGain.gain.linearRampToValueAtTime(0.3 * intensity, startTime + 0.0025);
  rimGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.032);

  rimSrc.connect(rimFilter);
  rimFilter.connect(rimGain);
  rimGain.connect(ctx.destination);
  rimSrc.start(startTime, Math.random() * 0.2, 0.04);

  // 3. Hollow wooden board body thump
  const bodyOsc = ctx.createOscillator();
  bodyOsc.type = 'triangle';
  bodyOsc.frequency.setValueAtTime(375 * pitchScale, startTime);
  bodyOsc.frequency.exponentialRampToValueAtTime(
    Math.max(95, 165 * pitchScale),
    startTime + 0.045
  );

  const bodyFilter = ctx.createBiquadFilter();
  bodyFilter.type = 'bandpass';
  bodyFilter.frequency.setValueAtTime(420 * pitchScale, startTime);
  bodyFilter.Q.setValueAtTime(2.6, startTime);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(0.26 * intensity, startTime + 0.003);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.052);

  bodyOsc.connect(bodyFilter);
  bodyFilter.connect(bodyGain);
  bodyGain.connect(ctx.destination);
  bodyOsc.start(startTime);
  bodyOsc.stop(startTime + 0.06);
}

export function playSynthesizedCheckerLand(
  ctx: AudioContext,
  variant: 'normal' | 'hit' | 'bearoff' = 'normal'
): void {
  const now = ctx.currentTime + 0.002;
  const pitchJitter = 0.94 + Math.random() * 0.12;

  if (variant === 'hit') {
    playWoodenCheckerClack(ctx, now, 1.08, 0.96 * pitchJitter);
    playWoodenCheckerClack(ctx, now + 0.048, 0.72, 1.24 * pitchJitter);
    return;
  }

  if (variant === 'bearoff') {
    playWoodenCheckerClack(ctx, now, 0.95, 1.12 * pitchJitter);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now + 0.018);
    osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);

    gain.gain.setValueAtTime(0.0001, now + 0.018);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.036);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + 0.018);
    osc.stop(now + 0.2);
    return;
  }

  playWoodenCheckerClack(ctx, now, 1.0, pitchJitter);
}

function playDecodedOneShotBuffer(ctx: AudioContext, buffer: AudioBuffer): void {
  const now = ctx.currentTime + 0.002;
  const maxSec = Math.min(buffer.duration, 1.5);
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buffer;

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.9, now + 0.008);
  if (buffer.duration > 1.5) {
    gain.gain.setValueAtTime(0.9, now + maxSec - 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + maxSec);
  }

  src.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + maxSec + 0.02);
}

function playCheckerHtmlAudioFallback(url: string, onFailure: () => void): void {
  if (typeof Audio === 'undefined') {
    onFailure();
    return;
  }
  stopActiveCheckerHtmlAudio();
  try {
    const audio = new Audio(url);
    audio.volume = 0.9;
    audio.preload = 'auto';

    let stopped = false;
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore
      }
      if (activeCheckerStopper === cleanup) {
        activeCheckerStopper = null;
      }
    };

    activeCheckerStopper = cleanup;
    audio.onended = cleanup;

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      void playPromise.catch(() => {
        cleanup();
        onFailure();
      });
    }
  } catch {
    onFailure();
  }
}

export function playCheckerPlaceSound(
  muted: boolean,
  customSoundUrl?: string | null,
  options?: { variant?: 'normal' | 'hit' | 'bearoff'; bypassDedupe?: boolean }
): void {
  if (muted) return;

  const nowMs = Date.now();
  if (!options?.bypassDedupe && nowMs - lastCheckerSoundAtMs < 65) {
    return;
  }
  lastCheckerSoundAtMs = nowMs;

  const seq = ++checkerPlaySeq;
  const variant = options?.variant ?? 'normal';
  const resolvedUrl =
    typeof customSoundUrl === 'string'
      ? customSoundUrl.trim()
      : activeCheckerSoundUrl;
  const ctx = getContext();

  if (resolvedUrl && isValidCheckerSoundUrl(resolvedUrl)) {
    const fallbackToSynth = () => {
      if (seq !== checkerPlaySeq) return;
      const fallbackCtx = getContext();
      if (fallbackCtx) {
        withRunningContext(fallbackCtx, () => {
          playSynthesizedCheckerLand(fallbackCtx, variant);
        });
      }
    };

    if (ctx) {
      const cached = decodedAudioCache.get(resolvedUrl);
      if (cached) {
        withRunningContext(ctx, () => {
          playDecodedOneShotBuffer(ctx, cached);
        });
        return;
      }

      void decodeCustomAudioBuffer(ctx, resolvedUrl).then((buffer) => {
        if (seq !== checkerPlaySeq) return;
        if (buffer) {
          withRunningContext(ctx, () => {
            playDecodedOneShotBuffer(ctx, buffer);
          });
        } else {
          playCheckerHtmlAudioFallback(resolvedUrl, fallbackToSynth);
        }
      });
      return;
    }

    playCheckerHtmlAudioFallback(resolvedUrl, fallbackToSynth);
    return;
  }

  if (!ctx) return;
  withRunningContext(ctx, () => {
    playSynthesizedCheckerLand(ctx, variant);
  });
}

export function previewCheckerPlaceSound(customSoundUrl?: string | null): void {
  unlockAudioNow();
  playCheckerPlaceSound(false, customSoundUrl ?? '', {
    variant: 'normal',
    bypassDedupe: true,
  });
}

export function playCheckerMoveSound(muted: boolean): void {
  playCheckerPlaceSound(muted, undefined, { variant: 'normal' });
}

export function playCheckerHitSound(muted: boolean): void {
  playCheckerPlaceSound(muted, undefined, { variant: 'hit' });
}

export function playBearOffSound(muted: boolean): void {
  playCheckerPlaceSound(muted, undefined, { variant: 'bearoff' });
}

export function playNoMovesSound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  withRunningContext(ctx, () => {
    const now = ctx.currentTime;
    playWoodTap(ctx, now, 210, 0.14, 0.11);
  });
}

export function playVictorySound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  withRunningContext(ctx, () => {
    const now = ctx.currentTime;
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const start = now + i * 0.09;
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.58);
    });
  });
}
