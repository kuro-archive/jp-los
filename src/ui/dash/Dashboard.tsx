import { useCallback, useMemo, useState } from 'preact/hooks';
import { codeReviewCases } from '../../data/dotnet';
import { shortWindows } from '../../data/plan';
import { clearPersistenceError, usePersistenceStatus } from '../../store/live';
import { useSyncStatus } from '../../sync/auto';
import { quoteFor } from '../quotes';
import { resolveSyncIndicator, useOnlineStatus } from '../shell/AppShell';
import { Badge, Button, Card, ProgressBar } from '../system';
import { Air } from './Air';
import { Balance } from './Balance';
import { Banner } from './Banner';
import { CardTitle } from './CardTitle';
import type { CoversApi } from './covers';
import {
  openTasksSorted,
  rhythmModeForDay,
  totalJpHours,
  type Task,
  type UiApi,
} from './data';
import { DateField } from './DateField';
import { Dates } from './DatesCard';
import { addDays, daysBetween, formatHeaderDate, formatShort } from './dates';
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
  moveHabitItem,
  patchNow,
  removeHabitItem,
  removeTask,
  removeWish,
  renameHabitItem,
  toggleHabit,
  toggleTask,
} from './ops';
import { QuickLine } from './QuickLineBar';
import type { QuickParse } from './quickline';
import { Rhythm } from './Rhythm';
import { Week } from './Week';
import './command-center.css';

const PLAN_ORIGIN_DAY: Ymd = '2026-12-01';
const ATMO_STORAGE_KEY = 'jp-los-home-atmosphere';

function readAtmosphereOpen(): boolean {
  try {
    return window.localStorage.getItem(ATMO_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function calcJpStreak(today: Ymd, jpLog: Readonly<Record<string, number>>): number {
  let streak = 0;
  const startOffset = (jpLog[today] ?? 0) > 0 ? 0 : -1;
  for (let i = 0; i < 365; i++) {
    const d = addDays(today, startOffset - i);
    if ((jpLog[d] ?? 0) > 0) streak++;
    else break;
  }
  return streak;
}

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
  const persistence = usePersistenceStatus();
  const sync = useSyncStatus();
  const online = useOnlineStatus();
  const syncInfo = resolveSyncIndicator(
    sync.phase,
    sync.lastAt,
    sync.message,
    nowMs,
    online,
  );

  const [showAtmosphere, setShowAtmosphere] = useState<boolean>(() => readAtmosphereOpen());
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskDue, setNewTaskDue] = useState<string>('');
  const [showDuePicker, setShowDuePicker] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);

  const toggleAtmosphere = (): void => {
    setShowAtmosphere((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ATMO_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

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
          onNotify(result.message, () =>
            addJpMinutes(set, today, -parsed.minutes, undefined, data.habitItems),
          );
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
    [money, set, today, onNotify, data.inbox, data.habitItems],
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
        t.due !== null && !t.done
          ? [{ id: `task_${t.id}`, day: t.due, kind: 'task', label: t.text }]
          : [],
      ),
      ...data.study.flatMap<CalendarEvent>((t) =>
        t.due !== null && !t.done
          ? [{ id: `study_${t.id}`, day: t.due, kind: 'deadline', label: t.text }]
          : [],
      ),
    ],
    [money.view.events, data.tasks, data.study],
  );

  const dailyQuote = useMemo(() => quoteFor(daysBetween('2026-01-01', today)), [today]);

  // 1. Горизонт JP28 и метрики 3 главных столпов
  const daysLeft = Math.max(0, daysBetween(today, departure));
  const totalHorizonDays = Math.max(1, daysBetween(PLAN_ORIGIN_DAY, departure));
  const elapsedHorizonDays = Math.min(
    totalHorizonDays,
    Math.max(0, daysBetween(PLAN_ORIGIN_DAY, today)),
  );
  const horizonPct = Math.round((elapsedHorizonDays / totalHorizonDays) * 100);

  const { balance, lastShift } = money.view;
  const shiftMinor =
    lastShift.avgShiftMinor ??
    Math.max(100_000, Math.round((Number(lastShift.amountText.replace(',', '.')) || 5000) * 100));
  const shiftsLeft =
    balance.debtMinor > 0 && shiftMinor > 0 ? Math.ceil(balance.debtMinor / shiftMinor) : 0;
  const savingsPct = Math.min(100, Math.max(0, Math.round((balance.savingsJpy / 2_000_000) * 100)));

  const netCards = useMemo(() => data.cards.filter((c) => c.deck === 'net'), [data.cards]);
  const netKnown = useMemo(() => netCards.filter((c) => c.known).length, [netCards]);
  const netPct = netCards.length > 0 ? Math.round((netKnown / netCards.length) * 100) : 0;
  const dueNetCount = useMemo(
    () =>
      netCards.filter((c) => {
        const dueDay = c.nextReviewAt ?? c.due;
        return !c.known || !dueDay || dueDay <= today;
      }).length,
    [netCards, today],
  );
  const crDone = useMemo(
    () => codeReviewCases.filter((item) => data.codeReviewDone.includes(item.id)).length,
    [data.codeReviewDone],
  );

  const jpHrs = useMemo(() => totalJpHours(data), [data]);
  const jpPct = Math.min(100, Math.round((jpHrs / 950) * 100));
  const jpStreak = useMemo(() => calcJpStreak(today, data.jpLog), [today, data.jpLog]);
  const todayJpMins = data.jpLog[today] ?? 0;
  const avgJpMins14 = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < 14; i++) sum += data.jpLog[addDays(today, -i)] ?? 0;
    return Math.round(sum / 14);
  }, [today, data.jpLog]);

  // 2. Фокус дня: топ-3 открытые задачи (закреплённая задача всегда первая)
  const prioritizedOpen = useMemo<readonly Task[]>(() => {
    const sorted = openTasksSorted(data.tasks);
    if (!data.now.pinned) return sorted;
    const pinnedTask = sorted.find((t) => t.id === data.now.pinned);
    if (!pinnedTask) return sorted;
    return [pinnedTask, ...sorted.filter((t) => t.id !== pinnedTask.id)];
  }, [data.tasks, data.now.pinned]);

  const topFocusTasks = prioritizedOpen.slice(0, 3);
  const backlogOpenTasks = prioritizedOpen.slice(3);
  const recentDoneTasks = useMemo(
    () => data.tasks.filter((t) => t.done).slice(-3),
    [data.tasks],
  );

  const submitNewTask = (event: Event): void => {
    event.preventDefault();
    const clean = newTaskText.trim();
    if (clean === '') return;
    const dueVal = newTaskDue === '' ? null : newTaskDue;
    const id = addTaskReturningId(set, 'tasks', clean, dueVal);
    setNewTaskText('');
    setNewTaskDue('');
    setShowDuePicker(false);
    if (id !== '') {
      onNotify('Задача добавлена в фокус', () => removeTask(set, 'tasks', id));
    }
  };

  const renderTaskRow = (t: Task) => {
    const isPinned = data.now.pinned === t.id && !t.done;
    const isOverdue = t.due !== null && t.due < today && !t.done;
    const isToday = t.due === today && !t.done;
    const cls = [
      'cc-task-row',
      isPinned ? 'is-pinned' : '',
      t.done ? 'is-done' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <li key={t.id} class={cls}>
        <label class="cc-task-row__main">
          <input
            type="checkbox"
            class="d-checkbox"
            checked={t.done}
            onChange={() => toggleTask(set, 'tasks', t.id)}
          />
          <span class="cc-task-row__title">{t.text}</span>
        </label>
        <div class="cc-task-row__actions">
          {t.due !== null ? (
            <Badge
              size="sm"
              mono
              tone={isOverdue ? 'danger' : isToday ? 'warning' : 'neutral'}
            >
              {isOverdue ? `просроч. ${formatShort(t.due)}` : isToday ? 'сегодня' : `до ${formatShort(t.due)}`}
            </Badge>
          ) : null}
          {!t.done ? (
            <button
              type="button"
              class={isPinned ? 'cc-pin-btn is-on' : 'cc-pin-btn'}
              title={isPinned ? 'В фокусе таймера «Сейчас»' : 'Закрепить в таймере «Сейчас»'}
              aria-label={isPinned ? 'Убрать из таймера' : 'Закрепить в таймере'}
              aria-pressed={isPinned}
              onClick={() => patchNow(set, { pinned: isPinned ? null : t.id })}
            >
              今
            </button>
          ) : null}
          <button
            type="button"
            class="d-task__x"
            style={{ opacity: 1 }}
            aria-label="Удалить задачу"
            onClick={() => removeTask(set, 'tasks', t.id)}
          >
            ×
          </button>
        </div>
      </li>
    );
  };

  return (
    <div class="ds-wrap cc-page">
      {/* Системное предупреждение при ошибке сохранения в IndexedDB */}
      {!persistence.ok && persistence.error !== null ? (
        <div class="cc-idb-alert" role="alert">
          <div>
            <div class="cc-idb-alert__title">
              Ошибка сохранения в IndexedDB — состояние откачено к последнему сохранённому
            </div>
            <div class="cc-idb-alert__msg">{persistence.error}</div>
          </div>
          <div class="cc-idb-alert__actions">
            <Button size="sm" variant="danger" onClick={() => onNavigate('settings')}>
              Бэкап и диагностика
            </Button>
            <Button size="sm" variant="ghost" onClick={() => clearPersistenceError()}>
              Скрыть
            </Button>
          </div>
        </div>
      ) : null}

      {/* Компактная шапка Command Center */}
      <header class="cc-header">
        <div class="cc-header__left">
          <span class="cc-header__eyebrow">
            <span>静 · COMMAND CENTER</span>
            <span>·</span>
            <span>{formatHeaderDate(today)}</span>
          </span>
          <div class="cc-header__title-row">
            <h1 class="cc-header__title">Сегодня</h1>
          </div>
          <p class="cc-header__quote">{dailyQuote}</p>
        </div>

        <div class="cc-header__right">
          <button
            type="button"
            class="cc-sync-btn"
            title={syncInfo.detail}
            onClick={() => onNavigate('settings')}
          >
            <i
              class={`ui-sync-lamp ui-sync-lamp--${!persistence.ok ? 'error' : syncInfo.kind}`}
              aria-hidden="true"
            />
            <span>{syncInfo.label}</span>
          </button>

          <Button
            size="sm"
            variant="ghost"
            aria-pressed={showAtmosphere}
            onClick={toggleAtmosphere}
          >
            {showAtmosphere ? 'Скрыть обложку' : 'Обложка и эфир'}
          </Button>

          <Button
            size="sm"
            variant="primary"
            onClick={() => onOpenCapture('shift')}
          >
            ＋ Быстрый ввод
          </Button>
        </div>
      </header>

      {/* Опциональная атмосферная полоса (обложка + эфир Токио/Иркутск) */}
      {showAtmosphere ? (
        <section class="cc-atmosphere" aria-label="Атмосфера и время">
          <Banner covers={covers} />
          <Air />
        </section>
      ) : null}

      {/* 1. Горизонт JP28 и 3 главных столпа */}
      <Card as="section" padding="md" className="cc-horizon" aria-label="Горизонт JP28">
        <div class="cc-horizon__top">
          <div class="cc-horizon__title">
            <span class="cc-pillar__kanji" lang="ja" aria-hidden="true">
              道
            </span>
            <span>Горизонт JP28 → Переезд в Японию (Октябрь 2028)</span>
          </div>
          <div class="cc-horizon__meta">
            <Badge tone="accent" size="sm" mono>
              {daysLeft} дн. осталось
            </Badge>
            <span>{horizonPct}% горизонта пройдено</span>
          </div>
        </div>

        <ProgressBar
          value={elapsedHorizonDays}
          max={totalHorizonDays}
          size="sm"
          tone="accent"
        />

        <div class="cc-pillars">
          {/* Столп 1: Финансы */}
          <button
            type="button"
            class="cc-pillar"
            onClick={() => onNavigate('finance')}
          >
            <div class="cc-pillar__head">
              <span class="cc-pillar__name">
                <span class="cc-pillar__kanji" lang="ja" aria-hidden="true">
                  金
                </span>
                <span>Финансы · CoE</span>
              </span>
              <span class="cc-pillar__tag">
                {balance.debtMinor > 0 ? `Долг ~${shiftsLeft} смен` : 'Долг закрыт ✓'}
              </span>
            </div>
            <div class="cc-pillar__val">
              ¥{balance.savingsJpy.toLocaleString('ru-RU')}
              <small>/ ¥2 000 000 ({savingsPct}%)</small>
            </div>
            <ProgressBar
              value={balance.savingsJpy}
              max={2_000_000}
              size="sm"
              tone={savingsPct >= 100 ? 'positive' : 'accent'}
            />
            <div class="cc-pillar__sub">
              Карта: {balance.cardLabel} · Чистыми: {balance.netLabel}
            </div>
          </button>

          {/* Столп 2: Middle .NET */}
          <button
            type="button"
            class="cc-pillar"
            onClick={() => onNavigate('dotnet')}
          >
            <div class="cc-pillar__head">
              <span class="cc-pillar__name">
                <span class="cc-pillar__kanji" lang="ja" aria-hidden="true">
                  技
                </span>
                <span>Middle .NET</span>
              </span>
              <span class="cc-pillar__tag">
                CR {crDone}/{codeReviewCases.length}
              </span>
            </div>
            <div class="cc-pillar__val">
              {netKnown} / {netCards.length}
              <small>карт ({netPct}%)</small>
            </div>
            <ProgressBar
              value={netKnown}
              max={Math.max(1, netCards.length)}
              size="sm"
              tone={netPct >= 75 ? 'positive' : 'accent'}
            />
            <div class="cc-pillar__sub">
              {dueNetCount > 0
                ? `К повтору сегодня: ${dueNetCount} карт`
                : 'Очередь SRS-повтора закрыта ✓'}
            </div>
          </button>

          {/* Столп 3: Японский JLPT N3 */}
          <button
            type="button"
            class="cc-pillar"
            onClick={() => onNavigate('japanese')}
          >
            <div class="cc-pillar__head">
              <span class="cc-pillar__name">
                <span class="cc-pillar__kanji" lang="ja" aria-hidden="true">
                  語
                </span>
                <span>Японский · N3</span>
              </span>
              <span class="cc-pillar__tag">
                {jpStreak > 0 ? `Стрик ${jpStreak} дн.` : `Темп ${avgJpMins14} м/д`}
              </span>
            </div>
            <div class="cc-pillar__val">
              {jpHrs} / 950 ч
              <small>({jpPct}%)</small>
            </div>
            <ProgressBar
              value={jpHrs}
              max={950}
              size="sm"
              tone={jpPct >= 100 ? 'positive' : 'accent'}
            />
            <div class="cc-pillar__sub">
              Сегодня: +{todayJpMins} мин · Словарь: {data.jpVocab.words} сл.
            </div>
          </button>
        </div>
      </Card>

      {/* Быстрая командная строка */}
      <div class="cc-quickbar">
        <QuickLine onSubmit={quick} />
      </div>

      {/* 2 & 3. Главная двухколоночная сетка: Фокус дня + Ритм + Оперативный статус */}
      <main class="cc-grid" id="d-top">
        <div class="cc-col">
          {/* Фокус дня: 3 главные задачи */}
          <section class="d-card" aria-label="Фокус дня">
            <CardTitle
              mark="務"
              text="Фокус дня"
              aside={
                prioritizedOpen.length === 0
                  ? 'Все задачи закрыты ✓'
                  : `Топ-${Math.min(3, prioritizedOpen.length)} из ${prioritizedOpen.length}`
              }
            />

            {topFocusTasks.length === 0 ? (
              <p class="d-empty">
                На сегодня открытых задач нет. Добавьте 1–3 главных шага ниже.
              </p>
            ) : (
              <ul class="cc-focus-list">{topFocusTasks.map(renderTaskRow)}</ul>
            )}

            {(backlogOpenTasks.length > 0 || recentDoneTasks.length > 0) ? (
              <>
                <button
                  type="button"
                  class="cc-expand-btn"
                  aria-expanded={showAllTasks}
                  onClick={() => setShowAllTasks((v) => !v)}
                >
                  <span>
                    {backlogOpenTasks.length > 0
                      ? `Ещё ${backlogOpenTasks.length} в очереди`
                      : 'Недавно выполненные'}
                    {recentDoneTasks.length > 0
                      ? ` · выполнено ${recentDoneTasks.length}`
                      : ''}
                  </span>
                  <span>{showAllTasks ? 'Свернуть ↑' : 'Показать ↓'}</span>
                </button>
                {showAllTasks ? (
                  <ul class="cc-focus-list d-mt-8">
                    {backlogOpenTasks.map(renderTaskRow)}
                    {recentDoneTasks.map(renderTaskRow)}
                  </ul>
                ) : null}
              </>
            ) : null}

            <form class="cc-task-form" onSubmit={submitNewTask}>
              <input
                class="d-input d-input--compact cc-task-form__inp"
                type="text"
                enterKeyHint="done"
                maxLength={140}
                placeholder="+ Добавить задачу в фокус (Enter)…"
                value={newTaskText}
                onInput={(e) => setNewTaskText(e.currentTarget.value)}
              />
              <button
                type="button"
                class={showDuePicker || newTaskDue !== '' ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                onClick={() => setShowDuePicker((v) => !v)}
                title="Указать срок задачи"
              >
                {newTaskDue !== '' ? formatShort(newTaskDue) : 'Срок'}
              </button>
              <button
                type="submit"
                class="d-btn d-btn--sm d-btn--primary"
                disabled={newTaskText.trim() === ''}
              >
                +
              </button>
            </form>

            {showDuePicker ? (
              <div class="d-mt-8">
                <DateField
                  value={newTaskDue}
                  today={today}
                  allowEmpty
                  placeholder="Срок выполнения"
                  onChange={(v) => setNewTaskDue(v)}
                />
              </div>
            ) : null}
          </section>

          {/* Ежедневные привычки и стрик */}
          <Rhythm
            today={today}
            isShift={rhythmModeForDay(
              today,
              data.rhythmShiftDays,
              money.view.events.some((event) => event.day === today && event.kind === 'shift'),
            )}
            onModeChange={(shift) =>
              set('rhythmShiftDays', (prev) => ({ ...prev, [today]: shift }))
            }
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

          {/* Календарь недели */}
          <Week today={today} events={events} onPickDay={pickDay} />
        </div>

        <div class="cc-col">
          {/* Активный таймер фокуса и микро-шаги после смены */}
          <Now
            today={today}
            ui={ui}
            deadlines={windowDeadlines}
            onNotify={(m) => onNotify(m)}
          />

          {/* Казна и быстрый финансовый статус */}
          <Balance
            balance={money.view.balance}
            onCapture={(k) => onOpenCapture(k)}
          />

          {/* 30-секундный SRS-блиц */}
          <Flash
            today={today}
            doneToday={data.flashLog[today] ?? 0}
            cards={data.cards}
            onAnswer={(id, known) => answerCard(set, id, known, today, data.habitItems)}
            onOpenDeck={(deck) => onNavigate(deck === 'jp' ? 'japanese' : 'dotnet')}
          />

          {/* Контрольные окна, дедлайны и карантин 72ч */}
          <Dates
            today={today}
            nowMs={nowMs}
            tasks={data.tasks}
            deadlines={windowDeadlines}
            wishes={data.wishes}
            onRemoveWish={(id) => removeWish(set, id)}
          />

          {/* Быстрый блокнот */}
          <Inbox
            value={data.inbox}
            onChange={(next) => set('inbox', next)}
            onToTask={(text) => {
              addTaskReturningId(set, 'tasks', text, null);
              onNotify('Перенесено в задачи');
            }}
            onOpenNotes={() => onNavigate('archive')}
          />
        </div>
      </main>
    </div>
  );
}
