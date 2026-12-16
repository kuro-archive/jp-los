import { useMemo, useState } from 'preact/hooks';
import {
  CAREER_CHECKLIST_ITEMS,
  CAREER_SCRIPTS,
  CAREER_TEMPLATES,
  DOTNET_BLOCK_MODULES,
  PORTFOLIO_PROJECTS,
  type DotnetBlockModule,
} from '../../data/dotnet-academy';
import type { FlashcardBlockId } from '../../data/dotnet';
import { CardTitle } from './CardTitle';
import type { UiApi } from './data';
import { formatShort } from './dates';
import type { Ymd } from './model';
import {
  markLessonDone,
  recordExamAttempt,
  recordStudyActivity,
  toggleCareerCheck,
  toggleDotnetLab,
  upsertFsrsCardsBatch,
} from './ops';

export interface DotnetAcademyProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
}

/* ══════════════════════════════════════════════════════════════════════════════
 * 1. ОФЛАЙН-АКАДЕМИЯ .NET: 9 БЛОКОВ (ГАЙДЫ, МИНИ-ЛАБЫ, КВИЗЫ → FSRS)
 * ══════════════════════════════════════════════════════════════════════════════ */

export function DotnetAcademyTab({ today, ui, onNotify }: DotnetAcademyProps) {
  const { data, set } = ui;
  const [selectedBlock, setSelectedBlock] = useState<FlashcardBlockId>(() => {
    const firstUndone = DOTNET_BLOCK_MODULES.find((m) => !data.lessonProgress[m.lessonId]);
    return firstUndone?.blockId ?? 1;
  });
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [checked, setChecked] = useState(false);

  const activeModule: DotnetBlockModule = useMemo(
    () => DOTNET_BLOCK_MODULES.find((m) => m.blockId === selectedBlock) ?? DOTNET_BLOCK_MODULES[0]!,
    [selectedBlock],
  );

  const doneCount = useMemo(
    () => DOTNET_BLOCK_MODULES.filter((m) => Boolean(data.lessonProgress[m.lessonId])).length,
    [data.lessonProgress],
  );
  const pctTotal = Math.round((doneCount / DOTNET_BLOCK_MODULES.length) * 100);

  const labChecksDone = activeModule.labChecklist.filter(
    (_, idx) => Boolean(data.dotnetLabsDone[`acad_${activeModule.blockId}_${idx}`]),
  ).length;

  const toggleLabCheck = (idx: number): void => {
    const key = `acad_${activeModule.blockId}_${idx}`;
    const added = toggleDotnetLab(set, key, today, data.habitItems);
    if (added) {
      onNotify(`Пункт мини-лабы Б${activeModule.blockId} выполнен · +10 мин в .NET и фокус`);
    }
  };

  const quizCorrect = activeModule.quiz.filter((q) => answers[q.id] === q.answerIndex).length;
  const quizTotal = activeModule.quiz.length;
  const quizPct = Math.round((quizCorrect / quizTotal) * 100);
  const allAnswered = activeModule.quiz.every((q) => answers[q.id] !== undefined);
  const entry = data.lessonProgress[activeModule.lessonId];

  const handleCheckQuiz = (): void => {
    setChecked(true);
    const passed = quizPct >= 67;
    recordExamAttempt(set, {
      track: 'dotnet_check',
      day: today,
      score: quizCorrect,
      total: quizTotal,
      passed,
    });
    if (passed) {
      const wasDone = Boolean(data.lessonProgress[activeModule.lessonId]);
      markLessonDone(set, activeModule.lessonId, today, quizPct);
      if (!wasDone) {
        recordStudyActivity(set, today, {
          minutes: 20,
          mode: 'net',
          coreHabit: 'net',
          habitItems: data.habitItems,
          source: 'lesson',
          label: 'Академия .NET',
        });
      }
      onNotify(
        wasDone
          ? `Блок ${activeModule.blockId} пересдан: ${quizCorrect}/${quizTotal} (${quizPct}%)`
          : `Блок ${activeModule.blockId} сдан (${quizPct}%) · +20 мин в фокус (.NET)`,
      );
    } else {
      onNotify(`Блок ${activeModule.blockId}: ${quizCorrect}/${quizTotal} — отправь пробелы в FSRS и пересдай`);
    }
  };

  const handlePushMissedOrAll = (): void => {
    const pool = checked
      ? activeModule.quiz.filter((q) => answers[q.id] !== q.answerIndex)
      : activeModule.quiz;
    const target = pool.length > 0 ? pool : activeModule.quiz;
    const added = upsertFsrsCardsBatch(
      set,
      'net',
      target.map((q) => ({
        front: q.fsrsFront,
        back: q.fsrsBack,
        block: activeModule.blockId,
      })),
      today,
    );
    onNotify(
      added > 0
        ? `В колоду FSRS .NET (Блок ${activeModule.blockId}) добавлено карт: ${added}`
        : 'Эти карточки уже есть в колоде FSRS .NET.',
    );
  };

  const selectModule = (blockId: FlashcardBlockId): void => {
    setSelectedBlock(blockId);
    setAnswers({});
    setChecked(false);
  };
  const prevModule =
    DOTNET_BLOCK_MODULES.find((m) => m.blockId === activeModule.blockId - 1) ?? null;
  const nextModule =
    DOTNET_BLOCK_MODULES.find((m) => m.blockId === activeModule.blockId + 1) ?? null;

  return (
    <div class="d-stack">
      <section class="d-card">
        <CardTitle
          mark="学"
          text="Академия .NET: 9 блоков (Middle → Senior / System Design)"
          aside={`${doneCount}/${DOTNET_BLOCK_MODULES.length} блоков (${pctTotal}%)`}
          extra="d-mb-8"
        />
        <div class="d-thin-bar d-mb-12" aria-hidden="true">
          <span class="d-thin-bar__fill" style={{ width: `${pctTotal}%` }} />
        </div>

        <div class="d-acad-grid">
          <div class="d-acad-list" role="navigation" aria-label="Блоки .NET">
            {DOTNET_BLOCK_MODULES.map((m) => {
              const done = Boolean(data.lessonProgress[m.lessonId]);
              const isOn = m.blockId === activeModule.blockId;
              return (
                <button
                  key={m.blockId}
                  type="button"
                  class={`d-acad-lesson-btn${isOn ? ' is-on' : ''}${done ? ' is-done' : ''}`}
                  onClick={() => {
                    setSelectedBlock(m.blockId);
                    setAnswers({});
                    setChecked(false);
                  }}
                >
                  <span class="d-acad-lesson-btn__num d-num">
                    {done ? '✓' : `0${m.blockId}`}
                  </span>
                  <span class="d-acad-lesson-btn__body">
                    <strong>{m.title.replace(/^Блок \d+ · /, '')}</strong>
                    <small>
                      {m.levelTag}
                      {data.lessonProgress[m.lessonId]?.quizScore !== undefined
                        ? ` · тест ${data.lessonProgress[m.lessonId]!.quizScore}%`
                        : ''}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>

          <article class="d-acad-detail">
            <div class="d-acad-nav-bar d-mb-8">
              <div class="d-muted-sm d-num">
                {activeModule.levelTag}
                {entry ? ` · закрыт ${formatShort(entry.doneAt)}` : ' · в работе'}
              </div>
              <div class="d-row-gap-6">
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  disabled={!prevModule}
                  onClick={() => prevModule && selectModule(prevModule.blockId)}
                >
                  ← Пред
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  disabled={!nextModule}
                  onClick={() => nextModule && selectModule(nextModule.blockId)}
                >
                  След →
                </button>
              </div>
            </div>
            <h3 class="d-acad-title">{activeModule.title}</h3>
            <p class="d-muted-sm d-mb-10">{activeModule.summary}</p>

            {/* Конспект и ловушки собеседований */}
            <div class="d-acad-block">
              <div class="d-acad-block__head">Конспект и боевые ловушки</div>
              <div class="d-stack-sm">
                {activeModule.guides.map((g, idx) => (
                  <div key={idx} class="d-acad-rule">
                    <div class="d-acad-rule__pat">{g.title}</div>
                    <div class="d-acad-rule__mean">{g.body}</div>
                    {g.trap ? <div class="d-acad-trap">{g.trap}</div> : null}
                  </div>
                ))}
              </div>
            </div>

            {/* Практическая мини-лаба */}
            <div class="d-acad-block">
              <div class="d-row-between d-mb-6">
                <div class="d-acad-block__head d-mb-0">{activeModule.labTitle}</div>
                <span class="d-num d-muted-sm">
                  {labChecksDone}/{activeModule.labChecklist.length}
                </span>
              </div>
              <p class="d-muted-sm d-mb-8">{activeModule.labSpec}</p>
              <ul class="d-list">
                {activeModule.labChecklist.map((step, idx) => {
                  const key = `acad_${activeModule.blockId}_${idx}`;
                  const isDone = Boolean(data.dotnetLabsDone[key]);
                  return (
                    <li key={key} class={isDone ? 'd-task is-done' : 'd-task'}>
                      <label class="d-task__main">
                        <input
                          type="checkbox"
                          class="d-checkbox"
                          checked={isDone}
                          onChange={() => toggleLabCheck(idx)}
                        />
                        <span class="d-task__text">
                          <span class="d-task__label">{step}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Проверка знаний (мини-квиз блока) */}
            <div class="d-acad-block">
              <div class="d-row-between d-mb-6">
                <div class="d-acad-block__head d-mb-0">Проверка блока ({quizTotal} вопроса)</div>
                {checked ? (
                  <span class="d-num d-muted-sm">
                    Итог: {quizCorrect}/{quizTotal} ({quizPct}%)
                  </span>
                ) : null}
              </div>
              <div class="d-stack-sm">
                {activeModule.quiz.map((q, qIdx) => {
                  const chosen = answers[q.id];
                  return (
                    <div key={q.id} class="d-acad-quiz-q">
                      <div class="d-acad-quiz-q__prompt">
                        {qIdx + 1}. {q.prompt}
                      </div>
                      <div class="d-acad-quiz-opts">
                        {q.options.map((opt, oIdx) => {
                          const isSel = chosen === oIdx;
                          const isRight = checked && oIdx === q.answerIndex;
                          const isWrong = checked && isSel && oIdx !== q.answerIndex;
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              class={`d-acad-opt${isSel ? ' is-sel' : ''}${isRight ? ' is-right' : ''}${isWrong ? ' is-wrong' : ''}`}
                              onClick={() => {
                                setAnswers((prev) => ({ ...prev, [q.id]: oIdx }));
                                setChecked(false);
                              }}
                            >
                              <span>{opt}</span>
                              {isRight ? <span class="d-acad-mark">Верно</span> : null}
                              {isWrong ? <span class="d-acad-mark">Ошибка</span> : null}
                            </button>
                          );
                        })}
                      </div>
                      {checked ? (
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
                  Проверить блок
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={handlePushMissedOrAll}
                >
                  {checked ? 'Ошибки → в FSRS' : 'Вопросы блока → FSRS'}
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => {
                    const wasDone = Boolean(data.lessonProgress[activeModule.lessonId]);
                    markLessonDone(set, activeModule.lessonId, today, checked ? quizPct : undefined);
                    if (!wasDone) {
                      recordStudyActivity(set, today, {
                        minutes: 20,
                        mode: 'net',
                        coreHabit: 'net',
                        habitItems: data.habitItems,
                        source: 'lesson',
                        label: 'Академия .NET',
                      });
                      onNotify(`Блок ${activeModule.blockId} завершён · +20 мин в фокус (.NET)`);
                    } else {
                      onNotify(`Блок ${activeModule.blockId} уже отмечен пройденным.`);
                    }
                  }}
                >
                  Отметить блок пройденным
                </button>
                {nextModule ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => {
                      setSelectedBlock(nextModule.blockId);
                      setAnswers({});
                      setChecked(false);
                    }}
                  >
                    Блок {nextModule.blockId} →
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
 * 2. КАРЬЕРА И ОФФЕР (РФ «МИР А» → ЯПОНИЯ 技人国 + ПЕТ-ПРОЕКТЫ)
 * ══════════════════════════════════════════════════════════════════════════════ */

type CareerSub = 'checklist' | 'templates' | 'scripts' | 'portfolio';

export function DotnetCareerHub({ ui, onNotify }: DotnetAcademyProps) {
  const { data, set } = ui;
  const [sub, setSub] = useState<CareerSub>('checklist');

  const doneCount = CAREER_CHECKLIST_ITEMS.filter(
    (item) => Boolean(data.careerChecklist[item.id]),
  ).length;
  const pct = Math.round((doneCount / CAREER_CHECKLIST_ITEMS.length) * 100);

  const copyText = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`Скопировано: ${label}`);
    } catch {
      onNotify('Не удалось скопировать в буфер обмена');
    }
  };

  return (
    <div class="d-stack">
      <section class="d-card">
        <CardTitle
          mark="職"
          text="Карьера и Оффер: РФ Middle → Япония (技人国)"
          aside={`${doneCount}/${CAREER_CHECKLIST_ITEMS.length} шагов (${pct}%)`}
          extra="d-mb-8"
        />
        <div class="d-thin-bar d-mb-12" aria-hidden="true">
          <span class="d-thin-bar__fill" style={{ width: `${pct}%` }} />
        </div>

        <div class="d-strip d-mb-12" role="tablist" aria-label="Разделы карьерного штаба">
          <button
            type="button"
            class={sub === 'checklist' ? 'd-cat is-on' : 'd-cat'}
            onClick={() => setSub('checklist')}
          >
            Чек-лист пути ({doneCount}/{CAREER_CHECKLIST_ITEMS.length})
          </button>
          <button
            type="button"
            class={sub === 'templates' ? 'd-cat is-on' : 'd-cat'}
            onClick={() => setSub('templates')}
          >
            Резюме РФ / EN / 職務経歴書
          </button>
          <button
            type="button"
            class={sub === 'scripts' ? 'd-cat is-on' : 'd-cat'}
            onClick={() => setSub('scripts')}
          >
            Скрипты HR и визы
          </button>
          <button
            type="button"
            class={sub === 'portfolio' ? 'd-cat is-on' : 'd-cat'}
            onClick={() => setSub('portfolio')}
          >
            Портфолио (3 пет-проекта)
          </button>
        </div>

        {sub === 'checklist' ? (
          <ul class="d-list">
            {CAREER_CHECKLIST_ITEMS.map((item) => {
              const checked = Boolean(data.careerChecklist[item.id]);
              const tagLabel =
                item.track === 'rf' ? 'РФ' : item.track === 'jp' ? 'Япония' : 'GitHub';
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
                        <span class="d-tag d-mr-6">{tagLabel}</span>
                        {item.label}
                      </span>
                      <span class="d-task__due">{item.hint}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : null}

        {sub === 'templates' ? (
          <div class="d-stack-sm">
            {CAREER_TEMPLATES.map((tpl) => (
              <div key={tpl.id} class="d-acad-block">
                <div class="d-row-between d-mb-6">
                  <div>
                    <span class="d-tag d-mr-6">{tpl.tag}</span>
                    <strong>{tpl.title}</strong>
                  </div>
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-btn--primary"
                    onClick={() => void copyText(tpl.content, tpl.title)}
                  >
                    Копировать
                  </button>
                </div>
                <p class="d-muted-sm d-mb-8">{tpl.desc}</p>
                <pre class="d-guide-box">{tpl.content}</pre>
              </div>
            ))}
          </div>
        ) : null}

        {sub === 'scripts' ? (
          <div class="d-stack-sm">
            {CAREER_SCRIPTS.map((scr) => (
              <div key={scr.id} class="d-acad-block">
                <div class="d-row-between d-mb-6">
                  <span class="d-tag">{scr.situation}</span>
                  <button
                    type="button"
                    class="d-link-btn"
                    onClick={() => void copyText(scr.answer, scr.situation)}
                  >
                    Копировать ответ
                  </button>
                </div>
                <div class="d-acad-rule__pat">{scr.question}</div>
                <p class="d-acad-rule__mean d-mt-6">{scr.answer}</p>
                <div class="d-acad-trap d-mt-6">Правило: {scr.keyRule}</div>
              </div>
            ))}
          </div>
        ) : null}

        {sub === 'portfolio' ? (
          <div class="d-stack-sm">
            {PORTFOLIO_PROJECTS.map((proj) => {
              const pDone = proj.checks.filter((c) => Boolean(data.careerChecklist[c.id])).length;
              return (
                <div key={proj.id} class="d-acad-block">
                  <div class="d-row-between d-mb-6">
                    <strong>{proj.title}</strong>
                    <span class="d-num d-muted-sm">
                      {pDone}/{proj.checks.length}
                    </span>
                  </div>
                  <div class="d-muted-sm d-mb-6">{proj.stack}</div>
                  <p class="d-muted-sm d-mb-8">{proj.goal}</p>
                  <ul class="d-list">
                    {proj.checks.map((c) => {
                      const on = Boolean(data.careerChecklist[c.id]);
                      return (
                        <li key={c.id} class={on ? 'd-task is-done' : 'd-task'}>
                          <label class="d-task__main">
                            <input
                              type="checkbox"
                              class="d-checkbox"
                              checked={on}
                              onChange={() => toggleCareerCheck(set, c.id)}
                            />
                            <span class="d-task__text">
                              <span class="d-task__label">{c.label}</span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        ) : null}
      </section>
    </div>
  );
}
