import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { HIRAGANA_SEED, KATAKANA_SEED, type KanaEntry, type KanaVariant } from '../../data/kana';
import { KANJI_COUNTS, KANJI_SEED, type KanjiLevel } from '../../data/kanji';
import { CardTitle } from './CardTitle';
import { IconSpeaker } from './icons';
import { speakJapanese } from './ops';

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
  readonly level?: PracticeKanjiFilter;
  readonly nonce: number;
}

export interface KanaKanjiPracticeProps {
  readonly practiceRequest?: PracticeRequest | null;
  readonly onNotify?: (msg: string) => void;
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

export function KanaKanjiPractice({ practiceRequest, onNotify }: KanaKanjiPracticeProps) {
  const initialKanjiEntry = practiceRequest
    ? KANJI_SEED.find((k) => k.char === practiceRequest.char)
    : undefined;

  const [script, setScript] = useState<PracticeScript>(
    practiceRequest ? 'kanji' : 'hiragana',
  );
  const [kanaShowDakuten, setKanaShowDakuten] = useState<boolean>(false);
  const [kanjiLevel, setKanjiLevel] = useState<PracticeKanjiFilter>(
    practiceRequest?.level ?? initialKanjiEntry?.level ?? 'N5',
  );
  const [selectedChar, setSelectedChar] = useState<string>(
    practiceRequest?.char ?? HIRAGANA_SEED[0]?.char ?? 'あ',
  );
  const [showGuide, setShowGuide] = useState<boolean>(true);
  const [strokes, setStrokes] = useState<readonly PracticeStroke[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const draftStrokeRef = useRef<PracticeStrokePoint[]>([]);
  const inkColorRef = useRef<string>('#ede9e0');
  const strokesRef = useRef<readonly PracticeStroke[]>(strokes);
  strokesRef.current = strokes;

  // Синхронизация запроса на практику из KanjiMatrix («Прописать 筆»)
  useEffect(() => {
    if (!practiceRequest) return;
    const entry = KANJI_SEED.find((k) => k.char === practiceRequest.char);
    const resolvedLevel: PracticeKanjiFilter =
      practiceRequest.level ?? entry?.level ?? 'ALL';
    setScript('kanji');
    setKanjiLevel(resolvedLevel);
    setSelectedChar(practiceRequest.char);
    draftStrokeRef.current = [];
    activePointerIdRef.current = null;
    setStrokes([]);
  }, [practiceRequest?.nonce, practiceRequest?.char, practiceRequest?.level]);

  const pool = useMemo(
    () =>
      getPracticePool({
        script,
        kanaShowDakuten,
        kanjiLevel,
      }),
    [script, kanaShowDakuten, kanjiLevel],
  );

  const currentItem = useMemo(
    () => pool.find((item) => item.char === selectedChar) ?? pool[0] ?? null,
    [pool, selectedChar],
  );

  useEffect(() => {
    if (currentItem && currentItem.char !== selectedChar) {
      setSelectedChar(currentItem.char);
      draftStrokeRef.current = [];
      activePointerIdRef.current = null;
      setStrokes([]);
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

    const lineWidth = Math.max(4.5, Math.round(cssW * 0.028 * 10) / 10);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = inkColor;
    ctx.fillStyle = inkColor;

    for (const stroke of strokesRef.current) {
      drawStrokePath(ctx, stroke, cssW, cssH, lineWidth);
    }
    if (draftStrokeRef.current.length > 0) {
      drawStrokePath(ctx, draftStrokeRef.current, cssW, cssH, lineWidth);
    }
  }, []);

  useEffect(() => {
    renderCanvas();
  }, [strokes, currentItem?.char, renderCanvas]);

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
  }, [renderCanvas]);

  const selectCharacter = (char: string): void => {
    draftStrokeRef.current = [];
    activePointerIdRef.current = null;
    setStrokes([]);
    setSelectedChar(char);
  };

  const switchScript = (nextScript: PracticeScript): void => {
    setScript(nextScript);
    const nextPool = getPracticePool({
      script: nextScript,
      kanaShowDakuten,
      kanjiLevel,
    });
    const first = nextPool[0]?.char ?? (nextScript === 'katakana' ? 'ア' : nextScript === 'kanji' ? '一' : 'あ');
    draftStrokeRef.current = [];
    activePointerIdRef.current = null;
    setStrokes([]);
    setSelectedChar(first);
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
      setStrokes((prev) => [...prev, [...finalized]]);
    } else {
      renderCanvas();
    }
  };

  const handleUndo = (): void => {
    draftStrokeRef.current = [];
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleClear = (): void => {
    draftStrokeRef.current = [];
    activePointerIdRef.current = null;
    setStrokes([]);
  };

  const speakCurrent = (): void => {
    if (!currentItem) return;
    if (!speakJapanese(currentItem.char)) {
      onNotify?.('Синтез речи ja-JP недоступен в этом браузере');
    }
  };

  return (
    <section class="d-card d-practice-card" aria-label="Прописи каны и кандзи">
      <div class="d-row-between d-mb-10">
        <CardTitle
          mark="筆"
          text="Прописи · Хирагана, Катакана и Кандзи"
          aside={`${pool.length} зн. · штрихов: ${strokes.length}`}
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
                <span class="d-practice-meta__char">{currentItem.char}</span>
                <div class="d-practice-meta__copy">
                  <div class="d-practice-meta__title">
                    <span class="d-tag">{currentItem.group}</span>
                    <strong>{currentItem.label}</strong>
                    <button
                      type="button"
                      class="d-icon-btn"
                      aria-label={`Озвучить ${currentItem.char}`}
                      onClick={speakCurrent}
                    >
                      <IconSpeaker size={15} />
                    </button>
                  </div>
                  {currentItem.script === 'kanji' ? (
                    <>
                      <div class="d-kanji-detail__readings">
                        <span>Он: <b>{currentItem.on}</b></span>
                        <span>Кун: <b>{currentItem.kun}</b></span>
                      </div>
                      {currentItem.example ? (
                        <div class="d-kanji-detail__ex">{currentItem.example}</div>
                      ) : null}
                    </>
                  ) : (
                    <div class="d-muted-sm d-num">
                      {currentItem.script === 'hiragana' ? 'Хирагана' : 'Катакана'} · {currentItem.sublabel}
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
                {showGuide ? (
                  <span class="d-practice-guide">{currentItem.char}</span>
                ) : null}
              </div>

              <canvas
                ref={canvasRef}
                class="d-practice-canvas"
                aria-label={`Холст для прописи ${currentItem.char}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(e) => finishStroke(e, true)}
                onPointerCancel={(e) => finishStroke(e, false)}
              />
            </div>

            <div class="d-practice-controls">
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
                onClick={() => setShowGuide((v) => !v)}
              >
                Образец
              </button>
              <span class="d-muted-sm d-num d-practice-strokes-stat">
                Штрихов: {strokes.length}
              </span>
            </div>
          </div>

          <div class="d-practice-picker-wrap">
            <div class="d-practice-picker" role="grid" aria-label="Выбор знака для прописи">
              {pool.map((item) => {
                const isSelected = item.char === currentItem.char;
                return (
                  <button
                    type="button"
                    key={item.char}
                    class={isSelected ? 'd-practice-cell is-selected' : 'd-practice-cell'}
                    aria-pressed={isSelected}
                    title={`${item.char} — ${item.label} (${item.sublabel})`}
                    onClick={() => selectCharacter(item.char)}
                  >
                    <span class="d-practice-cell__glyph">{item.char}</span>
                    {item.script !== 'kanji' ? (
                      <span class="d-practice-cell__sub d-num">{item.label}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <p class="d-empty">Знаков для практики не найдено.</p>
      )}
    </section>
  );
}
