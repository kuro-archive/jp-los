// ══════════════════════════════════════════════════════════════════════════════
// АДАПТИВНЫЙ FSRS-LITE ДЛЯ КОЛОД .NET И ЯПОНСКОГО (N5–N3)
// Полностью чистые функции, 100% обратная совместимость с классическим `box: 0..5`.
// ══════════════════════════════════════════════════════════════════════════════

import { addDays, daysBetween } from './dates';

export type FsrsGrade = 'again' | 'hard' | 'good' | 'easy';

export interface FsrsState {
  /** Стабильность памяти в днях (интервал до 90% вероятности вспоминания) */
  readonly stability: number;
  /** Индивидуальная сложность карточки (1.0 — очень лёгкая, 10.0 — очень сложная) */
  readonly difficulty: number;
  /** Сколько раз карточка проходила повторение */
  readonly reps: number;
  /** Количество срывов («Снова») — используется для детекции хрупких карточек (leeches) */
  readonly lapses: number;
  /** ISO-дата последнего повторения */
  readonly lastReviewAt: string;
}

export interface FsrsCardLike {
  readonly box?: number;
  readonly seen: number;
  readonly known: boolean;
  readonly due?: string | null;
  readonly nextReviewAt?: string | null;
  readonly fsrs?: FsrsState;
}

export interface FsrsScheduleResult {
  readonly fsrs: FsrsState;
  readonly nextIntervalDays: number;
  readonly due: string;
  readonly box: number;
  readonly known: boolean;
}

const LEGACY_STABILITY_BY_BOX: readonly number[] = [0.5, 1.5, 3.5, 7.5, 16, 35];

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Восстанавливает или инициализирует FSRS-состояние карточки (включая старые карты без `fsrs`). */
export function resolveFsrsState(card: FsrsCardLike, today: string): FsrsState {
  if (card.fsrs) {
    return {
      stability: clamp(card.fsrs.stability, 0.4, 365),
      difficulty: clamp(card.fsrs.difficulty, 1, 10),
      reps: Math.max(0, Math.floor(card.fsrs.reps)),
      lapses: Math.max(0, Math.floor(card.fsrs.lapses)),
      lastReviewAt: card.fsrs.lastReviewAt || today,
    };
  }

  const boxIdx = clamp(Math.floor(card.box || 0), 0, LEGACY_STABILITY_BY_BOX.length - 1);
  const baseStability = LEGACY_STABILITY_BY_BOX[boxIdx] ?? 0.5;
  const reps = Math.max(0, Math.floor(card.seen || 0));
  const initialDiff = card.known ? 4.4 : reps > 0 ? 5.6 : 5.0;

  return {
    stability: baseStability,
    difficulty: initialDiff,
    reps,
    lapses: !card.known && reps > 1 ? 1 : 0,
    lastReviewAt: card.due ? addDays(card.due, -Math.max(1, Math.round(baseStability))) : today,
  };
}

/** Переводит стабильность в совместимый индекс коробки 0..5 для существующих метрик и фильтров. */
export function stabilityToBox(stability: number, grade: FsrsGrade): number {
  if (grade === 'again') return 0;
  if (stability < 2) return 1;
  if (stability < 5.5) return 2;
  if (stability < 13) return 3;
  if (stability < 28) return 4;
  return 5;
}

/** Вычисляет новое FSRS-состояние и дату следующего показа для выбранной оценки. */
export function scheduleFsrs(
  card: FsrsCardLike,
  grade: FsrsGrade,
  today: string,
): FsrsScheduleResult {
  const prev = resolveFsrsState(card, today);
  const isFirst = prev.reps === 0;
  const elapsedDays = isFirst
    ? 0
    : Math.max(0, daysBetween(prev.lastReviewAt, today));

  // Приблизительная текущая вспоминаемость R(t, S) = (1 + t / (9 * S))^(-1)
  const retrievability =
    isFirst || prev.stability <= 0
      ? 0.9
      : 1 / (1 + elapsedDays / (9 * prev.stability));

  let nextDifficulty = prev.difficulty;
  let nextStability = prev.stability;
  let nextLapses = prev.lapses;
  let nextIntervalDays = 1;

  if (grade === 'again') {
    nextLapses = prev.lapses + 1;
    nextDifficulty = clamp(prev.difficulty + 0.85, 1, 10);
    // После срыва стабильность откатывается, но не обнуляется полностью у уже выученных карт
    nextStability = isFirst
      ? 0.5
      : clamp(Math.max(0.5, prev.stability * 0.28), 0.5, 4);
    nextIntervalDays = 0; // Показать снова сегодня
  } else if (isFirst) {
    // Первое прохождение карточки
    if (grade === 'hard') {
      nextDifficulty = clamp(prev.difficulty + 0.35, 1, 10);
      nextStability = 1.2;
      nextIntervalDays = 1;
    } else if (grade === 'good') {
      nextDifficulty = prev.difficulty;
      nextStability = 3.0;
      nextIntervalDays = 3;
    } else {
      nextDifficulty = clamp(prev.difficulty - 0.65, 1, 10);
      nextStability = 6.0;
      nextIntervalDays = 6;
    }
  } else {
    // Повторное прохождение с учётом сложности D и бонуса за вспоминание на грани забывания
    const difficultyFactor = (11 - prev.difficulty) / 6; // ~0.17..1.67
    const spacingBonus = 1 + Math.max(0, 0.92 - retrievability) * 1.4;

    if (grade === 'hard') {
      nextDifficulty = clamp(prev.difficulty + 0.3, 1, 10);
      nextStability = clamp(
        prev.stability * (1.15 + 0.12 * difficultyFactor),
        1,
        180,
      );
      nextIntervalDays = Math.max(1, Math.round(nextStability));
    } else if (grade === 'good') {
      nextDifficulty = clamp(prev.difficulty - 0.08, 1, 10);
      nextStability = clamp(
        prev.stability * (1.55 + 0.48 * difficultyFactor * spacingBonus),
        2,
        240,
      );
      nextIntervalDays = Math.max(2, Math.round(nextStability));
    } else {
      // easy
      nextDifficulty = clamp(prev.difficulty - 0.55, 1, 10);
      nextStability = clamp(
        prev.stability * (2.15 + 0.72 * difficultyFactor * spacingBonus),
        4,
        365,
      );
      nextIntervalDays = Math.max(4, Math.round(nextStability));
    }
  }

  const nextFsrs: FsrsState = {
    stability: round2(nextStability),
    difficulty: round2(nextDifficulty),
    reps: prev.reps + 1,
    lapses: nextLapses,
    lastReviewAt: today,
  };

  return {
    fsrs: nextFsrs,
    nextIntervalDays,
    due: nextIntervalDays === 0 ? today : addDays(today, nextIntervalDays),
    box: stabilityToBox(nextStability, grade),
    known: grade !== 'again',
  };
}

export function formatFsrsInterval(days: number): string {
  if (days <= 0) return 'сегодня';
  if (days === 1) return '1 д';
  if (days < 30) return `${days} д`;
  const months = Math.round((days / 30) * 10) / 10;
  return `${months} мес`;
}

export interface FsrsButtonPreview {
  readonly grade: FsrsGrade;
  readonly keyHint: '1' | '2' | '3' | '4';
  readonly label: string;
  readonly intervalDays: number;
  readonly intervalLabel: string;
}

/** Предпросмотр интервалов для всех 4 кнопок оценки до нажатия. */
export function previewFsrsIntervals(card: FsrsCardLike, today: string): readonly FsrsButtonPreview[] {
  const specs: ReadonlyArray<{ grade: FsrsGrade; keyHint: '1' | '2' | '3' | '4'; label: string }> = [
    { grade: 'again', keyHint: '1', label: 'Снова' },
    { grade: 'hard', keyHint: '2', label: 'Трудно' },
    { grade: 'good', keyHint: '3', label: 'Хорошо' },
    { grade: 'easy', keyHint: '4', label: 'Легко' },
  ];
  return specs.map((s) => {
    const res = scheduleFsrs(card, s.grade, today);
    return {
      grade: s.grade,
      keyHint: s.keyHint,
      label: s.label,
      intervalDays: res.nextIntervalDays,
      intervalLabel: formatFsrsInterval(res.nextIntervalDays),
    };
  });
}

/** Хрупкая карточка (leech): 3+ срывов «Снова» или сложная карточка с повторными срывами. */
export function isLeechCard(card: FsrsCardLike): boolean {
  const lapses = card.fsrs?.lapses ?? 0;
  if (lapses >= 3) return true;
  if (lapses >= 2 && (card.fsrs?.difficulty ?? 5) >= 7.5) return true;
  return false;
}

export interface ReviewForecastDay {
  readonly offset: number;
  readonly iso: string;
  readonly label: string;
  readonly count: number;
}

/** Прогноз нагрузки повторений на ближайшие 7 дней (день 0 = просрочено + сегодня). */
export function computeReviewForecast7d(
  cards: ReadonlyArray<Pick<FsrsCardLike, 'due' | 'seen'>>,
  today: string,
): readonly ReviewForecastDay[] {
  const buckets = Array.from({ length: 7 }, (_, offset) => ({
    offset,
    iso: addDays(today, offset),
    label: offset === 0 ? 'Сегодня' : `+${offset}д`,
    count: 0,
  }));

  for (const c of cards) {
    if (!c.due) {
      if (c.seen === 0) buckets[0]!.count += 1;
      continue;
    }
    const diff = daysBetween(today, c.due);
    if (diff <= 0) {
      buckets[0]!.count += 1;
    } else if (diff < 7) {
      buckets[diff]!.count += 1;
    }
  }

  return buckets;
}
