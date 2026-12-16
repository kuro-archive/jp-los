import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  JLPT_MOCK_EXAMS,
  JLPT_SECTION_LABELS,
  type JlptLevel,
  type JlptMockExam,
} from '../../data/jlpt-exams';
import {
  JP_LESSONS,
  JP_TIERS,
  type JpLesson,
  type JpTierId,
} from '../../data/jp-curriculum';
import { CardTitle } from './CardTitle';
import type { UiApi } from './data';
import { formatShort } from './dates';
import { IconSpeaker } from './icons';
import type { Ymd } from './model';
import {
  markLessonDone,
  recordExamAttempt,
  recordStudyActivity,
  speakJapanese,
  upsertFsrsCardsBatch,
} from './ops';

export interface JpAcademyProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
  readonly onOpenKana?: () => void;
  readonly kanaSummary?: {
    readonly hiragana: number;
    readonly hiraganaTotal: number;
    readonly katakana: number;
    readonly katakanaTotal: number;
  };
}

/* ══════════════════════════════════════════════════════════════════════════════
 * 1. ОФЛАЙН-КУРС ЯПОНСКОГО (24 УРОКА: БАЗА → N5 → N4 → N3 + IT/БЫТ)
 * ══════════════════════════════════════════════════════════════════════════════ */

export function JpCourseView({
  today,
  ui,
  onNotify,
  onOpenKana,
  kanaSummary,
}: JpAcademyProps) {
  const { data, set } = ui;
  const [activeTier, setActiveTier] = useState<JpTierId>('base');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(() => {
    const firstUndone = JP_LESSONS.find((l) => !data.lessonProgress[l.id]);
    return firstUndone?.id ?? JP_LESSONS[0]!.id;
  });
  const [showReadingHint, setShowReadingHint] = useState(true);
  const [showTranslation, setShowTranslation] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [checkedQuiz, setCheckedQuiz] = useState(false);

  const tierLessons = useMemo(
    () => JP_LESSONS.filter((l) => l.tier === activeTier),
    [activeTier],
  );

  const activeLesson: JpLesson = useMemo(() => {
    const found = JP_LESSONS.find((l) => l.id === selectedLessonId);
    return found ?? tierLessons[0] ?? JP_LESSONS[0]!;
  }, [selectedLessonId, tierLessons]);

  const selectLesson = (lesson: JpLesson): void => {
    setSelectedLessonId(lesson.id);
    setActiveTier(lesson.tier);
    setAnswers({});
    setCheckedQuiz(false);
    setShowTranslation(false);
  };

  const doneCount = useMemo(
    () => JP_LESSONS.filter((l) => Boolean(data.lessonProgress[l.id])).length,
    [data.lessonProgress],
  );
  const totalPct = Math.round((doneCount / JP_LESSONS.length) * 100);

  const quizTotal = activeLesson.quiz.length;
  const quizCorrect = activeLesson.quiz.filter(
    (q) => answers[q.id] === q.answerIndex,
  ).length;
  const quizScorePct = quizTotal > 0 ? Math.round((quizCorrect / quizTotal) * 100) : 100;
  const allAnswered = activeLesson.quiz.every((q) => answers[q.id] !== undefined);
  const lessonEntry = data.lessonProgress[activeLesson.id];

  const handleCheckQuiz = (): void => {
    setCheckedQuiz(true);
    if (quizScorePct >= 67) {
      const wasDone = Boolean(data.lessonProgress[activeLesson.id]);
      markLessonDone(set, activeLesson.id, today, quizScorePct);
      if (!wasDone) {
        recordStudyActivity(set, today, {
          minutes: activeLesson.estMinutes,
          mode: 'jp',
          jpSessionType: 'grammar',
          coreHabit: 'jp',
          habitItems: data.habitItems,
          source: 'lesson',
          label: 'Курс JP',
        });
      }
      onNotify(
        wasDone
          ? `Квиз пройден: ${quizCorrect}/${quizTotal} (${quizScorePct}%).`
          : `Квиз пройден (${quizScorePct}%) · +${activeLesson.estMinutes} мин в JP и фокус`,
      );
    } else {
      onNotify(`Результат ${quizCorrect}/${quizTotal} — разбери подсказки и попробуй ещё раз.`);
    }
  };

  const handleCompleteAndLog = (): void => {
    const wasDone = Boolean(data.lessonProgress[activeLesson.id]);
    markLessonDone(set, activeLesson.id, today, checkedQuiz ? quizScorePct : undefined);
    if (!wasDone) {
      recordStudyActivity(set, today, {
        minutes: activeLesson.estMinutes,
        mode: 'jp',
        jpSessionType: 'grammar',
        coreHabit: 'jp',
        habitItems: data.habitItems,
        source: 'lesson',
        label: 'Курс JP',
      });
      onNotify(`Урок #${activeLesson.order} завершён · +${activeLesson.estMinutes} мин в JP и фокус`);
    } else {
      onNotify(`Урок #${activeLesson.order} уже засчитан ранее.`);
    }
  };

  const handlePushVocab = (): void => {
    const added = upsertFsrsCardsBatch(set, 'jp', activeLesson.vocab, today);
    if (added > 0) {
      onNotify(`В колоду FSRS 日本語 добавлено слов: ${added}`);
    } else {
      onNotify('Все слова этого урока уже есть в колоде FSRS.');
    }
  };

  const prevLesson = JP_LESSONS.find((l) => l.order === activeLesson.order - 1) ?? null;
  const nextLesson = JP_LESSONS.find((l) => l.order === activeLesson.order + 1) ?? null;

  return (
    <div class="d-stack">
      <section class="d-card">
        <div class="d-row-between d-mb-8">
          <CardTitle
            mark="教"
            text="Офлайн-курс 0 → N5 → N4 → N3 + IT/Быт"
            aside={`${doneCount}/${JP_LESSONS.length} уроков (${totalPct}%)`}
            extra="d-mb-0"
          />
        </div>
        <div class="d-thin-bar d-mb-12" aria-hidden="true">
          <span class="d-thin-bar__fill" style={{ width: `${totalPct}%` }} />
        </div>

        <div class="d-strip d-mb-12" role="tablist" aria-label="Уровни курса японского">
          {JP_TIERS.map((tier) => {
            const list = JP_LESSONS.filter((l) => l.tier === tier.id);
            const done = list.filter((l) => Boolean(data.lessonProgress[l.id])).length;
            const on = activeTier === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                role="tab"
                aria-selected={on}
                class={on ? 'd-cat is-on' : 'd-cat'}
                onClick={() => {
                  setActiveTier(tier.id);
                  const firstInTier = list.find((l) => !data.lessonProgress[l.id]) ?? list[0];
                  if (firstInTier) selectLesson(firstInTier);
                }}
              >
                {tier.code} · {tier.title} ({done}/{list.length})
              </button>
            );
          })}
        </div>

        {onOpenKana &&
        kanaSummary &&
        activeTier === 'base' &&
        (kanaSummary.hiragana < kanaSummary.hiraganaTotal ||
          kanaSummary.katakana < kanaSummary.katakanaTotal) ? (
          <div class="d-kana-nudge d-mb-12">
            <div class="d-kana-nudge__copy">
              <strong>Шаг 0 перед уроками — освой азбуку (Кану)</strong>
              <span class="d-muted-sm d-num">
                Хирагана {kanaSummary.hiragana}/{kanaSummary.hiraganaTotal} · Катакана {kanaSummary.katakana}/{kanaSummary.katakanaTotal}. Урок 1 разбирает долгие звуки и базовые фразы уже поверх знаков.
              </span>
            </div>
            <button
              type="button"
              class="d-btn d-btn--sm d-btn--primary"
              onClick={onOpenKana}
            >
              Открыть Азбуку あ/ア →
            </button>
          </div>
        ) : null}

        <div class="d-acad-grid">
          <div class="d-acad-list" role="navigation" aria-label="Уроки уровня">
            {tierLessons.map((lesson) => {
              const entry = data.lessonProgress[lesson.id];
              const isSelected = lesson.id === activeLesson.id;
              return (
                <button
                  key={lesson.id}
                  type="button"
                  class={`d-acad-lesson-btn${isSelected ? ' is-on' : ''}${entry ? ' is-done' : ''}`}
                  onClick={() => selectLesson(lesson)}
                >
                  <span class="d-acad-lesson-btn__num d-num">
                    {entry ? '✓' : String(lesson.order).padStart(2, '0')}
                  </span>
                  <span class="d-acad-lesson-btn__body">
                    <strong>{lesson.title}</strong>
                    <small>
                      ~{lesson.estMinutes} мин
                      {entry?.quizScore !== undefined ? ` · тест ${entry.quizScore}%` : ''}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>

          <article class="d-acad-detail">
            <div class="d-acad-nav-bar d-mb-8">
              <div class="d-muted-sm d-num">
                Урок {activeLesson.order} из {JP_LESSONS.length} · ~{activeLesson.estMinutes} мин
                {lessonEntry ? ` · пройден ${formatShort(lessonEntry.doneAt)}` : ''}
              </div>
              <div class="d-row-gap-6">
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  disabled={!prevLesson}
                  onClick={() => prevLesson && selectLesson(prevLesson)}
                >
                  ← Пред
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  disabled={!nextLesson}
                  onClick={() => nextLesson && selectLesson(nextLesson)}
                >
                  След →
                </button>
              </div>
            </div>
            <h3 class="d-acad-title">{activeLesson.title}</h3>
            <p class="d-muted-sm d-mb-10">{activeLesson.subtitle}</p>

            {/* Правила и грамматика */}
            <div class="d-acad-block">
              <div class="d-acad-block__head">Грамматика и модели</div>
              <div class="d-stack-sm">
                {activeLesson.grammar.map((g, idx) => (
                  <div key={idx} class="d-acad-rule">
                    <div class="d-acad-rule__pat">{g.pattern}</div>
                    <div class="d-acad-rule__mean">{g.meaning}</div>
                    <div class="d-muted-sm">{g.note}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Живые примеры с озвучкой */}
            <div class="d-acad-block">
              <div class="d-row-between d-mb-6">
                <div class="d-acad-block__head d-mb-0">Примеры в речи</div>
                <button
                  type="button"
                  class="d-link-btn"
                  onClick={() => setShowReadingHint((v) => !v)}
                >
                  {showReadingHint ? 'Скрыть чтение' : 'Показать чтение'}
                </button>
              </div>
              <div class="d-stack-sm">
                {activeLesson.examples.map((ex, idx) => (
                  <div key={idx} class="d-acad-ex">
                    <div class="d-acad-ex__text">
                      <div class="d-acad-ex__ja">{ex.ja}</div>
                      {showReadingHint ? <div class="d-acad-ex__kana">{ex.reading}</div> : null}
                      <div class="d-muted-sm">{ex.ru}</div>
                    </div>
                    <button
                      type="button"
                      class="d-icon-btn"
                      aria-label={`Озвучить: ${ex.ja}`}
                      onClick={() => {
                        if (!speakJapanese(ex.ja)) {
                          onNotify('Синтез речи ja-JP недоступен в этом браузере');
                        }
                      }}
                    >
                      <IconSpeaker size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Мини-текст для чтения */}
            <div class="d-acad-block">
              <div class="d-row-between d-mb-6">
                <div class="d-acad-block__head d-mb-0">Мини-чтение</div>
                <div class="d-row-gap-6">
                  <button
                    type="button"
                    class="d-link-btn"
                    onClick={() => setShowTranslation((v) => !v)}
                  >
                    {showTranslation ? 'Скрыть перевод' : 'Перевод'}
                  </button>
                  <button
                    type="button"
                    class="d-icon-btn"
                    aria-label="Озвучить мини-текст"
                    onClick={() => speakJapanese(activeLesson.reading.ja)}
                  >
                    <IconSpeaker size={14} />
                  </button>
                </div>
              </div>
              <p class="d-acad-ex__ja">{activeLesson.reading.ja}</p>
              {showReadingHint ? (
                <p class="d-acad-ex__kana d-mt-6">{activeLesson.reading.reading}</p>
              ) : null}
              {showTranslation ? (
                <p class="d-muted-sm d-mt-6">{activeLesson.reading.ru}</p>
              ) : null}
            </div>

            {/* Мини-квиз урока */}
            <div class="d-acad-block">
              <div class="d-row-between d-mb-6">
                <div class="d-acad-block__head d-mb-0">Проверка понимания ({quizTotal} вопроса)</div>
                {checkedQuiz ? (
                  <span class="d-num d-muted-sm">
                    Счёт: {quizCorrect}/{quizTotal} ({quizScorePct}%)
                  </span>
                ) : null}
              </div>
              <div class="d-stack-sm">
                {activeLesson.quiz.map((q, qIdx) => {
                  const chosen = answers[q.id];
                  return (
                    <div key={q.id} class="d-acad-quiz-q">
                      <div class="d-acad-quiz-q__prompt">
                        {qIdx + 1}. {q.prompt}
                      </div>
                      <div class="d-acad-quiz-opts">
                        {q.options.map((opt, oIdx) => {
                          const isSelected = chosen === oIdx;
                          const isRight = checkedQuiz && oIdx === q.answerIndex;
                          const isWrong = checkedQuiz && isSelected && oIdx !== q.answerIndex;
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              class={`d-acad-opt${isSelected ? ' is-sel' : ''}${isRight ? ' is-right' : ''}${isWrong ? ' is-wrong' : ''}`}
                              onClick={() => {
                                setAnswers((prev) => ({ ...prev, [q.id]: oIdx }));
                                setCheckedQuiz(false);
                              }}
                            >
                              <span>{opt}</span>
                              {isRight ? <span class="d-acad-mark">Верно</span> : null}
                              {isWrong ? <span class="d-acad-mark">Ошибка</span> : null}
                            </button>
                          );
                        })}
                      </div>
                      {checkedQuiz ? (
                        <div class="d-muted-sm d-mt-6">Разбор: {q.explanation}</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <div class="d-row-gap-6 d-mt-10" style={{ flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--primary"
                  disabled={!allAnswered}
                  onClick={handleCheckQuiz}
                >
                  Проверить квиз
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={handleCompleteAndLog}
                >
                  Завершить урок (+{activeLesson.estMinutes}м в лог)
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={handlePushVocab}
                >
                  Слова ({activeLesson.vocab.length}) → FSRS
                </button>
                {nextLesson ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => selectLesson(nextLesson)}
                  >
                    Следующий урок →
                  </button>
                ) : null}
              </div>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
 * 2. ОФЛАЙН-СИМУЛЯТОР ЭКЗАМЕНОВ JLPT N5 / N4 / N3
 * ══════════════════════════════════════════════════════════════════════════════ */

export function JlptExamSimulator({ today, ui, onNotify }: JpAcademyProps) {
  const { data, set } = ui;
  const [level, setLevel] = useState<JlptLevel>('n5');
  const [running, setRunning] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);

  const exam: JlptMockExam = useMemo(
    () => JLPT_MOCK_EXAMS.find((e) => e.level === level) ?? JLPT_MOCK_EXAMS[0]!,
    [level],
  );

  useEffect(() => {
    if (!running || submitted) return undefined;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, submitted]);

  const startExam = (): void => {
    setAnswers({});
    setSubmitted(false);
    setRunning(true);
    setSecondsLeft(exam.durationMin * 60);
  };

  const finishExam = (): void => {
    const score = exam.questions.filter((q) => answers[q.id] === q.answerIndex).length;
    const total = exam.questions.length;
    const pct = Math.round((score / total) * 100);
    const passed = pct >= exam.passPct;
    setSubmitted(true);
    setRunning(false);
    recordExamAttempt(set, {
      track: exam.trackId,
      day: today,
      score,
      total,
      passed,
    });
    const examMins = Math.max(10, Math.round(exam.durationMin * 0.7));
    recordStudyActivity(set, today, {
      minutes: examMins,
      mode: 'jp',
      jpSessionType: 'reading',
      coreHabit: 'jp',
      habitItems: data.habitItems,
      source: 'exam',
      label: 'Экзамен JLPT',
    });
    onNotify(
      passed
        ? `${exam.title}: СДАНО (${score}/${total} · ${pct}%) · +${examMins} мин в JP и фокус`
        : `${exam.title}: ${score}/${total} (${pct}%) · +${examMins} мин в JP и фокус`,
    );
  };

  const missedQuestions = useMemo(
    () => (submitted ? exam.questions.filter((q) => answers[q.id] !== q.answerIndex) : []),
    [submitted, exam, answers],
  );

  const sendMissedToFsrs = (): void => {
    const cards = missedQuestions.map((q) => ({ front: q.fsrsFront, back: q.fsrsBack }));
    const added = upsertFsrsCardsBatch(set, 'jp', cards, today);
    onNotify(
      added > 0
        ? `Ошибки экзамена (${added} шт.) отправлены в колоду FSRS 日本語`
        : 'Все эти карточки уже есть в колоде FSRS.',
    );
  };

  const levelHistory = useMemo(
    () => data.examHistory.filter((h) => h.track === exam.trackId).slice(0, 5),
    [data.examHistory, exam.trackId],
  );

  const minsText = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const scoreNow = exam.questions.filter((q) => answers[q.id] === q.answerIndex).length;
  const pctNow = Math.round((scoreNow / exam.questions.length) * 100);
  const answeredCount = Object.keys(answers).length;

  return (
    <div class="d-stack">
      <section class="d-card">
        <div class="d-row-between d-mb-10">
          <CardTitle
            mark="試"
            text="Офлайн-симулятор JLPT (N5 · N4 · N3)"
            aside={running ? `Таймер: ${minsText}` : `Порог: ${exam.passPct}%`}
            extra="d-mb-0"
          />
        </div>

        <div class="d-strip d-mb-12" role="tablist" aria-label="Выбор уровня JLPT">
          {JLPT_MOCK_EXAMS.map((item) => (
            <button
              key={item.level}
              type="button"
              role="tab"
              aria-selected={level === item.level}
              class={level === item.level ? 'd-cat is-on' : 'd-cat'}
              onClick={() => {
                setLevel(item.level);
                setRunning(false);
                setSubmitted(false);
                setAnswers({});
              }}
            >
              JLPT {item.level.toUpperCase()} ({item.questions.length} зад.)
            </button>
          ))}
        </div>

        {!running && !submitted ? (
          <div class="d-acad-hero">
            <h3 class="d-acad-title">{exam.title}</h3>
            <p class="d-muted-sm">{exam.subtitle}. Включает 3 секции: лексика/кандзи, грамматика и чтение.</p>
            <div class="d-row-gap-6 d-mt-10" style={{ flexWrap: 'wrap' }}>
              <button type="button" class="d-btn d-btn--primary" onClick={startExam}>
                Начать пробный экзамен
              </button>
            </div>
            {levelHistory.length > 0 ? (
              <div class="d-mt-12">
                <div class="d-muted-sm d-mb-6">Последние попытки ({level.toUpperCase()}):</div>
                <div class="d-stack-sm">
                  {levelHistory.map((h) => {
                    const p = Math.round((h.score / h.total) * 100);
                    return (
                      <div key={h.id} class="d-row-between d-acad-hist-row">
                        <span class="d-num">{formatShort(h.day)}</span>
                        <span class="d-num">
                          {h.score}/{h.total} ({p}%) — {h.passed ? 'Сдано' : 'Ниже порога'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {running || submitted ? (
          <div class="d-stack-sm">
            {submitted ? (
              <div class={`d-acad-result${pctNow >= exam.passPct ? ' is-pass' : ' is-fail'}`}>
                <div class="d-row-between">
                  <strong>
                    {pctNow >= exam.passPct ? 'СДАНО · ' : 'НУЖНА ДОРАБОТКА · '}
                    {scoreNow}/{exam.questions.length} ({pctNow}%)
                  </strong>
                  <span class="d-muted-sm">Порог {exam.passPct}%</span>
                </div>
                <div class="d-row-gap-6 d-mt-10" style={{ flexWrap: 'wrap' }}>
                  {missedQuestions.length > 0 ? (
                    <button type="button" class="d-btn d-btn--sm d-btn--primary" onClick={sendMissedToFsrs}>
                      Ошибки ({missedQuestions.length}) → в FSRS
                    </button>
                  ) : null}
                  <button type="button" class="d-btn d-btn--sm" onClick={startExam}>
                    Пройти заново
                  </button>
                </div>
              </div>
            ) : (
              <div class="d-row-between d-acad-exam-bar">
                <span class="d-num">
                  Отвечено: {answeredCount}/{exam.questions.length}
                </span>
                <span class="d-num">Осталось: {minsText}</span>
              </div>
            )}

            {exam.questions.map((q, idx) => {
              const chosen = answers[q.id];
              return (
                <div key={q.id} class="d-acad-quiz-q">
                  <div class="d-muted-sm d-mb-6">
                    Вопрос {idx + 1} · {JLPT_SECTION_LABELS[q.section]}
                  </div>
                  {q.passage ? <div class="d-acad-passage">{q.passage}</div> : null}
                  <div class="d-acad-quiz-q__prompt">{q.prompt}</div>
                  <div class="d-acad-quiz-opts">
                    {q.options.map((opt, oIdx) => {
                      const isSel = chosen === oIdx;
                      const isRight = submitted && oIdx === q.answerIndex;
                      const isWrong = submitted && isSel && oIdx !== q.answerIndex;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          disabled={submitted}
                          class={`d-acad-opt${isSel ? ' is-sel' : ''}${isRight ? ' is-right' : ''}${isWrong ? ' is-wrong' : ''}`}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oIdx }))}
                        >
                          <span>{opt}</span>
                          {isRight ? <span class="d-acad-mark">Верно</span> : null}
                          {isWrong ? <span class="d-acad-mark">Ошибка</span> : null}
                        </button>
                      );
                    })}
                  </div>
                  {submitted ? (
                    <div class="d-muted-sm d-mt-6">Разбор: {q.explanation}</div>
                  ) : null}
                </div>
              );
            })}

            {running && !submitted ? (
              <div class="d-row-end d-mt-10">
                <button
                  type="button"
                  class="d-btn d-btn--primary"
                  onClick={finishExam}
                >
                  Завершить и проверить ({answeredCount}/{exam.questions.length})
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
