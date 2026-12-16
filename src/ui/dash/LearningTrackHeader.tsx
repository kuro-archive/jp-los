import { useState } from 'preact/hooks';
import { CAREER_LAUNCH_STEPS, CAREER_WHY_10 } from '../../data/career';
import { codeReviewCases } from '../../data/dotnet';
import { DOTNET_BLOCK_MODULES } from '../../data/dotnet-academy';
import { dotnetBlockGuides } from '../../data/dotnet-guides';
import { JP_LESSONS } from '../../data/jp-curriculum';
import { countKanjiByLevel, KANJI_COUNTS } from '../../data/kanji';
import { matchCoreHabit, type StudyLedgerEntry, type UiData } from './data';
import { countKanaMastered } from './kanaHelpers';
import type { Ymd } from './model';

export type JpTrackTab = 'kana' | 'course' | 'deck' | 'kanji' | 'exam' | 'ai' | 'plan' | 'log';
export type DotnetTrackTab = 'academy' | 'deck' | 'cr' | 'sim' | 'hq' | 'career' | 'crm';

export interface TrackStepItem<TTab extends string> {
  readonly id: TTab;
  readonly stepNumber: number;
  readonly title: string;
  readonly progressText: string;
  readonly done: boolean;
  readonly current: boolean;
}

export interface NextStepAction<TTab extends string> {
  readonly targetTab: TTab;
  readonly stepNumber: number;
  readonly title: string;
  readonly hint: string;
  readonly buttonLabel: string;
  readonly openPractice?: boolean;
}

export interface TrackPlan<TTab extends string> {
  readonly steps: readonly TrackStepItem<TTab>[];
  readonly currentStepNumber: number;
  readonly nextAction: NextStepAction<TTab>;
}

export interface TodayLedgerSummary {
  readonly totalMinutes: number;
  readonly entries: readonly StudyLedgerEntry[];
  readonly habitDone: boolean;
  readonly fallbackMinutes: number;
}

function isCoreHabitDoneToday(
  data: UiData,
  today: Ymd,
  cores: readonly ('jp' | 'net' | 'code')[],
): boolean {
  const doneIds = new Set(data.habits[today] ?? []);
  for (const core of cores) {
    if (doneIds.has(core)) return true;
    const matched = data.habitItems.find((h) => matchCoreHabit(h) === core);
    if (matched && doneIds.has(matched.id)) return true;
  }
  return false;
}

export function summarizeTodayLedger(
  data: UiData,
  today: Ymd,
  mode: 'jp' | 'net',
): TodayLedgerSummary {
  const rawEntries = (data.studyLedger[today] ?? []).filter((e) => e.mode === mode);
  const entries = [...rawEntries].sort((a, b) => b.minutes - a.minutes);
  const ledgerSum = entries.reduce((sum, e) => sum + e.minutes, 0);

  const jpLoggedToday = mode === 'jp' ? Math.max(0, data.jpLog[today] ?? 0) : 0;
  const totalMinutes = mode === 'jp' ? Math.max(jpLoggedToday, ledgerSum) : ledgerSum;
  const fallbackMinutes = Math.max(0, totalMinutes - ledgerSum);
  const habitDone = isCoreHabitDoneToday(
    data,
    today,
    mode === 'jp' ? ['jp'] : ['net', 'code'],
  );

  return {
    totalMinutes,
    entries,
    habitDone,
    fallbackMinutes,
  };
}

export function buildJapaneseLearningPlan(
  data: UiData,
  today: Ymd,
): TrackPlan<JpTrackTab> {
  const kana = countKanaMastered(data.practiceStats);
  const jpLessonsDone = JP_LESSONS.filter((l) => Boolean(data.lessonProgress[l.id])).length;
  const nextLesson = JP_LESSONS.find((l) => !data.lessonProgress[l.id]) ?? null;

  const jpCards = data.cards.filter((c) => c.deck === 'jp');
  const jpKnown = jpCards.filter((c) => c.known).length;
  const dueCards = jpCards.filter((c) => {
    const due = c.nextReviewAt ?? c.due ?? null;
    return !c.known || (due !== null && due <= today);
  }).length;

  const kanji = countKanjiByLevel(data.kanjiStatus);
  const jpExamsPassed = data.examHistory.filter(
    (h) => (h.track === 'jlpt_n5' || h.track === 'jlpt_n4' || h.track === 'jlpt_n3') && h.passed,
  ).length;

  const step1Done = kana.total >= kana.totalBasic;
  const step2Done = jpLessonsDone >= JP_LESSONS.length;
  const step3Done = jpCards.length > 0 && jpKnown >= Math.ceil(jpCards.length * 0.7);
  const step4Done = kanji.byLevel.N5.known >= KANJI_COUNTS.N5;
  const step5Done = jpExamsPassed > 0;

  let currentStepNumber = 1;
  let nextAction: NextStepAction<JpTrackTab>;

  if (kana.hiragana < kana.hiraganaTotal) {
    currentStepNumber = 1;
    nextAction = {
      targetTab: 'kana',
      stepNumber: 1,
      title: 'Освой базовую Хирагану (46 знаков)',
      hint: `Сейчас ${kana.hiragana}/${kana.hiraganaTotal} — без неё слова и уроки читаются вслепую.`,
      buttonLabel: 'Открыть Азбуку →',
    };
  } else if (kana.katakana < kana.katakanaTotal) {
    currentStepNumber = 1;
    nextAction = {
      targetTab: 'kana',
      stepNumber: 1,
      title: 'Добей Катакану для IT-терминов и вывесок',
      hint: `Хирагана готова (${kana.hiragana}/${kana.hiraganaTotal}), осталась Катакана (${kana.katakana}/${kana.katakanaTotal}).`,
      buttonLabel: 'Продолжить Катакану →',
    };
  } else if (dueCards >= 10 && jpLessonsDone > 0) {
    currentStepNumber = 3;
    nextAction = {
      targetTab: 'deck',
      stepNumber: 3,
      title: `Повтори слова в колоде FSRS (${dueCards} к показу)`,
      hint: 'Закрепи выученные слова из уроков, чтобы не забыть чтение и смысл.',
      buttonLabel: 'Повторить карточки →',
    };
  } else if (nextLesson) {
    currentStepNumber = 2;
    nextAction = {
      targetTab: 'course',
      stepNumber: 2,
      title: `Урок ${nextLesson.order}: ${nextLesson.title}`,
      hint: `Пройдено ${jpLessonsDone}/${JP_LESSONS.length} уроков · ~${nextLesson.estMinutes} мин + автозачёт в JP.`,
      buttonLabel: `К уроку ${nextLesson.order} →`,
    };
  } else if (!step4Done) {
    currentStepNumber = 4;
    nextAction = {
      targetTab: 'kanji',
      stepNumber: 4,
      title: 'Закрепи кандзи N5 и прописи 筆',
      hint: `Знаешь ${kanji.byLevel.N5.known}/${KANJI_COUNTS.N5} кандзи N5 — пропиши 3–5 новых знаков рукой.`,
      buttonLabel: 'Открыть Кандзи →',
    };
  } else {
    currentStepNumber = 5;
    nextAction = {
      targetTab: 'exam',
      stepNumber: 5,
      title: 'Проверь уровень на пробном экзамене JLPT',
      hint:
        jpExamsPassed > 0
          ? `Сданных попыток: ${jpExamsPassed}. Закрепи результат на следующем уровне или с Сэнсэем.`
          : 'Сдай пробный тест N5/N4/N3 и отправь ошибки напрямую в колоду FSRS.',
      buttonLabel: 'Открыть экзамен JLPT →',
    };
  }

  const steps: readonly TrackStepItem<JpTrackTab>[] = [
    {
      id: 'kana',
      stepNumber: 1,
      title: 'Азбука',
      progressText: `${kana.total}/${kana.totalBasic}`,
      done: step1Done,
      current: currentStepNumber === 1,
    },
    {
      id: 'course',
      stepNumber: 2,
      title: 'Курс N5–N3',
      progressText: `${jpLessonsDone}/${JP_LESSONS.length}`,
      done: step2Done,
      current: currentStepNumber === 2,
    },
    {
      id: 'deck',
      stepNumber: 3,
      title: 'Слова FSRS',
      progressText: `${jpKnown}/${jpCards.length}`,
      done: step3Done,
      current: currentStepNumber === 3,
    },
    {
      id: 'kanji',
      stepNumber: 4,
      title: 'Кандзи и Прописи',
      progressText: `${kanji.totalKnown}/${KANJI_COUNTS.total}`,
      done: step4Done,
      current: currentStepNumber === 4,
    },
    {
      id: 'exam',
      stepNumber: 5,
      title: 'Экзамен JLPT',
      progressText: jpExamsPassed > 0 ? `сдано: ${jpExamsPassed}` : 'N5–N3',
      done: step5Done,
      current: currentStepNumber === 5,
    },
  ];

  return { steps, currentStepNumber, nextAction };
}

export function buildDotnetLearningPlan(
  data: UiData,
  today: Ymd,
): TrackPlan<DotnetTrackTab> {
  const acadDone = DOTNET_BLOCK_MODULES.filter((m) => Boolean(data.lessonProgress[m.lessonId])).length;
  const nextBlock = DOTNET_BLOCK_MODULES.find((m) => !data.lessonProgress[m.lessonId]) ?? null;

  const netCards = data.cards.filter((c) => c.deck === 'net');
  const netKnown = netCards.filter((c) => c.known).length;
  const netPct = netCards.length > 0 ? Math.round((netKnown / netCards.length) * 100) : 0;
  const dueNet = netCards.filter((c) => {
    const due = c.nextReviewAt ?? c.due ?? null;
    return !c.known || (due !== null && due <= today);
  }).length;

  const crIds = new Set(data.codeReviewDone);
  const crDone = codeReviewCases.filter((c) => crIds.has(c.id)).length;

  const readyGuides = Object.values(dotnetBlockGuides).filter((g) => g.ready);
  const allLabs = readyGuides.flatMap((g) => g.labs.map((lab) => `${g.blockId}:${lab.id}`));
  const labsDone = allLabs.filter((id) => data.dotnetLabsDone[id]).length;

  const whyIds = new Set(data.career.whyDone);
  const whyDone = CAREER_WHY_10.filter((w) => whyIds.has(w.id)).length;
  const allLegendWritten = Object.values(data.legend).every((v) => v.trim() !== '');

  const launchIds = new Set(data.career.launchDone);
  const launchDone = CAREER_LAUNCH_STEPS.filter((s) => launchIds.has(s.id)).length;

  const step1Done = acadDone >= DOTNET_BLOCK_MODULES.length;
  const step2Done = netCards.length > 0 && netKnown / netCards.length >= 0.85;
  const step3Done = codeReviewCases.length > 0 && crDone >= codeReviewCases.length;
  const step4Done = whyDone >= CAREER_WHY_10.length && allLegendWritten;
  const step5Done = launchDone >= CAREER_LAUNCH_STEPS.length;

  let currentStepNumber = 1;
  let nextAction: NextStepAction<DotnetTrackTab>;

  if (nextBlock && (acadDone < 3 || netKnown >= acadDone * 20)) {
    currentStepNumber = 1;
    nextAction = {
      targetTab: 'academy',
      stepNumber: 1,
      title: `${nextBlock.title}`,
      hint: `Пройдено ${acadDone}/${DOTNET_BLOCK_MODULES.length} блоков · разбери конспект, мини-лабу и квиз (+20 мин).`,
      buttonLabel: `Открыть Блок ${nextBlock.blockId} →`,
    };
  } else if (!step2Done) {
    currentStepNumber = 2;
    nextAction = {
      targetTab: 'deck',
      stepNumber: 2,
      title: `Закрепи колоду FSRS и практику (${netPct}% из 85%)`,
      hint: `Усвоено ${netKnown}/${netCards.length} карт (${dueNet} к показу) · лабы ${labsDone}/${allLabs.length}.`,
      buttonLabel: 'Открыть Колоду →',
    };
  } else if (!step3Done) {
    currentStepNumber = 3;
    nextAction = {
      targetTab: 'cr',
      stepNumber: 3,
      title: `Разбери кейсы Live Code Review (${crDone}/${codeReviewCases.length})`,
      hint: 'Каждый закрытый кейс даёт +15 мин в фокус и закрывает привычку «Код руками».',
      buttonLabel: 'Открыть Code Review →',
    };
  } else if (!step4Done) {
    currentStepNumber = 4;
    nextAction = {
      targetTab: 'sim',
      stepNumber: 4,
      title: 'Прогони 15-минутный симулятор и «Три почему»',
      hint: `Три почему ${whyDone}/${CAREER_WHY_10.length} · легенда ${allLegendWritten ? 'заполнена' : 'требует доработки'}.`,
      buttonLabel: 'Запустить симулятор →',
    };
  } else {
    currentStepNumber = 5;
    nextAction = {
      targetTab: 'hq',
      stepNumber: 5,
      title: 'Выход на собеседования и офферы (Штаб)',
      hint: `Закрыто ${launchDone}/${CAREER_LAUNCH_STEPS.length} шагов штаба · пора собирать отклики в CRM.`,
      buttonLabel: 'Открыть Штаб выхода →',
    };
  }

  const steps: readonly TrackStepItem<DotnetTrackTab>[] = [
    {
      id: 'academy',
      stepNumber: 1,
      title: 'Академия',
      progressText: `${acadDone}/${DOTNET_BLOCK_MODULES.length}`,
      done: step1Done,
      current: currentStepNumber === 1,
    },
    {
      id: 'deck',
      stepNumber: 2,
      title: 'Колода FSRS',
      progressText: `${netPct}% / 85%`,
      done: step2Done,
      current: currentStepNumber === 2,
    },
    {
      id: 'cr',
      stepNumber: 3,
      title: 'Code Review',
      progressText: `${crDone}/${codeReviewCases.length}`,
      done: step3Done,
      current: currentStepNumber === 3,
    },
    {
      id: 'sim',
      stepNumber: 4,
      title: 'Симулятор',
      progressText: `${whyDone}/${CAREER_WHY_10.length}`,
      done: step4Done,
      current: currentStepNumber === 4,
    },
    {
      id: 'hq',
      stepNumber: 5,
      title: 'Выход и Оффер',
      progressText: `${launchDone}/${CAREER_LAUNCH_STEPS.length}`,
      done: step5Done,
      current: currentStepNumber === 5,
    },
  ];

  return { steps, currentStepNumber, nextAction };
}

export interface LearningTrackHeaderProps<TTab extends string> {
  readonly trackTitle: string;
  readonly trackMark: string;
  readonly mode: 'jp' | 'net';
  readonly activeTab: TTab;
  readonly plan: TrackPlan<TTab>;
  readonly ledger: TodayLedgerSummary;
  readonly onSelectTab: (tab: TTab) => void;
  readonly onRunNextStep: (action: NextStepAction<TTab>) => void;
  readonly statusAside?: string;
}

const ACCOUNTING_RULES: Readonly<Record<'jp' | 'net', readonly string[]>> = {
  jp: [
    'Пропись знака (успешная проверка): +2 мин в JP и фокус',
    'Квиз в тренажёре Азбуки: +5 мин в JP и фокус',
    'Урок курса N5–N3 (квиз или завершение): +15–20 мин в JP и фокус',
    'Карточки FSRS: +1 мин с первой карты, далее +1 мин за каждые 2 карты (10 карт = +5 мин)',
    'Экзамен JLPT и Сэнсэй AI: автозачёт по завершении',
    'Таймер JP и ручной лог (+30м / +45м): 1:1 в дневные часы и закрытие привычки «Японский»',
  ],
  net: [
    'Блок Академии .NET (квиз или завершение): +20 мин в фокус и привычка «Карточки .NET»',
    'Отметка практической лабы (в Академии или Практике): +10 мин и привычка «Код руками»',
    'Карточки FSRS .NET: +1 мин с первой карты, далее +1 мин за каждые 2 карты (10 карт = +5 мин)',
    'Кейс Live Code Review: +15 мин и привычка «Код руками»',
    'Симулятор собеседования и AI-разбор ответов: автозачёт по завершении',
    'Таймер .NET на главной: 1:1 в дневной фокус',
  ],
};

export function LearningTrackHeader<TTab extends string>({
  trackTitle,
  trackMark,
  mode,
  activeTab,
  plan,
  ledger,
  onSelectTab,
  onRunNextStep,
  statusAside,
}: LearningTrackHeaderProps<TTab>) {
  const [rulesOpen, setRulesOpen] = useState(false);

  return (
    <section class="d-card d-track-card" aria-label={trackTitle}>
      <div class="d-track-head">
        <div class="d-track-head__copy">
          <div class="d-track-head__eyebrow">
            <span class="d-track-head__mark" aria-hidden="true">
              {trackMark}
            </span>
            <span>
              {trackTitle} · Шаг {plan.currentStepNumber} из {plan.steps.length}
            </span>
            {statusAside ? <span class="d-num">· {statusAside}</span> : null}
          </div>
          <div class="d-track-head__title">{plan.nextAction.title}</div>
          <p class="d-track-head__hint">{plan.nextAction.hint}</p>
        </div>
        <button
          type="button"
          class="d-btn d-btn--primary d-track-cta"
          onClick={() => onRunNextStep(plan.nextAction)}
        >
          {plan.nextAction.buttonLabel}
        </button>
      </div>

      <ol class="d-track-steps" aria-label="Пошаговый порядок обучения">
        {plan.steps.map((step) => {
          const isViewed = activeTab === step.id;
          const cls = [
            'd-track-step',
            step.done ? 'is-done' : '',
            step.current ? 'is-current' : '',
            isViewed ? 'is-viewed' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li key={step.id} class="d-track-steps__item">
              <button
                type="button"
                class={cls}
                aria-current={isViewed ? 'step' : undefined}
                onClick={() => onSelectTab(step.id)}
              >
                <span class="d-track-step__num d-num" aria-hidden="true">
                  {step.done ? '✓' : step.stepNumber}
                </span>
                <span class="d-track-step__body">
                  <span class="d-track-step__title">{step.title}</span>
                  <span class="d-track-step__meta d-num">{step.progressText}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div class="d-ledger-bar">
        <div class="d-ledger-bar__main">
          <span class="d-ledger-bar__total d-num">
            Засчитано сегодня:{' '}
            <strong>{ledger.totalMinutes} мин</strong>
          </span>
          {ledger.habitDone ? (
            <span class="d-ledger-bar__habit">· привычка закрыта ✓</span>
          ) : (
            <span class="d-ledger-bar__muted">· привычка ещё не закрыта</span>
          )}
          {ledger.entries.length > 0 ? (
            <span class="d-ledger-bar__breakdown d-num">
              {ledger.entries.map((entry) => `${entry.label} +${entry.minutes}м`).join(' · ')}
              {ledger.fallbackMinutes > 0 ? ` · прочее +${ledger.fallbackMinutes}м` : ''}
            </span>
          ) : ledger.fallbackMinutes > 0 ? (
            <span class="d-ledger-bar__breakdown d-num">
              Записано ранее +{ledger.fallbackMinutes}м
            </span>
          ) : (
            <span class="d-ledger-bar__muted">
              — выполни любой шаг выше, минуты и привычка засчитаются автоматически
            </span>
          )}
        </div>
        <button
          type="button"
          class="d-link-btn d-ledger-bar__toggle"
          aria-expanded={rulesOpen}
          onClick={() => setRulesOpen((v) => !v)}
        >
          {rulesOpen ? 'Скрыть правила ▲' : 'Как идёт учёт? ▼'}
        </button>
      </div>

      {rulesOpen ? (
        <ul class="d-ledger-rules">
          {ACCOUNTING_RULES[mode].map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
