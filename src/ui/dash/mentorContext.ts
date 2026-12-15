// ══════════════════════════════════════════════════════════════════════════════
// ЕДИНЫЙ КОНТЕКСТНЫЙ СРЕЗ JP28 + ОФЛАЙН-НАСТАВНИК ПОЛНОГО КОНТЕКСТА
// • Собирает 100% обезличенную картину всех 6 контуров (Финансы/Долг/CoE,
//   Японский/Курс/JLPT, .NET/FSRS/CRM/Академия, СПО/ITPEC, Ритм, Риски).
// • Никогда не включает тексты личных заметок, блокнота, Паспорта легенды или
//   названий компаний — безопасно для передачи в Gemini и GitHub Actions.
// ══════════════════════════════════════════════════════════════════════════════

import { addDays, daysBetween, formatShort } from './dates';
import type { DayMode } from './dayMode';
import { isLeechCard } from './fsrs';
import type { MoneyPort, Ymd } from './model';
import { totalJpHours, type MentorMemoryFact, type UiData } from './data';
import { computeWeeklyAuditMetrics, type RiskAlert } from './riskRadar';

export type MentorTone = 'calm' | 'tough' | 'crisis';

export interface MentorContextDigest {
  readonly today: Ymd;
  readonly dayMode: DayMode;
  readonly daysToFlight: number;
  readonly coePct: number;
  readonly coeJpy: number;
  readonly debtPaidPct: number;
  readonly debtLeftRub: number;
  readonly nextDebtDue: string | null;
  readonly nextDebtDays: number | null;
  readonly jpTodayMin: number;
  readonly jpWeekHours: number;
  readonly jpTargetWeekHours: number;
  readonly jpTotalHours: number;
  readonly jpLessonsDone: number;
  readonly jpLessonsTotal: number;
  readonly jpDueCards: number;
  readonly dotnetDueCards: number;
  readonly leechCards: number;
  readonly openTechGaps: number;
  readonly dotnetBlocksDone: number;
  readonly crmActive: number;
  readonly crmStale: number;
  readonly careerDone: number;
  readonly studyOverdueCount: number;
  readonly nextStudyDue: string | null;
  readonly lastJlptPct: number | null;
  readonly lastItpecPct: number | null;
  readonly habitAvgPct7d: number;
  readonly habitDoneToday: number;
  readonly habitTotal: number;
  readonly focusMinutes7d: number;
  readonly docsReady: number;
  readonly docsTotal: number;
  readonly openTasksCount: number;
  readonly topRisks: ReadonlyArray<{
    readonly severity: RiskAlert['severity'];
    readonly area: string;
    readonly title: string;
  }>;
}

export interface MentorActionItem {
  readonly title: string;
  readonly durationMin: number;
  readonly timerMode: 'focus' | 'jp' | 'net';
  readonly section: '' | 'finance' | 'dotnet' | 'japanese' | 'projects' | 'study';
}

export interface MentorHistoryItem {
  readonly role: 'user' | 'mentor';
  readonly text: string;
}

export interface MentorCoachRequest {
  readonly tone: MentorTone;
  readonly question: string;
  readonly context: MentorContextDigest;
  readonly history?: readonly MentorHistoryItem[];
  readonly memories?: readonly string[];
}

export interface MentorCoachResponse {
  readonly headline: string;
  readonly realityCheck: string;
  readonly warning: string;
  readonly actions: readonly MentorActionItem[];
  readonly followUp: string;
  readonly memoryToSave?: readonly string[];
  readonly provider?: string;
  readonly model?: string;
}

export const MENTOR_MAX_HISTORY = 40;
export const MENTOR_PROMPT_HISTORY = 12;
export const MENTOR_MAX_MEMORIES = 24;

function normFactKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[«»"'.,!?;:()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Добавляет новые факты в долговременную память без дублей (лимит 24 факта). */
export function mergeMentorMemories(
  existing: readonly MentorMemoryFact[],
  incoming: readonly string[],
  source: 'auto' | 'user',
  now = Date.now(),
): { readonly next: readonly MentorMemoryFact[]; readonly added: readonly MentorMemoryFact[] } {
  const seen = new Set(existing.map((m) => normFactKey(m.text)));
  const added: MentorMemoryFact[] = [];

  for (let i = 0; i < incoming.length; i += 1) {
    const clean = incoming[i]!.trim().replace(/\s+/g, ' ').slice(0, 160);
    if (clean.length < 4) continue;
    const key = normFactKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    added.push({
      id: `mem_${now.toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      source,
      createdAt: now + i,
    });
  }

  if (added.length === 0) {
    return { next: existing, added: [] };
  }

  // Сначала свежие и ручные факты, при переполнении вытесняем самые старые auto-факты
  const combined = [...existing, ...added];
  if (combined.length <= MENTOR_MAX_MEMORIES) {
    return { next: combined, added };
  }
  const userFacts = combined.filter((m) => m.source === 'user');
  const autoFacts = combined.filter((m) => m.source === 'auto');
  const keepAuto = Math.max(0, MENTOR_MAX_MEMORIES - userFacts.length);
  const kept = [...userFacts.slice(-MENTOR_MAX_MEMORIES), ...autoFacts.slice(-keepAuto)]
    .sort((a, b) => a.createdAt - b.createdAt);
  return { next: kept, added };
}

const JP_LESSONS_TOTAL = 24;

export function buildMentorContext(opts: {
  readonly today: Ymd;
  readonly data: UiData;
  readonly money: Pick<MoneyPort, 'connected' | 'view'>;
  readonly dayMode: DayMode;
  readonly risks: readonly RiskAlert[];
}): MentorContextDigest {
  const { today, data, money, dayMode, risks } = opts;
  const audit = computeWeeklyAuditMetrics({
    today,
    data,
    money,
    activeRisksCount: risks.length,
  });

  const unpaidDebts = data.debts
    .filter((d) => !d.paid)
    .sort((a, b) => a.due.localeCompare(b.due));
  const nextDebt = unpaidDebts[0];

  const jpDueCards = data.cards.filter(
    (c) => c.deck === 'jp' && ((c.nextReviewAt ?? c.due ?? '') !== '' && (c.nextReviewAt ?? c.due)! <= today),
  ).length;
  const dotnetDueCards = data.cards.filter(
    (c) => c.deck === 'net' && ((c.nextReviewAt ?? c.due ?? '') !== '' && (c.nextReviewAt ?? c.due)! <= today),
  ).length;

  const lessonIds = Object.keys(data.lessonProgress).filter(
    (k) => Boolean(data.lessonProgress[k]?.doneAt),
  );
  const jpLessonsDone = lessonIds.filter((k) => k.startsWith('jp_')).length;
  const dotnetBlocksDone = lessonIds.filter((k) => k.startsWith('net_') || k.startsWith('block')).length;

  const careerDone = Object.values(data.careerChecklist).filter(Boolean).length;

  const openStudy = data.study.filter((t) => !t.done && t.due !== null);
  const studyOverdueCount = openStudy.filter((t) => t.due! < today).length;
  const upcomingStudy = openStudy
    .filter((t) => t.due! >= today)
    .sort((a, b) => a.due!.localeCompare(b.due!))[0];

  const lastJlpt = data.examHistory.find((e) => e.track.startsWith('jlpt_'));
  const lastItpec = data.examHistory.find((e) => e.track === 'itpec_fe');

  // Приватность: вычищаем возможные названия компаний из CRM-рисков
  const topRisks = risks.slice(0, 5).map((r) => ({
    severity: r.severity,
    area: r.area,
    title: r.id === 'risk_crm_stale' ? `${audit.crmStale} отклик(ов) без фоллоу-апа 4+ дня` : r.title,
  }));

  return {
    today,
    dayMode,
    daysToFlight: audit.daysToFlight,
    coePct: audit.coePct,
    coeJpy: audit.coeJpy,
    debtPaidPct: audit.debtPaidPct,
    debtLeftRub: Math.round(audit.debtMinor / 100),
    nextDebtDue: nextDebt ? nextDebt.due : null,
    nextDebtDays: nextDebt ? daysBetween(today, nextDebt.due) : null,
    jpTodayMin: data.jpLog[today] ?? 0,
    jpWeekHours: audit.jpWeekHours,
    jpTargetWeekHours: audit.jpTargetWeekHours,
    jpTotalHours: totalJpHours(data),
    jpLessonsDone,
    jpLessonsTotal: JP_LESSONS_TOTAL,
    jpDueCards,
    dotnetDueCards,
    leechCards: data.cards.filter((c) => isLeechCard(c)).length,
    openTechGaps: audit.openTechGaps,
    dotnetBlocksDone,
    crmActive: audit.crmActive,
    crmStale: audit.crmStale,
    careerDone,
    studyOverdueCount,
    nextStudyDue: upcomingStudy?.due ?? null,
    lastJlptPct: lastJlpt ? Math.round((lastJlpt.score / Math.max(1, lastJlpt.total)) * 100) : null,
    lastItpecPct: lastItpec ? Math.round((lastItpec.score / Math.max(1, lastItpec.total)) * 100) : null,
    habitAvgPct7d: audit.habitAvgPct7d,
    habitDoneToday: data.habits[today]?.length ?? 0,
    habitTotal: Math.max(1, data.habitItems.length),
    focusMinutes7d: audit.focusMinutes7d,
    docsReady: audit.docsReady,
    docsTotal: audit.docsTotal,
    openTasksCount: data.tasks.filter((t) => !t.done).length,
    topRisks,
  };
}

export function generateMentorNudgeOffline(req: MentorCoachRequest): MentorCoachResponse {
  const c = req.context;
  const q = req.question.toLowerCase();
  const jpGap = Math.max(0, Number((c.jpTargetWeekHours - c.jpWeekHours).toFixed(1)));
  const isCrisis = req.tone === 'crisis' || c.dayMode === 'low';
  const isTough = req.tone === 'tough';

  const bottlenecks: string[] = [];
  const actions: MentorActionItem[] = [];

  if (c.nextDebtDays !== null && c.nextDebtDays <= 5 && c.debtLeftRub > 0) {
    bottlenecks.push(
      c.nextDebtDays < 0
        ? `просрочен платёж Т-Банка на ${Math.abs(c.nextDebtDays)} дн.`
        : `платёж Т-Банка через ${c.nextDebtDays} дн. (${formatShort(c.nextDebtDue!)})`,
    );
    actions.push({
      title: 'Сверить баланс и закрыть ближайший платёж Т-Банка без просрочки',
      durationMin: 15,
      timerMode: 'focus',
      section: 'finance',
    });
  }

  if (c.studyOverdueCount > 0 || /дедлайн|спо|учёб|учеб|диплом|itpec/.test(q)) {
    if (c.studyOverdueCount > 0) {
      bottlenecks.push(`просрочено ${c.studyOverdueCount} задач(и) по СПО/учёбе`);
    }
    actions.push({
      title:
        c.studyOverdueCount > 0
          ? `Закрыть 1 просроченную сдачу в разделе Учёба (${c.studyOverdueCount} в хвосте)`
          : 'Прогнать 10 вопросов тренажёра ITPEC FE и разобрать ошибки',
      durationMin: isCrisis ? 15 : 25,
      timerMode: 'focus',
      section: 'study',
    });
  }

  if (c.jpTodayMin < 15 || jpGap >= 1.5 || /япон|jp|jlpt|кандзи|урок/.test(q)) {
    if (jpGap >= 1.5) {
      bottlenecks.push(`японский просел на ${jpGap} ч за неделю (${c.jpWeekHours}/${c.jpTargetWeekHours} ч)`);
    }
    actions.push({
      title: isCrisis
        ? 'Минимум выживания по японскому: 10–15 мин FSRS-повторов без новых карт'
        : `Пройти 1 урок курса N5–N3 (${c.jpLessonsDone}/${c.jpLessonsTotal}) + ${Math.max(15, Math.min(30, c.jpDueCards || 15))} мин FSRS`,
      durationMin: isCrisis ? 15 : 30,
      timerMode: 'jp',
      section: 'japanese',
    });
  }

  if (c.crmStale > 0 || c.openTechGaps > 0 || c.dotnetDueCards >= 10 || /net|собес|резюме|crm|оффер|код/.test(q)) {
    if (c.crmStale > 0) bottlenecks.push(`зависли ${c.crmStale} отклик(ов) CRM без дожима`);
    if (c.openTechGaps > 0) bottlenecks.push(`открыто ${c.openTechGaps} техпробел(ов) .NET`);
    actions.push({
      title:
        c.crmStale > 0
          ? `Написать короткий фоллоу-ап по ${c.crmStale} зависшим откликам в CRM`
          : c.openTechGaps > 0
            ? `Закрыть 1 техпробел .NET через квиз блока или Live Code Review`
            : `Разобрать ${Math.min(15, Math.max(10, c.dotnetDueCards))} карточек .NET в FSRS`,
      durationMin: isCrisis ? 15 : 25,
      timerMode: 'net',
      section: 'dotnet',
    });
  }

  if (c.docsTotal > 0 && c.docsReady < c.docsTotal && /coe|виз|документ/.test(q)) {
    actions.push({
      title: `Закрыть 1 пункт чеклиста CoE (${c.docsReady}/${c.docsTotal})`,
      durationMin: 20,
      timerMode: 'focus',
      section: 'projects',
    });
  }

  const fallbacks: MentorActionItem[] = [
    {
      title: '15 минут повторов японского FSRS, чтобы не порвать цепочку',
      durationMin: 15,
      timerMode: 'jp',
      section: 'japanese',
    },
    {
      title: '10 карточек .NET или 1 кейс Live Code Review',
      durationMin: 20,
      timerMode: 'net',
      section: 'dotnet',
    },
    {
      title: 'Закрыть 1 самую короткую открытую задачу на Главной',
      durationMin: 15,
      timerMode: 'focus',
      section: '',
    },
  ];
  for (const fb of fallbacks) {
    if (actions.length >= (isCrisis ? 2 : 3)) break;
    if (!actions.some((a) => a.section === fb.section)) actions.push(fb);
  }
  const finalActions = actions.slice(0, isCrisis ? 2 : 3);

  const criticalRisk = c.topRisks.find((r) => r.severity === 'critical');
  const warning = criticalRisk
    ? `Критичный риск (${criticalRisk.area}): ${criticalRisk.title}. Не откладывай — закрой первым.`
    : c.habitAvgPct7d < 45
      ? `Ритм за 7 дней просел до ${c.habitAvgPct7d}% — сегодня не геройствуй, держи минимальную серию.`
      : c.leechCards >= 3
        ? `Накопилось ${c.leechCards} «хрупких» карточек FSRS (3+ срыва) — прогони их отдельно.`
        : '';

  let headline: string;
  let realityCheck: string;

  const trimmedQ = req.question.trim();
  const isDefaultPrompt =
    trimmedQ === '' ||
    /^(дай конкретный пинок|утренний пинок|пинок на сегодня|план дня|я выжат)/i.test(trimmedQ);

  let questionPrefix = '';
  if (!isDefaultPrompt) {
    if (/устал|выгор|забить|лень|не хочу|сил нет|тяжело|выжат/.test(q)) {
      questionPrefix =
        'По твоему вопросу про усталость: не ломай себя часовыми сессиями — сбрось планку до 10–15 минут, чтобы сохранить серию. ';
    } else if (/долг|деньг|смен|финанс|копил|coe|йен|иен|бюджет/.test(q)) {
      questionPrefix = `По финансам: сейчас долг закрыт на ${c.debtPaidPct}% (остаток ${c.debtLeftRub.toLocaleString('ru-RU')} ₽), в копилке CoE ${c.coePct}% (¥${c.coeJpy.toLocaleString('ru-RU')}). `;
    } else if (/япон|jp|jlpt|кандзи|урок|хираган|катакан|граммат/.test(q)) {
      questionPrefix = `По японскому: сейчас ${c.jpWeekHours}/${c.jpTargetWeekHours} ч за 7 дней, пройдено уроков ${c.jpLessonsDone}/${c.jpLessonsTotal}, в повторе FSRS ${c.jpDueCards} карт. `;
    } else if (/net|c#|код|собес|резюме|crm|оффер|интервью/.test(q)) {
      questionPrefix = `По .NET и офферу: блоков закрыто ${c.dotnetBlocksDone}/9, открытых техпробелов ${c.openTechGaps}, карточек к повтору ${c.dotnetDueCards}, активных откликов CRM ${c.crmActive}. `;
    } else if (/дедлайн|спо|учёб|учеб|диплом|itpec/.test(q)) {
      questionPrefix = `По учёбе и ITPEC: просроченных сдач ${c.studyOverdueCount}${c.nextStudyDue ? `, ближайший дедлайн ${formatShort(c.nextStudyDue)}` : ''}. `;
    } else {
      const shortQ = trimmedQ.length > 72 ? `${trimmedQ.slice(0, 72)}…` : trimmedQ;
      questionPrefix = `По запросу «${shortQ}» (офлайн-разбор опирается на твои цифры): `;
    }
  }

  if (isCrisis) {
    headline = 'Антикризисный минимум: сохраняем ритм без выгорания';
    realityCheck = `${questionPrefix}До вылета ${c.daysToFlight} дн., сегодня режим «${c.dayMode === 'low' ? 'Выжат' : c.dayMode === 'shift' ? 'Смена' : 'Обычный'}». Убираем всё лишнее: достаточно закрыть ${finalActions.length} коротких шага ниже (до 30 мин суммарно), чтобы цепочка JP28 не оборвалась.`;
  } else if (isTough) {
    headline =
      bottlenecks.length > 0
        ? `Хватит откладывать: горят ${bottlenecks.length} участка маршрута JP28`
        : 'Цифры ровные — но пора дожать темп до оффера и N3';
    realityCheck =
      bottlenecks.length > 0
        ? `${questionPrefix}По факту прямо сейчас проседает: ${bottlenecks.slice(0, 3).join('; ')}. Копилка CoE — ${c.coePct}%, долг закрыт на ${c.debtPaidPct}%, японский всего ${c.jpTotalHours}/950 ч. Не перебирай вкладки — нажми «Фокус» на первом шаге и сделай его за 1 подход.`
        : `${questionPrefix}До вылета ${c.daysToFlight} дн., японский ${c.jpWeekHours}/${c.jpTargetWeekHours} ч за неделю, ритм ${c.habitAvgPct7d}%. Просадок нет, но цель ¥2M (сейчас ${c.coePct}%) и оффер .NET сами себя не закроют — бери 1 шаг прямо сейчас.`;
  } else {
    headline =
      bottlenecks.length > 0
        ? `Спокойный фокус на сегодня: подтягиваем ${bottlenecks.length} узких места`
        : 'Траектория JP28 в норме — двигаем плановые шаги';
    realityCheck = `${questionPrefix}До вылета ${c.daysToFlight} дн. (CoE ${c.coePct}%, долг закрыт на ${c.debtPaidPct}%). За 7 дней: японский ${c.jpWeekHours}/${c.jpTargetWeekHours} ч, ритм ${c.habitAvgPct7d}%, фокус ${c.focusMinutes7d} мин.${bottlenecks.length > 0 ? ` Сейчас главные точки внимания: ${bottlenecks.slice(0, 3).join('; ')}.` : ''}`;
  }

  const nextDayLabel = formatShort(addDays(c.today, 1));
  const memCount = req.memories?.length ?? 0;
  const followUp = isCrisis
    ? `Закроешь эти шаги — вечером отметь ритуал и ложись спать. Основной объём перенесём на ${nextDayLabel}.`
    : memCount > 0
      ? `В памяти учтено ${memCount} факт(ов) о твоём режиме. С какого шага стартуешь прямо сейчас?`
      : 'С какого шага стартуешь прямо сейчас? Можно сразу нажать «Фокус» или закинуть в задачи.';

  return {
    headline,
    realityCheck,
    warning,
    actions: finalActions,
    followUp,
  };
}
