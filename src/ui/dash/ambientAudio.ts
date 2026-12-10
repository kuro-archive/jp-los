/* Офлайн-синтезатор фонового эмбиента на Web Audio API (0 КБ внешних аудиофайлов).
 * Сцены: Дождь, Ветер, Винил Сёва, Ночной поезд + опция автозапуска с фокус-таймером. */

export type AmbientSound = 'off' | 'rain' | 'wind' | 'vinyl' | 'train';

export interface AmbientSceneDef {
  readonly id: AmbientSound;
  readonly label: string;
}

export const AMBIENT_SCENES: readonly AmbientSceneDef[] = [
  { id: 'rain', label: 'Дождь' },
  { id: 'wind', label: 'Ветер' },
  { id: 'vinyl', label: 'Винил' },
  { id: 'train', label: 'Поезд' },
  { id: 'off', label: 'Выкл' },
];

export interface AmbientSnapshot {
  readonly sound: AmbientSound;
  readonly lastSound: Exclude<AmbientSound, 'off'>;
  readonly volume: number;
  readonly autoWithTimer: boolean;
  readonly error: boolean;
}

const KEY_AUTO = 'jp-los:ambient:auto';
const KEY_LAST = 'jp-los:ambient:last';
const KEY_VOL = 'jp-los:ambient:vol';

function readAuto(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(KEY_AUTO) === '1';
  } catch {
    return false;
  }
}

function readLastSound(): Exclude<AmbientSound, 'off'> {
  if (typeof window === 'undefined') return 'rain';
  try {
    const raw = window.localStorage.getItem(KEY_LAST);
    if (raw === 'rain' || raw === 'wind' || raw === 'vinyl' || raw === 'train') return raw;
  } catch {
    /* ignore */
  }
  return 'rain';
}

function readVolume(): number {
  if (typeof window === 'undefined') return 0.22;
  try {
    const raw = Number(window.localStorage.getItem(KEY_VOL));
    if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
  } catch {
    /* ignore */
  }
  return 0.22;
}

function crossfadeLoop(samples: Float32Array, sampleRate: number, seamSec = 0.18): void {
  const seam = Math.min(Math.floor(sampleRate * seamSec), Math.floor(samples.length / 4));
  for (let i = 0; i < seam; i++) {
    const t = (i + 1) / (seam + 1);
    const tail = samples.length - seam + i;
    samples[tail] = (samples[tail] ?? 0) * (1 - t) + (samples[i] ?? 0) * t;
  }
}

export function fillRainBuffer(samples: Float32Array, sampleRate: number): void {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    samples[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  crossfadeLoop(samples, sampleRate, 0.18);
  const drops = Math.max(3, Math.round((samples.length / sampleRate) * 1.4));
  for (let d = 0; d < drops; d++) {
    const start = Math.floor(Math.random() * Math.max(1, samples.length - Math.floor(sampleRate * 0.12)));
    const length = Math.floor(sampleRate * (0.045 + Math.random() * 0.065));
    const amplitude = 0.035 + Math.random() * 0.025;
    const frequency = 420 + Math.random() * 380;
    for (let j = 0; j < length && start + j < samples.length; j++) {
      const t = j / sampleRate;
      const envelope = Math.sin((Math.PI * j) / length) ** 2 * Math.exp(-j / (length * 0.42));
      samples[start + j] = (samples[start + j] ?? 0) + Math.sin(2 * Math.PI * frequency * t) * amplitude * envelope;
    }
  }
}

export function fillWindBuffer(samples: Float32Array, sampleRate: number): void {
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = Math.random() * 2 - 1;
    prev = (prev + 0.04 * white) / 1.04;
    const swell = 0.72 + 0.28 * Math.sin((2 * Math.PI * i) / samples.length);
    samples[i] = prev * 2.6 * swell;
  }
  crossfadeLoop(samples, sampleRate, 0.25);
}

/** Тёплый аналоговый шум + редкий мягкий треск иглы пластинки (Сёва). */
export function fillVinylBuffer(samples: Float32Array, sampleRate: number): void {
  let b0 = 0;
  let b1 = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.992 * b0 + white * 0.035;
    b1 = 0.94 * b1 + white * 0.06;
    const hum = Math.sin((2 * Math.PI * 55 * i) / sampleRate) * 0.014;
    samples[i] = b0 * 0.9 + b1 * 0.18 + hum;
  }
  crossfadeLoop(samples, sampleRate, 0.15);
  // Мягкие короткие щелчки-пылинки
  const pops = Math.max(8, Math.round((samples.length / sampleRate) * 3.8));
  for (let p = 0; p < pops; p++) {
    const start = Math.floor(Math.random() * Math.max(1, samples.length - 64));
    const amp = (0.08 + Math.random() * 0.18) * (Math.random() < 0.5 ? 1 : -1);
    const len = 6 + Math.floor(Math.random() * 14);
    for (let j = 0; j < len && start + j < samples.length; j++) {
      const env = Math.exp(-j / (len * 0.35));
      samples[start + j] = (samples[start + j] ?? 0) + amp * env * (j % 2 === 0 ? 1 : -0.6);
    }
  }
}

/** Тихий гул ночного поезда + мягкий парный ритм стыков рельсов (тук-тук ... тук-тук). */
export function fillTrainBuffer(samples: Float32Array, sampleRate: number): void {
  let brown = 0;
  const durationSec = samples.length / sampleRate;
  const cycleSec = 1.6;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    const white = Math.random() * 2 - 1;
    brown = (brown + 0.025 * white) / 1.025;
    const drone =
      Math.sin(2 * Math.PI * 64 * t) * 0.035 +
      Math.sin(2 * Math.PI * 96 * t) * 0.018;
    const phase = (t % cycleSec) / cycleSec;
    const pulse1 = Math.exp(-(((phase - 0.12) / 0.032) ** 2));
    const pulse2 = Math.exp(-(((phase - 0.24) / 0.036) ** 2)) * 0.82;
    const clack = (pulse1 + pulse2) * (0.14 * brown + 0.045 * Math.sin(2 * Math.PI * 110 * t));
    const sway = 0.88 + 0.12 * Math.sin((2 * Math.PI * t) / Math.max(1, durationSec));
    samples[i] = (brown * 2.1 + drone + clack) * sway;
  }
  crossfadeLoop(samples, sampleRate, 0.22);
}

interface PlayingAudio {
  readonly context: AudioContext;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

const GAIN_SCALE: Readonly<Record<Exclude<AmbientSound, 'off'>, number>> = {
  rain: 0.42,
  wind: 0.72,
  vinyl: 0.55,
  train: 0.65,
};

let state: AmbientSnapshot = {
  sound: 'off',
  lastSound: readLastSound(),
  volume: readVolume(),
  autoWithTimer: readAuto(),
  error: false,
};

let playing: PlayingAudio | null = null;
let startedByTimer = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

export function getAmbientSnapshot(): AmbientSnapshot {
  return state;
}

export function subscribeAmbient(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function stopCurrent(): void {
  if (playing !== null) {
    try {
      playing.source.stop();
    } catch {
      /* already stopped */
    }
    void playing.context.close().catch(() => undefined);
    playing = null;
  }
}

export function setAmbientSound(next: AmbientSound, fromTimer = false): void {
  stopCurrent();
  startedByTimer = false;
  state = { ...state, sound: 'off', error: false };

  if (next === 'off') {
    emit();
    return;
  }

  state = { ...state, lastSound: next };
  try {
    window.localStorage.setItem(KEY_LAST, next);
  } catch {
    /* ignore */
  }

  let context: AudioContext | null = null;
  try {
    context = new AudioContext();
    const seconds = next === 'train' ? 4.8 : next === 'rain' ? 5 : next === 'vinyl' ? 4 : 3.6;
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
    const samples = buffer.getChannelData(0);

    if (next === 'rain') fillRainBuffer(samples, context.sampleRate);
    else if (next === 'wind') fillWindBuffer(samples, context.sampleRate);
    else if (next === 'vinyl') fillVinylBuffer(samples, context.sampleRate);
    else fillTrainBuffer(samples, context.sampleRate);

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value =
      next === 'rain' ? 1100 : next === 'wind' ? 320 : next === 'vinyl' ? 2400 : 260;

    const band = next === 'rain' ? context.createBiquadFilter() : null;
    if (band !== null) {
      band.type = 'bandpass';
      band.frequency.value = 600;
      band.Q.value = 0.6;
    }

    const gain = context.createGain();
    gain.gain.value = state.volume * GAIN_SCALE[next];

    source.connect(filter);
    if (band !== null) {
      filter.connect(band);
      band.connect(gain);
    } else {
      filter.connect(gain);
    }
    gain.connect(context.destination);
    source.start();

    const active: PlayingAudio = { context, source, gain };
    playing = active;
    startedByTimer = fromTimer;
    state = { ...state, sound: next, error: false };
    emit();

    void context.resume().catch(() => {
      if (playing !== active) return;
      stopCurrent();
      startedByTimer = false;
      state = { ...state, sound: 'off', error: true };
      emit();
    });
  } catch {
    if (context !== null) void context.close().catch(() => undefined);
    startedByTimer = false;
    state = { ...state, sound: 'off', error: true };
    emit();
  }
}

export function setAmbientVolume(nextVolume: number): void {
  const clamped = Math.max(0, Math.min(1, nextVolume));
  state = { ...state, volume: clamped };
  try {
    window.localStorage.setItem(KEY_VOL, String(Math.round(clamped * 100) / 100));
  } catch {
    /* ignore */
  }
  if (playing !== null && state.sound !== 'off') {
    playing.gain.gain.setTargetAtTime(
      clamped * GAIN_SCALE[state.sound],
      playing.context.currentTime,
      0.03,
    );
  }
  emit();
}

export function setAmbientAutoWithTimer(enabled: boolean): void {
  state = { ...state, autoWithTimer: enabled };
  try {
    window.localStorage.setItem(KEY_AUTO, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
  emit();
}

export function notifyFocusTimerStarted(): void {
  if (!state.autoWithTimer || state.sound !== 'off') return;
  setAmbientSound(state.lastSound, true);
}

export function notifyFocusTimerStopped(): void {
  if (!startedByTimer) return;
  setAmbientSound('off', false);
}
