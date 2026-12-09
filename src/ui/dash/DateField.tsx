import { createPortal } from 'preact/compat';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  addDays,
  addMonths,
  fromYmd,
  monthDays,
  MONTHS_GEN,
  MONTHS_NOM,
  toYmd,
  WEEKDAYS_SHORT,
} from './dates';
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

export interface CalendarCellModel {
  readonly day: Ymd;
  readonly dayNum: number;
  readonly inMonth: boolean;
  readonly isToday: boolean;
  readonly isSelected: boolean;
  readonly disabled: boolean;
}

export interface CalendarMonthModel {
  readonly monthTitle: string;
  readonly prevDisabled: boolean;
  readonly nextDisabled: boolean;
  readonly cells: readonly CalendarCellModel[];
}

export function formatDateFieldLabel(
  value: Ymd | '',
  today: Ymd,
  placeholder = 'Выбрать дату',
): string {
  if (!value) return placeholder;
  const yesterday = addDays(today, -1);
  if (value === today) return 'Сегодня';
  if (value === yesterday) return 'Вчера';
  const d = fromYmd(value);
  const yr = d.getFullYear();
  const curYr = fromYmd(today).getFullYear();
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${yr !== curYr ? ` ${yr}` : ''}`;
}

export function buildCalendarMonthModel(opts: {
  readonly viewMonth: Ymd;
  readonly value: Ymd | '';
  readonly today: Ymd;
  readonly min?: Ymd;
  readonly max?: Ymd;
}): CalendarMonthModel {
  const anchorDate = fromYmd(opts.viewMonth);
  const year = anchorDate.getFullYear();
  const monthIdx = anchorDate.getMonth();
  const monthPrefix = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const rawName = MONTHS_NOM[monthIdx] ?? '';
  const capName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
  const monthTitle = `${capName} ${year}`;

  const firstOfMonth: Ymd = `${monthPrefix}-01`;
  const firstOfNextMonth = addMonths(firstOfMonth, 1);
  const lastOfPrevMonth = addDays(firstOfMonth, -1);

  const prevDisabled = opts.min !== undefined && lastOfPrevMonth < opts.min;
  const nextDisabled = opts.max !== undefined && firstOfNextMonth > opts.max;

  const cells: CalendarCellModel[] = monthDays(firstOfMonth).map((day) => ({
    day,
    dayNum: Number(day.slice(8)),
    inMonth: day.startsWith(monthPrefix),
    isToday: day === opts.today,
    isSelected: opts.value !== '' && day === opts.value,
    disabled:
      (opts.min !== undefined && day < opts.min) ||
      (opts.max !== undefined && day > opts.max),
  }));

  return {
    monthTitle,
    prevDisabled,
    nextDisabled,
    cells,
  };
}

const POPOVER_W = 256;
const POPOVER_EST_H = 276;

/**
 * Кастомный выбор даты в эстетике ночного стола: без системного `mm/dd/yyyy`,
 * с русским отображением (`3 дек` / `Сегодня` / `Вчера`) и надёжным мини-календарём по клику.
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
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState<Ymd>(() => `${(value || today).slice(0, 7)}-01`);
  const [pos, setPos] = useState<{ readonly top: number; readonly left: number }>({
    top: 0,
    left: 0,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const label = useMemo(
    () => formatDateFieldLabel(value, today, placeholder),
    [value, today, placeholder],
  );

  const calModel = useMemo(
    () => buildCalendarMonthModel({ viewMonth, value, today, min, max }),
    [viewMonth, value, today, min, max],
  );

  const updatePos = useCallback((): void => {
    const btn = triggerRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const popH = popRef.current?.offsetHeight || POPOVER_EST_H;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const left = Math.max(8, Math.min(rect.left, vw - POPOVER_W - 8));
    const fitsBelow = vh - rect.bottom >= popH + 10 || rect.top < popH + 10;
    const top = fitsBelow
      ? Math.min(vh - popH - 8, rect.bottom + 6)
      : Math.max(8, rect.top - popH - 6);

    setPos({ top, left });
  }, []);

  const toggleOpen = (): void => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setViewMonth(`${(value || today).slice(0, 7)}-01`);
      }
      return next;
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePos();
  }, [open, viewMonth, updatePos]);

  useEffect(() => {
    if (!open) return undefined;

    const onPointerDown = (e: PointerEvent): void => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (popRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };

    const onViewportChange = (): void => updatePos();

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePos]);

  const shiftDay = (delta: number): void => {
    const base = value || today;
    const next = toYmd(fromYmd(addDays(base, delta)));
    if (min && next < min) return;
    if (max && next > max) return;
    onChange(next);
  };

  const pickDay = (day: Ymd): void => {
    onChange(day);
    setOpen(false);
  };

  const canPickToday = (!min || today >= min) && (!max || today <= max);
  const isCustomQuickDate = value !== '' && value !== today && value !== yesterday;
  const portalHost =
    typeof document !== 'undefined'
      ? (document.querySelector('.ds') ?? document.body)
      : null;

  const popover =
    open && portalHost !== null
      ? createPortal(
          <div
            ref={popRef}
            class="d-cal-pop"
            role="dialog"
            aria-label="Выбор даты"
            style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="d-cal-pop__head">
              <button
                type="button"
                class="d-cal-pop__nav"
                aria-label="Предыдущий месяц"
                disabled={calModel.prevDisabled}
                onClick={() => setViewMonth((m) => addMonths(m, -1))}
              >
                ‹
              </button>
              <strong class="d-cal-pop__title">{calModel.monthTitle}</strong>
              <button
                type="button"
                class="d-cal-pop__nav"
                aria-label="Следующий месяц"
                disabled={calModel.nextDisabled}
                onClick={() => setViewMonth((m) => addMonths(m, 1))}
              >
                ›
              </button>
            </div>

            <div class="d-cal-pop__weekdays" aria-hidden="true">
              {WEEKDAYS_SHORT.map((wd) => (
                <span key={wd}>{wd}</span>
              ))}
            </div>

            <div class="d-cal-pop__grid">
              {calModel.cells.map((cell) => {
                const cls = [
                  'd-cal-pop__day',
                  !cell.inMonth ? 'is-out' : '',
                  cell.isToday ? 'is-today' : '',
                  cell.isSelected ? 'is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    key={cell.day}
                    type="button"
                    class={cls}
                    disabled={cell.disabled}
                    onClick={() => pickDay(cell.day)}
                  >
                    {cell.dayNum}
                  </button>
                );
              })}
            </div>

            {(canPickToday || (allowEmpty && value !== '')) ? (
              <div class="d-cal-pop__foot">
                {canPickToday ? (
                  <button
                    type="button"
                    class="d-cal-pop__act"
                    onClick={() => pickDay(today)}
                  >
                    Сегодня
                  </button>
                ) : <span />}
                {allowEmpty && value !== '' ? (
                  <button
                    type="button"
                    class="d-cal-pop__act"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                  >
                    Без срока
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>,
          portalHost,
        )
      : null;

  return (
    <div class="d-date-field">
      {quickYesterday ? (
        <div class="d-seg d-seg--wide" role="group" aria-label="День">
          <button
            type="button"
            class={value === today && !open ? 'is-on' : value === today ? 'is-on' : ''}
            onClick={() => {
              setOpen(false);
              onChange(today);
            }}
          >
            Сегодня
          </button>
          <button
            type="button"
            class={value === yesterday ? 'is-on' : ''}
            onClick={() => {
              setOpen(false);
              onChange(yesterday);
            }}
          >
            Вчера
          </button>
          <button
            ref={triggerRef}
            type="button"
            class={isCustomQuickDate || open ? 'is-on' : ''}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={toggleOpen}
          >
            <span class="d-num">
              {isCustomQuickDate ? `${label} ${open ? '▴' : '▾'}` : `Дата ${open ? '▴' : '▾'}`}
            </span>
          </button>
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
          <button
            ref={triggerRef}
            type="button"
            class={value ? 'd-date-trigger has-val' : 'd-date-trigger'}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={toggleOpen}
          >
            <span class="d-num">{label}</span>
          </button>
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
              onClick={() => {
                setOpen(false);
                onChange('');
              }}
            >
              ×
            </button>
          ) : null}
        </div>
      )}
      {popover}
    </div>
  );
}
