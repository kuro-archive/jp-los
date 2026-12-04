import { useRef, useState } from 'preact/hooks';
import type { CoversApi } from './covers';
import { hideBrokenImage } from './photos';

const KEY = 'jp-los:banner-pos';
const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));
function readPosition(): number {
  try { const raw = localStorage.getItem(KEY); if (raw !== null && Number.isFinite(Number(raw))) return clamp(Number(raw)); } catch { /* unavailable */ }
  return 50;
}
export function Banner({ covers }: { readonly covers: CoversApi }) {
  const [position, setPosition] = useState(readPosition);
  const [editing, setEditing] = useState(false);
  const drag = useRef<{ y: number; position: number; height: number } | null>(null);
  const update = (value: number): void => { const next = clamp(value); setPosition(next); try { localStorage.setItem(KEY, String(next)); } catch { /* unavailable */ } };
  return <div class={editing ? 'd-banner is-editing' : 'd-banner'}>
    <img key={covers.urlFor('banner')} class="d-banner__img" src={covers.urlFor('banner')} alt="" draggable={false} style={{ objectPosition: `50% ${position}%` }} onError={hideBrokenImage}
      onPointerDown={(e) => { if (!editing || e.button !== 0) return; drag.current = { y: e.clientY, position, height: e.currentTarget.clientHeight }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
      onPointerMove={(e) => { const start = drag.current; if (start) update(start.position - (e.clientY - start.y) / Math.max(1, start.height) * 100); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
    <div class="d-banner__focus">
      <button type="button" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>⌗ Фокус кадра</button>
      {editing && <label>Y <input type="range" min="0" max="100" value={position} aria-label="Вертикальный фокус баннера" onInput={(e) => update(Number(e.currentTarget.value))} /><span>{position}%</span></label>}
    </div>
  </div>;
}
