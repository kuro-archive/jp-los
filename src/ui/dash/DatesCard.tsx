import { CardTitle } from './CardTitle';
import type { Task, Wish } from './data';
import { formatShort } from './dates';
import type { DeadlineRow, Ymd } from './model';

const QUARANTINE_MS = 72 * 3_600_000;
const SHOWN_DATES = 3;

interface DateRow {
  readonly id: string;
  readonly day: Ymd;
  readonly label: string;
}

export interface DatesProps {
  readonly today: Ymd;
  readonly nowMs: number;
  readonly tasks: readonly Task[];
  readonly deadlines: readonly DeadlineRow[];
  readonly wishes: readonly Wish[];
  readonly onRemoveWish: (id: string) => void;
}

function wishState(wish: Wish, nowMs: number): { readonly ripe: boolean; readonly text: string } {
  const left = wish.startedAt + QUARANTINE_MS - nowMs;
  if (left <= 0) return { ripe: true, text: 'созрела, решай' };
  return { ripe: false, text: `ещё ${Math.ceil(left / 3_600_000)} ч` };
}

export function Dates({ today, nowMs, tasks, deadlines, wishes, onRemoveWish }: DatesProps) {
  const rows: DateRow[] = [
    ...tasks.flatMap<DateRow>((t) =>
      t.due !== null && !t.done ? [{ id: `t_${t.id}`, day: t.due, label: t.text }] : [],
    ),
    ...deadlines.map<DateRow>((d) => ({ id: d.id, day: d.day, label: d.label })),
  ]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(0, SHOWN_DATES);

  const queue = [...wishes].sort((a, b) => a.startedAt - b.startedAt);

  return (
    <section class="d-card d-dates d-tier-list" aria-label="Дедлайны и карантин">
      <CardTitle mark="期" text="Дедлайны и карантин" />

      {rows.length === 0 ? (
        <p class="d-empty">Ближайших дат нет.</p>
      ) : (
        <ul class="d-dates__list">
          {rows.map((row) => (
            <li key={row.id} class="d-dates__row">
              <span class="d-dates__label">{row.label}</span>
              <span class={row.day < today ? 'd-dates__when is-late d-num' : 'd-dates__when d-num'}>
                {formatShort(row.day)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p class="d-dates__sub">Карантин 72 ч</p>
      {queue.length === 0 ? (
        <p class="d-empty">Пусто. Хотелки добавляются через «+» → «хотелка».</p>
      ) : (
        <ul class="d-dates__list">
          {queue.map((wish) => {
            const state = wishState(wish, nowMs);
            return (
              <li key={wish.id} class="d-dates__row">
                <span class="d-dates__label">
                  {wish.text}
                  {wish.priceText !== '' ? <span class="d-dates__price d-num"> · {wish.priceText} ₽</span> : null}
                </span>
                <span class={state.ripe ? 'd-dates__when is-ripe' : 'd-dates__when'}>{state.text}</span>
                <button
                  type="button"
                  class="d-task__x"
                  aria-label="Убрать из карантина"
                  onClick={() => onRemoveWish(wish.id)}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}