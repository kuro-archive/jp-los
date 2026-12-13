import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  COLLEGE_S21_GUIDES,
  ITPEC_DOMAINS,
  ITPEC_EXAM_QUESTIONS,
  SPO_CRUD_PROJECTS,
  type ItpecDomain,
} from '../../data/itpec-course';
import { CardTitle } from './CardTitle';
import type { UiApi } from './data';
import { formatShort } from './dates';
import type { Ymd } from './model';
import {
  markLessonDone,
  recordExamAttempt,
  recordStudyActivity,
  toggleCareerCheck,
  toggleLessonDone,
} from './ops';

export interface StudyHubProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
}

/* ══════════════════════════════════════════════════════════════════════════════
 * 1. ITPEC FE: 7 ДОМЕНОВ + ТАЙМЕРНЫЙ ПРОБНЫЙ ЭКЗАМЕН (ПОРОГ 60%)
 * ══════════════════════════════════════════════════════════════════════════════ */

export function ItpecFeView({ today, ui, onNotify }: StudyHubProps) {
  const { data, set } = ui;
  const [mode, setMode] = useState<'domains' | 'exam'>('domains');
  const [selectedDomainId, setSelectedDomainId] = useState<string>(ITPEC_DOMAINS[0]!.id);

  // Состояние экзамена ITPEC FE
  const [running, setRunning] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);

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

  const activeDomain: ItpecDomain = useMemo(
    () => ITPEC_DOMAINS.find((d) => d.id === selectedDomainId) ?? ITPEC_DOMAINS[0]!,
    [selectedDomainId],
  );
  const activeDomainIdx = ITPEC_DOMAINS.findIndex((d) => d.id === activeDomain.id);
  const prevDomain = activeDomainIdx > 0 ? ITPEC_DOMAINS[activeDomainIdx - 1]! : null;
  const nextDomain =
    activeDomainIdx >= 0 && activeDomainIdx < ITPEC_DOMAINS.length - 1
      ? ITPEC_DOMAINS[activeDomainIdx + 1]!
      : null;

  const domainsDone = useMemo(
    () => ITPEC_DOMAINS.filter((d) => Boolean(data.lessonProgress[d.id])).length,
    [data.lessonProgress],
  );
  const domainsPct = Math.round((domainsDone / ITPEC_DOMAINS.length) * 100);

  const history = useMemo(
    () => data.examHistory.filter((h) => h.track === 'itpec_fe').slice(0, 5),
    [data.examHistory],
  );

  const startExam = (): void => {
    setAnswers({});
    setSubmitted(false);
    setRunning(true);
    setSecondsLeft(25 * 60);
  };

  const finishExam = (): void => {
    const score = ITPEC_EXAM_QUESTIONS.filter((q) => answers[q.id] === q.answerIndex).length;
    const total = ITPEC_EXAM_QUESTIONS.length;
    const pct = Math.round((score / total) * 100);
    const passed = pct >= 60;
    setSubmitted(true);
    setRunning(false);
    recordExamAttempt(set, {
      track: 'itpec_fe',
      day: today,
      score,
      total,
      passed,
    });
    recordStudyActivity(set, today, {
      minutes: 20,
      mode: 'net',
      coreHabit: 'net',
      habitItems: data.habitItems,
    });
    onNotify(
      passed
        ? `ITPEC FE: СДАНО (${score}/${total} · ${pct}%) · +20 мин в фокус`
        : `ITPEC FE: ${score}/${total} (${pct}%) · +20 мин в фокус`,
    );
  };

  const minsText = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const scoreNow = ITPEC_EXAM_QUESTIONS.filter((q) => answers[q.id] === q.answerIndex).length;
  const pctNow = Math.round((scoreNow / ITPEC_EXAM_QUESTIONS.length) * 100);
  const answeredCount = Object.keys(answers).length;

  return (
    <div class="d-stack">
      <section class="d-card">
        <CardTitle
          mark="証"
          text="ITPEC FE — Визовый ключ 技人国 без бакалавриата"
          aside={`${domainsDone}/${ITPEC_DOMAINS.length} доменов (${domainsPct}%)`}
          extra="d-mb-8"
        />
        <div class="d-thin-bar d-mb-12" aria-hidden="true">
          <span class="d-thin-bar__fill" style={{ width: `${domainsPct}%` }} />
        </div>

        <div class="d-strip d-mb-12" role="tablist" aria-label="Режим ITPEC FE">
          <button
            type="button"
            class={mode === 'domains' ? 'd-cat is-on' : 'd-cat'}
            onClick={() => setMode('domains')}
          >
            7 доменов теории ({domainsDone}/{ITPEC_DOMAINS.length})
          </button>
          <button
            type="button"
            class={mode === 'exam' ? 'd-cat is-on' : 'd-cat'}
            onClick={() => setMode('exam')}
          >
            Пробный экзамен ({ITPEC_EXAM_QUESTIONS.length} вопр. · 60%)
          </button>
        </div>

        {mode === 'domains' ? (
          <div class="d-acad-grid">
            <div class="d-acad-list" role="navigation" aria-label="Домены ITPEC FE">
              {ITPEC_DOMAINS.map((d) => {
                const done = Boolean(data.lessonProgress[d.id]);
                const isOn = d.id === activeDomain.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    class={`d-acad-lesson-btn${isOn ? ' is-on' : ''}${done ? ' is-done' : ''}`}
                    onClick={() => setSelectedDomainId(d.id)}
                  >
                    <span class="d-acad-lesson-btn__num d-num">{done ? '✓' : d.code}</span>
                    <span class="d-acad-lesson-btn__body">
                      <strong>{d.title}</strong>
                      <small>{d.weightHint}</small>
                    </span>
                  </button>
                );
              })}
            </div>

            <article class="d-acad-detail">
              <div class="d-acad-nav-bar d-mb-8">
                <div class="d-muted-sm d-num">
                  {activeDomain.code} · {activeDomain.weightHint}
                </div>
                <div class="d-row-gap-6">
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    disabled={!prevDomain}
                    onClick={() => prevDomain && setSelectedDomainId(prevDomain.id)}
                  >
                    ← Пред
                  </button>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    disabled={!nextDomain}
                    onClick={() => nextDomain && setSelectedDomainId(nextDomain.id)}
                  >
                    След →
                  </button>
                </div>
              </div>
              <h3 class="d-acad-title">{activeDomain.title}</h3>
              <p class="d-muted-sm d-mb-10">{activeDomain.summary}</p>

              <div class="d-acad-block">
                <div class="d-acad-block__head">Ключевые формулы и правила</div>
                <ul class="d-list">
                  {activeDomain.keyFormulas.map((f, idx) => (
                    <li key={idx} class="d-acad-rule">
                      <div class="d-acad-rule__mean">{f}</div>
                    </li>
                  ))}
                </ul>
              </div>

              <div class="d-acad-block">
                <div class="d-acad-block__head">Типовая экзаменационная задача с разбором</div>
                <div class="d-acad-rule__mean">{activeDomain.workedExample}</div>
              </div>

              <div class="d-row-gap-6 d-mt-10" style={{ flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--primary"
                  onClick={() => {
                    if (data.lessonProgress[activeDomain.id]) {
                      toggleLessonDone(set, activeDomain.id, today);
                      onNotify(`Отметка снята: ${activeDomain.code}`);
                    } else {
                      markLessonDone(set, activeDomain.id, today);
                      recordStudyActivity(set, today, {
                        minutes: 20,
                        mode: 'net',
                        coreHabit: 'net',
                        habitItems: data.habitItems,
                      });
                      onNotify(`Домен ${activeDomain.code} изучен · +20 мин в фокус`);
                    }
                  }}
                >
                  {data.lessonProgress[activeDomain.id] ? '✓ Домен изучен (снять)' : 'Отметить домен изученным'}
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => setMode('exam')}
                >
                  Перейти к экзамену ITPEC FE →
                </button>
              </div>
            </article>
          </div>
        ) : (
          <div class="d-stack-sm">
            {!running && !submitted ? (
              <div class="d-acad-hero">
                <h3 class="d-acad-title">Симулятор ITPEC FE (21 задача по 7 доменам)</h3>
                <p class="d-muted-sm">
                  Время: 25 минут · проходной балл: 60% (как на реальном ITPEC Fundamental Information Technology Engineer).
                </p>
                <div class="d-mt-10">
                  <button type="button" class="d-btn d-btn--primary" onClick={startExam}>
                    Запустить пробный экзамен ITPEC FE
                  </button>
                </div>
                {history.length > 0 ? (
                  <div class="d-mt-12">
                    <div class="d-muted-sm d-mb-6">История попыток ITPEC FE:</div>
                    <div class="d-stack-sm">
                      {history.map((h) => (
                        <div key={h.id} class="d-row-between d-acad-hist-row">
                          <span class="d-num">{formatShort(h.day)}</span>
                          <span class="d-num">
                            {h.score}/{h.total} ({Math.round((h.score / h.total) * 100)}%) —{' '}
                            {h.passed ? 'Сдано' : 'Ниже порога'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {running || submitted ? (
              <>
                {submitted ? (
                  <div class={`d-acad-result${pctNow >= 60 ? ' is-pass' : ' is-fail'}`}>
                    <div class="d-row-between">
                      <strong>
                        {pctNow >= 60 ? 'СДАНО · ' : 'НУЖНА ДОРАБОТКА · '}
                        {scoreNow}/{ITPEC_EXAM_QUESTIONS.length} ({pctNow}%)
                      </strong>
                      <button type="button" class="d-btn d-btn--sm" onClick={startExam}>
                        Пройти заново
                      </button>
                    </div>
                  </div>
                ) : (
                  <div class="d-row-between d-acad-exam-bar">
                    <span class="d-num">
                      Отвечено: {answeredCount}/{ITPEC_EXAM_QUESTIONS.length}
                    </span>
                    <span class="d-num">Осталось: {minsText}</span>
                  </div>
                )}

                {ITPEC_EXAM_QUESTIONS.map((q, idx) => {
                  const chosen = answers[q.id];
                  const dom = ITPEC_DOMAINS.find((d) => d.id === q.domainId);
                  return (
                    <div key={q.id} class="d-acad-quiz-q">
                      <div class="d-muted-sm d-mb-6">
                        Задача {idx + 1} · {dom ? `${dom.code} · ${dom.title}` : q.domainId}
                      </div>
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
                        <div class="d-muted-sm d-mt-6">Решение: {q.explanation}</div>
                      ) : null}
                    </div>
                  );
                })}

                {running && !submitted ? (
                  <div class="d-row-end d-mt-10">
                    <button type="button" class="d-btn d-btn--primary" onClick={finishExam}>
                      Проверить экзамен ({answeredCount}/{ITPEC_EXAM_QUESTIONS.length})
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════════
 * 2. ПРАКТИКУМ СПО 09.02.07 (5 CRUD-ПРОЕКТОВ) + ШКОЛА 21 И ДИПЛОМ 2028
 * ══════════════════════════════════════════════════════════════════════════════ */

export function SpoPracticeHub({ today, ui, onNotify }: StudyHubProps) {
  const { data, set } = ui;

  const crudsDone = SPO_CRUD_PROJECTS.filter((p) => Boolean(data.lessonProgress[p.id])).length;
  const s21Done = COLLEGE_S21_GUIDES.filter((g) => Boolean(data.careerChecklist[g.id])).length;

  return (
    <div class="d-stack">
      <section class="d-card">
        <CardTitle
          mark="工"
          text="5 ASP.NET Core CRUD-проектов (СПО 09.02.07 + GitHub)"
          aside={`${crudsDone}/${SPO_CRUD_PROJECTS.length} готово`}
        />
        <div class="d-stack-sm">
          {SPO_CRUD_PROJECTS.map((proj) => {
            const done = Boolean(data.lessonProgress[proj.id]);
            return (
              <div key={proj.id} class="d-acad-block">
                <div class="d-row-between d-mb-6">
                  <div>
                    <strong>{proj.title}</strong>
                    <div class="d-muted-sm">{proj.tech}</div>
                  </div>
                  <button
                    type="button"
                    class={done ? 'd-btn d-btn--sm d-btn--primary' : 'd-btn d-btn--sm'}
                    onClick={() => {
                      toggleLessonDone(set, proj.id, today);
                      if (!done) {
                        recordStudyActivity(set, today, {
                          minutes: 30,
                          mode: 'net',
                          coreHabit: 'code',
                          habitItems: data.habitItems,
                        });
                        onNotify(`Проект сдан: ${proj.title} · +30 мин в фокус`);
                      } else {
                        onNotify('Статус проекта снят');
                      }
                    }}
                  >
                    {done ? '✓ Сдано' : 'Отметить'}
                  </button>
                </div>
                <p class="d-muted-sm d-mb-8">{proj.goal}</p>
                <ol class="d-acad-steps">
                  {proj.steps.map((st, idx) => (
                    <li key={idx}>{st}</li>
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      </section>

      <section class="d-card">
        <CardTitle
          mark="卒"
          text="Школа 21 · Диплом СПО · Каникулы 2028"
          aside={`${s21Done}/${COLLEGE_S21_GUIDES.length}`}
        />
        <ul class="d-list">
          {COLLEGE_S21_GUIDES.map((item) => {
            const checked = Boolean(data.careerChecklist[item.id]);
            return (
              <li key={item.id} class={checked ? 'd-task is-done' : 'd-task'}>
                <label class="d-task__main">
                  <input
                    type="checkbox"
                    class="d-checkbox"
                    checked={checked}
                    onChange={() => toggleCareerCheck(set, item.id)}
                  />
                  <span class="d-task__text">
                    <span class="d-task__label">
                      <span class="d-tag d-mr-6">
                        {item.group === 's21' ? 'Школа 21' : 'Диплом 2028'}
                      </span>
                      {item.title}
                    </span>
                    <span class="d-task__due">{item.detail}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
