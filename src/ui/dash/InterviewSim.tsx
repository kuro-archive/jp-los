import { useEffect, useMemo, useState } from 'preact/hooks';
import { CAREER_WHY_10, type CareerWhyItem } from '../../data/career';
import {
  codeReviewCases,
  FLASHCARD_BLOCKS,
  type CodeReviewCase,
} from '../../data/dotnet';
import { DotnetAiCoach } from './AiCoachPanel';
import { CardTitle } from './CardTitle';
import { CSharpCodeView, renderRichCodeText } from './csharp';
import type { Card, UiApi } from './data';
import { isLeechCard } from './fsrs';
import type { Ymd } from './model';
import {
  addTechGapsBatch,
  answerCard,
  recordStudyActivity,
  toggleCareerId,
  toggleCodeReview,
} from './ops';

export type InterviewStep =
  | { readonly kind: 'why'; readonly item: CareerWhyItem }
  | { readonly kind: 'card'; readonly card: Card }
  | { readonly kind: 'cr'; readonly cr: CodeReviewCase };

export interface InterviewSessionOptions {
  readonly focusWeakOnly?: boolean;
  readonly gapCardIds?: ReadonlySet<string>;
}

const SESSION_SECONDS = 15 * 60;

function pickRandom<T>(arr: readonly T[], count: number, rand = Math.random): readonly T[] {
  const pool = [...arr];
  const out: T[] = [];
  while (pool.length > 0 && out.length < count) {
    const idx = Math.floor(rand() * pool.length);
    const picked = pool.splice(idx, 1)[0];
    if (picked !== undefined) out.push(picked);
  }
  return out;
}

/**
 * Собирает мини-прогон техсобеса (15 минут) прямо из существующих баз:
 * 1 вопрос «Три почему» + 3 слабые/случайные карты колоды .NET + 1 кейс Live Code Review.
 * В режиме focusWeakOnly приоритезирует «хрупкие» FSRS-карты и карточки из открытых техпробелов.
 */
export function buildInterviewSession(
  netCards: readonly Card[],
  crList: readonly CodeReviewCase[],
  whyList: readonly CareerWhyItem[],
  doneWhyIds: readonly string[],
  doneCrIds: readonly string[],
  rand = Math.random,
  options?: InterviewSessionOptions,
): readonly InterviewStep[] {
  const steps: InterviewStep[] = [];

  const doneWhySet = new Set(doneWhyIds);
  const openWhys = whyList.filter((w) => !doneWhySet.has(w.id));
  const chosenWhy = pickRandom(openWhys.length > 0 ? openWhys : whyList, 1, rand)[0];
  if (chosenWhy !== undefined) {
    steps.push({ kind: 'why', item: chosenWhy });
  }

  let cardPool: readonly Card[];
  if (options?.focusWeakOnly) {
    const gapIds = options.gapCardIds;
    const priority = netCards.filter(
      (c) => (gapIds?.has(c.id) ?? false) || isLeechCard(c),
    );
    const fallbackWeak = netCards.filter((c) => !c.known && !priority.includes(c));
    cardPool =
      priority.length >= 3
        ? priority
        : [...priority, ...fallbackWeak].length >= 3
          ? [...priority, ...fallbackWeak]
          : netCards;
  } else {
    const weakCards = netCards.filter((c) => !c.known);
    const weakSorted = [...weakCards].sort((a, b) => a.seen - b.seen);
    cardPool =
      weakSorted.length >= 3 ? weakSorted.slice(0, Math.max(9, weakSorted.length)) : netCards;
  }

  const chosenCards = pickRandom(cardPool, 3, rand);
  for (const card of chosenCards) {
    steps.push({ kind: 'card', card });
  }

  const doneCrSet = new Set(doneCrIds);
  const openCrs = crList.filter((c) => !doneCrSet.has(c.id));
  const chosenCr = pickRandom(openCrs.length > 0 ? openCrs : crList, 1, rand)[0];
  if (chosenCr !== undefined) {
    steps.push({ kind: 'cr', cr: chosenCr });
  }

  return steps;
}

function fmtMmSs(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function gapLabelForStep(step: InterviewStep): string {
  if (step.kind === 'why') return `Три почему: ${step.item.q.slice(0, 88)}`;
  if (step.kind === 'cr') return `Live CR: ${step.cr.title}`;
  return `Колода: ${step.card.front.slice(0, 88)}`;
}

export interface InterviewSimProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly netCards: readonly Card[];
  readonly onNotify: (msg: string) => void;
}

interface SimRunState {
  readonly steps: readonly InterviewStep[];
  readonly idx: number;
  readonly revealed: boolean;
  readonly userAnswer: string;
  readonly passed: number;
  readonly missedDeck: readonly string[];
  readonly missedOther: readonly string[];
  readonly remainingSec: number;
  readonly endsAt: number | null;
  readonly running: boolean;
  readonly finished: boolean;
}

export function InterviewSim({ today, ui, netCards, onNotify }: InterviewSimProps) {
  const { data, set } = ui;
  const [run, setRun] = useState<SimRunState | null>(null);
  const [focusWeakOnly, setFocusWeakOnly] = useState(false);

  const weakCount = useMemo(() => {
    const gapIds = new Set(
      data.techGaps
        .filter((g) => !g.done && g.linkedCardId)
        .map((g) => g.linkedCardId!),
    );
    return netCards.filter((c) => gapIds.has(c.id) || isLeechCard(c)).length;
  }, [netCards, data.techGaps]);

  useEffect(() => {
    if (run === null || !run.running || run.finished || run.endsAt === null) return undefined;
    const tick = (): void => {
      setRun((prev) => {
        if (prev === null || !prev.running || prev.finished || prev.endsAt === null) return prev;
        const left = Math.max(0, Math.ceil((prev.endsAt - Date.now()) / 1000));
        if (left <= 0) {
          return { ...prev, remainingSec: 0, endsAt: null, running: false };
        }
        return left === prev.remainingSec ? prev : { ...prev, remainingSec: left };
      });
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [run?.running, run?.finished, run?.endsAt]);

  const startNewRun = (weakMode = focusWeakOnly): void => {
    const gapCardIds = new Set(
      data.techGaps
        .filter((g) => !g.done && g.linkedCardId)
        .map((g) => g.linkedCardId!),
    );
    const steps = buildInterviewSession(
      netCards,
      codeReviewCases,
      CAREER_WHY_10,
      data.career.whyDone,
      data.codeReviewDone,
      Math.random,
      weakMode ? { focusWeakOnly: true, gapCardIds } : undefined,
    );
    if (steps.length === 0) {
      onNotify('Недостаточно материалов для симулятора');
      return;
    }
    setRun({
      steps,
      idx: 0,
      revealed: false,
      userAnswer: '',
      passed: 0,
      missedDeck: [],
      missedOther: [],
      remainingSec: SESSION_SECONDS,
      endsAt: Date.now() + SESSION_SECONDS * 1000,
      running: true,
      finished: false,
    });
  };

  const gradeCurrent = (ok: boolean): void => {
    if (run === null || run.finished) return;
    const step = run.steps[run.idx];
    if (step === undefined) return;

    // Обновляем реальный прогресс колоды / Три почему / Code Review (влияет на Go / No-Go)
    if (step.kind === 'card') {
      answerCard(set, step.card.id, ok, today, data.habitItems);
    } else if (step.kind === 'why' && ok && !data.career.whyDone.includes(step.item.id)) {
      toggleCareerId(set, 'whyDone', step.item.id);
    } else if (step.kind === 'cr' && ok && !data.codeReviewDone.includes(step.cr.id)) {
      toggleCodeReview(set, step.cr.id, today, data.habitItems);
    }

    const nextMissedDeck =
      !ok && step.kind === 'card' ? [...run.missedDeck, gapLabelForStep(step)] : run.missedDeck;
    const nextMissedOther =
      !ok && step.kind !== 'card' ? [...run.missedOther, gapLabelForStep(step)] : run.missedOther;
    const totalMissed = nextMissedDeck.length + nextMissedOther.length;
    const nextPassed = ok ? run.passed + 1 : run.passed;
    const isLast = run.idx + 1 >= run.steps.length;

    if (isLast && totalMissed > 0) {
      if (nextMissedDeck.length > 0) addTechGapsBatch(set, nextMissedDeck, true);
      if (nextMissedOther.length > 0) addTechGapsBatch(set, nextMissedOther, false);
      onNotify(`Симулятор завершён: ${nextPassed}/${run.steps.length} · пробелы добавлены в список`);
    } else if (isLast) {
      onNotify(`Симулятор пройден чисто: ${nextPassed}/${run.steps.length} ✓`);
    }

    setRun({
      ...run,
      idx: isLast ? run.idx : run.idx + 1,
      revealed: false,
      userAnswer: '',
      passed: nextPassed,
      missedDeck: nextMissedDeck,
      missedOther: nextMissedOther,
      running: !isLast && run.running,
      endsAt: isLast ? null : run.endsAt,
      finished: isLast,
    });
  };

  if (run === null) {
    return (
      <section class="d-card" aria-label="Симулятор техсобеса 15 минут">
        <CardTitle
          mark="試"
          text="Симулятор техсобеса · 15 мин"
          aside="1 «Три почему» · 3 карты · 1 Code Review"
        />
        <p class="d-muted-sm d-mb-12">
          Короткий боевой прогон из твоих текущих баз: один вопрос на защиту легенды («Три почему»), три слабые или хрупкие инженерные карты и один кейс Live Code Review под таймер. Промахи автоматически улетают в «Техпробелы», а при желании можно подключить AI-тимлида для оценки ответа.
        </p>
        <div class="d-row-between d-wrap d-gap-8">
          <div class="d-seg d-seg--sm" role="group" aria-label="Режим подбора вопросов">
            <button
              type="button"
              class={!focusWeakOnly ? 'is-on' : ''}
              onClick={() => setFocusWeakOnly(false)}
            >
              Стандарт
            </button>
            <button
              type="button"
              class={focusWeakOnly ? 'is-on' : ''}
              onClick={() => setFocusWeakOnly(true)}
            >
              Хрупкие и пробелы ({weakCount})
            </button>
          </div>
          <button
            type="button"
            class="d-btn d-btn--accent"
            onClick={() => startNewRun(focusWeakOnly)}
          >
            Запустить прогон (15:00)
          </button>
        </div>
      </section>
    );
  }

  const current = run.steps[run.idx];
  const elapsedSec = SESSION_SECONDS - run.remainingSec;

  return (
    <section class="d-card" aria-label="Активный прогон симулятора техсобеса">
      <div class="d-row-between d-mb-12">
        <CardTitle
          mark="試"
          text={
            run.finished
              ? `Итог прогона · ${run.passed}/${run.steps.length}`
              : `Шаг ${run.idx + 1} из ${run.steps.length}`
          }
          aside={
            run.finished
              ? `за ${fmtMmSs(elapsedSec)}`
              : run.remainingSec === 0
                ? '00:00 · время вышло'
                : fmtMmSs(run.remainingSec)
          }
          extra="d-mb-0"
        />
        <div class="d-row-gap-6">
          {!run.finished ? (
            <button
              type="button"
              class="d-btn d-btn--sm"
              onClick={() =>
                setRun((prev) => {
                  if (!prev) return prev;
                  if (prev.running) {
                    const left =
                      prev.endsAt !== null
                        ? Math.max(0, Math.ceil((prev.endsAt - Date.now()) / 1000))
                        : prev.remainingSec;
                    return { ...prev, running: false, remainingSec: left, endsAt: null };
                  }
                  return {
                    ...prev,
                    running: true,
                    endsAt: Date.now() + prev.remainingSec * 1000,
                  };
                })
              }
            >
              {run.running ? 'Пауза' : 'Продолжить'}
            </button>
          ) : null}
          <button type="button" class="d-btn d-btn--sm" onClick={() => startNewRun(focusWeakOnly)}>
            Новый прогон
          </button>
        </div>
      </div>

      {run.finished ? (
        <div class="d-sim-result">
          {(() => {
            const allMissed = [...run.missedDeck, ...run.missedOther];
            return (
              <>
                <p class={allMissed.length === 0 ? 'd-readiness__success' : 'd-muted-sm'}>
                  {allMissed.length === 0
                    ? `Чистый прогон ${run.passed}/${run.steps.length} за ${fmtMmSs(elapsedSec)} — все ответы засчитаны в готовность Go / No-Go.`
                    : `Результат: ${run.passed} из ${run.steps.length} за ${fmtMmSs(elapsedSec)}. Слабые темы (${allMissed.length}) уже добавлены в «CRM · Пробелы».`}
                </p>
                {allMissed.length > 0 ? (
                  <ul class="d-list d-mt-10">
                    {allMissed.map((gap) => (
                      <li key={gap} class="d-list__row">
                        <span>• {gap}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            );
          })()}
        </div>
      ) : current !== undefined ? (
        <div class="d-sim-step">
          {current.kind === 'why' ? (
            <>
              <div class="d-row-gap-6 d-mb-8">
                <span class="d-tag">ТРИ ПОЧЕМУ</span>
                <span class="d-tag">{current.item.tag}</span>
              </div>
              <p class="d-sim-step__q">{current.item.q}</p>
              {run.revealed ? (
                <pre class="d-guide-box d-mt-10">{current.item.a}</pre>
              ) : null}
            </>
          ) : current.kind === 'card' ? (
            <>
              <div class="d-row-gap-6 d-mb-8">
                <span class="d-tag">КОЛОДА .NET</span>
                {current.card.block !== undefined ? (
                  <span class="d-tag">{FLASHCARD_BLOCKS[current.card.block]}</span>
                ) : null}
                {isLeechCard(current.card) ? (
                  <span class="d-tag is-warn">хрупкая</span>
                ) : null}
              </div>
              <p class="d-sim-step__q">{current.card.front}</p>
              {run.revealed ? (
                <div class="d-sim-step__a d-mt-10">{renderRichCodeText(current.card.back)}</div>
              ) : null}
            </>
          ) : (
            <>
              <div class="d-row-gap-6 d-mb-8">
                <span class="d-tag">LIVE CODE REVIEW</span>
                <strong class="d-serif-sub">{current.cr.title}</strong>
              </div>
              <CSharpCodeView code={current.cr.code} />
              {run.revealed ? (
                <ul class="d-list d-mt-10">
                  {current.cr.bugs.map((bug, i) => (
                    <li key={i} class="d-list__row d-list__row--top">
                      <span>{i + 1}. {renderRichCodeText(bug)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}

          <label class="d-field d-mt-12 d-mb-0">
            <span class="d-field__label">
              Твой тезисный ответ (для самопроверки или AI-тимлида)
            </span>
            <textarea
              class="d-textarea"
              rows={3}
              placeholder="Набросай 2–4 ключевых тезиса так, как отвечал бы тимлиду вслух…"
              value={run.userAnswer}
              onInput={(e) => {
                const v = e.currentTarget.value;
                setRun((prev) => (prev ? { ...prev, userAnswer: v } : prev));
              }}
            />
          </label>

          <DotnetAiCoach
            mode={current.kind}
            topic={
              current.kind === 'why'
                ? current.item.tag
                : current.kind === 'cr'
                  ? current.cr.title
                  : FLASHCARD_BLOCKS[current.card.block ?? 1]
            }
            prompt={
              current.kind === 'why'
                ? current.item.q
                : current.kind === 'cr'
                  ? current.cr.code
                  : current.card.front
            }
            reference={
              current.kind === 'why'
                ? current.item.a
                : current.kind === 'cr'
                  ? current.cr.bugs.join('\n')
                  : current.card.back
            }
            userAnswer={run.userAnswer}
            onStudyCredit={(mins, src) => {
              recordStudyActivity(set, today, {
                minutes: mins,
                mode: 'net',
                coreHabit: 'net',
                habitItems: data.habitItems,
                source: 'sim',
                label: 'Симулятор',
              });
              onNotify(`Симулятор (${src === 'gemini' ? 'AI' : 'офлайн'}) · +${mins} мин в фокус`);
            }}
            compact
            onAddGap={(g) => {
              addTechGapsBatch(set, [g], false);
              onNotify('Пробел добавлен в «Техпробелы»');
            }}
          />

          <div class="d-sim-step__actions d-mt-12">
            {!run.revealed ? (
              <button
                type="button"
                class="d-btn d-btn--accent"
                onClick={() => setRun((prev) => (prev ? { ...prev, revealed: true } : prev))}
              >
                Показать эталон / разбор
              </button>
            ) : (
              <>
                <button
                  type="button"
                  class="d-btn"
                  onClick={() => gradeCurrent(false)}
                >
                  Провал · в техпробелы
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--plus"
                  onClick={() => gradeCurrent(true)}
                >
                  Уверенно ответил ✓
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

