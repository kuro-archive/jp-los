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

export type StrokeErrorReason = 'reversed' | 'length' | 'shape' | 'position' | 'extra';

export interface PerStrokeDiagnostic {
  /** 1-based номер черты пользователя. */
  readonly index: number;
  /** Индивидуальная оценка черты 0..100. */
  readonly score: number;
  readonly status: 'ok' | 'warn' | 'bad';
  readonly reason?: StrokeErrorReason;
  /** Короткое объяснение ошибки на русском для подсветки и списка разбора. */
  readonly message?: string;
  /** Отношение длины черты пользователя к эталонной. */
  readonly lengthRatio?: number;
}

export interface StrokeEvaluationResult {
  readonly status: EvalStatus;
  readonly contourScore: number; // 0..100
  readonly userStrokes: number;
  readonly expectedStrokes: number;
  readonly strokeCountMatch: boolean;
  /** 1-based номера черт, проведённых в обратном направлении (только при strokeCountMatch === true). */
  readonly reversedStrokes: readonly number[];
  /** Поштриховая диагностика каждой черты пользователя для подсветки на холсте. */
  readonly perStroke: readonly PerStrokeDiagnostic[];
  readonly summary: string;
  readonly details: readonly string[];
}

interface Point2D {
  readonly x: number;
  readonly y: number;
}

const RESAMPLE_POINTS = 24;
const CONTOUR_ZERO_DIST = 0.28;
const MIN_DIRECTION_CHORD = 0.06;
const REVERSED_DOT_THRESHOLD = -0.25;
/** Сглаживающий буфер для коротких штрихов (дакутэн, точки), чтобы не наказывать мелкие штрихи. */
const LENGTH_SMOOTH_FLOOR = 0.04;

function strokePathLength(pts: readonly Point2D[]): number {
  if (pts.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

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

function meanOrderedDistance(
  a: readonly Point2D[],
  b: readonly Point2D[],
  reverseB = false,
): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return CONTOUR_ZERO_DIST;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const pa = a[i]!;
    const pb = reverseB ? b[len - 1 - i]! : b[i]!;
    sum += Math.hypot(pa.x - pb.x, pa.y - pb.y);
  }
  return sum / len;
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

function computeLengthFactor(effectiveRatio: number): number {
  if (effectiveRatio >= 0.65 && effectiveRatio <= 1.45) return 1;
  if (effectiveRatio > 1.45) {
    const excess = effectiveRatio - 1.45;
    return Math.max(0.05, 1 - excess * 0.95);
  }
  const deficit = 0.65 - effectiveRatio;
  return Math.max(0.1, 1 - deficit * 1.8);
}

function isStrokeReversed(
  uStroke: readonly Point2D[],
  rStroke: readonly Point2D[],
  forwardDist: number,
  reverseDist: number,
): boolean {
  if (uStroke.length < 2 || rStroke.length < 2) return false;
  const uStart = uStroke[0]!;
  const uEnd = uStroke[uStroke.length - 1]!;
  const uDx = uEnd.x - uStart.x;
  const uDy = uEnd.y - uStart.y;
  const uChord = Math.hypot(uDx, uDy);

  const rStart = rStroke[0]!;
  const rEnd = rStroke[rStroke.length - 1]!;
  const rDx = rEnd.x - rStart.x;
  const rDy = rEnd.y - rStart.y;
  const rChord = Math.hypot(rDx, rDy);

  if (uChord >= MIN_DIRECTION_CHORD && rChord >= MIN_DIRECTION_CHORD) {
    const dot = (uDx / uChord) * (rDx / rChord) + (uDy / uChord) * (rDy / rChord);
    if (dot < REVERSED_DOT_THRESHOLD && reverseDist <= forwardDist + 0.08) {
      return true;
    }
  }

  // Для изогнутых штрихов и петель, где хорда короткая, сравниваем прямое и обратное наложение
  if (forwardDist > 0.11 && reverseDist + 0.045 < forwardDist && reverseDist < 0.13) {
    return true;
  }
  return false;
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
      perStroke: [],
      summary: 'Нарисуй знак на холсте',
      details: ['Проведи черты на холсте и нажми «Проверить».'],
    };
  }

  const refPointLists: Point2D[][] = referenceStrokes.map(pathToPoints);
  const userResampled: Point2D[][] = userStrokes.map((s) =>
    s.length > 0 ? resamplePoints(s, RESAMPLE_POINTS) : [],
  );
  const refResampled: Point2D[][] = refPointLists.map((s) =>
    s.length > 0 ? resamplePoints(s, RESAMPLE_POINTS) : [],
  );

  const userPts: Point2D[] = userResampled.flat();
  const refPts: Point2D[] = refResampled.flat();

  const userToRef = meanNearestDistance(userPts, refPts);
  const refToUser = meanNearestDistance(refPts, userPts);
  const globalMeanDist = 0.5 * userToRef + 0.5 * refToUser;
  const globalContourRaw =
    userPts.length === 0 || refPts.length === 0
      ? 0
      : Math.max(0, Math.min(100, 100 * (1 - globalMeanDist / CONTOUR_ZERO_DIST)));

  const strokeCountMatch = userStrokes.length === expectedStrokes;
  const reversedStrokes: number[] = [];
  const perStroke: PerStrokeDiagnostic[] = [];
  let contourScore: number;

  if (strokeCountMatch && expectedStrokes > 0) {
    let sumScore = 0;
    let minScore = 100;

    for (let i = 0; i < expectedStrokes; i++) {
      const uStroke = userStrokes[i] ?? [];
      const rStroke = refPointLists[i] ?? [];
      const uRes = userResampled[i] ?? [];
      const rRes = refResampled[i] ?? [];

      const uLen = strokePathLength(uStroke);
      const rLen = strokePathLength(rStroke);
      const effectiveRatio = (uLen + LENGTH_SMOOTH_FLOOR) / (rLen + LENGTH_SMOOTH_FLOOR);
      const lengthFactor = computeLengthFactor(effectiveRatio);

      const forwardDist = meanOrderedDistance(uRes, rRes, false);
      const reverseDist = meanOrderedDistance(uRes, rRes, true);
      const startDist =
        uRes.length > 0 && rRes.length > 0
          ? Math.hypot(uRes[0]!.x - rRes[0]!.x, uRes[0]!.y - rRes[0]!.y)
          : CONTOUR_ZERO_DIST;
      const endDist =
        uRes.length > 0 && rRes.length > 0
          ? Math.hypot(
              uRes[uRes.length - 1]!.x - rRes[rRes.length - 1]!.x,
              uRes[uRes.length - 1]!.y - rRes[rRes.length - 1]!.y,
            )
          : CONTOUR_ZERO_DIST;
      const anchorDist = 0.5 * (startDist + endDist);

      const reversed = isStrokeReversed(uStroke, rStroke, forwardDist, reverseDist);
      if (reversed) {
        reversedStrokes.push(i + 1);
      }

      const revStartDist =
        uRes.length > 0 && rRes.length > 0
          ? Math.hypot(uRes[0]!.x - rRes[rRes.length - 1]!.x, uRes[0]!.y - rRes[rRes.length - 1]!.y)
          : CONTOUR_ZERO_DIST;
      const revEndDist =
        uRes.length > 0 && rRes.length > 0
          ? Math.hypot(uRes[uRes.length - 1]!.x - rRes[0]!.x, uRes[uRes.length - 1]!.y - rRes[0]!.y)
          : CONTOUR_ZERO_DIST;
      const revAnchorDist = 0.5 * (revStartDist + revEndDist);

      const geomDist = reversed
        ? 0.68 * reverseDist + 0.32 * revAnchorDist
        : 0.68 * forwardDist + 0.32 * anchorDist;
      const rawGeomScore = 100 * Math.max(0, 1 - geomDist / CONTOUR_ZERO_DIST);
      let strokeScore = Math.round(rawGeomScore * lengthFactor);
      if (reversed) {
        strokeScore = Math.min(strokeScore, 52);
      }

      let strokeStatus: 'ok' | 'warn' | 'bad' = 'ok';
      let reason: StrokeErrorReason | undefined;
      let message: string | undefined;

      if (reversed) {
        strokeStatus = 'bad';
        reason = 'reversed';
        message = 'проведена в обратную сторону';
      } else if (effectiveRatio > 1.65) {
        strokeStatus = 'bad';
        reason = 'length';
        message = 'слишком длинная (лишние петли или штриховка)';
      } else if (effectiveRatio < 0.52) {
        strokeStatus = 'bad';
        reason = 'length';
        message = 'слишком короткая';
      } else if (strokeScore < 50) {
        strokeStatus = 'bad';
        reason = anchorDist > forwardDist * 1.15 ? 'position' : 'shape';
        message =
          reason === 'position'
            ? 'начало или конец смещены от образца'
            : 'траектория не совпадает с образцом';
      } else if (strokeScore < 68) {
        strokeStatus = 'warn';
        if (effectiveRatio > 1.45 || effectiveRatio < 0.65) {
          reason = 'length';
          message = 'чуть уточни длину черты';
        } else if (anchorDist > 0.13) {
          reason = 'position';
          message = 'чуть смещена точка начала или конца';
        } else {
          reason = 'shape';
          message = 'чуть уточни изгиб по образцу';
        }
      }

      sumScore += strokeScore;
      if (strokeScore < minScore) minScore = strokeScore;

      perStroke.push({
        index: i + 1,
        score: strokeScore,
        status: strokeStatus,
        ...(reason ? { reason } : {}),
        ...(message ? { message } : {}),
        lengthRatio: Math.round(effectiveRatio * 100) / 100,
      });
    }

    const avgScore = sumScore / expectedStrokes;
    // Слабая или хаотичная черта тянет вниз общую оценку, чтобы каракули не проскакивали
    let blended = 0.65 * avgScore + 0.35 * minScore;
    if (minScore < 35) {
      blended = Math.min(blended, minScore + 18);
    }
    contourScore = Math.round(Math.max(0, Math.min(100, blended)));
  } else {
    // Несовпадение числа черт: считаем общий контур с защитой от гигантских каракуль по суммарной длине
    const totalUserLen = userStrokes.reduce((acc, s) => acc + strokePathLength(s), 0);
    const totalRefLen = refPointLists.reduce((acc, s) => acc + strokePathLength(s), 0);
    const totalRatio = (totalUserLen + 0.08) / (totalRefLen + 0.08);
    const totalLenFactor =
      totalRatio > 1.65
        ? Math.max(0.08, 1 - (totalRatio - 1.65) * 0.85)
        : totalRatio < 0.45
          ? Math.max(0.2, 1 - (0.45 - totalRatio) * 1.4)
          : 1;
    contourScore = Math.round(Math.max(0, Math.min(100, globalContourRaw * totalLenFactor)));

    for (let i = 0; i < userStrokes.length; i++) {
      const uRes = userResampled[i] ?? [];
      if (i >= expectedStrokes) {
        perStroke.push({
          index: i + 1,
          score: 20,
          status: 'bad',
          reason: 'extra',
          message: 'лишняя черта',
        });
        continue;
      }
      const distToRef = meanNearestDistance(uRes, refPts);
      const localScore = Math.round(
        Math.max(0, Math.min(100, 100 * (1 - distToRef / CONTOUR_ZERO_DIST))) * totalLenFactor,
      );
      const isBad = localScore < 50 || totalRatio > 1.75;
      perStroke.push({
        index: i + 1,
        score: localScore,
        status: isBad ? 'bad' : localScore < 68 ? 'warn' : 'ok',
        ...(isBad
          ? {
              reason: totalRatio > 1.75 ? 'length' : 'shape',
              message:
                totalRatio > 1.75
                  ? 'слишком длинная линия / лишние петли'
                  : 'далеко от контура знака',
            }
          : {}),
      });
    }
  }

  const badStrokes = perStroke.filter((s) => s.status === 'bad');
  const hasScribbleLengthError = perStroke.some((s) => s.reason === 'length' && s.status === 'bad');

  let status: EvalStatus;
  if (
    strokeCountMatch &&
    contourScore >= 65 &&
    reversedStrokes.length === 0 &&
    badStrokes.length === 0
  ) {
    status = 'pass';
  } else if (
    (strokeCountMatch && contourScore >= 45 && !hasScribbleLengthError) ||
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
    } else if (badStrokes.length > 0) {
      summary = `Почти — поправь черту № ${badStrokes.map((b) => b.index).join(', ')}`;
    } else {
      summary = 'Близко — уточни форму и пропорции';
    }
  } else {
    if (!strokeCountMatch) {
      summary =
        diff > 0
          ? `Лишних черт: ${diff} (${userStrokes.length} вместо ${expectedStrokes})`
          : `Не хватает черт: ${-diff} (${userStrokes.length} из ${expectedStrokes})`;
    } else if (hasScribbleLengthError) {
      summary = `Черты не совпадают по длине (№ ${badStrokes.map((b) => b.index).join(', ')})`;
    } else if (reversedStrokes.length > 0) {
      summary = `Направление черт ${reversedStrokes.join(', ')} — в обратную сторону`;
    } else if (badStrokes.length > 0) {
      summary = `Попробуй ещё раз — проверь черту № ${badStrokes.map((b) => b.index).join(', ')}`;
    } else {
      summary = 'Попробуй ещё раз — контур пока далеко от образца';
    }
  }

  const details: string[] = [
    `Точность черт: ${contourScore}%`,
    strokeCountMatch
      ? `Число черт совпадает: ${expectedStrokes}`
      : `Черт: ${userStrokes.length} из ${expectedStrokes}`,
  ];
  if (reversedStrokes.length > 0) {
    details.push(`Обратное направление: черта № ${reversedStrokes.join(', ')}`);
  }
  for (const diag of perStroke) {
    if ((diag.status === 'bad' || diag.status === 'warn') && diag.message && diag.reason !== 'reversed') {
      details.push(`Черта ${diag.index}: ${diag.message}`);
    }
  }
  if (status !== 'pass' && details.length <= 2) {
    details.push('Веди каждую черту по порядку (1 → N) ближе к направляющим сетки');
  }

  return {
    status,
    contourScore,
    userStrokes: userStrokes.length,
    expectedStrokes,
    strokeCountMatch,
    reversedStrokes,
    perStroke,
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
