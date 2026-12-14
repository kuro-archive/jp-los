import { useEffect, useMemo, useState } from 'preact/hooks';
import type { KanaEntry, KanaScript } from '../../data/kana';
import { CardTitle } from './CardTitle';
import { IconSpeaker } from './icons';
import {
  buildKanaQuizQuestion,
  checkKanaTextAnswer,
  countKanaMastered,
  findPeerKana,
  getKanaAssociation,
  getKanaRows,
  getKanaRuReading,
  isKanaMastered,
  KANA_LOOKALIKE_GROUPS,
  type KanaQuizMode,
  type KanaQuizOption,
  type KanaQuizQuestion,
} from './kanaHelpers';
import { speakJapanese } from './ops';
import type { PracticeCharStat } from './practiceEval';

export interface KanaTrainerProps {
  readonly practiceStats: Readonly<Record<string, PracticeCharStat>>;
  readonly onRecordPractice: (char: string, passed: boolean, score: number) => void;
  readonly onPracticeWrite: (script: KanaScript, char: string) => void;
  readonly onStudyCredit: (minutes: number) => void;
  readonly onOpenCourse: () => void;
  readonly onNotify: (msg: string) => void;
}

const VOWEL_HEADS = ['a · а', 'i · и', 'u · у', 'e · э', 'o · о'] as const;

export function KanaTrainer({
  practiceStats,
  onRecordPractice,
  onPracticeWrite,
  onStudyCredit,
  onOpenCourse,
  onNotify,
}: KanaTrainerProps) {
  const [script, setScript] = useState<KanaScript>('hiragana');
  const [viewMode, setViewMode] = useState<'chart' | 'assoc' | 'quiz'>('chart');
  const [includeDakuten, setIncludeDakuten] = useState(false);

  const rows = useMemo(
    () => getKanaRows(script, includeDakuten),
    [script, includeDakuten],
  );

  const allEntries = useMemo(
    () => rows.flatMap((r) => r.entries),
    [rows],
  );

  const [selectedChar, setSelectedChar] = useState<string>('あ');
  const [assocRowId, setAssocRowId] = useState<string>('あ-行');
  const [quizRowIds, setQuizRowIds] = useState<readonly string[]>(['あ-行']);
  const [quizMode, setQuizMode] = useState<KanaQuizMode>('char-to-sound');
  const [question, setQuestion] = useState<KanaQuizQuestion | null>(null);
  const [pickedOptionId, setPickedOptionId] = useState<string | null>(null);
  const [showQuizHint, setShowQuizHint] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [textResult, setTextResult] = useState<'right' | 'wrong' | null>(null);
  const [sessionTotal, setSessionTotal] = useState(0);
  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [sessionStreak, setSessionStreak] = useState(0);
  const [uncreditedCorrect, setUncreditedCorrect] = useState(0);

  const summary = useMemo(() => countKanaMastered(practiceStats), [practiceStats]);

  // Синхронизация выбранного знака, ряда ассоциаций и рядов квиза при переключении Хирагана ↔ Катакана
  useEffect(() => {
    const firstRow = rows[0];
    if (!firstRow) return;
    if (!allEntries.some((e) => e.char === selectedChar)) {
      const firstEntry = firstRow.entries[0];
      if (firstEntry) setSelectedChar(firstEntry.char);
    }
    if (!rows.some((r) => r.id === assocRowId)) {
      setAssocRowId(firstRow.id);
    }
    const validSelectedRows = quizRowIds.filter((id) => rows.some((r) => r.id === id));
    if (validSelectedRows.length === 0) {
      setQuizRowIds([firstRow.id]);
    } else if (validSelectedRows.length !== quizRowIds.length) {
      setQuizRowIds(validSelectedRows);
    }
  }, [rows, allEntries]);

  const activeEntry: KanaEntry | null = useMemo(
    () => allEntries.find((e) => e.char === selectedChar) ?? allEntries[0] ?? null,
    [allEntries, selectedChar],
  );

  const activeAssocRow = useMemo(
    () => rows.find((r) => r.id === assocRowId) ?? rows[0] ?? null,
    [rows, assocRowId],
  );

  const quizPool: readonly KanaEntry[] = useMemo(() => {
    const picked = rows
      .filter((r) => quizRowIds.includes(r.id))
      .flatMap((r) => r.entries);
    return picked.length > 0 ? picked : rows[0]?.entries ?? [];
  }, [rows, quizRowIds]);

  const spawnNextQuestion = (
    poolOverride?: readonly KanaEntry[],
    prevChar?: string | null,
  ): void => {
    const sourcePool = poolOverride ?? quizPool;
    const next = buildKanaQuizQuestion(
      sourcePool,
      practiceStats,
      prevChar ?? question?.target.char ?? null,
    );
    setQuestion(next);
    setPickedOptionId(null);
    setShowQuizHint(false);
    setTextInput('');
    setTextResult(null);
    if (next && quizMode === 'sound-to-char') {
      speakJapanese(next.target.char);
    }
  };

  useEffect(() => {
    if (viewMode !== 'quiz') return;
    if (!question || !quizPool.some((k) => k.char === question.target.char)) {
      spawnNextQuestion(quizPool, null);
    }
  }, [viewMode, quizPool, quizMode]);

  const handleSelectCell = (entry: KanaEntry): void => {
    setSelectedChar(entry.char);
    setAssocRowId(entry.row);
    speakJapanese(entry.char);
  };

  const handleStartRowDrill = (rowId: string): void => {
    const targetRow = rows.find((r) => r.id === rowId);
    setQuizRowIds([rowId]);
    setViewMode('quiz');
    if (targetRow) {
      spawnNextQuestion(targetRow.entries, null);
    }
  };

  const toggleQuizRow = (rowId: string): void => {
    setQuizRowIds((prev) => {
      if (prev.includes(rowId)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== rowId);
      }
      return [...prev, rowId];
    });
  };

  const handleAddNextRow = (): void => {
    const nextRow = rows.find((r) => !quizRowIds.includes(r.id));
    if (!nextRow) {
      onNotify('Все ряды уже включены в тренировку');
      return;
    }
    setQuizRowIds((prev) => [...prev, nextRow.id]);
    onNotify(`Добавлен ряд ${nextRow.shortLabel}`);
  };

  const finalizeAnswer = (target: KanaEntry, isCorrect: boolean): void => {
    setSessionTotal((v) => v + 1);
    onRecordPractice(target.char, isCorrect, isCorrect ? 100 : 35);
    speakJapanese(target.char);

    if (isCorrect) {
      setSessionCorrect((v) => v + 1);
      setSessionStreak((v) => v + 1);
      setUncreditedCorrect((prev) => {
        const next = prev + 1;
        if (next >= 10) {
          onStudyCredit(5);
          return 0;
        }
        return next;
      });
    } else {
      setSessionStreak(0);
    }
  };

  const handlePickOption = (opt: KanaQuizOption): void => {
    if (!question || pickedOptionId !== null || textResult !== null) return;
    setPickedOptionId(opt.id);
    finalizeAnswer(question.target, opt.isCorrect);
  };

  const handleSubmitText = (e: Event): void => {
    e.preventDefault();
    if (!question || pickedOptionId !== null || textResult !== null) return;
    if (!textInput.trim()) return;
    const ok = checkKanaTextAnswer(textInput, question.target);
    setTextResult(ok ? 'right' : 'wrong');
    finalizeAnswer(question.target, ok);
  };

  const handleMarkKnown = (entry: KanaEntry, known: boolean): void => {
    onRecordPractice(entry.char, known, known ? 100 : 0);
    onNotify(
      known
        ? `Знак ${entry.char} (${entry.romaji}) отмечен как освоенный`
        : `Отметка для ${entry.char} сброшена`,
    );
  };

  const activePeer = activeEntry ? findPeerKana(activeEntry) : undefined;
  const activeMastered = activeEntry ? isKanaMastered(practiceStats[activeEntry.char]) : false;
  const activeAssoc = activeEntry ? getKanaAssociation(activeEntry) : null;
  const questionAssoc = question ? getKanaAssociation(question.target) : null;
  const lookalikeGroup = KANA_LOOKALIKE_GROUPS.find((g) => g.script === script);
  const basicRows = rows.filter((r) => r.variant === 'basic');
  const scriptMasteredCount = script === 'hiragana' ? summary.hiragana : summary.katakana;
  const scriptBasicTotal = script === 'hiragana' ? summary.hiraganaTotal : summary.katakanaTotal;
  const scriptPct = Math.round((scriptMasteredCount / Math.max(1, scriptBasicTotal)) * 100);
  const answered = pickedOptionId !== null || textResult !== null;
  const sessionAcc =
    sessionTotal > 0 ? Math.round((sessionCorrect / sessionTotal) * 100) : 0;

  return (
    <div class="d-stack">
      <section class="d-card">
        <div class="d-row-between d-mb-8">
          <CardTitle
            mark="あ"
            text="Азбука: Хирагана и Катакана (Старт с нуля)"
            aside={`Хирагана ${summary.hiragana}/${summary.hiraganaTotal} · Катакана ${summary.katakana}/${summary.katakanaTotal}`}
            extra="d-mb-0"
          />
        </div>

        <p class="d-muted-sm d-mb-10">
          Порядок старта: 1) Открой «Ассоциации» на одном ряду (5 знаков) → 2) Закрепи этот ряд в «Тренажёре чтения» → 3) Перейди к следующему ряду, затем к Катакане и Урокам N5.
        </p>

        <div class="d-thin-bar d-mb-12" aria-hidden="true">
          <span
            class={scriptPct >= 100 ? 'd-thin-bar__fill is-done' : 'd-thin-bar__fill'}
            style={{ width: `${scriptPct}%` }}
          />
        </div>

        <div class="d-kana-toolbar">
          <div class="d-seg" role="tablist" aria-label="Выбор азбуки">
            <button
              type="button"
              role="tab"
              aria-selected={script === 'hiragana'}
              class={script === 'hiragana' ? 'is-on' : ''}
              onClick={() => setScript('hiragana')}
            >
              Хирагана あ ({summary.hiragana}/{summary.hiraganaTotal})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={script === 'katakana'}
              class={script === 'katakana' ? 'is-on' : ''}
              onClick={() => setScript('katakana')}
            >
              Катакана ア ({summary.katakana}/{summary.katakanaTotal})
            </button>
          </div>

          <div class="d-seg" role="tablist" aria-label="Режим изучения азбуки">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'chart'}
              class={viewMode === 'chart' ? 'is-on' : ''}
              onClick={() => setViewMode('chart')}
            >
              Таблица
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'assoc'}
              class={viewMode === 'assoc' ? 'is-on' : ''}
              onClick={() => setViewMode('assoc')}
            >
              Ассоциации
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'quiz'}
              class={viewMode === 'quiz' ? 'is-on' : ''}
              onClick={() => setViewMode('quiz')}
            >
              Тренажёр чтения
            </button>
          </div>

          <div class="d-row-gap-6">
            <button
              type="button"
              class={includeDakuten ? 'd-cat is-on' : 'd-cat'}
              aria-pressed={includeDakuten}
              onClick={() => setIncludeDakuten((v) => !v)}
            >
              + Дакутэн ({script === 'hiragana' ? 'が/ぱ' : 'ガ/パ'})
            </button>
            {summary.hiragana >= 46 ? (
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus"
                onClick={onOpenCourse}
              >
                Перейти к урокам N5 →
              </button>
            ) : null}
          </div>
        </div>

        {viewMode === 'chart' ? (
          <div class="d-kana-layout d-mt-12">
            {/* Левая зона: классическая 5-колоночная таблица годзюон */}
            <div class="d-kana-chart-wrap">
              <div class="d-kana-head-row" aria-hidden="true">
                <span class="d-kana-row-label">Ряд</span>
                {VOWEL_HEADS.map((vh) => (
                  <span key={vh} class="d-kana-col-head d-num">
                    {vh}
                  </span>
                ))}
                <span class="d-kana-row-act-head">Квиз</span>
              </div>

              <div class="d-kana-rows">
                {rows.map((row) => {
                  const rowMastered = row.entries.filter((e) =>
                    isKanaMastered(practiceStats[e.char]),
                  ).length;
                  const rowDone = rowMastered === row.entries.length && row.entries.length > 0;
                  return (
                    <div key={row.id} class="d-kana-row">
                      <div class="d-kana-row-meta">
                        <span class="d-kana-row-id">{row.shortLabel}</span>
                        <span class="d-kana-row-cnt d-num">
                          {rowMastered}/{row.entries.length}
                        </span>
                      </div>

                      {row.cells.map((cell, colIdx) => {
                        if (!cell) {
                          return (
                            <span
                              key={`${row.id}_empty_${colIdx}`}
                              class="d-kana-cell is-empty"
                              aria-hidden="true"
                            />
                          );
                        }
                        const isSel = activeEntry?.char === cell.char;
                        const mastered = isKanaMastered(practiceStats[cell.char]);
                        const cls = [
                          'd-kana-cell',
                          isSel ? 'is-on' : '',
                          mastered ? 'is-mastered' : '',
                        ]
                          .filter(Boolean)
                          .join(' ');
                        return (
                          <button
                            key={cell.char}
                            type="button"
                            class={cls}
                            aria-label={`${cell.char} — ${cell.romaji}, ${getKanaRuReading(cell.romaji)}`}
                            onClick={() => handleSelectCell(cell)}
                          >
                            <span class="d-kana-cell__char">{cell.char}</span>
                            <span class="d-kana-cell__read d-num">
                              {cell.romaji} · {getKanaRuReading(cell.romaji).split(' ')[0]}
                            </span>
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        class={rowDone ? 'd-kana-row-drill is-done' : 'd-kana-row-drill'}
                        title={`Тренировать ряд ${row.shortLabel}`}
                        onClick={() => handleStartRowDrill(row.id)}
                      >
                        {rowDone ? '✓' : '→'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Правая зона: карточка выбранного знака, ассоциация, слово-пример и переход в пропись */}
            {activeEntry && activeAssoc ? (
              <aside class="d-kana-inspector">
                <div class="d-kana-inspector__top">
                  <div class="d-kana-glyph" aria-label={activeEntry.char}>
                    {activeEntry.char}
                  </div>
                  <div class="d-kana-inspector__meta">
                    <div class="d-kana-inspector__romaji d-num">
                      {activeEntry.romaji} · {getKanaRuReading(activeEntry.romaji)}
                    </div>
                    <div class="d-muted-sm">
                      {activeEntry.script === 'hiragana' ? 'Хирагана' : 'Катакана'} · {activeEntry.row}
                      {activePeer ? ` · пара: ${activePeer.char}` : ''}
                    </div>
                    <div class="d-kana-status-line">
                      {activeMastered ? 'Статус: освоен ✓' : 'Статус: в изучении'}
                    </div>
                  </div>
                </div>

                <div class="d-kana-assoc-box">
                  <div class="d-kana-assoc-box__key">Образ: {activeAssoc.keyword}</div>
                  <p class="d-kana-assoc-box__txt">{activeAssoc.visual}</p>
                  <div class="d-kana-assoc-box__ex">
                    <span>
                      Пример: <strong>{activeAssoc.exampleJa}</strong> · {activeAssoc.exampleReading} — {activeAssoc.exampleRu}
                    </span>
                    <button
                      type="button"
                      class="d-icon-btn"
                      aria-label={`Озвучить пример ${activeAssoc.exampleJa}`}
                      onClick={() => {
                        if (!speakJapanese(activeAssoc.exampleJa)) {
                          onNotify('Озвучка ja-JP недоступна в этом браузере');
                        }
                      }}
                    >
                      <IconSpeaker size={13} />
                    </button>
                  </div>
                </div>

                <div class="d-kana-inspector__actions">
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-btn--primary"
                    onClick={() => {
                      if (!speakJapanese(activeEntry.char)) {
                        onNotify('Озвучка ja-JP недоступна в этом браузере');
                      }
                    }}
                  >
                    <IconSpeaker size={14} /> Озвучить
                  </button>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => onPracticeWrite(activeEntry.script, activeEntry.char)}
                  >
                    Пропись черт 筆
                  </button>
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-btn--plus"
                    onClick={() => handleStartRowDrill(activeEntry.row)}
                  >
                    Учить ряд {activeEntry.row} →
                  </button>
                  <button
                    type="button"
                    class="d-link-btn"
                    onClick={() => handleMarkKnown(activeEntry, !activeMastered)}
                  >
                    {activeMastered ? 'Сбросить отметку' : 'Отметить «Знаю» ✓'}
                  </button>
                </div>

                {lookalikeGroup ? (
                  <div class="d-kana-twins">
                    <div class="d-kana-twins__title">{lookalikeGroup.title}</div>
                    <p class="d-muted-sm">{lookalikeGroup.tip}</p>
                    <div class="d-kana-twins__list">
                      {lookalikeGroup.chars.map((ch) => {
                        const match = allEntries.find((e) => e.char === ch);
                        if (!match) return null;
                        return (
                          <button
                            key={ch}
                            type="button"
                            class={activeEntry.char === ch ? 'd-kana-twin is-on' : 'd-kana-twin'}
                            onClick={() => handleSelectCell(match)}
                          >
                            <strong>{match.char}</strong>
                            <span class="d-num">{match.romaji}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </aside>
            ) : null}
          </div>
        ) : viewMode === 'assoc' ? (
          /* Режим 2: Карточки визуальных ассоциаций по одному ряду (5 знаков) */
          <div class="d-kana-assoc-view d-mt-12">
            <div class="d-kana-quiz-controls">
              <div class="d-row-between">
                <span class="d-muted-sm">
                  Выбери один ряд (5 знаков), запомни образы и сразу закрепи их в тренажёре
                </span>
                {activeAssocRow ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-btn--primary"
                    onClick={() => handleStartRowDrill(activeAssocRow.id)}
                  >
                    Тренировать ряд {activeAssocRow.shortLabel} →
                  </button>
                ) : null}
              </div>

              <div class="d-strip d-mt-8" role="tablist" aria-label="Ряды ассоциаций">
                {rows.map((r) => {
                  const doneCnt = r.entries.filter((e) =>
                    isKanaMastered(practiceStats[e.char]),
                  ).length;
                  const on = activeAssocRow?.id === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      class={on ? 'd-cat is-on' : 'd-cat'}
                      onClick={() => setAssocRowId(r.id)}
                    >
                      {r.shortLabel} ({doneCnt}/{r.entries.length})
                    </button>
                  );
                })}
              </div>
            </div>

            {activeAssocRow ? (
              <div class="d-kana-assoc-grid">
                {activeAssocRow.entries.map((entry) => {
                  const assoc = getKanaAssociation(entry);
                  const peer = findPeerKana(entry);
                  const mastered = isKanaMastered(practiceStats[entry.char]);
                  return (
                    <article
                      key={entry.char}
                      class={mastered ? 'd-kana-assoc-card is-mastered' : 'd-kana-assoc-card'}
                    >
                      <div class="d-kana-assoc-card__head">
                        <button
                          type="button"
                          class="d-kana-assoc-card__glyph"
                          aria-label={`Озвучить ${entry.char}`}
                          onClick={() => speakJapanese(entry.char)}
                        >
                          {entry.char}
                        </button>
                        <div class="d-kana-assoc-card__title">
                          <div class="d-kana-inspector__romaji d-num">
                            {entry.romaji} · {getKanaRuReading(entry.romaji)}
                          </div>
                          <div class="d-kana-assoc-card__key">{assoc.keyword}</div>
                          <div class="d-muted-sm">
                            {peer ? `Пара: ${peer.char}` : entry.row}
                            {mastered ? ' · освоен ✓' : ''}
                          </div>
                        </div>
                      </div>

                      <p class="d-kana-assoc-card__story">{assoc.visual}</p>

                      <div class="d-kana-assoc-box__ex">
                        <span>
                          <strong>{assoc.exampleJa}</strong> · {assoc.exampleReading} ({assoc.exampleRu})
                        </span>
                        <button
                          type="button"
                          class="d-icon-btn"
                          aria-label={`Озвучить ${assoc.exampleJa}`}
                          onClick={() => speakJapanese(assoc.exampleJa)}
                        >
                          <IconSpeaker size={13} />
                        </button>
                      </div>

                      <div class="d-kana-assoc-card__foot">
                        <button
                          type="button"
                          class="d-btn d-btn--sm"
                          onClick={() => speakJapanese(entry.char)}
                        >
                          <IconSpeaker size={13} /> Звук
                        </button>
                        <button
                          type="button"
                          class="d-btn d-btn--sm"
                          onClick={() => onPracticeWrite(entry.script, entry.char)}
                        >
                          Пропись 筆
                        </button>
                        <button
                          type="button"
                          class="d-link-btn"
                          onClick={() => handleMarkKnown(entry, !mastered)}
                        >
                          {mastered ? 'Сбросить' : 'Знаю ✓'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : (
          /* Режим 3: Пошаговый тренажёр чтения по рядам */
          <div class="d-kana-quiz-wrap d-mt-12">
            <div class="d-kana-quiz-controls">
              <div class="d-row-between">
                <span class="d-muted-sm">
                  Выбрано рядов: {quizRowIds.length} · знаков в пуле: {quizPool.length}
                </span>
                <div class="d-row-gap-6">
                  <button
                    type="button"
                    class="d-link-btn"
                    onClick={() => {
                      const first = rows[0];
                      if (first) setQuizRowIds([first.id]);
                    }}
                  >
                    Только 1-й ряд
                  </button>
                  <button
                    type="button"
                    class="d-link-btn"
                    onClick={handleAddNextRow}
                  >
                    + Следующий ряд
                  </button>
                  <button
                    type="button"
                    class="d-link-btn"
                    onClick={() => setQuizRowIds(basicRows.map((r) => r.id))}
                  >
                    Все 46 базовых
                  </button>
                </div>
              </div>

              <div class="d-strip d-mt-8" role="group" aria-label="Ряды для тренажёра">
                {rows.map((r) => {
                  const on = quizRowIds.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      class={on ? 'd-cat is-on' : 'd-cat'}
                      aria-pressed={on}
                      onClick={() => toggleQuizRow(r.id)}
                    >
                      {r.shortLabel}
                    </button>
                  );
                })}
              </div>

              <div class="d-row-between d-mt-10">
                <div class="d-seg" role="tablist" aria-label="Направление проверки">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={quizMode === 'char-to-sound'}
                    class={quizMode === 'char-to-sound' ? 'is-on' : ''}
                    onClick={() => setQuizMode('char-to-sound')}
                  >
                    Знак → Чтение
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={quizMode === 'sound-to-char'}
                    class={quizMode === 'sound-to-char' ? 'is-on' : ''}
                    onClick={() => setQuizMode('sound-to-char')}
                  >
                    Звук → Знак
                  </button>
                </div>

                <div class="d-muted-sm d-num">
                  Верно: {sessionCorrect}/{sessionTotal}
                  {sessionTotal > 0 ? ` (${sessionAcc}%)` : ''} · серия {sessionStreak}
                </div>
              </div>
            </div>

            {question && questionAssoc ? (
              <div class="d-kana-quiz-stage">
                <div class="d-kana-quiz-prompt">
                  {quizMode === 'char-to-sound' ? (
                    <>
                      <div class="d-kana-quiz-glyph">{question.target.char}</div>
                      <div class="d-row-gap-6">
                        <button
                          type="button"
                          class="d-btn d-btn--sm"
                          onClick={() => speakJapanese(question.target.char)}
                        >
                          <IconSpeaker size={14} /> Звук
                        </button>
                        {!answered ? (
                          <button
                            type="button"
                            class={showQuizHint ? 'd-btn d-btn--sm is-on' : 'd-btn d-btn--sm'}
                            onClick={() => setShowQuizHint((v) => !v)}
                          >
                            {showQuizHint ? 'Скрыть образ' : 'Подсказка-ассоциация'}
                          </button>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <>
                      <div class="d-kana-quiz-sound d-num">
                        {question.target.romaji} · {question.ru}
                      </div>
                      <div class="d-row-gap-6">
                        <button
                          type="button"
                          class="d-btn d-btn--sm d-btn--primary"
                          onClick={() => speakJapanese(question.target.char)}
                        >
                          <IconSpeaker size={14} /> Повторить озвучку
                        </button>
                        {!answered ? (
                          <button
                            type="button"
                            class={showQuizHint ? 'd-btn d-btn--sm is-on' : 'd-btn d-btn--sm'}
                            onClick={() => setShowQuizHint((v) => !v)}
                          >
                            {showQuizHint ? 'Скрыть образ' : 'Подсказка-ассоциация'}
                          </button>
                        ) : null}
                      </div>
                    </>
                  )}

                  {!answered && showQuizHint ? (
                    <div class="d-kana-quiz-hint">
                      <strong>Образ: {questionAssoc.keyword}</strong>
                      <span>{questionAssoc.visual}</span>
                    </div>
                  ) : null}
                </div>

                <div class="d-kana-quiz-options">
                  {question.options.map((opt) => {
                    const isPicked = pickedOptionId === opt.id;
                    const cls = [
                      'd-kana-quiz-opt',
                      answered && opt.isCorrect ? 'is-right' : '',
                      answered && isPicked && !opt.isCorrect ? 'is-wrong' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        class={cls}
                        disabled={answered}
                        onClick={() => handlePickOption(opt)}
                      >
                        {quizMode === 'char-to-sound' ? (
                          <>
                            <strong class="d-num">{opt.romaji}</strong>
                            <span>{opt.ru}</span>
                          </>
                        ) : (
                          <strong class="d-kana-quiz-opt__char">{opt.char}</strong>
                        )}
                      </button>
                    );
                  })}
                </div>

                {quizMode === 'char-to-sound' ? (
                  <form class="d-kana-quiz-type" onSubmit={handleSubmitText}>
                    <input
                      type="text"
                      class="d-input d-input--compact"
                      placeholder="Или введи чтение (например: shi или си) и Enter…"
                      value={textInput}
                      disabled={answered}
                      onInput={(e) => setTextInput(e.currentTarget.value)}
                    />
                    <button
                      type="submit"
                      class="d-btn d-btn--sm"
                      disabled={answered || !textInput.trim()}
                    >
                      Проверить
                    </button>
                  </form>
                ) : null}

                {answered ? (
                  <div class="d-kana-quiz-feedback">
                    <div class="d-kana-quiz-feedback__copy">
                      <strong>
                        {textResult === 'right' ||
                        question.options.find((o) => o.id === pickedOptionId)?.isCorrect
                          ? `✓ Верно: ${question.target.char} = ${question.target.romaji} (${question.ru})`
                          : `✕ Правильно: ${question.target.char} = ${question.target.romaji} (${question.ru})`}
                      </strong>
                      <span class="d-kana-assoc-box__key">Образ: {questionAssoc.keyword}</span>
                      <span class="d-muted-sm">{questionAssoc.visual}</span>
                    </div>
                    <div class="d-row-gap-6">
                      <button
                        type="button"
                        class="d-btn d-btn--sm"
                        onClick={() => onPracticeWrite(question.target.script, question.target.char)}
                      >
                        Прописать 筆
                      </button>
                      <button
                        type="button"
                        class="d-btn d-btn--sm d-btn--primary"
                        onClick={() => spawnNextQuestion()}
                      >
                        Дальше →
                      </button>
                    </div>
                  </div>
                ) : (
                  <div class="d-row-between d-mt-8">
                    <span class="d-muted-sm">
                      Каждые 10 верных ответов автоматически добавляют +5 мин в учёт JP (осталось {10 - uncreditedCorrect}).
                    </span>
                    <button
                      type="button"
                      class="d-link-btn"
                      onClick={() => spawnNextQuestion()}
                    >
                      Пропустить
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
