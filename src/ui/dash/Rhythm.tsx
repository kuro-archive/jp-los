import { useMemo, useState } from 'preact/hooks';
import { CardTitle } from './CardTitle';
import { ConfirmDeleteBtn } from './ConfirmDeleteBtn';
import { matchCoreHabit, type HabitItem, type HabitLog } from './data';
import { addDays, formatHeaderDate } from './dates';
import { IconEdit } from './icons';
import { ActivityHeatmap } from './widgets';
import type { Ymd } from './model';

export interface RhythmProps {
  readonly today: Ymd;
  readonly isShift: boolean;
  readonly onModeChange: (shift: boolean) => void;
  readonly onNavigate: (path: string) => void;
  readonly items: readonly HabitItem[];
  readonly log: HabitLog;
  readonly onToggle: (habitId: string, day?: Ymd) => void;
  readonly onAdd: (label: string) => void;
  readonly onRename: (id: string, label: string) => void;
  readonly onRemove: (id: string) => void;
  readonly onMove: (id: string, dir: -1 | 1) => void;
}

function calcStreak(today: Ymd, log: HabitLog, habitId: string): number {
  let streak = 0;
  const todayDone = (log[today] ?? []).includes(habitId);
  const startOffset = todayDone ? 0 : -1;
  for (let i = 0; i < 180; i++) {
    const day = addDays(today, startOffset - i);
    if ((log[day] ?? []).includes(habitId)) streak++;
    else break;
  }
  return streak;
}

export function Rhythm({
  today,
  isShift,
  onModeChange,
  onNavigate,
  items,
  log,
  onToggle,
  onAdd,
  onRename,
  onRemove,
  onMove,
}: RhythmProps) {
  const [editing, setEditing] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [selectedDay, setSelectedDay] = useState<Ymd>(today);

  const doneToday = log[today] ?? [];
  const mandatory = isShift ? items.filter((h) => { const core = matchCoreHabit(h); return core === 'jp' || core === 'net'; }) : items;
  const count = mandatory.filter((h) => doneToday.includes(h.id)).length;
  const allDone = mandatory.length > 0 && count === mandatory.length;
  const totalCount = isShift ? 2 : items.length;

  const weekDays = useMemo(() => {
    const days: Ymd[] = [];
    for (let i = -6; i <= 0; i++) days.push(addDays(today, i));
    return days;
  }, [today]);

  const heatEntries = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [day, ids] of Object.entries(log)) {
      if (ids && ids.length > 0) map[day] = ids.length;
    }
    return map;
  }, [log]);

  const submitAdd = (e: Event): void => {
    e.preventDefault();
    const clean = newLabel.trim();
    if (clean === '') return;
    onAdd(clean);
    setNewLabel('');
  };

  return (
    <section
      class={allDone ? 'd-card d-rhythm is-complete' : 'd-card d-rhythm'}
      aria-label="Ритм дня"
    >
      <div class="d-rhythm__head">
        <CardTitle
          mark="日"
          text="Ритм дня"
          aside={allDone ? `${count} из ${totalCount} · день закрыт` : `${count} из ${totalCount}`}
        />
        <button
          type="button"
          class={editing ? 'd-icon-btn is-on' : 'd-icon-btn'}
          aria-label="Редактировать привычки"
          aria-pressed={editing}
          title="Настроить список привычек"
          onClick={() => setEditing((v) => !v)}
        >
          <IconEdit size={14} />
        </button>
      </div>

      <div class="d-rhythm__modes" role="group" aria-label="Режим дня">
        <button type="button" class={!isShift ? 'is-active' : ''} aria-pressed={!isShift} onClick={() => onModeChange(false)}>Обычный</button>
        <button type="button" class={isShift ? 'is-active' : ''} aria-pressed={isShift} onClick={() => onModeChange(true)}>Смена</button>
      </div>
      {!editing ? (
        <ul class="d-habits">
          {items.map((habit) => {
            const checked = doneToday.includes(habit.id);
            const streak = calcStreak(today, log, habit.id);
            const coreId = matchCoreHabit(habit);
            const coreById = {
              jp: { hint: isShift ? '10–15 мин · только повторы Anki, 0 новых' : '45 мин · Anki + кана / учебник', path: 'japanese' },
              net: { hint: isShift ? '3–5 карточек в «30 секунд»' : '10 карточек + 1 кейс Code Review', path: 'dotnet' },
              code: { hint: isShift ? 'выходной от кода (опционально в смену)' : '45–60 мин · CRUD / Школа 21 / проект', path: 'study' },
            };
            const core = coreId === null ? null : coreById[coreId];
            return (
              <li key={habit.id} class={isShift && coreId === 'code' ? 'd-habit-row is-optional' : 'd-habit-row'}>
                <label class={checked ? 'd-habit is-done' : 'd-habit'}>
                  <input
                    type="checkbox"
                    class="d-checkbox"
                    checked={checked}
                    onChange={() => onToggle(habit.id)}
                  />
                  <span class="d-habit__words"><span class="d-habit__label">{habit.label}</span>{core && <small class="d-habit__hint">{core.hint}</small>}</span>
                </label>
                {core && <button type="button" class="d-habit__go" aria-label={`Открыть ${habit.label}`} onClick={(e) => { e.stopPropagation(); onNavigate(core.path); }}>→</button>}
                <span class="d-habit__meta">
                  <span class="d-habit__dots" aria-label="Последние 7 дней">
                    {weekDays.map((d) => {
                      const hit = (log[d] ?? []).includes(habit.id);
                      return (
                        <span
                          key={d}
                          class={hit ? 'd-habit__dot is-on' : 'd-habit__dot'}
                          title={d}
                        />
                      );
                    })}
                  </span>
                  {streak > 0 ? (
                    <span class="d-habit__streak d-num">{streak} дн.</span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div class="d-habits-edit">
          <ul class="d-habits">
            {items.map((habit, idx) => (
              <li key={habit.id} class="d-habit-edit-row">
                <input
                  type="text"
                  class="d-input d-input--sm"
                  value={habit.label}
                  maxLength={50}
                  onInput={(e) => onRename(habit.id, e.currentTarget.value)}
                />
                <div class="d-habit-edit-btns">
                  <button
                    type="button"
                    class="d-icon-btn"
                    aria-label="Выше"
                    disabled={idx === 0}
                    onClick={() => onMove(habit.id, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    class="d-icon-btn"
                    aria-label="Ниже"
                    disabled={idx === items.length - 1}
                    onClick={() => onMove(habit.id, 1)}
                  >
                    ↓
                  </button>
                  <ConfirmDeleteBtn
                    label={`привычку «${habit.label}»`}
                    onConfirm={() => onRemove(habit.id)}
                  />
                </div>
              </li>
            ))}
          </ul>

          <form class="d-habit-add" onSubmit={submitAdd}>
            <input
              type="text"
              class="d-input d-input--sm"
              placeholder="+ Новая привычка…"
              maxLength={50}
              value={newLabel}
              onInput={(e) => setNewLabel(e.currentTarget.value)}
            />
            <button
              type="submit"
              class="d-btn d-btn--sm d-btn--primary"
              disabled={newLabel.trim() === ''}
            >
              +
            </button>
          </form>
        </div>
      )}

      <div class="d-mt-8">
        <button
          type="button"
          class="cc-expand-btn"
          aria-expanded={showHeatmap}
          onClick={() => setShowHeatmap((v) => !v)}
        >
          <span>Тепловая карта за 12 недель</span>
          <span>{showHeatmap ? 'Скрыть ↑' : 'Открыть ↓'}</span>
        </button>
        {showHeatmap ? (
          <div class="d-mt-10">
            <ActivityHeatmap
              today={today}
              entries={heatEntries}
              weeks={12}
              unit="прив."
              thresholds={[1, Math.max(2, Math.ceil(items.length * 0.5)), Math.max(3, items.length)]}
              compact
              caption="Ритм за 12 недель · нажми дату, чтобы отметить прошлый день"
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
            />
            {selectedDay < today ? (
              <div class="d-rhythm__history">
                <strong>Отметки за {formatHeaderDate(selectedDay)}</strong>
                {items.map((habit) => {
                  const checked = (log[selectedDay] ?? []).includes(habit.id);
                  return (
                    <label key={habit.id} class="d-rhythm__history-item">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={checked}
                        onChange={() => onToggle(habit.id, selectedDay)}
                      />
                      <span>{habit.label}</span>
                    </label>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
