import { useCallback, useMemo, useState } from 'preact/hooks';
import { shortWindows } from '../../data/plan';
import { quoteFor } from '../quotes';
import { AutopilotStrip } from './AutopilotStrip';
import { Balance } from './Balance';
import type { CoversApi } from './covers';
import { matchCoreHabit, type UiApi } from './data';
import { Dates } from './DatesCard';
import { dailyFlashGoal, resolveDayMode, type DayMode } from './dayMode';
import { OrbitalClock } from './DeskWidgets';
import { EveningReview } from './EveningReview';
import { Banner } from './Banner';
import { Air } from './Air';
import { Pulse } from './Pulse';
import { daysBetween, formatHeaderDate } from './dates';
import { dispatchSearchTarget } from './globalSearch';
import { Flash } from './Flash';
import { Inbox } from './Inbox';
import type {
  CalendarEvent,
  CaptureKind,
  CaptureResult,
  DeadlineRow,
  MoneyPort,
  Ymd,
} from './model';
import { Now } from './Now';
import {
  addHabitItem,
  addJpMinutes,
  addTaskReturningId,
  addWish,
  answerCard,
  appendInbox,
  gradeCardSrs,
  moveHabitItem,
  patchNow,
  removeHabitItem,
  removeTask,
  removeWish,
  renameHabitItem,
  startNowTimer,
  toggleHabit,
  toggleTask,
} from './ops';
import { QuickLine } from './QuickLineBar';
import type { QuickParse } from './quickline';
import { Rhythm } from './Rhythm';
import { computeNextBestAction, computeRiskRadar, type NextBestAction } from './riskRadar';
import { MentorModal } from './MentorModal';
import { Tasks } from './Tasks';
import { Week } from './Week';
import { WeeklyReview } from './WeeklyReview';

export interface DashboardProps {
  readonly today: Ymd;
  readonly nowMs: number;
  readonly departure: Ymd;
  readonly money: MoneyPort;
  readonly ui: UiApi;
  readonly covers: CoversApi;
  readonly onNavigate: (path: string) => void;
  readonly onOpenCapture: (kind: CaptureKind, day?: Ymd) => void;
  readonly onNotify: (message: string, undo?: () => void) => void;
}

export function Dashboard({
  today,
  nowMs,
  departure,
  money,
  ui,
  covers,
  onNavigate,
  onOpenCapture,
  onNotify,
}: DashboardProps) {
  const { data, set } = ui;
  const [reviewOpen, setReviewOpen] = useState(false);
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [mentorOpen, setMentorOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'today' | 'progress' | 'calendar'>('today');

  const shiftsToday = useMemo(
    () => money.view.events.filter((ev) => ev.day === today && ev.kind === 'shift').length,
    [money.view.events, today],
  );
  const dayMode: DayMode = resolveDayMode(
    today,
    data.dayModes,
    data.rhythmShiftDays,
    shiftsToday > 0,
  );
  const changeDayMode = useCallback(
    (next: DayMode): void => {
      set('dayModes', (prev) => ({ ...prev, [today]: next }));
      set('rhythmShiftDays', (prev) => ({ ...prev, [today]: next === 'shift' }));
    },
    [set, today],
  );

  const reviewHabits = useMemo(() => {
    const doneToday = data.habits[today] ?? [];
    const coreJpNet = data.habitItems.filter((h) => {
      const c = matchCoreHabit(h);
      return c === 'jp' || c === 'net';
    });
    const mandatory = dayMode === 'normal' ? data.habitItems : coreJpNet;
    const doneCount = mandatory.filter((h) => doneToday.includes(h.id)).length;
    const total = dayMode === 'low' ? 1 : dayMode === 'shift' ? Math.max(1, coreJpNet.length) : data.habitItems.length;
    return { done: dayMode === 'low' ? Math.min(1, doneCount) : doneCount, total };
  }, [data.habits, data.habitItems, today, dayMode]);

  const pickDay = useCallback(
    (day: Ymd): void => onOpenCapture(day > today ? 'todo' : 'shift', day),
    [today, onOpenCapture],
  );

  const quick = useCallback(
    async (parsed: QuickParse): Promise<CaptureResult> => {
      let result: CaptureResult;
      switch (parsed.kind) {
        case 'shift':
          result = await money.capture({
            kind: 'shift',
            day: today,
            amountText: parsed.amountText,
            hoursText: money.view.lastShift.hoursText,
          });
          break;
        case 'expense':
          result = await money.capture({
            kind: 'expense',
            day: today,
            amountText: parsed.amountText,
            category: parsed.category,
            note: parsed.note,
          });
          break;
        case 'link': {
          const prevInbox = data.inbox;
          appendInbox(set, parsed.text);
          result = { ok: true, message: 'Ссылка добавлена в блокнот' };
          onNotify(result.message, () => set('inbox', prevInbox));
          return result;
        }
        case 'jp':
          addJpMinutes(set, today, parsed.minutes, undefined, data.habitItems);
          result = { ok: true, message: `Японский: +${parsed.minutes} мин` };
          onNotify(result.message, () => addJpMinutes(set, today, -parsed.minutes, undefined, data.habitItems));
          return result;
        case 'wish': {
          const wId = addWish(set, parsed.text, parsed.priceText);
          result = { ok: true, message: 'Хотелка отправлена в карантин 72ч' };
          onNotify(result.message, wId !== '' ? () => removeWish(set, wId) : undefined);
          return result;
        }
        case 'task': {
          const tId = addTaskReturningId(set, 'tasks', parsed.text, null);
          result = { ok: true, message: 'Дело добавлено' };
          onNotify(result.message, tId !== '' ? () => removeTask(set, 'tasks', tId) : undefined);
          return result;
        }
        default:
          return { ok: false, message: 'Не понял запись.' };
      }
      if (result.ok) {
        const mvId = result.movementId;
        const delFn = money.deleteMovement;
        onNotify(
          result.message,
          mvId !== undefined && delFn !== undefined ? () => void delFn(mvId) : undefined,
        );
      }
      return result;
    },
    [money, set, today, onNotify, data.inbox],
  );

  const windowDeadlines = useMemo<readonly DeadlineRow[]>(() => {
    const studyRows: DeadlineRow[] = data.study.flatMap((t) =>
      t.due !== null && !t.done ? [{ id: `st_${t.id}`, day: t.due, label: t.text }] : [],
    );
    const swRows: DeadlineRow[] = shortWindows
      .filter((w) => w.start >= today && daysBetween(today, w.start) <= 90)
      .map((w) => ({ id: w.id, day: w.start, label: w.title }));
    return [...money.view.deadlines, ...studyRows, ...swRows].sort((a, b) =>
      a.day.localeCompare(b.day),
    );
  }, [money.view.deadlines, data.study, today]);

  const events = useMemo<readonly CalendarEvent[]>(
    () => [
      ...money.view.events,
      ...data.tasks.flatMap<CalendarEvent>((t) =>
        t.due !== null && !t.done ? [{ id: `task_${t.id}`, day: t.due, kind: 'task', label: t.text }] : [],
      ),
      ...data.study.flatMap<CalendarEvent>((t) =>
        t.due !== null && !t.done ? [{ id: `study_${t.id}`, day: t.due, kind: 'deadline', label: t.text }] : [],
      ),
    ],
    [money.view.events, data.tasks, data.study],
  );

  const dailyQuote = useMemo(() => quoteFor(daysBetween('2026-01-01', today)), [today]);

  const risks = useMemo(
    () => computeRiskRadar({ today, nowMs, data, money, dayMode }),
    [today, nowMs, data, money, dayMode],
  );
  const nextAction = useMemo(
    () => computeNextBestAction({ today, data, money, dayMode, risks }),
    [today, data, money, dayMode, risks],
  );

  const handleStartAutopilotFocus = useCallback(
    (act: NextBestAction): void => {
      if (act.target.kind === 'task' && act.target.section === '' && act.target.id) {
        patchNow(set, { pinned: act.target.id });
      }
      startNowTimer(set, act.durationMin, act.timerMode);
      setMobileTab('today');
      onNotify(`Таймер запущен: ${act.durationMin} мин (${act.timerMode === 'jp' ? 'Японский' : act.timerMode === 'net' ? '.NET' : 'Фокус'})`);
    },
    [set, onNotify],
  );

  const openTasksCount = useMemo(
    () => data.tasks.filter((t) => !t.done).length,
    [data.tasks],
  );
  const focusTodayMin = data.focus[today] ?? 0;

  return (
    <>
      <Banner covers={covers} />

      <div class="ds-wrap d-screen d-screen--home">
        <header class="d-head">
          <div class="d-head__left">
            <h1 class="d-title">» — JP28 Dashboard —→</h1>
            <p class="d-quote">{dailyQuote}</p>
          </div>
          <div class="d-head__meta">
            <span>{formatHeaderDate(today)}</span>
            <span class="d-num is-acc">{daysBetween(today, departure)} дн. до вылета</span>
          </div>
        </header>

        <AutopilotStrip
          action={nextAction}
          risks={risks}
          onStartFocus={handleStartAutopilotFocus}
          onJump={(target) => {
            if (target.section !== '') onNavigate(target.section);
          }}
          onOpenWeekly={() => setWeeklyOpen(true)}
          onOpenMentor={() => setMentorOpen(true)}
        />

        <nav class="d-home-tabs" role="tablist" aria-label="Разделы главной">
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'today'}
            class={mobileTab === 'today' ? 'd-home-tab is-on' : 'd-home-tab'}
            onClick={() => setMobileTab('today')}
          >
            <span>Сегодня</span>
            <small class="d-num">{focusTodayMin > 0 ? `${focusTodayMin}м` : `${openTasksCount}`}</small>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'progress'}
            class={mobileTab === 'progress' ? 'd-home-tab is-on' : 'd-home-tab'}
            onClick={() => setMobileTab('progress')}
          >
            <span>Прогресс</span>
            <small class="d-num">{data.flashLog[today] ?? 0}/{dailyFlashGoal(dayMode)}</small>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'calendar'}
            class={mobileTab === 'calendar' ? 'd-home-tab is-on' : 'd-home-tab'}
            onClick={() => setMobileTab('calendar')}
          >
            <span>Календарь</span>
            <small class="d-num">{windowDeadlines.length}</small>
          </button>
        </nav>

        <main class={`d-main d-main--tab-${mobileTab}`} id="d-top">
          <div class="d-col desk-left">
            <Air />
            <OrbitalClock />
            <Rhythm
              today={today}
              mode={dayMode}
              jpTodayMinutes={data.jpLog[today] ?? 0}
              onModeChange={changeDayMode}
              onOpenReview={() => setReviewOpen(true)}
              onNavigate={onNavigate}
              items={data.habitItems}
              log={data.habits}
              onToggle={(id, day) => toggleHabit(set, today, id, day)}
              onAdd={(label) => {
                addHabitItem(set, label);
              }}
              onRename={(id, label) => renameHabitItem(set, id, label)}
              onRemove={(id) => removeHabitItem(set, id)}
              onMove={(id, dir) => moveHabitItem(set, id, dir)}
            />
            <Dates
              today={today}
              nowMs={nowMs}
              tasks={data.tasks}
              deadlines={windowDeadlines}
              wishes={data.wishes}
              onRemoveWish={(id) => removeWish(set, id)}
            />
          </div>
          <div class="d-col desk-center">
            <QuickLine onSubmit={quick} />
            <Tasks
              mark="務"
              title="Задачи"
              placeholder="+ Дело и Enter"
              className="d-tasks--main"
              withDue={false}
              gentleMode={dayMode !== 'normal'}
              today={today}
              tasks={data.tasks}
              onAdd={(text, due) => {
                addTaskReturningId(set, 'tasks', text, due);
              }}
              onToggle={(id) => toggleTask(set, 'tasks', id)}
              onRemove={(id) => removeTask(set, 'tasks', id)}
            />
            <Now
              today={today}
              ui={ui}
              dayMode={dayMode}
              onDayModeChange={changeDayMode}
              deadlines={windowDeadlines}
              onNotify={(m) => onNotify(m)}
            />
            <Week today={today} events={events} onPickDay={pickDay} />
          </div>
          <div class="d-col desk-right">
            <Balance balance={money.view.balance} onCapture={(k) => onOpenCapture(k)} />
            <Pulse data={data} money={money} onNavigate={onNavigate} />
            <Flash
              today={today}
              doneToday={data.flashLog[today] ?? 0}
              dailyGoal={dailyFlashGoal(dayMode)}
              cards={data.cards}
              onAnswer={(id, known) => answerCard(set, id, known, today, data.habitItems)}
              onGrade={(id, grade) => gradeCardSrs(set, id, grade, today, data.habitItems)}
              onOpenDeck={(deck) => onNavigate(deck === 'jp' ? 'japanese' : 'dotnet')}
            />
            <Inbox
              value={data.inbox}
              onChange={(next) => set('inbox', next)}
              onToTask={(text) => {
                addTaskReturningId(set, 'tasks', text, null);
                onNotify('Перенесено в задачи');
              }}
              onOpenNotes={() => {
                dispatchSearchTarget({ kind: 'note', section: 'archive', id: '', subtab: 'notes' });
                onNavigate('archive');
              }}
            />
          </div>
        </main>
      </div>

      {reviewOpen ? (
        <EveningReview
          today={today}
          mode={dayMode}
          habitsDone={reviewHabits.done}
          habitsTotal={reviewHabits.total}
          shiftsToday={shiftsToday}
          ui={ui}
          onClose={() => setReviewOpen(false)}
          onNotify={(m) => onNotify(m)}
        />
      ) : null}

      {weeklyOpen ? (
        <WeeklyReview
          today={today}
          ui={ui}
          money={money}
          risks={risks}
          onClose={() => setWeeklyOpen(false)}
          onNotify={(m) => onNotify(m)}
        />
      ) : null}

      {mentorOpen ? (
        <MentorModal
          today={today}
          dayMode={dayMode}
          ui={ui}
          money={money}
          risks={risks}
          onNavigate={onNavigate}
          onClose={() => setMentorOpen(false)}
          onNotify={(m) => onNotify(m)}
        />
      ) : null}
    </>
  );
}
