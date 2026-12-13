import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { isArchiveActive, subscribeArchiveActivity } from './archiveActivity';

const SNOW_KEY = 'jp-los:snow';

export function readSnowEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SNOW_KEY);
    if (raw === null) return true; // Включён по умолчанию
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function writeSnowEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SNOW_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore storage quota */
  }
}

type SnowLayer = 'far' | 'mid' | 'near';

interface Flake {
  layer: SnowLayer;
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  swayAmp: number;
  swaySpeed: number;
  alpha: number;
  phase: number;
}

/**
 * Пререндерит мягкий спрайт снежинки один раз в offscreen-canvas,
 * чтобы не гонять дорогой `ctx.shadowBlur` 3000 раз в секунду на каждом кадре.
 */
function makeFlakeSprite(
  coreRadius: number,
  haloRadius: number,
  rgb: string,
  haloAlpha: number,
): HTMLCanvasElement {
  const size = Math.ceil(haloRadius * 2) + 2;
  const half = size / 2;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const c = off.getContext('2d');
  if (c === null) return off;

  if (haloAlpha > 0 && haloRadius > coreRadius) {
    const grad = c.createRadialGradient(half, half, coreRadius * 0.4, half, half, haloRadius);
    grad.addColorStop(0, `rgba(${rgb}, 1)`);
    grad.addColorStop(Math.min(0.95, coreRadius / haloRadius), `rgba(${rgb}, ${haloAlpha})`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    c.fillStyle = grad;
    c.beginPath();
    c.arc(half, half, haloRadius, 0, Math.PI * 2);
    c.fill();
  } else {
    c.fillStyle = `rgb(${rgb})`;
    c.beginPath();
    c.arc(half, half, coreRadius, 0, Math.PI * 2);
    c.fill();
  }

  return off;
}

interface Props {
  readonly enabled: boolean;
}

/**
 * Атмосферный 3-слойный снегопад (70–90 частиц на пререндеренных спрайтах):
 * - far:  r 1.2–1.75px, alpha 0.25–0.40
 * - mid:  r 1.8–2.55px, alpha 0.40–0.58
 * - near: r 2.65–3.6px, alpha 0.52–0.72 с мягким ореолом
 */
export function Snowfall({ enabled }: Props): VNode | null {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [archiveActive, setArchiveActive] = useState(isArchiveActive);
  useEffect(() => subscribeArchiveActivity(setArchiveActive), []);

  useEffect(() => {
    if (!enabled || archiveActive || typeof window === 'undefined') return;
    const canvas = ref.current;
    if (canvas === null) return;

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq?.matches) return;

    const ctx = canvas.getContext('2d');
    if (ctx === null) return;

    const sprites: Readonly<Record<SnowLayer, HTMLCanvasElement>> = {
      near: makeFlakeSprite(2.3, 6.5, '235, 238, 232', 0.24),
      mid: makeFlakeSprite(1.8, 3.8, '232, 236, 230', 0.18),
      far: makeFlakeSprite(1.3, 1.8, '228, 234, 228', 0),
    };
    const spriteScaleBase: Readonly<Record<SnowLayer, number>> = {
      near: 2.3,
      mid: 1.8,
      far: 1.3,
    };

    let w = window.innerWidth;
    let h = window.innerHeight;
    let flakes: Flake[] = [];
    let rafId: number | null = null;
    let gustPhase = Math.random() * Math.PI * 2;

    const buildFlakes = (): void => {
      const isMobile = w <= 768;
      const ratio = Math.min(1, Math.max(0, (w - 360) / 1160));
      const total = isMobile ? Math.round(28 + ratio * 12) : Math.round(48 + ratio * 24);
      const nearCount = Math.max(5, Math.round(total * 0.14));
      const midCount = Math.round(total * 0.42);
      const alphaScale = isMobile ? 0.62 : 0.78;

      flakes = Array.from({ length: total }, (_, i): Flake => {
        const layer: SnowLayer =
          i < nearCount ? 'near' : i < nearCount + midCount ? 'mid' : 'far';

        if (layer === 'near') {
          return {
            layer,
            x: Math.random() * w,
            y: Math.random() * h,
            r: (isMobile ? 1.8 : 2.1) + Math.random() * 0.7,
            vy: 0.6 + Math.random() * 0.48,
            vx: 0.14 + Math.random() * 0.24,
            swayAmp: 0.38 + Math.random() * 0.3,
            swaySpeed: 0.013 + Math.random() * 0.008,
            alpha: (0.34 + Math.random() * 0.14) * alphaScale,
            phase: Math.random() * Math.PI * 2,
          };
        }

        if (layer === 'mid') {
          return {
            layer,
            x: Math.random() * w,
            y: Math.random() * h,
            r: 1.45 + Math.random() * 0.55,
            vy: 0.38 + Math.random() * 0.34,
            vx: 0.09 + Math.random() * 0.18,
            swayAmp: 0.25 + Math.random() * 0.22,
            swaySpeed: 0.01 + Math.random() * 0.007,
            alpha: (0.26 + Math.random() * 0.12) * alphaScale,
            phase: Math.random() * Math.PI * 2,
          };
        }

        return {
          layer: 'far',
          x: Math.random() * w,
          y: Math.random() * h,
          r: 1.0 + Math.random() * 0.45,
          vy: 0.2 + Math.random() * 0.22,
          vx: 0.04 + Math.random() * 0.12,
          swayAmp: 0.14 + Math.random() * 0.12,
          swaySpeed: 0.007 + Math.random() * 0.006,
          alpha: (0.16 + Math.random() * 0.1) * alphaScale,
          phase: Math.random() * Math.PI * 2,
        };
      });
    };

    const resize = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildFlakes();
    };

    resize();

    const tick = (): void => {
      rafId = null;
      if (document.hidden || mq?.matches) return;
      ctx.clearRect(0, 0, w, h);

      gustPhase += 0.0032;
      const wind = 0.14 + Math.sin(gustPhase) * 0.16;

      for (const f of flakes) {
        const windFactor = f.layer === 'near' ? 1.25 : f.layer === 'mid' ? 0.85 : 0.48;
        f.phase += f.swaySpeed;
        f.y += f.vy;
        f.x += f.vx + wind * windFactor + Math.sin(f.phase) * f.swayAmp;

        if (f.y > h + 16) {
          f.y = -16;
          f.x = Math.random() * w;
        }
        if (f.x > w + 16) f.x = -16;
        if (f.x < -16) f.x = w + 16;

        const sprite = sprites[f.layer];
        const scale = f.r / spriteScaleBase[f.layer];
        const drawSize = sprite.width * scale;
        ctx.globalAlpha = f.alpha;
        ctx.drawImage(sprite, f.x - drawSize / 2, f.y - drawSize / 2, drawSize, drawSize);
      }
      ctx.globalAlpha = 1;

      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibility = (): void => {
      if (!document.hidden && rafId === null && !mq?.matches) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, w, h);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, archiveActive]);

  if (!enabled) return null;

  return <canvas ref={ref} class="d-snowfall" aria-hidden="true" />;
}
