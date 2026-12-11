export type SampledPoint = readonly [number, number];

const TOKEN_RE = /[MmLlHhVvCcSsQqTtZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;
const COMMAND_RE = /^[MmLlHhVvCcSsQqTtZz]$/;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, Math.round(value * 10000) / 10000));
}

function readNum(tokens: readonly string[], idx: { value: number }): number | null {
  const token = tokens[idx.value];
  if (token === undefined || COMMAND_RE.test(token)) return null;
  const num = Number(token);
  if (!Number.isFinite(num)) return null;
  idx.value += 1;
  return num;
}

function tokenizePath(d: string): string[] {
  return d.match(TOKEN_RE) ?? [];
}

/**
 * Извлекает начальную точку (в координатах viewBox) из первой команды M/m SVG-пути.
 */
export function getSvgPathStart(d: string): SampledPoint | null {
  const tokens = tokenizePath(d);
  let i = 0;
  while (i < tokens.length) {
    const cmd = tokens[i];
    if (cmd === 'M' || cmd === 'm') {
      const idx = { value: i + 1 };
      const x = readNum(tokens, idx);
      const y = readNum(tokens, idx);
      if (x !== null && y !== null) {
        return [x, y];
      }
      return null;
    }
    i += 1;
  }
  return null;
}

/**
 * Сэмплирует SVG-путь (команды M/m/L/l/H/h/V/v/C/c/S/s/Q/q/T/t/Z/z)
 * в нормализованный массив точек [0..1] для оценки и анализа контура.
 */
export function sampleSvgPath(
  d: string,
  viewBoxSize = 109,
  samplesPerCurve = 8,
): readonly SampledPoint[] {
  const tokens = tokenizePath(d);
  if (tokens.length === 0) return [];

  const scale = viewBoxSize > 0 && Number.isFinite(viewBoxSize) ? viewBoxSize : 109;
  const steps = Math.max(2, Math.round(samplesPerCurve));
  const raw: SampledPoint[] = [];

  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let lastCmd = '';
  let lastCubicCtrlX = 0;
  let lastCubicCtrlY = 0;
  let lastQuadCtrlX = 0;
  let lastQuadCtrlY = 0;

  const pushRaw = (x: number, y: number): void => {
    raw.push([x, y]);
  };

  const idx = { value: 0 };
  let activeCmd = '';

  while (idx.value < tokens.length) {
    const tok = tokens[idx.value];
    if (tok === undefined) break;

    if (COMMAND_RE.test(tok)) {
      activeCmd = tok;
      idx.value += 1;
    } else if (activeCmd === '') {
      break;
    }

    const cmd = activeCmd;
    if (cmd === 'Z' || cmd === 'z') {
      cx = startX;
      cy = startY;
      pushRaw(cx, cy);
      lastCmd = cmd;
      activeCmd = '';
      continue;
    }

    if (cmd === 'M' || cmd === 'm') {
      const xVal = readNum(tokens, idx);
      const yVal = readNum(tokens, idx);
      if (xVal === null || yVal === null) break;
      if (cmd === 'm' && raw.length > 0) {
        cx += xVal;
        cy += yVal;
      } else {
        cx = xVal;
        cy = yVal;
      }
      startX = cx;
      startY = cy;
      pushRaw(cx, cy);
      lastCmd = cmd;
      // По спецификации SVG последующие пары координат после M/m интерпретируются как L/l
      activeCmd = cmd === 'm' ? 'l' : 'L';
      continue;
    }

    if (cmd === 'L' || cmd === 'l') {
      const xVal = readNum(tokens, idx);
      const yVal = readNum(tokens, idx);
      if (xVal === null || yVal === null) break;
      cx = cmd === 'l' ? cx + xVal : xVal;
      cy = cmd === 'l' ? cy + yVal : yVal;
      pushRaw(cx, cy);
      lastCmd = cmd;
      continue;
    }

    if (cmd === 'H' || cmd === 'h') {
      const xVal = readNum(tokens, idx);
      if (xVal === null) break;
      cx = cmd === 'h' ? cx + xVal : xVal;
      pushRaw(cx, cy);
      lastCmd = cmd;
      continue;
    }

    if (cmd === 'V' || cmd === 'v') {
      const yVal = readNum(tokens, idx);
      if (yVal === null) break;
      cy = cmd === 'v' ? cy + yVal : yVal;
      pushRaw(cx, cy);
      lastCmd = cmd;
      continue;
    }

    if (cmd === 'C' || cmd === 'c') {
      const x1Val = readNum(tokens, idx);
      const y1Val = readNum(tokens, idx);
      const x2Val = readNum(tokens, idx);
      const y2Val = readNum(tokens, idx);
      const xVal = readNum(tokens, idx);
      const yVal = readNum(tokens, idx);
      if (
        x1Val === null ||
        y1Val === null ||
        x2Val === null ||
        y2Val === null ||
        xVal === null ||
        yVal === null
      ) {
        break;
      }
      const isRel = cmd === 'c';
      const x0 = cx;
      const y0 = cy;
      const x1 = isRel ? x0 + x1Val : x1Val;
      const y1 = isRel ? y0 + y1Val : y1Val;
      const x2 = isRel ? x0 + x2Val : x2Val;
      const y2 = isRel ? y0 + y2Val : y2Val;
      const x3 = isRel ? x0 + xVal : xVal;
      const y3 = isRel ? y0 + yVal : yVal;

      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        const px = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
        const py = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
        pushRaw(px, py);
      }
      cx = x3;
      cy = y3;
      lastCubicCtrlX = x2;
      lastCubicCtrlY = y2;
      lastCmd = cmd;
      continue;
    }

    if (cmd === 'S' || cmd === 's') {
      const x2Val = readNum(tokens, idx);
      const y2Val = readNum(tokens, idx);
      const xVal = readNum(tokens, idx);
      const yVal = readNum(tokens, idx);
      if (x2Val === null || y2Val === null || xVal === null || yVal === null) {
        break;
      }
      const isRel = cmd === 's';
      const x0 = cx;
      const y0 = cy;
      const hasPrevCubic = lastCmd === 'C' || lastCmd === 'c' || lastCmd === 'S' || lastCmd === 's';
      const x1 = hasPrevCubic ? 2 * x0 - lastCubicCtrlX : x0;
      const y1 = hasPrevCubic ? 2 * y0 - lastCubicCtrlY : y0;
      const x2 = isRel ? x0 + x2Val : x2Val;
      const y2 = isRel ? y0 + y2Val : y2Val;
      const x3 = isRel ? x0 + xVal : xVal;
      const y3 = isRel ? y0 + yVal : yVal;

      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        const px = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
        const py = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
        pushRaw(px, py);
      }
      cx = x3;
      cy = y3;
      lastCubicCtrlX = x2;
      lastCubicCtrlY = y2;
      lastCmd = cmd;
      continue;
    }

    if (cmd === 'Q' || cmd === 'q') {
      const x1Val = readNum(tokens, idx);
      const y1Val = readNum(tokens, idx);
      const xVal = readNum(tokens, idx);
      const yVal = readNum(tokens, idx);
      if (x1Val === null || y1Val === null || xVal === null || yVal === null) {
        break;
      }
      const isRel = cmd === 'q';
      const x0 = cx;
      const y0 = cy;
      const x1 = isRel ? x0 + x1Val : x1Val;
      const y1 = isRel ? y0 + y1Val : y1Val;
      const x2 = isRel ? x0 + xVal : xVal;
      const y2 = isRel ? y0 + yVal : yVal;

      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        const px = u * u * x0 + 2 * u * t * x1 + t * t * x2;
        const py = u * u * y0 + 2 * u * t * y1 + t * t * y2;
        pushRaw(px, py);
      }
      cx = x2;
      cy = y2;
      lastQuadCtrlX = x1;
      lastQuadCtrlY = y1;
      lastCmd = cmd;
      continue;
    }

    if (cmd === 'T' || cmd === 't') {
      const xVal = readNum(tokens, idx);
      const yVal = readNum(tokens, idx);
      if (xVal === null || yVal === null) {
        break;
      }
      const isRel = cmd === 't';
      const x0 = cx;
      const y0 = cy;
      const hasPrevQuad = lastCmd === 'Q' || lastCmd === 'q' || lastCmd === 'T' || lastCmd === 't';
      const x1 = hasPrevQuad ? 2 * x0 - lastQuadCtrlX : x0;
      const y1 = hasPrevQuad ? 2 * y0 - lastQuadCtrlY : y0;
      const x2 = isRel ? x0 + xVal : xVal;
      const y2 = isRel ? y0 + yVal : yVal;

      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        const px = u * u * x0 + 2 * u * t * x1 + t * t * x2;
        const py = u * u * y0 + 2 * u * t * y1 + t * t * y2;
        pushRaw(px, py);
      }
      cx = x2;
      cy = y2;
      lastQuadCtrlX = x1;
      lastQuadCtrlY = y1;
      lastCmd = cmd;
      continue;
    }

    break;
  }

  if (raw.length === 0) return [];

  const normalized: SampledPoint[] = [];
  for (const [rx, ry] of raw) {
    const nx = clampUnit(rx / scale);
    const ny = clampUnit(ry / scale);
    const prev = normalized[normalized.length - 1];
    if (!prev || Math.hypot(nx - prev[0], ny - prev[1]) >= 1e-5) {
      normalized.push([nx, ny]);
    }
  }

  if (normalized.length === 1) {
    const only = normalized[0]!;
    normalized.push([only[0], only[1]]);
  }

  return normalized;
}
