import { useEffect, useMemo, useState } from 'preact/hooks';
import { codeReviewCases } from '../../data/dotnet';
import { lowEnergyActions } from '../../data/plan';
import { notifyFocusTimerStarted, notifyFocusTimerStopped } from './ambientAudio';
import { CardTitle } from './CardTitle';
import { openTasksSorted, type Budget, type UiApi } from './data';
import { formatShort } from './dates';
import type { DayMode } from './dayMode';
import { formatTimerMmSs } from './focusTimer';
import type { DeadlineRow, Ymd } from './model';
import { addFocus, addTaskReturningId, patchNow, startNowTimer, toggleTask } from './ops';

interface BudgetDef {
  readonly id: Budget;
  readonly label: string;
  readonly text: string;
}

const BUDGETS: readonly BudgetDef[] = [
  { id: 'm30', label: '30м', text: '30 мин' },
  { id: 'h12', label: '1–2ч', text: '1–2 ч' },
  { id: 'h3', label: '3ч+', text: '3 ч+' },
];

const SHORT_MIN = 25;
const LONG_MIN = 45;
const MINUTE = 60_000;

interface FocusSuggestion {
  readonly key: string;
  readonly source: string;
  readonly text: string;
  readonly due: Ymd | null;
  readonly mode: 'jp' | 'net' | 'focus';
}

export interface NowProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly dayMode?: DayMode;
  readonly onDayModeChange?: (mode: DayMode) => void;
  readonly deadlines?: readonly DeadlineRow[];
  readonly onNotify?: (msg: string) => void;
}

export function Now({
  today,
  ui,
  dayMode = 'normal',
  onDayModeChange,
  deadlines = [],
  onNotify,
}: NowProps) {
  const { data, set } = ui;
  const { now } = data;
  const timer = now.timer;
  const [tick, setTick] = useState(() => Date.now());
  const [mode, setMode] = useState<'focus' | 'jp' | 'net'>(() => timer?.mode ?? 'jp');
  const [showDomainSuggests, setShowDomainSuggests] = useState(false);
  const [localLowEnergy, setLocalLowEnergy] = useState(false);
  const lowEnergy = onDayModeChange !== undefined ? dayMode === 'low' : localLowEnergy;
  const setLowEnergy = (next: boolean): void => {
    if (onDayModeChange !== undefined) {
      onDayModeChange(next ? 'low' : 'normal');
    } else {
      setLocalLowEnergy(next);
    }
  };
  const [microOffset, setMicroOffset] = useState(0);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  useEffect(() => {
    if (timer === null) return undefined;
    if (timer.mode) setMode(timer.mode);
    setTick(Date.now());
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer]);

  const requestBgNotification = (): void => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    void Notification.requestPermission()
      .then((perm) => {
        setNotifPerm(perm);
        if (perm === 'granted') onNotify?.('Фоновые уведомления таймера включены');
      })
      .catch(() => undefined);
  };

  const open = openTasksSorted(data.tasks);
  const main = open.find((t) => t.id === now.pinned) ?? open[0] ?? null;
  const budget = BUDGETS.find((b) => b.id === now.budget) ?? BUDGETS[1];
  const focusToday = data.focus[today] ?? 0;

  // Контекстные шаги из всех доменов с учётом бюджета дня (30м / 1–2ч / 3ч+) и режима дня (Смена / Мало сил)
  const suggestions = useMemo<readonly FocusSuggestion[]>(() => {
    const list: FocusSuggestion[] = [];
    const compactOnly = now.budget === 'm30' || dayMode !== 'normal';

    // 1. Ближайший шаг японского (в компактном режиме приоритет mobile / <= 30м)
    for (const st of data.jpStages) {
      const nextJp = compactOnly
        ? st.steps.find((s) => !s.done && (s.mobile || s.mins <= 30))
        : st.steps.find((s) => !s.done);
      if (nextJp !== undefined) {
        list.push({
          key: `jp_${nextJp.id}`,
          source: `Японский · ${st.short} (~${nextJp.mins}м)`,
          text: nextJp.title,
          due: null,
          mode: 'jp',
        });
        break;
      }
    }

    // 2. Ближайший неразобранный Live Code Review или открытый техпробел .NET
    const openGap = data.techGaps.find((g) => !g.done);
    const nextCr = codeReviewCases.find((c) => !data.codeReviewDone.includes(c.id));
    if (compactOnly && openGap !== undefined) {
      list.push({
        key: `gap_${openGap.id}`,
        source: '.NET · техпробел (~15м)',
        text: openGap.text,
        due: null,
        mode: 'net',
      });
    } else if (nextCr !== undefined) {
      list.push({
        key: `cr_${nextCr.id}`,
        source: '.NET · Live Code Review (~20м)',
        text: nextCr.title,
        due: null,
        mode: 'net',
      });
    }

    // 3. Учебная задача (в бюджете 1–2ч / 3ч+ или если мало предложений)
    const openStudy = openTasksSorted(data.study)[0];
    if (openStudy !== undefined && (!compactOnly || list.length < 2)) {
      list.push({
        key: `st_${openStudy.id}`,
        source: openStudy.due ? `Учёба · до ${formatShort(openStudy.due)}` : 'Учёба',
        text: openStudy.text,
        due: openStudy.due,
        mode: 'focus',
      });
    }

    // 4. Ближайший открытый шаг мастер-плана JP28 (для 1–2ч / 3ч+)
    if (!compactOnly) {
      for (const proj of data.projects) {
        if (proj.archived) continue;
        const nextPlanStep = proj.stages
          ? proj.stages.flatMap((st) => st.steps).find((s) => !s.done)
          : proj.steps.find((s) => !s.done);
        if (nextPlanStep !== undefined) {
          list.push({
            key: `pr_${nextPlanStep.id}`,
            source: `План · ${proj.title}`,
            text: nextPlanStep.text,
            due: null,
            mode: 'focus',
          });
          break;
        }
      }
    }

    if (list.length < 2) {
      const nextDl = deadlines.find(
        (d) => d.day >= today && !list.some((item) => item.text === d.label),
      );
      if (nextDl !== undefined) {
        list.push({
          key: `dl_${nextDl.id}`,
          source: `Дедлайн · ${formatShort(nextDl.day)}`,
          text: nextDl.label,
          due: nextDl.day,
          mode: 'focus',
        });
      }
    }

    return list.slice(0, compactOnly ? 2 : 3);
  }, [
    now.budget,
    dayMode,
    data.study,
    data.jpStages,
    data.techGaps,
    data.codeReviewDone,
    data.projects,
    deadlines,
    today,
  ]);

  const takeIntoFocus = (s: FocusSuggestion): void => {
    const id = addTaskReturningId(set, 'tasks', s.text, s.due);
    if (id !== '') patchNow(set, { pinned: id });
    setMode(s.mode);
    onNotify?.('Шаг взят в фокус');
  };

  const microPair = useMemo(() => {
    const a = lowEnergyActions[microOffset % lowEnergyActions.length];
    const b = lowEnergyActions[(microOffset + 1) % lowEnergyActions.length];
    return [a, b].filter((x): x is NonNullable<typeof x> => x !== undefined);
  }, [microOffset]);

  const cycle = (): void => {
    if (main === null || open.length < 2) return;
    const index = open.findIndex((t) => t.id === main.id);
    const next = open[(index + 1) % open.length];
    if (next !== undefined) patchNow(set, { pinned: next.id });
  };

  const finishMain = (): void => {
    if (main === null) return;
    if (timer !== null) {
      const elapsedMs = Date.now() - (timer.endsAt - timer.totalMs);
      const mins = elapsedMs >= 30_000 ? Math.max(1, Math.floor(elapsedMs / MINUTE)) : 0;
      const tMode = timer.mode ?? 'focus';
      if (mins > 0) {
        addFocus(set, today, mins, tMode, data.habitItems);
        onNotify?.(
          `Задача выполнена · +${mins} мин (${tMode === 'jp' ? 'Японский и фокус' : tMode === 'net' ? '.NET и фокус' : 'Фокус'})`,
        );
      }
      patchNow(set, { pinned: null, timer: null });
      notifyFocusTimerStopped();
    } else {
      patchNow(set, { pinned: null });
    }
    toggleTask(set, 'tasks', main.id);
  };

  const start = (minutes: number): void => {
    const totalMs = minutes * MINUTE;
    patchNow(set, { timer: { endsAt: Date.now() + totalMs, totalMs, mode } });
    notifyFocusTimerStarted();
  };

  const stop = (): void => {
    if (timer === null) return;
    const elapsedMs = Date.now() - (timer.endsAt - timer.totalMs);
    const elapsed = elapsedMs >= 30_000 ? Math.max(1, Math.floor(elapsedMs / MINUTE)) : 0;
    const tMode = timer.mode ?? 'focus';
    if (elapsed > 0) {
      addFocus(set, today, elapsed, tMode, data.habitItems);
      onNotify?.(
        `Зачтено +${elapsed} мин (${tMode === 'jp' ? 'Японский и фокус' : tMode === 'net' ? '.NET и фокус' : 'Фокус'})`,
      );
    }
    patchNow(set, { timer: null });
    notifyFocusTimerStopped();
  };

  return (
    <section
      class={timer !== null ? 'd-card d-now d-tier-focus is-timer-active' : 'd-card d-now d-tier-focus'}
      aria-label="Сейчас"
    >
      <div class="d-row-between d-mb-12">
        <CardTitle mark="今" text="Сейчас" extra="d-mb-0" />
        <button
          type="button"
          class={lowEnergy ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
          aria-pressed={lowEnergy}
          onClick={() => setLowEnergy(!lowEnergy)}
          title="Короткие микро-шаги на 10–20 минут после тяжёлой смены"
        >
          Мало сил (10–20м)
        </button>
      </div>

      {lowEnergy ? (
        <div class="d-now__suggests d-mb-8">
          {microPair.map((m) => (
            <div key={m.id} class="d-now__suggest">
              <div class="d-now__suggest-txt">
                <span class="d-now__suggest-src">
                  {m.tag} · {m.mins} мин
                </span>
                {m.title}
              </div>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus"
                onClick={() => {
                  const id = addTaskReturningId(set, 'tasks', m.title, today);
                  if (id !== '') patchNow(set, { pinned: id });
                  const nextMode: 'jp' | 'net' | 'focus' =
                    m.tag === 'JP' ? 'jp' : m.tag === '.NET' ? 'net' : 'focus';
                  setMode(nextMode);
                  startNowTimer(set, m.mins, nextMode);
                  notifyFocusTimerStarted();
                  setLowEnergy(false);
                  onNotify?.(`Микро-шаг запущен (${m.mins}м)`);
                }}
              >
                В фокус
              </button>
            </div>
          ))}
          <div class="d-row-end">
            <button
              type="button"
              class="d-btn d-btn--sm"
              onClick={() => setMicroOffset((n) => n + 2)}
            >
              Другие микро-шаги ↻
            </button>
          </div>
        </div>
      ) : null}

      {main !== null ? (
        <div class="d-now__task">
          <span class="d-now__text is-acc">{main.text}</span>
          {open.length > 1 ? (
            <button type="button" class="d-now__next" aria-label="Другая задача" onClick={cycle}>
              ›
            </button>
          ) : null}
        </div>
      ) : suggestions.length > 0 ? (
        <div class="d-now__suggests">
          {suggestions.map((s) => (
            <div key={s.key} class="d-now__suggest">
              <div class="d-now__suggest-txt">
                <span class="d-now__suggest-src">{s.source}</span>
                {s.text}
              </div>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus"
                onClick={() => takeIntoFocus(s)}
              >
                Взять в фокус
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p class="d-empty">Открытых дел нет. Добавьте первое ниже.</p>
      )}

      <div class="d-seg d-seg--wide" role="group" aria-label="Бюджет дня">
        {BUDGETS.map((b) => (
          <button
            type="button"
            key={b.id}
            class={now.budget === b.id ? 'is-on' : ''}
            aria-pressed={now.budget === b.id}
            onClick={() => patchNow(set, { budget: b.id })}
          >
            {b.label}
          </button>
        ))}
      </div>

      <div class="d-row-between d-now__note">
        <span>
          В фокусе сегодня: <span class="d-num is-acc">{focusToday}</span> мин · бюджет {budget?.text ?? ''}
        </span>
        {main !== null && suggestions.length > 0 ? (
          <button
            type="button"
            class="d-link-btn"
            aria-expanded={showDomainSuggests}
            onClick={() => setShowDomainSuggests((v) => !v)}
          >
            {showDomainSuggests ? 'Скрыть шаги ▲' : 'Шаги из разделов ▼'}
          </button>
        ) : null}
      </div>

      {main !== null && showDomainSuggests && suggestions.length > 0 ? (
        <div class="d-now__suggests d-mb-8">
          {suggestions.map((s) => (
            <div key={s.key} class="d-now__suggest">
              <div class="d-now__suggest-txt">
                <span class="d-now__suggest-src">{s.source}</span>
                {s.text}
              </div>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus"
                onClick={() => {
                  takeIntoFocus(s);
                  setShowDomainSuggests(false);
                }}
              >
                В фокус
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {main !== null ? (
        <button type="button" class="d-btn d-btn--plus d-now__done" onClick={finishMain}>
          Готово
        </button>
      ) : null}

      <div class="d-timer-wrap">
        <div class="d-seg d-seg--wide d-seg--sm" role="group" aria-label="Куда зачесть таймер">
          <button
            type="button"
            class={mode === 'jp' ? 'is-on' : ''}
            disabled={timer !== null}
            onClick={() => setMode('jp')}
          >
            語 JP
          </button>
          <button
            type="button"
            class={mode === 'net' ? 'is-on' : ''}
            disabled={timer !== null}
            onClick={() => setMode('net')}
          >
            技 .NET
          </button>
          <button
            type="button"
            class={mode === 'focus' ? 'is-on' : ''}
            disabled={timer !== null}
            onClick={() => setMode('focus')}
          >
            Фокус
          </button>
        </div>

        <div class="d-timer">
          <span
            class={timer !== null ? 'd-timer__time d-num is-active' : 'd-timer__time d-num'}
            role="timer"
          >
            {formatTimerMmSs(
              timer !== null ? timer.endsAt - tick : (mode === 'jp' ? LONG_MIN : SHORT_MIN) * MINUTE,
            )}
          </span>
          {timer !== null ? (
            <>
              {notifPerm === 'default' ? (
                <button
                  type="button"
                  class="d-link-btn"
                  title="Прислать системное уведомление по окончании, когда вкладка в фоне"
                  onClick={requestBgNotification}
                >
                  Уведомить в фоне
                </button>
              ) : null}
              <button type="button" class="d-btn d-btn--sm" onClick={stop}>
                Стоп
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--plus"
                onClick={() => start(SHORT_MIN)}
                aria-label="Запустить таймер на 25 минут"
              >
                ▶ 25м
              </button>
              <button
                type="button"
                class="d-btn d-btn--sm"
                onClick={() => start(LONG_MIN)}
                aria-label="Запустить таймер на 45 минут"
              >
                ▶ 45м
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
