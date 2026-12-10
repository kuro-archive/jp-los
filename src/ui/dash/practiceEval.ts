import type { StrokePath } from '../../data/strokes';
import type { PracticeItem, PracticeStroke } from './KanaKanjiPractice';

export interface PracticeCharStat {
  readonly attempts: number;
  readonly errors: number;
  readonly lastScore: number; // 0..100
  readonly hard: boolean; // ручная отметка «Трудный ★»
  readonly updatedAt: number; // epoch ms
}

export type EvalStatus = 'empty' | 'pass' | 'close' | 'retry';

export interface StrokeEvaluationResult {
  readonly status: EvalStatus;
  readonly contourScore: number; // 0..100
  readonly userStrokes: number;
  readonly expectedStrokes: number;
  readonly strokeCountMatch: boolean;
  /** 1-based номера черт, проведённых в обратном направлении (только при strokeCountMatch === true). */
  readonly reversedStrokes: readonly number[];
  readonly summary: string;
  readonly details: readonly string[];
}

interface Point2D {
  readonly x: number;
  readonly y: number;
}

const RESAMPLE_POINTS = 16;
const CONTOUR_ZERO_DIST = 0.28;
const MIN_DIRECTION_CHORD = 0.06;
const REVERSED_DOT_THRESHOLD = -0.25;

function resamplePoints(pts: readonly Point2D[], count: number = RESAMPLE_POINTS): Point2D[] {
  if (pts.length === 0) return [];
  const first = pts[0]!;
  if (pts.length === 1 || count <= 1) {
    return Array.from({ length: count }, () => first);
  }

  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cumLen.push(total);
  }

  if (total < 1e-6) {
    return Array.from({ length: count }, () => first);
  }

  const out: Point2D[] = [first];
  let seg = 0;
  for (let k = 1; k < count - 1; k++) {
    const target = (k / (count - 1)) * total;
    while (seg < cumLen.length - 2 && cumLen[seg + 1]! < target) {
      seg++;
    }
    const segStart = cumLen[seg]!;
    const segEnd = cumLen[seg + 1]!;
    const span = segEnd - segStart;
    const t = span > 1e-9 ? (target - segStart) / span : 0;
    const a = pts[seg]!;
    const b = pts[seg + 1]!;
    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

function meanNearestDistance(from: readonly Point2D[], to: readonly Point2D[]): number {
  if (from.length === 0 || to.length === 0) return CONTOUR_ZERO_DIST;
  let sum = 0;
  for (const a of from) {
    let best = Infinity;
    for (const b of to) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < best) best = d;
    }
    sum += best;
  }
  return sum / from.length;
}

function pathToPoints(stroke: StrokePath): Point2D[] {
  return stroke.map(([x, y]) => ({ x, y }));
}

export function evaluatePracticeStrokes(
  userStrokes: readonly PracticeStroke[],
  referenceStrokes: readonly StrokePath[],
): StrokeEvaluationResult {
  const expectedStrokes = referenceStrokes.length;

  if (userStrokes.length === 0) {
    return {
      status: 'empty',
      contourScore: 0,
      userStrokes: 0,
      expectedStrokes,
      strokeCountMatch: expectedStrokes === 0,
      reversedStrokes: [],
      summary: 'Нарисуй знак на холсте',
      details: ['Проведи черты на холсте и нажми «Проверить».'],
    };
  }

  const userPts: Point2D[] = [];
  for (const s of userStrokes) {
    if (s.length > 0) {
      userPts.push(...resamplePoints(s, RESAMPLE_POINTS));
    }
  }

  const refPts: Point2D[] = [];
  for (const s of referenceStrokes) {
    if (s.length > 0) {
      refPts.push(...resamplePoints(pathToPoints(s), RESAMPLE_POINTS));
    }
  }

  const userToRef = meanNearestDistance(userPts, refPts);
  const refToUser = meanNearestDistance(refPts, userPts);
  const meanDist = 0.5 * userToRef + 0.5 * refToUser;
  const contourScore =
    userPts.length === 0 || refPts.length === 0
      ? 0
      : Math.round(Math.max(0, Math.min(100, 100 * (1 - meanDist / CONTOUR_ZERO_DIST))));

  const strokeCountMatch = userStrokes.length === expectedStrokes;
  const reversedStrokes: number[] = [];

  if (strokeCountMatch) {
    for (let i = 0; i < expectedStrokes; i++) {
      const uStroke = userStrokes[i];
      const rStroke = referenceStrokes[i];
      if (!uStroke || !rStroke || uStroke.length < 2 || rStroke.length < 2) continue;

      const uStart = uStroke[0]!;
      const uEnd = uStroke[uStroke.length - 1]!;
      const uDx = uEnd.x - uStart.x;
      const uDy = uEnd.y - uStart.y;
      const uLen = Math.hypot(uDx, uDy);

      const rStart = rStroke[0]!;
      const rEnd = rStroke[rStroke.length - 1]!;
      const rDx = rEnd[0] - rStart[0];
      const rDy = rEnd[1] - rStart[1];
      const rLen = Math.hypot(rDx, rDy);

      if (uLen >= MIN_DIRECTION_CHORD && rLen >= MIN_DIRECTION_CHORD) {
        const dot = (uDx / uLen) * (rDx / rLen) + (uDy / uLen) * (rDy / rLen);
        if (dot < REVERSED_DOT_THRESHOLD) {
          reversedStrokes.push(i + 1);
        }
      }
    }
  }

  let status: EvalStatus;
  if (strokeCountMatch && contourScore >= 65 && reversedStrokes.length === 0) {
    status = 'pass';
  } else if (
    (strokeCountMatch && contourScore >= 45) ||
    (!strokeCountMatch && Math.abs(userStrokes.length - expectedStrokes) <= 1 && contourScore >= 60)
  ) {
    status = 'close';
  } else {
    status = 'retry';
  }

  const diff = userStrokes.length - expectedStrokes;
  let summary: string;
  if (status === 'pass') {
    summary = 'Отлично! Черты и контур верны';
  } else if (status === 'close') {
    if (!strokeCountMatch) {
      summary =
        diff > 0
          ? `Близко, но лишних черт: ${diff}`
          : `Близко, но не хватает черт: ${-diff}`;
    } else if (reversedStrokes.length > 0) {
      summary = `Почти! Проверь направление черт: ${reversedStrokes.join(', ')}`;
    } else {
      summary = 'Близко — уточни форму и пропорции';
    }
  } else {
    if (!strokeCountMatch) {
      summary =
        diff > 0
          ? `Лишних черт: ${diff} (${userStrokes.length} вместо ${expectedStrokes})`
          : `Не хватает черт: ${-diff} (${userStrokes.length} из ${expectedStrokes})`;
    } else if (reversedStrokes.length > 0) {
      summary = `Направление черт ${reversedStrokes.join(', ')} — в обратную сторону`;
    } else {
      summary = 'Попробуй ещё раз — контур пока далеко от образца';
    }
  }

  const details: string[] = [
    `Контур: ${contourScore}%`,
    strokeCountMatch
      ? `Число черт совпадает: ${expectedStrokes}`
      : `Черт: ${userStrokes.length} из ${expectedStrokes}`,
  ];
  if (reversedStrokes.length > 0) {
    details.push(`Обратное направление: черта № ${reversedStrokes.join(', ')}`);
  }
  if (status !== 'pass' && contourScore < 65) {
    details.push('Веди черты ближе к направляющим сетки и центру квадрата');
  }

  return {
    status,
    contourScore,
    userStrokes: userStrokes.length,
    expectedStrokes,
    strokeCountMatch,
    reversedStrokes,
    summary,
    details,
  };
}

export function needsRetry(stat?: PracticeCharStat): boolean {
  return Boolean(stat && (stat.hard || stat.errors > 0));
}

export function buildRetryPool(
  pool: readonly PracticeItem[],
  stats: Readonly<Record<string, PracticeCharStat>>,
): readonly PracticeItem[] {
  return pool
    .filter((item) => needsRetry(stats[item.char]))
    .sort((a, b) => {
      const sa = stats[a.char];
      const sb = stats[b.char];
      const errDiff = (sb?.errors ?? 0) - (sa?.errors ?? 0);
      if (errDiff !== 0) return errDiff;
      return (sa?.lastScore ?? 0) - (sb?.lastScore ?? 0);
    });
}

export function applyPracticeStat(
  prev: Readonly<Record<string, PracticeCharStat>>,
  char: string,
  passed: boolean,
  score: number,
  nowMs: number = Date.now(),
): Readonly<Record<string, PracticeCharStat>> {
  const cur = prev[char];
  const prevErrors = cur?.errors ?? 0;
  const nextErrors = passed ? Math.max(0, prevErrors - 1) : prevErrors + 1;
  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const nextStat: PracticeCharStat = {
    attempts: (cur?.attempts ?? 0) + 1,
    errors: nextErrors,
    lastScore: clampedScore,
    hard: cur?.hard ?? false,
    updatedAt: nowMs,
  };
  return { ...prev, [char]: nextStat };
}

export function togglePracticeHardMap(
  prev: Readonly<Record<string, PracticeCharStat>>,
  char: string,
  nowMs: number = Date.now(),
): Readonly<Record<string, PracticeCharStat>> {
  const cur = prev[char];
  const nextStat: PracticeCharStat = {
    attempts: cur?.attempts ?? 0,
    errors: cur?.errors ?? 0,
    lastScore: cur?.lastScore ?? 0,
    hard: !(cur?.hard ?? false),
    updatedAt: nowMs,
  };
  return { ...prev, [char]: nextStat };
}
