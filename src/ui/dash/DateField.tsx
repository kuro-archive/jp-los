import { addDays, fromYmd, toYmd, MONTHS_GEN } from './dates';
import type { Ymd } from './model';

export interface DateFieldProps {
  readonly value: Ymd | '';
  readonly onChange: (next: Ymd | '') => void;
  readonly today: Ymd;
  readonly allowEmpty?: boolean;
  readonly placeholder?: string;
  readonly min?: Ymd;
  readonly max?: Ymd;
  readonly quickYesterday?: boolean;
}

/**
 * Кастомный выбор даты в дизайн-системе: без системного `mm/dd/yyyy`,
 * с русским отображением (`1 дек 2026` / `сегодня` / `вчера`) и чистым календариком по клику.
 */
export function DateField({
  value,
  onChange,
  today,
  allowEmpty = false,
  placeholder = 'Выбрать дату',
  min,
  max,
  quickYesterday = false,
}: DateFieldProps) {
  const yesterday = addDays(today, -1);

  const label = (() => {
    if (!value) return placeholder;
    if (value === today) return 'Сегодня';
    if (value === yesterday) return 'Вчера';
    const d = fromYmd(value);
    const yr = d.getFullYear();
    const curYr = fromYmd(today).getFullYear();
    return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${yr !== curYr ? ` ${yr}` : ''}`;
  })();

  const shiftDay = (delta: number): void => {
    const base = value || today;
    const next = toYmd(fromYmd(addDays(base, delta)));
    if (min && next < min) return;
    if (max && next > max) return;
    onChange(next);
  };

  return (
    <div class="d-date-field">
      {quickYesterday ? (
        <div class="d-seg d-seg--wide" role="group" aria-label="День">
          <button
            type="button"
            class={value === today ? 'is-on' : ''}
            onClick={() => onChange(today)}
          >
            Сегодня
          </button>
          <button
            type="button"
            class={value === yesterday ? 'is-on' : ''}
            onClick={() => onChange(yesterday)}
          >
            Вчера
          </button>
          <label class={value !== '' && value !== today && value !== yesterday ? 'd-date-pick is-on' : 'd-date-pick'}>
            <span class="d-num">{value !== today && value !== yesterday && value ? label : 'Дата ▾'}</span>
            <input
              type="date"
              value={value || today}
              min={min}
              max={max}
              onInput={(e) => {
                if (e.currentTarget.value) onChange(e.currentTarget.value);
              }}
            />
          </label>
        </div>
      ) : (
        <div class="d-date-bar">
          <button
            type="button"
            class="d-date-step"
            aria-label="Предыдущий день"
            onClick={() => shiftDay(-1)}
          >
            ‹
          </button>
          <label class={value ? 'd-date-trigger has-val' : 'd-date-trigger'}>
            <span class="d-num">{label}</span>
            <input
              type="date"
              value={value || today}
              min={min}
              max={max}
              onInput={(e) => {
                if (e.currentTarget.value) onChange(e.currentTarget.value);
              }}
            />
          </label>
          <button
            type="button"
            class="d-date-step"
            aria-label="Следующий день"
            onClick={() => shiftDay(1)}
          >
            ›
          </button>
          {allowEmpty && value !== '' ? (
            <button
              type="button"
              class="d-date-clear"
              aria-label="Сбросить срок"
              onClick={() => onChange('')}
            >
              ×
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
