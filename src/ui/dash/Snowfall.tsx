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

interface Props {
  readonly enabled: boolean;
}

/**
 * Видимый атмосферный 3-слойный снегопад (70–90 частиц, адаптивно под ширину):
 * - far:  r 1.2–1.75px, alpha 0.25–0.40, спокойное падение в глубине
 * - mid:  r 1.8–2.55px, alpha 0.40–0.58, мягкое синусоидальное покачивание + боковой ветер
 * - near: r 2.65–3.6px, alpha 0.52–0.72, мягкий shadowBlur на крупных ближних снежинках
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

    let w = window.innerWidth;
    let h = window.innerHeight;
    let flakes: Flake[] = [];
    let rafId: number | null = null;
    let gustPhase = Math.random() * Math.PI * 2;

    const buildFlakes = (): void => {
      // 70–90 частиц (на узких экранах ~70, на широких десктопах до 90)
      const ratio = Math.min(1, Math.max(0, (w - 360) / 1160));
      const total = Math.round(70 + ratio * 20);
      const nearCount = Math.max(10, Math.round(total * 0.17));
      const midCount = Math.round(total * 0.43);

      flakes = Array.from({ length: total }, (_, i): Flake => {
        const layer: SnowLayer =
          i < nearCount ? 'near' : i < nearCount + midCount ? 'mid' : 'far';

        if (layer === 'near') {
          return {
            layer,
            x: Math.random() * w,
            y: Math.random() * h,
            r: 2.65 + Math.random() * 0.95, // 2.65 – 3.60 px
            vy: 0.72 + Math.random() * 0.56,
            vx: 0.16 + Math.random() * 0.28,
            swayAmp: 0.45 + Math.random() * 0.36,
            swaySpeed: 0.014 + Math.random() * 0.009,
            alpha: 0.52 + Math.random() * 0.2, // 0.52 – 0.72
            phase: Math.random() * Math.PI * 2,
          };
        }

        if (layer === 'mid') {
          return {
            layer,
            x: Math.random() * w,
            y: Math.random() * h,
            r: 1.8 + Math.random() * 0.75, // 1.80 – 2.55 px
            vy: 0.45 + Math.random() * 0.38,
            vx: 0.1 + Math.random() * 0.2,
            swayAmp: 0.3 + Math.random() * 0.26,
            swaySpeed: 0.011 + Math.random() * 0.008,
            alpha: 0.4 + Math.random() * 0.18, // 0.40 – 0.58
            phase: Math.random() * Math.PI * 2,
          };
        }

        return {
          layer: 'far',
          x: Math.random() * w,
          y: Math.random() * h,
          r: 1.2 + Math.random() * 0.55, // 1.20 – 1.75 px
          vy: 0.24 + Math.random() * 0.26,
          vx: 0.05 + Math.random() * 0.14,
          swayAmp: 0.16 + Math.random() * 0.14,
          swaySpeed: 0.008 + Math.random() * 0.006,
          alpha: 0.25 + Math.random() * 0.15, // 0.25 – 0.40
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

      // Плавный боковой зимний ветер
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

        ctx.save();
        ctx.beginPath();
        if (f.layer === 'near') {
          ctx.shadowBlur = 9;
          ctx.shadowColor = `rgba(244, 240, 230, ${(f.alpha * 0.78).toFixed(3)})`;
          ctx.fillStyle = `rgba(245, 244, 238, ${f.alpha.toFixed(3)})`;
        } else if (f.layer === 'mid') {
          ctx.shadowBlur = 3;
          ctx.shadowColor = `rgba(238, 241, 236, ${(f.alpha * 0.42).toFixed(3)})`;
          ctx.fillStyle = `rgba(240, 242, 237, ${f.alpha.toFixed(3)})`;
        } else {
          ctx.fillStyle = `rgba(236, 240, 234, ${f.alpha.toFixed(3)})`;
        }
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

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
