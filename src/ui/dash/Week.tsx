import { useMemo, useState } from 'preact/hooks';
import {
  addDays,
  addMonths,
  formatHeaderDate,
  fromYmd,
  monthDays,
  MONTHS_GEN,
  MONTHS_NOM,
  weekDays,
  WEEKDAYS_SHORT,
} from './dates';
import { useMediaQuery, useSyncToday } from './hooks';
import { CardTitle } from './CardTitle';
import type { CalendarEvent, Ymd } from './model';

type View = 'week' | 'month';

const MONTH_PILL_LIMIT = 3;

export interface WeekProps {
  readonly today: Ymd;
  readonly events: readonly CalendarEvent[];
  readonly onPickDay: (day: Ymd) => void;
}

function rangeLabel(days: readonly Ymd[], view: View, anchor: Ymd): string {
  if (view === 'month') {
    const a = fromYmd(anchor);
    return `${MONTHS_NOM[a.getMonth()]} ${a.getFullYear()}`;
  }
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  if (firstDay === undefined || lastDay === undefined) return '';
  const first = fromYmd(firstDay);
  const last = fromYmd(lastDay);
  return `${first.getDate()} ${MONTHS_GEN[first.getMonth()]} – ${last.getDate()} ${MONTHS_GEN[last.getMonth()]}`;
}

export function Week({ today, events, onPickDay }: WeekProps) {
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useSyncToday(today);
  const narrow = useMediaQuery('(max-width: 719px)');
  const effective: View = narrow ? 'week' : view;

  const days = useMemo(
    () => (effective === 'week' ? weekDays(anchor) : monthDays(anchor)),
    [effective, anchor],
  );

  const byDay = useMemo(() => {
    const map = new Map<Ymd, CalendarEvent[]>();
    for (const event of events) {
      const list = map.get(event.day);
      if (list) list.push(event);
      else map.set(event.day, [event]);
    }
    return map;
  }, [events]);

  const step = (dir: 1 | -1): void =>
    setAnchor((a) => (effective === 'week' ? addDays(a, 7 * dir) : addMonths(a, dir)));

  const anchorMonth = fromYmd(anchor).getMonth();

  return (
    <section class="d-card d-week d-tier-analytical" aria-label="Неделя">
      <div class="d-week__bar">
        <div class="d-week__titles">
          <CardTitle
            mark={effective === 'week' ? '週' : '月'}
            text={effective === 'week' ? 'Неделя' : 'Месяц'}
            extra="d-week__title"
          />
          <span class="d-week__range">{rangeLabel(days, effective, anchor)}</span>
        </div>

        <div class="d-week__controls">
          <div class="d-nav-arrows" role="group" aria-label="Навигация по датам">
            <button type="button" class="d-btn d-btn--sm" aria-label="Назад" onClick={() => step(-1)}>
              ‹
            </button>
            <button type="button" class="d-btn d-btn--sm" onClick={() => setAnchor(today)}>
              Сегодня
            </button>
            <button type="button" class="d-btn d-btn--sm" aria-label="Вперёд" onClick={() => step(1)}>
              ›
            </button>
          </div>

          <div class="d-seg d-week__view" role="group" aria-label="Вид">
            <button type="button" class={effective === 'week' ? 'is-on' : ''} aria-pressed={effective === 'week'} onClick={() => setView('week')}>
              Неделя
            </button>
            <button type="button" class={effective === 'month' ? 'is-on' : ''} aria-pressed={effective === 'month'} onClick={() => setView('month')}>
              Месяц
            </button>
          </div>
        </div>
      </div>

      <div class="d-week__head" aria-hidden="true">
        {WEEKDAYS_SHORT.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>

      <div class={effective === 'month' ? 'd-week__grid d-week__grid--month' : 'd-week__grid'}>
        {days.map((day) => {
          const date = fromYmd(day);
          const list = byDay.get(day) ?? [];
          const limit = effective === 'month' ? MONTH_PILL_LIMIT : list.length;
          const shown = list.slice(0, limit);
          const extra = list.length - shown.length;
          const classes = ['d-day'];
          if (day === today) classes.push('d-day--today');
          if (effective === 'month' && date.getMonth() !== anchorMonth) classes.push('d-day--dim');

          return (
            <button
              type="button"
              key={day}
              class={classes.join(' ')}
              onClick={() => onPickDay(day)}
              aria-label={`${formatHeaderDate(day)}: добавить запись`}
            >
              <span class="d-day__top">
                <span class="d-day__wd">{WEEKDAYS_SHORT[(date.getDay() + 6) % 7]}</span>
                <span class="d-day__num d-num">{date.getDate()}</span>
              </span>
              <span class="d-day__events">
                {shown.map((event) => (
                  <span key={event.id} class={`d-pill d-pill--${event.kind}`} title={event.label}>
                    {event.label}
                  </span>
                ))}
                {extra > 0 ? <span class="d-pill d-pill--more">+{extra}</span> : null}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}