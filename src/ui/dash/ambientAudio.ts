/* Живой офлайн-движок фоновых эмбиентов на Web Audio API (0 КБ внешних файлов).
 * 6 контрастных стерео-сцен с событийным синтезом в реальном времени:
 * Дождь (капли и далёкий гром), Камин (очаг и искры), Поезд (ритм стыков двух тележек),
 * Фурин (бриз и японский стеклянный колокольчик 風鈴), Сад (ручей и бамбук сиси-одоси),
 * Lo-Fi (тёплое электропиано Rhodes и мягкий винил). */

export type ActiveAmbientSound = 'rain' | 'fire' | 'train' | 'furin' | 'garden' | 'lofi';
export type AmbientSound = 'off' | ActiveAmbientSound;

export interface AmbientSceneDef {
  readonly id: AmbientSound;
  readonly label: string;
  readonly desc: string;
}

export const ACTIVE_AMBIENT_SCENES: readonly (AmbientSceneDef & { readonly id: ActiveAmbientSound })[] = [
  { id: 'rain', label: 'Дождь', desc: 'Капли по стеклу, мягкий ливень и редкий далёкий гром' },
  { id: 'fire', label: 'Камин', desc: 'Тёплое пламя очага и живое потрескивание дров' },
  { id: 'train', label: 'Поезд', desc: 'Ночной экспресс и парный стук колёс по стыкам' },
  { id: 'furin', label: 'Фурин', desc: 'Вечерний бриз и стеклянный колокольчик 風鈴' },
  { id: 'garden', label: 'Сад', desc: 'Журчащий ручей и бамбук сиси-одоси 鹿威し' },
  { id: 'lofi', label: 'Lo-Fi', desc: 'Тёплые аккорды Rhodes и деликатный винил' },
];

export const AMBIENT_SCENES: readonly AmbientSceneDef[] = [
  ...ACTIVE_AMBIENT_SCENES,
  { id: 'off', label: 'Выкл', desc: 'Тишина' },
];

/** Гамма японского колокольчика фурин (Хирадзёси, D-минор / пентатоника). */
export const FURIN_SCALE_HZ: readonly number[] = [
  587.33, // D5
  622.25, // Eb5
  783.99, // G5
  880.0,  // A5
  932.33, // Bb5
  1174.66, // D6
  1567.98, // G6
];

/** Парный ритм стыков двух тележек ночного поезда (в секундах внутри такта). */
export const TRAIN_BOGIE_OFFSETS_SEC: readonly number[] = [0, 0.19, 0.56, 0.75];

/** Тёплая джазовая прогрессия аккордов для сцены Lo-Fi (Гц). */
export const LOFI_CHORDS: readonly (readonly number[])[] = [
  [146.83, 220.0, 277.18, 329.63, 369.99], // Dmaj9
  [123.47, 185.0, 220.0, 277.18, 293.66],  // Bm9
  [98.0, 146.83, 185.0, 220.0, 246.94],    // Gmaj9
  [110.0, 164.81, 196.0, 246.94, 293.66],  // A13sus4
  [146.83, 220.0, 277.18, 329.63, 440.0],  // Dmaj9 (open)
  [130.81, 196.0, 246.94, 293.66, 329.63], // Cmaj9 (color lift)
];

const LOFI_MELODY_HZ: readonly number[] = [440.0, 493.88, 554.37, 587.33, 659.25, 739.99];

export interface AmbientSnapshot {
  readonly sound: AmbientSound;
  readonly lastSound: ActiveAmbientSound;
  readonly volume: number;
  readonly autoWithTimer: boolean;
  readonly error: boolean;
}

const KEY_AUTO = 'jp-los:ambient:auto';
const KEY_LAST = 'jp-los:ambient:last';
const KEY_VOL = 'jp-los:ambient:vol';

/** Нормализует и мягко мигрирует старые идентификаторы сцен ('wind' → 'furin', 'vinyl' → 'lofi'). */
export function normalizeAmbientSound(raw: string | null | undefined): ActiveAmbientSound {
  if (raw === 'rain' || raw === 'fire' || raw === 'train' || raw === 'furin' || raw === 'garden' || raw === 'lofi') {
    return raw;
  }
  if (raw === 'wind') return 'furin';
  if (raw === 'vinyl') return 'lofi';
  return 'rain';
}

function readAuto(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(KEY_AUTO) === '1';
  } catch {
    return false;
  }
}

function readLastSound(): ActiveAmbientSound {
  if (typeof window === 'undefined') return 'rain';
  try {
    return normalizeAmbientSound(window.localStorage.getItem(KEY_LAST));
  } catch {
    return 'rain';
  }
}

function readVolume(): number {
  if (typeof window === 'undefined') return 0.36;
  try {
    const raw = Number(window.localStorage.getItem(KEY_VOL));
    if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
  } catch {
    /* ignore */
  }
  return 0.36;
}

function crossfadeLoop(samples: Float32Array, sampleRate: number, seamSec = 0.25): void {
  const seam = Math.min(Math.floor(sampleRate * seamSec), Math.floor(samples.length / 4));
  for (let i = 0; i < seam; i++) {
    const t = (i + 1) / (seam + 1);
    const tail = samples.length - seam + i;
    samples[tail] = (samples[tail] ?? 0) * (1 - t) + (samples[i] ?? 0) * t;
  }
}

function fillPinkChannel(samples: Float32Array, sampleRate: number): void {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const val = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    samples[i] = Math.max(-0.98, Math.min(0.98, val));
    b6 = white * 0.115926;
  }
  crossfadeLoop(samples, sampleRate, 0.25);
}

function fillBrownChannel(samples: Float32Array, sampleRate: number): void {
  let acc = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = Math.random() * 2 - 1;
    acc = (acc + 0.03 * white) / 1.03;
    samples[i] = Math.max(-0.98, Math.min(0.98, acc * 2.8));
  }
  crossfadeLoop(samples, sampleRate, 0.28);
}

/** Заполняет некоррелированные L/R каналы чистым стерео-шумом (pink или brown) с бесшовной петлёй. */
export function fillStereoNoiseBuffer(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  color: 'pink' | 'brown' = 'pink',
): void {
  if (color === 'brown') {
    fillBrownChannel(left, sampleRate);
    fillBrownChannel(right, sampleRate);
  } else {
    fillPinkChannel(left, sampleRate);
    fillPinkChannel(right, sampleRate);
  }
}

function createStereoNoiseAudioBuffer(
  ctx: AudioContext,
  seconds: number,
  color: 'pink' | 'brown',
): AudioBuffer {
  const len = Math.max(1024, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
  fillStereoNoiseBuffer(buffer.getChannelData(0), buffer.getChannelData(1), ctx.sampleRate, color);
  return buffer;
}

function createShortWhiteNoiseBuffer(ctx: AudioContext, seconds = 1.0): AudioBuffer {
  const len = Math.max(512, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function connectWithPan(
  ctx: AudioContext,
  source: AudioNode,
  dest: AudioNode,
  panValue: number,
): void {
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, panValue));
    source.connect(panner);
    panner.connect(dest);
  } else {
    source.connect(dest);
  }
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

interface SceneRuntime {
  readonly context: AudioContext;
  readonly masterGain: GainNode;
  readonly sound: ActiveAmbientSound;
  readonly stop: () => void;
}

const MASTER_GAIN_SCALE: Readonly<Record<ActiveAmbientSound, number>> = {
  rain: 0.78,
  fire: 0.92,
  train: 0.85,
  furin: 0.86,
  garden: 0.88,
  lofi: 0.82,
};

interface SceneBuilderCtx {
  readonly ctx: AudioContext;
  readonly bus: GainNode;
  readonly whiteBuf: AudioBuffer;
  readonly isAlive: () => boolean;
  readonly schedule: (delayMs: number, fn: () => void) => void;
  readonly trackNode: (node: AudioScheduledSourceNode) => void;
}

/* ── 1. ДОЖДЬ: воздушный стерео-ливень + отдельные капли по стеклу + редкий далёкий гром ── */
function startRainScene(s: SceneBuilderCtx): void {
  const { ctx, bus, whiteBuf } = s;

  // Мягкий стерео-ливень (без «глухой ваты»)
  const bed = ctx.createBufferSource();
  bed.buffer = createStereoNoiseAudioBuffer(ctx, 6.0, 'pink');
  bed.loop = true;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 320;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 4200;

  const air = ctx.createBiquadFilter();
  air.type = 'peaking';
  air.frequency.value = 1550;
  air.Q.value = 0.8;
  air.gain.value = 2.5;

  const bedGain = ctx.createGain();
  bedGain.gain.value = 0.24;

  // Плавное «дыхание» интенсивности дождя
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.085;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.045;
  lfo.connect(lfoGain);
  lfoGain.connect(bedGain.gain);

  bed.connect(hp);
  hp.connect(lp);
  lp.connect(air);
  air.connect(bedGain);
  bedGain.connect(bus);

  s.trackNode(bed);
  s.trackNode(lfo);
  bed.start();
  lfo.start();

  // Живые отдельные капли в стерео-пространстве
  const triggerDrop = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime;
    const pan = rand(-0.88, 0.88);
    const bright = Math.random() < 0.65;

    // Короткий всплеск капли
    const splash = ctx.createBufferSource();
    splash.buffer = whiteBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = bright ? rand(2100, 4800) : rand(1100, 2100);
    bp.Q.value = rand(3.0, 5.5);

    const env = ctx.createGain();
    const dur = rand(0.014, 0.036);
    const amp = rand(0.07, 0.19);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    splash.connect(bp);
    bp.connect(env);
    connectWithPan(ctx, env, bus, pan);
    splash.start(now, rand(0, 0.6), dur + 0.02);

    // Резонансный капельный «блик» (часть капель попадает по стеклу/луже)
    if (Math.random() < 0.55) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f0 = rand(950, 2600);
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * rand(1.16, 1.38), now + 0.045);

      const pEnv = ctx.createGain();
      const pAmp = rand(0.025, 0.068);
      pEnv.gain.setValueAtTime(0.0001, now);
      pEnv.gain.linearRampToValueAtTime(pAmp, now + 0.004);
      pEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      osc.connect(pEnv);
      connectWithPan(ctx, pEnv, bus, pan);
      osc.start(now);
      osc.stop(now + 0.065);
    }

    s.schedule(rand(85, 290), triggerDrop);
  };

  // Редкий мягкий далёкий гром
  const triggerThunder = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = createStereoNoiseAudioBuffer(ctx, 4.5, 'brown');

    const thLp = ctx.createBiquadFilter();
    thLp.type = 'lowpass';
    thLp.frequency.setValueAtTime(115, now);
    thLp.frequency.exponentialRampToValueAtTime(52, now + 4.0);

    const thEnv = ctx.createGain();
    thEnv.gain.setValueAtTime(0.0001, now);
    thEnv.gain.linearRampToValueAtTime(0.24, now + 0.9);
    thEnv.gain.linearRampToValueAtTime(0.15, now + 1.8);
    thEnv.gain.exponentialRampToValueAtTime(0.0001, now + 4.3);

    noise.connect(thLp);
    thLp.connect(thEnv);
    connectWithPan(ctx, thEnv, bus, rand(-0.45, 0.45));
    noise.start(now);
    noise.stop(now + 4.4);

    s.schedule(rand(17_000, 29_000), triggerThunder);
  };

  s.schedule(60, triggerDrop);
  s.schedule(180, triggerDrop);
  s.schedule(rand(7000, 14_000), triggerThunder);
}

/* ── 2. КАМИН: тёплое дыхание очага + живые стерео-искры и треск древесины ── */
function startFireScene(s: SceneBuilderCtx): void {
  const { ctx, bus, whiteBuf } = s;

  // Тёплое низкое пламя (не шипение, а мягкое тепло огня)
  const flame = ctx.createBufferSource();
  flame.buffer = createStereoNoiseAudioBuffer(ctx, 5.5, 'brown');
  flame.loop = true;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 175;

  const warmth = ctx.createBiquadFilter();
  warmth.type = 'peaking';
  warmth.frequency.value = 92;
  warmth.Q.value = 1.1;
  warmth.gain.value = 4.5;

  const flameGain = ctx.createGain();
  flameGain.gain.value = 0.34;

  // Органическая модуляция колебания пламени
  const flutter1 = ctx.createOscillator();
  flutter1.frequency.value = 0.42;
  const flGain1 = ctx.createGain();
  flGain1.gain.value = 0.08;
  flutter1.connect(flGain1);
  flGain1.connect(flameGain.gain);

  const flutter2 = ctx.createOscillator();
  flutter2.frequency.value = 1.13;
  const flGain2 = ctx.createGain();
  flGain2.gain.value = 38;
  flutter2.connect(flGain2);
  flGain2.connect(lp.frequency);

  flame.connect(lp);
  lp.connect(warmth);
  warmth.connect(flameGain);
  flameGain.connect(bus);

  s.trackNode(flame);
  s.trackNode(flutter1);
  s.trackNode(flutter2);
  flame.start();
  flutter1.start();
  flutter2.start();

  const firePop = (at: number, pan: number, intensity: number): void => {
    const src = ctx.createBufferSource();
    src.buffer = whiteBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = rand(2300, 6500);
    bp.Q.value = rand(2.8, 6.2);

    const env = ctx.createGain();
    const dur = rand(0.005, 0.017);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(intensity, at + 0.0012);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);

    src.connect(bp);
    bp.connect(env);
    connectWithPan(ctx, env, bus, pan);
    src.start(at, rand(0, 0.7), dur + 0.01);
  };

  // Кластеры искр и треска дров
  const triggerCrackle = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime;
    const pan = rand(-0.78, 0.78);
    const cluster = Math.random() < 0.38 ? (Math.random() < 0.5 ? 2 : 3) : 1;

    for (let k = 0; k < cluster; k++) {
      firePop(now + k * rand(0.018, 0.055), pan + rand(-0.12, 0.12), rand(0.22, 0.52));
    }

    // Более глубокий древесный щелчок полена
    if (Math.random() < 0.24) {
      const snap = ctx.createBufferSource();
      snap.buffer = whiteBuf;
      const woodBp = ctx.createBiquadFilter();
      woodBp.type = 'bandpass';
      woodBp.frequency.value = rand(580, 1250);
      woodBp.Q.value = 5.5;

      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0001, now);
      sEnv.gain.linearRampToValueAtTime(rand(0.18, 0.34), now + 0.002);
      sEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

      snap.connect(woodBp);
      woodBp.connect(sEnv);
      connectWithPan(ctx, sEnv, bus, pan);
      snap.start(now, rand(0, 0.6), 0.05);
    }

    s.schedule(rand(85, 390), triggerCrackle);
  };

  s.schedule(40, triggerCrackle);
  s.schedule(160, triggerCrackle);
}

/* ── 3. ПОЕЗД: ночной экспресс + отчётливый парный стук двух тележек (та-дак … та-дак) ── */
function startTrainScene(s: SceneBuilderCtx): void {
  const { ctx, bus, whiteBuf } = s;

  // Ровный мягкий гул вагона
  const cabin = ctx.createBufferSource();
  cabin.buffer = createStereoNoiseAudioBuffer(ctx, 6.0, 'brown');
  cabin.loop = true;

  const cabinLp = ctx.createBiquadFilter();
  cabinLp.type = 'lowpass';
  cabinLp.frequency.value = 185;

  const cabinGain = ctx.createGain();
  cabinGain.gain.value = 0.28;

  // Плавное покачивание вагона
  const sway = ctx.createOscillator();
  sway.frequency.value = 0.24;
  const swayGain = ctx.createGain();
  swayGain.gain.value = 0.04;
  sway.connect(swayGain);
  swayGain.connect(cabinGain.gain);

  cabin.connect(cabinLp);
  cabinLp.connect(cabinGain);
  cabinGain.connect(bus);

  // Тихий бархатный гул тягового мотора (62 Гц + 124 Гц)
  const hum = ctx.createOscillator();
  hum.type = 'sine';
  hum.frequency.value = 62;
  const humGain = ctx.createGain();
  humGain.gain.value = 0.045;
  hum.connect(humGain);
  humGain.connect(bus);

  s.trackNode(cabin);
  s.trackNode(sway);
  s.trackNode(hum);
  cabin.start();
  sway.start();
  hum.start();

  const strikeRailJoint = (at: number, weight: number, pan: number): void => {
    // 1. Тяжёлый низкочастотный удар колеса о стык
    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(128, at);
    thump.frequency.exponentialRampToValueAtTime(52, at + 0.085);

    const thEnv = ctx.createGain();
    thEnv.gain.setValueAtTime(0.0001, at);
    thEnv.gain.linearRampToValueAtTime(0.24 * weight, at + 0.005);
    thEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.095);

    thump.connect(thEnv);
    connectWithPan(ctx, thEnv, bus, pan);
    thump.start(at);
    thump.stop(at + 0.11);

    // 2. Узнаваемый металлический щелчок рельса (средние + верхние обертоны)
    const clack = ctx.createBufferSource();
    clack.buffer = whiteBuf;

    const midRail = ctx.createBiquadFilter();
    midRail.type = 'bandpass';
    midRail.frequency.value = 490;
    midRail.Q.value = 3.2;

    const hiRail = ctx.createBiquadFilter();
    hiRail.type = 'bandpass';
    hiRail.frequency.value = 1480;
    hiRail.Q.value = 4.8;

    const cEnv = ctx.createGain();
    cEnv.gain.setValueAtTime(0.0001, at);
    cEnv.gain.linearRampToValueAtTime(0.22 * weight, at + 0.004);
    cEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.068);

    const hiEnv = ctx.createGain();
    hiEnv.gain.setValueAtTime(0.0001, at);
    hiEnv.gain.linearRampToValueAtTime(0.095 * weight, at + 0.003);
    hiEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.038);

    clack.connect(midRail);
    midRail.connect(cEnv);
    connectWithPan(ctx, cEnv, bus, pan);

    clack.connect(hiRail);
    hiRail.connect(hiEnv);
    connectWithPan(ctx, hiEnv, bus, pan);

    clack.start(at, rand(0, 0.5), 0.09);
  };

  // Цикл стыков рельсов каждые ~1.62 сек
  const scheduleCadence = (): void => {
    if (!s.isAlive()) return;
    const base = ctx.currentTime + 0.04;
    const weights = [1.0, 0.84, 0.72, 0.62];
    const pans = [-0.22, 0.22, -0.15, 0.15];
    TRAIN_BOGIE_OFFSETS_SEC.forEach((offset, idx) => {
      strikeRailJoint(base + offset, weights[idx] ?? 0.75, pans[idx] ?? 0);
    });
    s.schedule(rand(1560, 1700), scheduleCadence);
  };

  // Редкий мягкий «вжух» проходящей платформы или моста
  const scheduleWhoosh = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime;
    const wSrc = ctx.createBufferSource();
    wSrc.buffer = createStereoNoiseAudioBuffer(ctx, 2.2, 'pink');

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(220, now);
    bp.frequency.exponentialRampToValueAtTime(680, now + 0.75);
    bp.frequency.exponentialRampToValueAtTime(190, now + 1.9);

    const wEnv = ctx.createGain();
    wEnv.gain.setValueAtTime(0.0001, now);
    wEnv.gain.linearRampToValueAtTime(0.14, now + 0.65);
    wEnv.gain.exponentialRampToValueAtTime(0.0001, now + 2.0);

    wSrc.connect(bp);
    bp.connect(wEnv);
    connectWithPan(ctx, wEnv, bus, rand(-0.45, 0.45));
    wSrc.start(now);
    wSrc.stop(now + 2.05);

    s.schedule(rand(12_000, 21_000), scheduleWhoosh);
  };

  s.schedule(120, scheduleCadence);
  s.schedule(rand(6000, 11_000), scheduleWhoosh);
}

/* ── 4. ФУРИН: живой переливающийся бриз + хрустальный японский колокольчик 風鈴 ── */
function startFurinScene(s: SceneBuilderCtx): void {
  const { ctx, bus } = s;

  // Два стерео-потока ветра с плавающими резонансными фильтрами в противофазе
  const makeWindVoice = (pan: number, baseFreq: number, lfoRate: number): void => {
    const src = ctx.createBufferSource();
    src.buffer = createStereoNoiseAudioBuffer(ctx, 6.0, 'pink');
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = baseFreq;
    bp.Q.value = 2.6;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = lfoRate;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 190;
    lfo.connect(lfoDepth);
    lfoDepth.connect(bp.frequency);

    const vGain = ctx.createGain();
    vGain.gain.value = 0.14;

    const swell = ctx.createOscillator();
    swell.frequency.value = lfoRate * 0.72;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.065;
    swell.connect(swellDepth);
    swellDepth.connect(vGain.gain);

    src.connect(bp);
    bp.connect(vGain);
    connectWithPan(ctx, vGain, bus, pan);

    s.trackNode(src);
    s.trackNode(lfo);
    s.trackNode(swell);
    src.start();
    lfo.start();
    swell.start();
  };

  makeWindVoice(-0.55, 410, 0.11);
  makeWindVoice(0.55, 510, 0.145);

  const ringGlassChime = (at: number, freq: number, pan: number, amp: number): void => {
    // Основной стеклянный тон + характерный стеклянный обертон 2.756× + лёгкий блеск 5.4×
    const partials: readonly [number, number, number][] = [
      [1.0, amp, 2.7],
      [2.756, amp * 0.36, 1.35],
      [5.404, amp * 0.11, 0.45],
    ];
    for (const [ratio, gainVal, decay] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * ratio, at);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.linearRampToValueAtTime(gainVal, at + 0.007);
      env.gain.exponentialRampToValueAtTime(0.0001, at + decay);

      osc.connect(env);
      connectWithPan(ctx, env, bus, pan);
      osc.start(at);
      osc.stop(at + decay + 0.05);
    }
  };

  const triggerChimeGust = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime + 0.03;
    const notes = Math.random() < 0.45 ? 2 : Math.random() < 0.2 ? 3 : 1;
    let offset = 0;
    for (let i = 0; i < notes; i++) {
      const note = FURIN_SCALE_HZ[Math.floor(Math.random() * FURIN_SCALE_HZ.length)] ?? 783.99;
      ringGlassChime(now + offset, note, rand(-0.62, 0.62), rand(0.085, 0.145));
      offset += rand(0.22, 0.62);
    }
    s.schedule(rand(2100, 4800), triggerChimeGust);
  };

  s.schedule(260, triggerChimeGust);
}

/* ── 5. САД: журчащий ручей (водные пузырьки) + бамбук сиси-одоси 鹿威し + далёкая чаша ── */
function startGardenScene(s: SceneBuilderCtx): void {
  const { ctx, bus, whiteBuf } = s;

  // Деликатное журчание воды по камням
  const stream = ctx.createBufferSource();
  stream.buffer = createStereoNoiseAudioBuffer(ctx, 5.5, 'pink');
  stream.loop = true;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 480;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2300;

  const stGain = ctx.createGain();
  stGain.gain.value = 0.14;

  stream.connect(hp);
  hp.connect(lp);
  lp.connect(stGain);
  stGain.connect(bus);

  s.trackNode(stream);
  stream.start();

  // Живые пузырьки ручья (восходящий pitch-sweep — естественная акустика ручья)
  const triggerBubble = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const startHz = rand(460, 980);
    const dur = rand(0.036, 0.078);
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(startHz * rand(1.45, 1.85), now + dur);

    const env = ctx.createGain();
    const peak = rand(0.032, 0.075);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(env);
    connectWithPan(ctx, env, bus, rand(-0.82, 0.82));
    osc.start(now);
    osc.stop(now + dur + 0.015);

    s.schedule(rand(110, 340), triggerBubble);
  };

  // Бамбуковый сиси-одоси (鹿威し): полый деревянный удар о камень + тихий отскок
  const bambooKnock = (at: number, scale: number): void => {
    // Два резонансных форманта полого бамбука
    const formants: readonly [number, number, number][] = [
      [335, 0.24 * scale, 0.19],
      [710, 0.13 * scale, 0.12],
    ];
    for (const [hz, amp, decay] of formants) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz * 1.04, at);
      osc.frequency.exponentialRampToValueAtTime(hz, at + 0.03);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.linearRampToValueAtTime(amp, at + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, at + decay);

      osc.connect(env);
      connectWithPan(ctx, env, bus, 0.18);
      osc.start(at);
      osc.stop(at + decay + 0.02);
    }

    // Короткий щелчок касания дерева о камень
    const tap = ctx.createBufferSource();
    tap.buffer = whiteBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 5.0;

    const tEnv = ctx.createGain();
    tEnv.gain.setValueAtTime(0.0001, at);
    tEnv.gain.linearRampToValueAtTime(0.22 * scale, at + 0.002);
    tEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.025);

    tap.connect(bp);
    bp.connect(tEnv);
    connectWithPan(ctx, tEnv, bus, 0.18);
    tap.start(at, rand(0, 0.5), 0.04);
  };

  const triggerShishiOdoshi = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime + 0.03;
    bambooKnock(now, 1.0);
    bambooKnock(now + 0.24, 0.36);
    s.schedule(rand(8500, 12_500), triggerShishiOdoshi);
  };

  // Редкий мягкий отзвук поющей чаши храма
  const triggerBowl = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime + 0.05;
    for (const [hz, amp] of [
      [220.0, 0.055],
      [441.5, 0.022],
      [660.0, 0.012],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.9);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 5.8);
      osc.connect(env);
      connectWithPan(ctx, env, bus, -0.25);
      osc.start(now);
      osc.stop(now + 6.0);
    }
    s.schedule(rand(19_000, 30_000), triggerBowl);
  };

  s.schedule(50, triggerBubble);
  s.schedule(180, triggerBubble);
  s.schedule(1600, triggerShishiOdoshi);
  s.schedule(rand(7000, 13_000), triggerBowl);
}

/* ── 6. LO-FI: тёплое японское электропиано Rhodes + деликатный винил без навязчивого шума ── */
function startLofiScene(s: SceneBuilderCtx): void {
  const { ctx, bus, whiteBuf } = s;

  // Еле заметная виниловая атмосфера (очень тихая, чтобы не мешала музыке)
  const dustBed = ctx.createBufferSource();
  dustBed.buffer = createStereoNoiseAudioBuffer(ctx, 4.5, 'pink');
  dustBed.loop = true;

  const dustBp = ctx.createBiquadFilter();
  dustBp.type = 'bandpass';
  dustBp.frequency.value = 1400;
  dustBp.Q.value = 0.7;

  const dustGain = ctx.createGain();
  dustGain.gain.value = 0.022;

  dustBed.connect(dustBp);
  dustBp.connect(dustGain);
  dustGain.connect(bus);
  s.trackNode(dustBed);
  dustBed.start();

  // Общий тёплый фильтр для Rhodes (мягкий lo-fi срез верхов)
  const pianoBus = ctx.createBiquadFilter();
  pianoBus.type = 'lowpass';
  pianoBus.frequency.value = 1450;
  pianoBus.Q.value = 0.6;
  pianoBus.connect(bus);

  const playRhodesNote = (at: number, freq: number, pan: number, amp: number, duration: number): void => {
    // Основной тёплый синус + лёгкий расстроенный хорус для винтажной кассетной теплоты
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, at);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 1.0022, at);

    // Мягкий «звон язычка» Rhodes в атаке (2× гармоника быстро затухает)
    const tine = ctx.createOscillator();
    tine.type = 'sine';
    tine.frequency.setValueAtTime(freq * 2, at);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(amp, at + 0.028);
    env.gain.exponentialRampToValueAtTime(amp * 0.42, at + duration * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);

    const tineEnv = ctx.createGain();
    tineEnv.gain.setValueAtTime(0.0001, at);
    tineEnv.gain.linearRampToValueAtTime(amp * 0.24, at + 0.012);
    tineEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.26;

    osc1.connect(env);
    osc2.connect(osc2Gain);
    osc2Gain.connect(env);
    tine.connect(tineEnv);
    tineEnv.connect(env);

    connectWithPan(ctx, env, pianoBus, pan);

    osc1.start(at);
    osc2.start(at);
    tine.start(at);
    osc1.stop(at + duration + 0.08);
    osc2.stop(at + duration + 0.08);
    tine.stop(at + 0.5);
  };

  let chordIndex = 0;
  const playNextChord = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime + 0.04;
    const chord = LOFI_CHORDS[chordIndex % LOFI_CHORDS.length] ?? LOFI_CHORDS[0]!;
    chordIndex += 1;

    // Плавное фортепианное арпеджио
    chord.forEach((hz, idx) => {
      const pan = -0.42 + (idx / Math.max(1, chord.length - 1)) * 0.84;
      const amp = idx === 0 ? 0.115 : 0.078;
      playRhodesNote(now + idx * 0.072, hz, pan, amp, 4.9);
    });

    // Редкая нежная нота мелодии в паузе между аккордами
    if (Math.random() < 0.72) {
      const m1 = LOFI_MELODY_HZ[Math.floor(Math.random() * LOFI_MELODY_HZ.length)] ?? 587.33;
      playRhodesNote(now + rand(1.7, 2.5), m1, rand(-0.35, 0.35), 0.062, 2.6);
      if (Math.random() < 0.45) {
        const m2 = LOFI_MELODY_HZ[Math.floor(Math.random() * LOFI_MELODY_HZ.length)] ?? 659.25;
        playRhodesNote(now + rand(2.9, 3.6), m2, rand(-0.35, 0.35), 0.052, 2.2);
      }
    }

    s.schedule(4850, playNextChord);
  };

  // Деликатные редкие щелчки виниловой пылинки
  const triggerVinylTick = (): void => {
    if (!s.isAlive()) return;
    const now = ctx.currentTime;
    const tick = ctx.createBufferSource();
    tick.buffer = whiteBuf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = rand(2600, 5200);
    hp.Q.value = 3.5;

    const tEnv = ctx.createGain();
    tEnv.gain.setValueAtTime(0.0001, now);
    tEnv.gain.linearRampToValueAtTime(rand(0.03, 0.075), now + 0.001);
    tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.008);

    tick.connect(hp);
    hp.connect(tEnv);
    connectWithPan(ctx, tEnv, bus, rand(-0.55, 0.55));
    tick.start(now, rand(0, 0.7), 0.015);

    s.schedule(rand(320, 1250), triggerVinylTick);
  };

  s.schedule(60, playNextChord);
  s.schedule(400, triggerVinylTick);
}

let state: AmbientSnapshot = {
  sound: 'off',
  lastSound: readLastSound(),
  volume: readVolume(),
  autoWithTimer: readAuto(),
  error: false,
};

let playing: SceneRuntime | null = null;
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
    const runtime = playing;
    playing = null;
    runtime.stop();
  }
}

function buildSceneRuntime(sound: ActiveAmbientSound, volume: number): SceneRuntime {
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API unavailable');
  }

  const ctx = new AudioCtx();
  const timers = new Set<number>();
  const continuousNodes: AudioScheduledSourceNode[] = [];
  let alive = true;

  const sceneBus = ctx.createGain();
  sceneBus.gain.value = 1.0;

  const masterGain = ctx.createGain();
  const targetGain = volume * MASTER_GAIN_SCALE[sound];
  masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  masterGain.gain.linearRampToValueAtTime(Math.max(0.0001, targetGain), ctx.currentTime + 0.35);

  // Мягкий лимитер-компрессор защищает от перегрузок пиков на телефоне и в наушниках
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.006;
  compressor.release.value = 0.16;

  sceneBus.connect(compressor);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  const whiteBuf = createShortWhiteNoiseBuffer(ctx, 1.0);

  const builderCtx: SceneBuilderCtx = {
    ctx,
    bus: sceneBus,
    whiteBuf,
    isAlive: () => alive,
    schedule: (delayMs, fn) => {
      if (!alive) return;
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!alive) return;
        try {
          fn();
        } catch {
          /* ignore audio node scheduling edge cases on suspend/close */
        }
      }, Math.max(15, Math.round(delayMs)));
      timers.add(id);
    },
    trackNode: (node) => {
      continuousNodes.push(node);
    },
  };

  if (sound === 'rain') startRainScene(builderCtx);
  else if (sound === 'fire') startFireScene(builderCtx);
  else if (sound === 'train') startTrainScene(builderCtx);
  else if (sound === 'furin') startFurinScene(builderCtx);
  else if (sound === 'garden') startGardenScene(builderCtx);
  else startLofiScene(builderCtx);

  const stop = (): void => {
    if (!alive) return;
    alive = false;
    for (const id of timers) window.clearTimeout(id);
    timers.clear();

    try {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(0.0001, now, 0.055);
    } catch {
      /* ignore */
    }

    window.setTimeout(() => {
      for (const node of continuousNodes) {
        try {
          node.stop();
        } catch {
          /* already stopped */
        }
      }
      void ctx.close().catch(() => undefined);
    }, 240);
  };

  return { context: ctx, masterGain, sound, stop };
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

  let runtime: SceneRuntime | null = null;
  try {
    runtime = buildSceneRuntime(next, state.volume);
    playing = runtime;
    startedByTimer = fromTimer;
    state = { ...state, sound: next, error: false };
    emit();

    const activeRuntime = runtime;
    void activeRuntime.context.resume().catch(() => {
      if (playing !== activeRuntime) return;
      stopCurrent();
      startedByTimer = false;
      state = { ...state, sound: 'off', error: true };
      emit();
    });
  } catch {
    if (runtime !== null) runtime.stop();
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
    playing.masterGain.gain.setTargetAtTime(
      Math.max(0.0001, clamped * MASTER_GAIN_SCALE[playing.sound]),
      playing.context.currentTime,
      0.04,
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
