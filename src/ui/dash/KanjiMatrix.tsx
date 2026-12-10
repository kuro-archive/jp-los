import { useMemo, useState } from 'preact/hooks';
import {
  countKanjiByLevel,
  KANJI_COUNTS,
  KANJI_SEED,
  type KanjiEntry,
  type KanjiLevel,
  type KanjiMark,
} from '../../data/kanji';
import { CardTitle } from './CardTitle';
import { IconSpeaker } from './icons';
import { speakJapanese } from './ops';

export interface KanjiMatrixProps {
  readonly statusMap: Readonly<Record<string, KanjiMark>>;
  readonly onSetStatus: (char: string, next: KanjiMark | null) => void;
  readonly onAddToDeck: (entry: KanjiEntry) => void;
  readonly onNotify: (msg: string) => void;
  readonly onPracticeKanji?: (char: string) => void;
}

type LevelFilter = 'ALL' | KanjiLevel;
type StatusFilter = 'all' | 'new' | 'learning' | 'known';

interface KanjiQuizQuestion {
  readonly target: KanjiEntry;
  readonly choices: readonly KanjiEntry[];
}

interface KanjiQuizState {
  readonly questions: readonly KanjiQuizQuestion[];
  readonly idx: number;
  readonly pickedChar: string | null;
  readonly correct: number;
  readonly finished: boolean;
}

function shuffle<T>(arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

function buildKanjiQuiz(
  pool: readonly KanjiEntry[],
  statusMap: Readonly<Record<string, KanjiMark>>,
  count = 10,
): readonly KanjiQuizQuestion[] {
  const source = pool.length >= 4 ? pool : KANJI_SEED;
  const unmastered = source.filter((k) => statusMap[k.char] !== 'known');
  const prioritized = [
    ...shuffle(unmastered),
    ...shuffle(source.filter((k) => statusMap[k.char] === 'known')),
  ].slice(0, Math.min(count, source.length));

  return prioritized.map((target) => {
    const distractors = shuffle(
      KANJI_SEED.filter((k) => k.char !== target.char && k.meaning !== target.meaning),
    ).slice(0, 3);
    return { target, choices: shuffle([target, ...distractors]) };
  });
}

export function KanjiMatrix({
  statusMap,
  onSetStatus,
  onAddToDeck,
  onNotify,
  onPracticeKanji,
}: KanjiMatrixProps) {
  const [level, setLevel] = useState<LevelFilter>('N5');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedChar, setSelectedChar] = useState<string>(KANJI_SEED[0]?.char ?? '日');
  const [quiz, setQuiz] = useState<KanjiQuizState | null>(null);

  const levelSummary = useMemo(() => countKanjiByLevel(statusMap), [statusMap]);

  const counts = useMemo(() => {
    let learning = 0;
    for (const k of KANJI_SEED) {
      if (statusMap[k.char] === 'learning') learning++;
    }
    return {
      known: levelSummary.totalKnown,
      learning,
      total: KANJI_COUNTS.total,
    };
  }, [statusMap, levelSummary]);

  const visible = useMemo(
    () =>
      KANJI_SEED.filter((k) => {
        if (level !== 'ALL' && k.level !== level) return false;
        const st = statusMap[k.char];
        if (statusFilter === 'known') return st === 'known';
        if (statusFilter === 'learning') return st === 'learning';
        if (statusFilter === 'new') return st === undefined;
        return true;
      }),
    [level, statusFilter, statusMap],
  );

  const selected = visible.find((k) => k.char === selectedChar) ?? visible[0] ?? null;
  const selectedStatus = selected ? (statusMap[selected.char] ?? null) : null;

  const startQuiz = (): void => {
    const levelPool =
      level === 'ALL' ? KANJI_SEED : KANJI_SEED.filter((k) => k.level === level);
    const questions = buildKanjiQuiz(levelPool, statusMap, 10);
    setQuiz({ questions, idx: 0, pickedChar: null, correct: 0, finished: false });
  };

  const answerQuiz = (choice: KanjiEntry): void => {
    if (quiz === null || quiz.finished || quiz.pickedChar !== null) return;
    const q = quiz.questions[quiz.idx];
    if (q === undefined) return;
    const isRight = choice.char === q.target.char;
    onSetStatus(q.target.char, isRight ? 'known' : 'learning');
    setQuiz({
      ...quiz,
      pickedChar: choice.char,
      correct: isRight ? quiz.correct + 1 : quiz.correct,
    });
  };

  const nextQuizStep = (): void => {
    if (quiz === null) return;
    const isLast = quiz.idx + 1 >= quiz.questions.length;
    if (isLast) {
      setQuiz({ ...quiz, finished: true });
      onNotify(`Квиз кандзи завершён: ${quiz.correct}/${quiz.questions.length}`);
    } else {
      setQuiz({ ...quiz, idx: quiz.idx + 1, pickedChar: null });
    }
  };

  return (
    <section class="d-card" aria-label="Матрица кандзи N5–N3">
      <div class="d-row-between d-mb-10">
        <CardTitle
          mark="漢"
          text="Матрица кандзи · N5 → N4 → N3"
          aside={`знаю ${counts.known} · учу ${counts.learning} / ${counts.total}`}
          extra="d-mb-0"
        />
        <button
          type="button"
          class={quiz !== null ? 'd-btn d-btn--sm is-on' : 'd-btn d-btn--sm d-btn--accent'}
          onClick={() => (quiz !== null ? setQuiz(null) : startQuiz())}
        >
          {quiz !== null ? '← К матрице' : `Квиз · ${level === 'ALL' ? '10 кандзи' : level}`}
        </button>
      </div>

      {quiz !== null ? (
        <div class="d-kanji-quiz">
          {quiz.finished ? (
            <div class="d-stack-sm">
              <p class="d-readiness__success">
                Результат: {quiz.correct} из {quiz.questions.length} · верные отмечены «Знаю», ошибки — «Учу».
              </p>
              <div class="d-row-gap-6">
                <button type="button" class="d-btn d-btn--accent" onClick={startQuiz}>
                  Ещё 10 кандзи
                </button>
                <button type="button" class="d-btn" onClick={() => setQuiz(null)}>
                  Вернуться к матрице
                </button>
              </div>
            </div>
          ) : (() => {
            const q = quiz.questions[quiz.idx];
            if (!q) return null;
            return (
              <>
                <div class="d-row-between d-muted-sm d-num">
                  <span>Вопрос {quiz.idx + 1} / {quiz.questions.length} · {q.target.level}</span>
                  <span>Верно: {quiz.correct}</span>
                </div>
                <div class="d-kanji-quiz__glyph">{q.target.char}</div>
                <div class="d-kanji-quiz__choices">
                  {q.choices.map((ch) => {
                    const picked = quiz.pickedChar !== null;
                    const isRight = ch.char === q.target.char;
                    const isWrongPick = picked && quiz.pickedChar === ch.char && !isRight;
                    const cls = [
                      'd-btn',
                      'd-kanji-quiz__opt',
                      picked && isRight ? 'd-btn--plus' : '',
                      isWrongPick ? 'is-wrong' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <button
                        type="button"
                        key={ch.char}
                        class={cls}
                        disabled={picked}
                        onClick={() => answerQuiz(ch)}
                      >
                        <strong>{ch.meaning}</strong>
                        <small class="d-muted-sm">{ch.on} / {ch.kun}</small>
                      </button>
                    );
                  })}
                </div>
                {quiz.pickedChar !== null ? (
                  <div class="d-row-between d-mt-10">
                    <span class="d-muted-sm">{q.target.example}</span>
                    <button type="button" class="d-btn d-btn--sm d-btn--accent" onClick={nextQuizStep}>
                      {quiz.idx + 1 >= quiz.questions.length ? 'Итог →' : 'Дальше →'}
                    </button>
                  </div>
                ) : null}
              </>
            );
          })()}
        </div>
      ) : (
        <>
          <div class="d-kanji-toolbar">
            <div class="d-subtabs" role="tablist" aria-label="Уровень JLPT">
              {(['ALL', 'N5', 'N4', 'N3'] as const).map((lv) => {
                const totalInLv = lv === 'ALL' ? KANJI_COUNTS.total : KANJI_COUNTS[lv];
                const knownInLv =
                  lv === 'ALL' ? levelSummary.totalKnown : levelSummary.byLevel[lv].known;
                return (
                  <button
                    type="button"
                    key={lv}
                    class={level === lv ? 'd-subtab is-on' : 'd-subtab'}
                    onClick={() => setLevel(lv)}
                  >
                    {lv === 'ALL' ? 'Все' : lv}{' '}
                    <span class="d-num d-muted-sm">
                      {knownInLv}/{totalInLv}
                    </span>
                  </button>
                );
              })}
            </div>

            <div class="d-kanji-filters" role="group" aria-label="Фильтр по статусу">
              {([
                ['all', 'Все'],
                ['new', 'Новые'],
                ['learning', 'Учу'],
                ['known', 'Знаю'],
              ] as const).map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  class={statusFilter === id ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                  onClick={() => setStatusFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {selected ? (
            <div class="d-kanji-detail">
              <div class="d-kanji-detail__glyph" aria-hidden="true">
                {selected.char}
              </div>
              <div class="d-kanji-detail__info">
                <div class="d-kanji-detail__head">
                  <span class="d-tag">{selected.level}</span>
                  <strong>{selected.meaning}</strong>
                  <button
                    type="button"
                    class="d-icon-btn"
                    aria-label={`Озвучить ${selected.char}`}
                    onClick={() => {
                      const word = selected.example.split(' ')[0] ?? selected.char;
                      if (!speakJapanese(word)) {
                        onNotify('Синтез речи ja-JP недоступен в этом браузере');
                      }
                    }}
                  >
                    <IconSpeaker size={14} />
                  </button>
                </div>
                <div class="d-kanji-detail__readings">
                  <span>Он: <b>{selected.on}</b></span>
                  <span>Кун: <b>{selected.kun}</b></span>
                </div>
                <div class="d-kanji-detail__ex">{selected.example}</div>
              </div>
              <div class="d-kanji-detail__actions">
                <button
                  type="button"
                  class={selectedStatus === null ? 'd-btn d-btn--sm is-on' : 'd-btn d-btn--sm'}
                  onClick={() => onSetStatus(selected.char, null)}
                >
                  Новый
                </button>
                <button
                  type="button"
                  class={selectedStatus === 'learning' ? 'd-btn d-btn--sm d-btn--accent' : 'd-btn d-btn--sm'}
                  onClick={() => onSetStatus(selected.char, 'learning')}
                >
                  Учу
                </button>
                <button
                  type="button"
                  class={selectedStatus === 'known' ? 'd-btn d-btn--sm d-btn--plus' : 'd-btn d-btn--sm'}
                  onClick={() => onSetStatus(selected.char, 'known')}
                >
                  Знаю ✓
                </button>
                <button
                  type="button"
                  class="d-link-btn"
                  onClick={() => onAddToDeck(selected)}
                  title="Добавить в мини-колоду 日本語"
                >
                  + В колоду
                </button>
                {onPracticeKanji ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => onPracticeKanji(selected.char)}
                    title="Открыть в прописях"
                  >
                    Прописать 筆
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {visible.length === 0 ? (
            <p class="d-empty d-mt-10">По этому фильтру кандзи нет.</p>
          ) : (
            <div class="d-kanji-grid" role="grid" aria-label="Сетка кандзи">
              {visible.map((k) => {
                const st = statusMap[k.char];
                const isSel = selected?.char === k.char;
                const cls = [
                  'd-kanji-cell',
                  st === 'known' ? 'is-known' : st === 'learning' ? 'is-learning' : '',
                  isSel ? 'is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    type="button"
                    key={k.char}
                    class={cls}
                    title={`${k.char} (${k.level}) — ${k.meaning}`}
                    aria-pressed={isSel}
                    onClick={() => setSelectedChar(k.char)}
                  >
                    <span>{k.char}</span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
