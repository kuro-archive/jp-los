import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import { HIRAGANA_SEED, KATAKANA_SEED, type KanaEntry, type KanaVariant } from '../../data/kana';
import { KANJI_COUNTS, KANJI_SEED, type KanjiLevel } from '../../data/kanji';
import { getGlyphStrokeSpec } from '../../data/strokes';
import { getSvgPathStart } from '../../data/svgPathSampler';
import { CardTitle } from './CardTitle';
import { IconSpeaker } from './icons';
import { speakJapanese } from './ops';
import {
  applyPracticeStat,
  buildRetryPool,
  evaluatePracticeStrokes,
  needsRetry,
  togglePracticeHardMap,
  type PracticeCharStat,
  type StrokeEvaluationResult,
} from './practiceEval';

export type PracticeScript = 'hiragana' | 'katakana' | 'kanji';
export type PracticeKanjiFilter = 'ALL' | KanjiLevel;

export interface PracticeStrokePoint {
  readonly x: number;
  readonly y: number;
}

export type PracticeStroke = readonly PracticeStrokePoint[];

export interface PracticeItem {
  readonly char: string;
  readonly label: string;
  readonly sublabel: string;
  readonly group: string;
  readonly script: PracticeScript;
  readonly variant?: KanaVariant;
  readonly level?: KanjiLevel;
  readonly on?: string;
  readonly kun?: string;
  readonly meaning?: string;
  readonly example?: string;
}

export interface PracticeRequest {
  readonly char: string;
  readonly script?: PracticeScript;
  readonly level?: PracticeKanjiFilter;
  readonly nonce: number;
}

export interface KanaKanjiPracticeProps {
  readonly practiceRequest?: PracticeRequest | null;
  readonly onNotify?: (msg: string) => void;
  readonly practiceStats?: Readonly<Record<string, PracticeCharStat>>;
  readonly onRecordPractice?: (char: string, passed: boolean, score: number) => void;
  readonly onStudyCredit?: (minutes: number, char: string) => void;
  readonly onToggleHard?: (char: string) => void;
}

function mapKanaItem(entry: KanaEntry): PracticeItem {
  return {
    char: entry.char,
    label: entry.romaji,
    sublabel: `${entry.romaji} · ${entry.row}`,
    group: entry.row,
    script: entry.script,
    variant: entry.variant,
  };
}

export function getPracticePool(options: {
  readonly script: PracticeScript;
  readonly kanaShowDakuten: boolean;
  readonly kanjiLevel: PracticeKanjiFilter;
}): readonly PracticeItem[] {
  if (options.script === 'hiragana') {
    const base = options.kanaShowDakuten
      ? HIRAGANA_SEED
      : HIRAGANA_SEED.filter((k) => k.variant !== 'dakuten');
    return base.map(mapKanaItem);
  }
  if (options.script === 'katakana') {
    const base = options.kanaShowDakuten
      ? KATAKANA_SEED
      : KATAKANA_SEED.filter((k) => k.variant !== 'dakuten');
    return base.map(mapKanaItem);
  }
  const filtered =
    options.kanjiLevel === 'ALL'
      ? KANJI_SEED
      : KANJI_SEED.filter((k) => k.level === options.kanjiLevel);
  return filtered.map((k) => ({
    char: k.char,
    label: k.meaning,
    sublabel: `${k.on} / ${k.kun}`,
    group: k.level,
    script: 'kanji',
    level: k.level,
    on: k.on,
    kun: k.kun,
    meaning: k.meaning,
    example: k.example,
  }));
}

export function stepPracticeChar(
  pool: readonly PracticeItem[],
  currentChar: string,
  dir: -1 | 1,
): string {
  if (pool.length === 0) return currentChar;
  const idx = pool.findIndex((item) => item.char === currentChar);
  if (idx === -1) return pool[0]?.char ?? currentChar;
  const nextIdx = (idx + dir + pool.length) % pool.length;
  return pool[nextIdx]?.char ?? currentChar;
}

export function pickRandomPracticeChar(
  pool: readonly PracticeItem[],
  currentChar: string,
  rand: () => number = Math.random,
): string {
  if (pool.length === 0) return currentChar;
  if (pool.length === 1) return pool[0]?.char ?? currentChar;
  const candidates = pool.filter((item) => item.char !== currentChar);
  const source = candidates.length > 0 ? candidates : pool;
  const raw = Math.floor(rand() * source.length);
  const idx = Math.max(0, Math.min(source.length - 1, raw));
  return source[idx]?.char ?? currentChar;
}

export function normalizeCanvasPoint(
  clientX: number,
  clientY: number,
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
): PracticeStrokePoint {
  const safeW = rect.width > 0 ? rect.width : 1;
  const safeH = rect.height > 0 ? rect.height : 1;
  const x = Math.max(0, Math.min(1, (clientX - rect.left) / safeW));
  const y = Math.max(0, Math.min(1, (clientY - rect.top) / safeH));
  return { x, y };
}

export function resolveCanvasInkColor(computedColor: string, fallback = '#ede9e0'): string {
  const trimmed = computedColor.trim();
  if (trimmed === '' || trimmed.startsWith('var(')) {
    return fallback;
  }
  const lower = trimmed.toLowerCase();
  if (lower === '#000' || lower === '#000000' || lower === 'rgb(0, 0, 0)') {
    return fallback;
  }
  return trimmed;
}

function readCanvasInkColor(canvas: HTMLCanvasElement): string {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return '#ede9e0';
  }
  const styles = window.getComputedStyle(canvas);
  const textToken = styles.getPropertyValue('--text').trim();
  const accentToken = styles.getPropertyValue('--accent').trim();
  const fallback = resolveCanvasInkColor(accentToken, '#ede9e0');
  return resolveCanvasInkColor(textToken, fallback);
}

function drawStrokePath(
  ctx: CanvasRenderingContext2D,
  stroke: PracticeStroke,
  width: number,
  height: number,
  lineWidth: number,
): void {
  const first = stroke[0];
  if (!first) return;
  if (stroke.length === 1) {
    ctx.beginPath();
    ctx.arc(first.x * width, first.y * height, lineWidth * 0.52, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(first.x * width, first.y * height);

  if (stroke.length === 2) {
    const second = stroke[1]!;
    ctx.lineTo(second.x * width, second.y * height);
    ctx.stroke();
    return;
  }

  for (let i = 1; i < stroke.length - 1; i++) {
    const curr = stroke[i]!;
    const next = stroke[i + 1]!;
    const midX = ((curr.x + next.x) * 0.5) * width;
    const midY = ((curr.y + next.y) * 0.5) * height;
    ctx.quadraticCurveTo(curr.x * width, curr.y * height, midX, midY);
  }
  const last = stroke[stroke.length - 1]!;
  ctx.lineTo(last.x * width, last.y * height);
  ctx.stroke();
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function KanaKanjiPractice({
  practiceRequest,
  onNotify,
  practiceStats,
  onRecordPractice,
  onStudyCredit,
  onToggleHard,
}: KanaKanjiPracticeProps) {
  const uid = useId().replace(/:/g, '');
  const initialHiraganaEntry = practiceRequest
    ? HIRAGANA_SEED.find((k) => k.char === practiceRequest.char)
    : undefined;
  const initialKatakanaEntry = practiceRequest
    ? KATAKANA_SEED.find((k) => k.char === practiceRequest.char)
    : undefined;
  const initialKanjiEntry = practiceRequest
    ? KANJI_SEED.find((k) => k.char === practiceRequest.char)
    : undefined;
  const initialScript: PracticeScript = practiceRequest
    ? (practiceRequest.script ??
      (initialHiraganaEntry
        ? 'hiragana'
        : initialKatakanaEntry
          ? 'katakana'
          : 'kanji'))
    : 'hiragana';

  const [script, setScript] = useState<PracticeScript>(initialScript);
  const [kanaShowDakuten, setKanaShowDakuten] = useState<boolean>(
    Boolean(
      initialHiraganaEntry?.variant === 'dakuten' ||
        initialKatakanaEntry?.variant === 'dakuten',
    ),
  );
  const [kanjiLevel, setKanjiLevel] = useState<PracticeKanjiFilter>(
    practiceRequest?.level ?? initialKanjiEntry?.level ?? 'N5',
  );
  const [selectedChar, setSelectedChar] = useState<string>(
    practiceRequest?.char ?? HIRAGANA_SEED[0]?.char ?? 'あ',
  );
  const [showGuide, setShowGuide] = useState<boolean>(true);
  const [memoryRevealed, setMemoryRevealed] = useState<boolean>(false);
  const [retryOnly, setRetryOnly] = useState<boolean>(false);
  const [showHint, setShowHint] = useState<boolean>(false);
  const [strokes, setStrokes] = useState<readonly PracticeStroke[]>([]);
  const [evaluation, setEvaluation] = useState<StrokeEvaluationResult | null>(null);
  const [localStats, setLocalStats] = useState<Readonly<Record<string, PracticeCharStat>>>({});

  // Анимация порядка черт
  const [animating, setAnimating] = useState<boolean>(false);
  const [animStrokeIdx, setAnimStrokeIdx] = useState<number>(0);
  const [animProgress, setAnimProgress] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const draftStrokeRef = useRef<PracticeStrokePoint[]>([]);
  const inkColorRef = useRef<string>('#ede9e0');
  const strokesRef = useRef<readonly PracticeStroke[]>(strokes);
  strokesRef.current = strokes;
  const evaluationRef = useRef<StrokeEvaluationResult | null>(evaluation);
  evaluationRef.current = evaluation;
  const attemptRecordedRef = useRef<boolean>(false);

  const effectiveStats = practiceStats ?? localStats;

  const recordPracticeAttempt = useCallback(
    (char: string, passed: boolean, score: number): void => {
      if (attemptRecordedRef.current) return;
      attemptRecordedRef.current = true;
      if (onRecordPractice) {
        onRecordPractice(char, passed, score);
      } else {
        setLocalStats((prev) => applyPracticeStat(prev, char, passed, score));
      }
      if (passed) {
        onStudyCredit?.(2, char);
      }
    },
    [onRecordPractice, onStudyCredit],
  );

  const handleToggleHard = useCallback(
    (char: string): void => {
      if (onToggleHard) {
        onToggleHard(char);
      } else {
        setLocalStats((prev) => togglePracticeHardMap(prev, char));
      }
    },
    [onToggleHard],
  );

  // Синхронизация запроса на практику из KanjiMatrix или KanaTrainer («Прописать 筆»)
  useEffect(() => {
    if (!practiceRequest) return;
    const hEntry = HIRAGANA_SEED.find((k) => k.char === practiceRequest.char);
    const kEntry = KATAKANA_SEED.find((k) => k.char === practiceRequest.char);
    const jEntry = KANJI_SEED.find((k) => k.char === practiceRequest.char);
    const resolvedScript: PracticeScript =
      practiceRequest.script ??
      (hEntry ? 'hiragana' : kEntry ? 'katakana' : 'kanji');

    setScript(resolvedScript);
    if (resolvedScript === 'hiragana' || resolvedScript === 'katakana') {
      const kanaMatch = resolvedScript === 'hiragana' ? hEntry : kEntry;
      if (kanaMatch?.variant === 'dakuten') {
        setKanaShowDakuten(true);
      }
    } else {
      const resolvedLevel: PracticeKanjiFilter =
        practiceRequest.level ?? jEntry?.level ?? 'ALL';
      setKanjiLevel(resolvedLevel);
    }
    setRetryOnly(false);
    setSelectedChar(practiceRequest.char);
    draftStrokeRef.current = [];
    activePointerIdRef.current = null;
    attemptRecordedRef.current = false;
    setStrokes([]);
    setEvaluation(null);
    setMemoryRevealed(false);
    setAnimating(false);
  }, [
    practiceRequest?.nonce,
    practiceRequest?.char,
    practiceRequest?.script,
    practiceRequest?.level,
  ]);

  const basePool = useMemo(
    () =>
      getPracticePool({
        script,
        kanaShowDakuten,
        kanjiLevel,
      }),
    [script, kanaShowDakuten, kanjiLevel],
  );

  const retryPool = useMemo(
    () => buildRetryPool(basePool, effectiveStats),
    [basePool, effectiveStats],
  );

  const pool = retryOnly ? retryPool : basePool;

  const currentItem = useMemo(
    () => pool.find((item) => item.char === selectedChar) ?? pool[0] ?? null,
    [pool, selectedChar],
  );

  const currentSpec = useMemo(
    () => (currentItem ? getGlyphStrokeSpec(currentItem.char) : undefined),
    [currentItem?.char],
  );
  const referenceStrokes = currentSpec?.strokes ?? [];
  const referenceSvgPaths = currentSpec?.svgPaths ?? [];
  const expectedStrokes = referenceStrokes.length;
  const hasVectorGuide = referenceSvgPaths.length > 0;

  useEffect(() => {
    if (currentItem && currentItem.char !== selectedChar) {
      setSelectedChar(currentItem.char);
      draftStrokeRef.current = [];
      activePointerIdRef.current = null;
      attemptRecordedRef.current = false;
      setStrokes([]);
      setEvaluation(null);
      setMemoryRevealed(false);
      setAnimating(false);
    }
  }, [currentItem?.char, selectedChar]);

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = rect.width;
    const cssH = rect.height;
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(3, window.devicePixelRatio || 1)) : 1;
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const inkColor = readCanvasInkColor(canvas);
    inkColorRef.current = inkColor;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const lineWidth = Math.max(6, Math.round(cssW * 0.044 * 10) / 10);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = lineWidth;

    const evalState = draftStrokeRef.current.length === 0 ? evaluationRef.current : null;
    const strokeColors = {
      okPass: '#7da88b',
      warn: '#e0a458',
      bad: '#e0625c',
    };

    const currentStrokes = strokesRef.current;
    for (let i = 0; i < currentStrokes.length; i++) {
      const stroke = currentStrokes[i]!;
      const diag = evalState?.perStroke[i];
      let color = inkColor;
      if (diag) {
        if (diag.status === 'bad') color = strokeColors.bad;
        else if (diag.status === 'warn') color = strokeColors.warn;
        else if (evalState?.status === 'pass') color = strokeColors.okPass;
      }
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      drawStrokePath(ctx, stroke, cssW, cssH, lineWidth);
    }

    // Двойное кодирование проблемных черт: цвет + номер черты в точке старта
    if (evalState && evalState.status !== 'empty') {
      const badgeR = Math.max(10, Math.round(cssW * 0.036));
      ctx.font = `700 ${Math.round(badgeR * 1.15)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < currentStrokes.length; i++) {
        const stroke = currentStrokes[i]!;
        const diag = evalState.perStroke[i];
        const start = stroke[0];
        if (!start || !diag || diag.status === 'ok') continue;
        const bx = Math.max(badgeR + 3, Math.min(cssW - badgeR - 3, start.x * cssW));
        const by = Math.max(badgeR + 3, Math.min(cssH - badgeR - 3, start.y * cssH));
        const ringColor = diag.status === 'bad' ? strokeColors.bad : strokeColors.warn;
        ctx.beginPath();
        ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = '#151917';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = ringColor;
        ctx.stroke();
        ctx.fillStyle = ringColor;
        ctx.fillText(String(diag.index), bx, by + 0.5);
      }
      ctx.lineWidth = lineWidth;
    }

    if (draftStrokeRef.current.length > 0) {
      ctx.strokeStyle = inkColor;
      ctx.fillStyle = inkColor;
      drawStrokePath(ctx, draftStrokeRef.current, cssW, cssH, lineWidth);
    }
  }, []);

  useEffect(() => {
    renderCanvas();
  }, [strokes, evaluation, currentItem?.char, renderCanvas]);

  const hasCanvas = currentItem !== null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const syncSizeAndColor = (): void => {
      inkColorRef.current = readCanvasInkColor(canvas);
      renderCanvas();
    };

    syncSizeAndColor();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncSizeAndColor());
      ro.observe(canvas);
    }
    window.addEventListener('resize', syncSizeAndColor);

    let mo: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      mo = new MutationObserver(() => syncSizeAndColor());
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
    }

    return () => {
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', syncSizeAndColor);
    };
  }, [renderCanvas, hasCanvas]);

  // Блокировка нативного скролла и pull-to-refresh при тач-рисовании на мобильной PWA
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const preventTouchScroll = (e: TouchEvent): void => {
      e.preventDefault();
    };
    canvas.addEventListener('touchstart', preventTouchScroll, { passive: false });
    canvas.addEventListener('touchmove', preventTouchScroll, { passive: false });
    return () => {
      canvas.removeEventListener('touchstart', preventTouchScroll);
      canvas.removeEventListener('touchmove', preventTouchScroll);
    };
  }, [hasCanvas]);

  // Последовательная анимация порядка черт (1..N)
  useEffect(() => {
    if (!animating || referenceStrokes.length === 0) return undefined;

    if (prefersReducedMotion()) {
      let stepIdx = 0;
      setAnimStrokeIdx(0);
      setAnimProgress(1);
      const timer = window.setInterval(() => {
        stepIdx += 1;
        if (stepIdx >= referenceStrokes.length) {
          window.clearInterval(timer);
          setAnimating(false);
          setAnimStrokeIdx(0);
          setAnimProgress(0);
          return;
        }
        setAnimStrokeIdx(stepIdx);
        setAnimProgress(1);
      }, 450);
      return () => window.clearInterval(timer);
    }

    let rafId = 0;
    const strokeDurationMs = 620;
    const pauseMs = 180;
    const stepTotalMs = strokeDurationMs + pauseMs;
    const startedAt = performance.now();

    const tick = (now: number): void => {
      const elapsed = now - startedAt;
      const idx = Math.floor(elapsed / stepTotalMs);
      if (idx >= referenceStrokes.length) {
        setAnimating(false);
        setAnimStrokeIdx(0);
        setAnimProgress(0);
        return;
      }
      const inStep = elapsed - idx * stepTotalMs;
      const progress = Math.max(0, Math.min(1, inStep / strokeDurationMs));
      setAnimStrokeIdx(idx);
      setAnimProgress(progress);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [animating, currentItem?.char, referenceStrokes.length]);

  const resetDrawingState = (): void => {
    draftStrokeRef.current = [];
    activePointerIdRef.current = null;
    attemptRecordedRef.current = false;
    setStrokes([]);
    setEvaluation(null);
    setMemoryRevealed(false);
    setAnimating(false);
  };

  const selectCharacter = (char: string): void => {
    resetDrawingState();
    setSelectedChar(char);
  };

  const switchScript = (nextScript: PracticeScript): void => {
    setScript(nextScript);
    const nextBase = getPracticePool({
      script: nextScript,
      kanaShowDakuten,
      kanjiLevel,
    });
    const nextPool = retryOnly ? buildRetryPool(nextBase, effectiveStats) : nextBase;
    const first =
      nextPool[0]?.char ??
      nextBase[0]?.char ??
      (nextScript === 'katakana' ? 'ア' : nextScript === 'kanji' ? '一' : 'あ');
    resetDrawingState();
    setSelectedChar(first);
  };

  const handleCheck = (overrideStrokes?: readonly PracticeStroke[]): void => {
    if (!currentItem) return;
    const targetStrokes = overrideStrokes ?? strokes;
    const result = evaluatePracticeStrokes(targetStrokes, referenceStrokes);
    setEvaluation(result);
    if (!showGuide && result.status !== 'empty') {
      setMemoryRevealed(true);
    }
    if (result.status !== 'empty') {
      recordPracticeAttempt(currentItem.char, result.status === 'pass', result.contourScore);
    }
  };

  const handlePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerIdRef.current !== null) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    activePointerIdRef.current = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Игнорируем в окружениях без setPointerCapture
    }
    const rect = canvas.getBoundingClientRect();
    const pt = normalizeCanvasPoint(e.clientX, e.clientY, rect);
    draftStrokeRef.current = [pt];
    renderCanvas();
  };

  const handlePointerMove = (e: PointerEvent): void => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const events =
      typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    const sourceEvents = events.length > 0 ? events : [e];
    for (const ev of sourceEvents) {
      const pt = normalizeCanvasPoint(ev.clientX, ev.clientY, rect);
      const prev = draftStrokeRef.current[draftStrokeRef.current.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.003) {
        draftStrokeRef.current.push(pt);
      }
    }
    renderCanvas();
  };

  const finishStroke = (e: PointerEvent, commit: boolean): void => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Игнорируем ошибку освобождения capture
      }
    }
    const finalized = draftStrokeRef.current;
    draftStrokeRef.current = [];
    if (commit && finalized.length > 0) {
      attemptRecordedRef.current = false;
      const nextStrokes = [...strokesRef.current, [...finalized]];
      setStrokes(nextStrokes);
      // В режиме с образцом автопроверяем при совпадении ожидаемого числа черт;
      // в режиме «По памяти» оставляем знак скрытым до явного нажатия «Проверить».
      if (showGuide && expectedStrokes > 0 && nextStrokes.length === expectedStrokes && currentItem) {
        const result = evaluatePracticeStrokes(nextStrokes, referenceStrokes);
        setEvaluation(result);
        recordPracticeAttempt(currentItem.char, result.status === 'pass', result.contourScore);
      } else {
        setEvaluation(null);
      }
    } else {
      renderCanvas();
    }
  };

  const handleUndo = (): void => {
    draftStrokeRef.current = [];
    attemptRecordedRef.current = false;
    setEvaluation(null);
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleClear = (): void => {
    draftStrokeRef.current = [];
    activePointerIdRef.current = null;
    attemptRecordedRef.current = false;
    setStrokes([]);
    setEvaluation(null);
    if (!showGuide) {
      setMemoryRevealed(false);
    }
  };

  const toggleGuideMode = (): void => {
    setShowGuide((prev) => {
      const next = !prev;
      if (next) {
        setMemoryRevealed(false);
      } else {
        setAnimating(false);
        setMemoryRevealed(false);
      }
      return next;
    });
  };

  const speakCurrent = (): void => {
    if (!currentItem) return;
    if (!speakJapanese(currentItem.char)) {
      onNotify?.('Синтез речи ja-JP недоступен в этом браузере');
    }
  };

  const isGuideVisible = showGuide || memoryRevealed;
  const isMemoryMasked = !showGuide && !memoryRevealed;
  const currentStat = currentItem ? effectiveStats[currentItem.char] : undefined;
  const isCurrentHard = Boolean(currentStat?.hard);

  const rawExample = currentItem ? (currentItem.example ?? currentSpec?.example ?? '') : '';
  const displayGroup = currentItem
    ? isMemoryMasked
      ? currentItem.group.replaceAll(currentItem.char, '＿')
      : currentItem.group
    : '';
  const displaySublabel = currentItem
    ? isMemoryMasked
      ? currentItem.sublabel.replaceAll(currentItem.char, '＿')
      : currentItem.sublabel
    : '';
  const displayExample =
    currentItem && rawExample
      ? isMemoryMasked
        ? rawExample.replaceAll(currentItem.char, '＿')
        : rawExample
      : '';
  const displayRadical =
    currentItem && currentSpec?.radical
      ? isMemoryMasked
        ? currentSpec.radical.replaceAll(currentItem.char, '＿')
        : currentSpec.radical
      : '';
  const displayRadicalMeaning =
    currentItem && currentSpec?.radicalMeaning
      ? isMemoryMasked
        ? currentSpec.radicalMeaning.replaceAll(currentItem.char, '＿')
        : currentSpec.radicalMeaning
      : '';
  const displayTip =
    currentItem && currentSpec?.tip
      ? isMemoryMasked
        ? currentSpec.tip.replaceAll(currentItem.char, '＿')
        : currentSpec.tip
      : '';

  const markerActiveId = `p-arrow-active-${uid}`;

  return (
    <section class="d-card d-practice-card" aria-label="Прописи каны и кандзи">
      <div class="d-row-between d-mb-10">
        <CardTitle
          mark="筆"
          text="Прописи · Хирагана, Катакана и Кандзи"
          aside={`${pool.length} зн. · штрихов: ${strokes.length}${expectedStrokes > 0 ? `/${expectedStrokes}` : ''}`}
          extra="d-mb-0"
        />
        <div class="d-seg d-seg--sm" role="tablist" aria-label="Выбор азбуки для прописи">
          {([
            ['hiragana', 'Хирагана'],
            ['katakana', 'Катакана'],
            ['kanji', 'Кандзи'],
          ] as const).map(([id, label]) => (
            <button
              type="button"
              key={id}
              role="tab"
              aria-selected={script === id}
              class={script === id ? 'is-on' : ''}
              onClick={() => switchScript(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div class="d-practice-toolbar">
        <div class="d-practice-filters">
          {script === 'kanji' ? (
            <div class="d-cats" role="group" aria-label="Уровень кандзи для прописи">
              {([
                ['ALL', `Все (${KANJI_COUNTS.total})`],
                ['N5', `N5 (${KANJI_COUNTS.N5})`],
                ['N4', `N4 (${KANJI_COUNTS.N4})`],
                ['N3', `N3 (${KANJI_COUNTS.N3})`],
              ] as const).map(([lv, label]) => (
                <button
                  type="button"
                  key={lv}
                  class={kanjiLevel === lv ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
                  onClick={() => setKanjiLevel(lv)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div class="d-cats" role="group" aria-label="Набор знаков каны">
              <button
                type="button"
                class={!kanaShowDakuten ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
                onClick={() => setKanaShowDakuten(false)}
              >
                Базовые 46
              </button>
              <button
                type="button"
                class={kanaShowDakuten ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
                onClick={() => setKanaShowDakuten(true)}
              >
                Все + дакутэн (71)
              </button>
            </div>
          )}

          <button
            type="button"
            class={retryOnly ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
            aria-pressed={retryOnly}
            onClick={() => setRetryOnly((v) => !v)}
          >
            Ошибки / трудные ({retryPool.length})
          </button>
        </div>

        <div class="d-practice-nav">
          <button
            type="button"
            class="d-btn d-btn--sm"
            disabled={!currentItem}
            onClick={() => {
              if (currentItem) selectCharacter(stepPracticeChar(pool, currentItem.char, -1));
            }}
          >
            ← Предыдущий
          </button>
          <button
            type="button"
            class="d-btn d-btn--sm"
            disabled={!currentItem}
            onClick={() => {
              if (currentItem) selectCharacter(pickRandomPracticeChar(pool, currentItem.char));
            }}
          >
            Случайный
          </button>
          <button
            type="button"
            class="d-btn d-btn--sm"
            disabled={!currentItem}
            onClick={() => {
              if (currentItem) selectCharacter(stepPracticeChar(pool, currentItem.char, 1));
            }}
          >
            Следующий →
          </button>
        </div>
      </div>

      {currentItem ? (
        <div class="d-practice-layout">
          <div class="d-practice-stage">
            <div class="d-practice-meta">
              <div class="d-practice-meta__head">
                <span
                  class={isMemoryMasked ? 'd-practice-meta__char is-masked' : 'd-practice-meta__char'}
                  aria-label={isMemoryMasked ? 'Знак скрыт в режиме по памяти' : currentItem.char}
                >
                  {isMemoryMasked ? '?' : currentItem.char}
                </span>
                <div class="d-practice-meta__copy">
                  <div class="d-practice-meta__title">
                    <span class="d-tag d-practice-meta__group">{displayGroup}</span>
                    <strong>{currentItem.label}</strong>
                    <button
                      type="button"
                      class="d-icon-btn"
                      aria-label="Озвучить знак"
                      onClick={speakCurrent}
                    >
                      <IconSpeaker size={15} />
                    </button>
                    <button
                      type="button"
                      class={isCurrentHard ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                      aria-pressed={isCurrentHard}
                      onClick={() => handleToggleHard(currentItem.char)}
                    >
                      {isCurrentHard ? 'Трудный ★' : 'Трудный ☆'}
                    </button>
                  </div>
                  {currentItem.script === 'kanji' ? (
                    <>
                      <div class="d-kanji-detail__readings">
                        <span>Он: <b>{currentItem.on}</b></span>
                        <span>Кун: <b>{currentItem.kun}</b></span>
                        {expectedStrokes > 0 ? (
                          <span>Черт: <b>{expectedStrokes}</b></span>
                        ) : null}
                      </div>
                      {displayExample ? (
                        <div class="d-kanji-detail__ex">{displayExample}</div>
                      ) : null}
                    </>
                  ) : (
                    <div class="d-muted-sm d-num d-practice-meta__sub">
                      {currentItem.script === 'hiragana' ? 'Хирагана' : 'Катакана'} · {displaySublabel}
                      {expectedStrokes > 0 ? ` · черт: ${expectedStrokes}` : ''}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div class="d-practice-pad">
              <div class="d-practice-underlay" aria-hidden="true">
                <svg
                  class="d-practice-grid-svg"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <line x1="50" y1="0" x2="50" y2="100" stroke-dasharray="3 3" />
                  <line x1="0" y1="50" x2="100" y2="50" stroke-dasharray="3 3" />
                  <line x1="0" y1="0" x2="100" y2="100" stroke-dasharray="2 4" class="is-diag" />
                  <line x1="100" y1="0" x2="0" y2="100" stroke-dasharray="2 4" class="is-diag" />
                </svg>

                {isGuideVisible && !hasVectorGuide ? (
                  <span class="d-practice-guide">{currentItem.char}</span>
                ) : null}

                {isGuideVisible && hasVectorGuide ? (
                  <svg
                    class="d-practice-guide-svg"
                    viewBox="0 0 109 109"
                    preserveAspectRatio="xMidYMid meet"
                  >
                    <defs>
                      <marker
                        id={markerActiveId}
                        viewBox="0 0 8 8"
                        refX="6"
                        refY="4"
                        markerWidth="4.4"
                        markerHeight="4.4"
                        orient="auto-start-reverse"
                      >
                        <path d="M 1 1.5 L 7 4 L 1 6.5 z" class="d-practice-arrow is-active" />
                      </marker>
                    </defs>

                    <g class="d-practice-stencil">
                      {referenceSvgPaths.map((d, idx) => {
                        const stencilCls = animating
                          ? 'd-practice-stencil-path is-anim-dim'
                          : idx < strokes.length
                            ? 'd-practice-stencil-path is-done'
                            : 'd-practice-stencil-path';
                        return <path key={idx} d={d} class={stencilCls} />;
                      })}
                    </g>

                    <g class="d-practice-guide-strokes">
                      {referenceSvgPaths.map((d, idx) => {
                        const start = getSvgPathStart(d);
                        if (!d || !start) return null;

                        if (animating) {
                          if (idx > animStrokeIdx) return null;
                          const isCurrent = idx === animStrokeIdx;
                          const stateCls = isCurrent ? 'is-active is-anim' : 'is-done is-anim';
                          const dashOffset = isCurrent ? Math.max(0, 100 * (1 - animProgress)) : 0;
                          const markerEnd =
                            isCurrent && animProgress >= 0.92 ? `url(#${markerActiveId})` : undefined;

                          return (
                            <g key={idx} class={`d-practice-guide-stroke ${stateCls}`}>
                              <path
                                d={d}
                                pathLength={100}
                                class="d-practice-guide-path"
                                markerEnd={markerEnd}
                                style={
                                  isCurrent
                                    ? { strokeDasharray: '100', strokeDashoffset: `${dashOffset}` }
                                    : undefined
                                }
                              />
                              {isCurrent ? (
                                <g class="d-practice-guide-badge">
                                  <circle cx={start[0]} cy={start[1]} r={3.4} />
                                  <text
                                    x={start[0]}
                                    y={start[1]}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                  >
                                    {idx + 1}
                                  </text>
                                </g>
                              ) : null}
                            </g>
                          );
                        }

                        const isActiveNext = idx === strokes.length && strokes.length < expectedStrokes;
                        if (!isActiveNext) return null;

                        return (
                          <g key={idx} class="d-practice-guide-stroke is-active">
                            <path
                              d={d}
                              pathLength={100}
                              class="d-practice-guide-path"
                              markerEnd={`url(#${markerActiveId})`}
                            />
                            <g class="d-practice-guide-badge">
                              <circle cx={start[0]} cy={start[1]} r={3.4} />
                              <text
                                x={start[0]}
                                y={start[1]}
                                textAnchor="middle"
                                dominantBaseline="central"
                              >
                                {idx + 1}
                              </text>
                            </g>
                          </g>
                        );
                      })}
                    </g>
                  </svg>
                ) : null}
              </div>

              <canvas
                ref={canvasRef}
                class="d-practice-canvas"
                aria-label={`Холст для прописи ${isMemoryMasked ? 'знака по памяти' : currentItem.char}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(e) => finishStroke(e, true)}
                onPointerCancel={(e) => finishStroke(e, false)}
              />
            </div>

            <div class="d-practice-controls">
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--primary"
                onClick={() => handleCheck()}
              >
                Проверить
              </button>
              <button
                type="button"
                class="d-btn d-btn--sm"
                disabled={strokes.length === 0}
                onClick={handleUndo}
              >
                Назад
              </button>
              <button
                type="button"
                class="d-btn d-btn--sm"
                disabled={strokes.length === 0}
                onClick={handleClear}
              >
                Очистить
              </button>
              <button
                type="button"
                class={showGuide ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                aria-pressed={showGuide}
                onClick={toggleGuideMode}
              >
                {showGuide ? 'Образец' : 'По памяти'}
              </button>
              <button
                type="button"
                class={animating ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                disabled={expectedStrokes === 0 || isMemoryMasked}
                aria-pressed={animating}
                title={
                  isMemoryMasked
                    ? 'Доступно в режиме с образцом или после проверки'
                    : 'Показать анимацию порядка черт'
                }
                onClick={() => {
                  setAnimStrokeIdx(0);
                  setAnimProgress(0);
                  setAnimating((v) => !v);
                }}
              >
                {animating ? 'Стоп' : 'Показать порядок'}
              </button>
              <button
                type="button"
                class={showHint ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                aria-expanded={showHint}
                onClick={() => setShowHint((v) => !v)}
              >
                Подсказка
              </button>
              <span class="d-muted-sm d-num d-practice-strokes-stat">
                Штрихов: {strokes.length}
                {expectedStrokes > 0 ? ` / ${expectedStrokes}` : ''}
                {!showGuide && !memoryRevealed ? ' · без подложки' : ''}
              </span>
            </div>

            {evaluation ? (
              <div
                class={`d-practice-feedback is-${evaluation.status}`}
                role="status"
                aria-live="polite"
              >
                <div class="d-practice-feedback__head">
                  <strong>{evaluation.summary}</strong>
                  {evaluation.status !== 'empty' ? (
                    <span class="d-num d-practice-feedback__score">
                      {evaluation.contourScore}%
                    </span>
                  ) : null}
                </div>
                {evaluation.details.length > 0 ? (
                  <ul class="d-practice-feedback__list">
                    {evaluation.details.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                ) : null}
                {evaluation.perStroke.some((s) => s.status !== 'ok') ? (
                  <div class="d-practice-feedback__legend d-muted-sm">
                    На холсте отмечены проблемные черты с их номерами · исправь их и нажми «Проверить».
                  </div>
                ) : null}
              </div>
            ) : null}

            {showHint ? (
              <div class="d-practice-hint">
                {currentItem.script === 'kanji' && displayRadical ? (
                  <div class="d-practice-hint__row">
                    <span class="d-practice-hint__label">Ключ (радикал)</span>
                    <span>
                      <strong>{displayRadical}</strong>
                      {displayRadicalMeaning ? ` (${displayRadicalMeaning})` : ''}
                    </span>
                  </div>
                ) : (
                  <div class="d-practice-hint__row">
                    <span class="d-practice-hint__label">Ряд каны</span>
                    <span>{displaySublabel}</span>
                  </div>
                )}
                {displayTip ? (
                  <div class="d-practice-hint__row">
                    <span class="d-practice-hint__label">Совет</span>
                    <span>{displayTip}</span>
                  </div>
                ) : null}
                {displayExample ? (
                  <div class="d-practice-hint__row">
                    <span class="d-practice-hint__label">Пример употребления</span>
                    <span>{displayExample}</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div class="d-practice-picker-wrap">
            <div class="d-practice-picker" role="grid" aria-label="Выбор знака для прописи">
              {pool.map((item) => {
                const isSelected = item.char === currentItem.char;
                const st = effectiveStats[item.char];
                const isRetryItem = needsRetry(st);
                const cellCls = [
                  'd-practice-cell',
                  isSelected ? 'is-selected' : '',
                  isRetryItem ? 'is-retry' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    type="button"
                    key={item.char}
                    class={cellCls}
                    aria-pressed={isSelected}
                    title={
                      isMemoryMasked && isSelected
                        ? 'Знак скрыт в режиме «По памяти»'
                        : `${item.char} — ${item.label} (${item.sublabel})`
                    }
                    onClick={() => selectCharacter(item.char)}
                  >
                    <span class="d-practice-cell__glyph">
                      {isMemoryMasked && isSelected ? '?' : item.char}
                    </span>
                    {item.script !== 'kanji' ? (
                      <span class="d-practice-cell__sub d-num">{item.label}</span>
                    ) : null}
                    {st?.hard ? (
                      <span class="d-practice-cell__mark" aria-hidden="true">★</span>
                    ) : st && st.errors > 0 ? (
                      <span class="d-practice-cell__mark is-err" aria-hidden="true">•</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div class="d-empty-state">
          <p class="d-empty">
            {retryOnly
              ? 'В этом наборе пока нет знаков с ошибками или отметкой «Трудный ★».'
              : 'Знаков для практики не найдено.'}
          </p>
          {retryOnly ? (
            <button
              type="button"
              class="d-btn d-btn--sm"
              onClick={() => setRetryOnly(false)}
            >
              Показать все знаки ({basePool.length})
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
