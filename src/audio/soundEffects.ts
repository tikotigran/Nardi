let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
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
  osc.frequency.exponentialRampToValueAtTime(Math.max(70, freq * 0.42), startTime + duration);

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

export function playDiceRollSound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const offsets = [0, 0.045, 0.095, 0.15, 0.21, 0.28];
  const freqs = [680, 820, 590, 910, 640, 520];

  offsets.forEach((offset, idx) => {
    const pitchJitter = 0.94 + Math.random() * 0.12;
    playWoodTap(
      ctx,
      now + offset,
      freqs[idx] * pitchJitter,
      idx < 3 ? 0.14 : 0.09,
      0.045
    );
  });
}

export function playCheckerMoveSound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const pitchJitter = 0.93 + Math.random() * 0.14;
  playWoodTap(ctx, now, 340 * pitchJitter, 0.2, 0.075);
}

export function playCheckerHitSound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  playWoodTap(ctx, now, 280, 0.26, 0.09);
  playWoodTap(ctx, now + 0.055, 480, 0.2, 0.08);
}

export function playBearOffSound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  playWoodTap(ctx, now, 420, 0.18, 0.08);

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(587.33, now + 0.02);
  osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.14);

  gain.gain.setValueAtTime(0.0001, now + 0.02);
  gain.gain.linearRampToValueAtTime(0.08, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now + 0.02);
  osc.stop(now + 0.24);
}

export function playNoMovesSound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  playWoodTap(ctx, now, 210, 0.14, 0.11);
}

export function playVictorySound(muted: boolean): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;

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
}
