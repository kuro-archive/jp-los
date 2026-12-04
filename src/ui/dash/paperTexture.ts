/** Bake a transparent paper grain once; the same small tile is reused by every folder. */
let initialized = false;
export function initPaperTexture(): void {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pixels = ctx.createImageData(160, 160);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const bright = Math.random() > 0.5 ? 255 : 0;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = bright;
      pixels.data[i + 3] = Math.floor(Math.random() * 24);
    }
    ctx.putImageData(pixels, 0, 0);
    for (let i = 0; i < 85; i++) {
      ctx.strokeStyle = i % 2 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.035)';
      ctx.lineWidth = .5;
      const x = Math.random() * 160, y = Math.random() * 160;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 2 + Math.random() * 8, y - 1 - Math.random() * 3); ctx.stroke();
    }
    document.documentElement.style.setProperty('--paper-tile', `url("${canvas.toDataURL('image/png')}")`);
  } catch { /* Solid cardboard is the fallback when canvas is unavailable. */ }
}
