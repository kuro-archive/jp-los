import { useEffect, useState } from 'preact/hooks';
import {
  addExpense,
  addRepayment,
  addShift,
  downloadBackup,
  parseBackup,
} from '../store/actions';
import { loadState, requestPersistence, saveFullState } from '../store/db';
import { MAX_IMPORT_BYTES } from '../store/schema';
import { seedState } from '../store/seed';
import { formatMoney, parseMinor } from '../domain/money';
import {
  addDays,
  dayOf,
  daysBetween,
  daysInMonth,
  formatDayRu,
  localTimeZone,
  makeDay,
  monthOf,
} from '../domain/time';
import { LIMIT_WARN_RATIO, monthFlow, totals } from '../domain/selectors';
import {
  CATEGORY_TITLES,
  EXPENSE_CATEGORIES,
  type AppState,
  type DayKey,
  type ExpenseCategoryId,
} from '../domain/types';
import { DEPARTURE } from './config';
import { frameFor } from './frames';
import { quoteFor } from './quotes';
import { SyncPanel } from './SyncPanel';

type Mode = 'shift' | 'expense' | 'repay';
type View = 'home' | 'settings';

interface Notice {
  ok: boolean;
  text: string;
}

const CHIPS: { mode: Mode; label: string; mark: string }[] = [
  { mode: 'shift', label: 'Смена', mark: '✦' },
  { mode: 'expense', label: 'Расход', mark: '☾' },
  { mode: 'repay', label: 'В долг', mark: '⚑' },
];

const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

function today(): DayKey {
  return dayOf(new Date(), localTimeZone());
}

function lastShiftDefaults(s: AppState): { amt: number; hours: number } {
  const last = Object.values(s.events)
    .filter((e) => e.type === 'shift')
    .sort((a, b) => b.t.localeCompare(a.t))[0];
  if (!last) return { amt: 5000, hours: 12 };
  const amtRub = Math.round(Number(last.data.amt) / 100);
  const hours = Number(last.data.hours) || 12;
  return { amt: amtRub > 0 ? amtRub : 5000, hours };
}

function Banner(props: { day: DayKey; left: number }) {
  const src = frameFor(props.day);
  const [ok, setOk] = useState(true);
  return (
    <header class="banner">
      {src && ok ? (
        <img src={src} alt="" onError={() => setOk(false)} />
      ) : (
        <div class="banner-empty">положи кадр в public/bg/01.jpg … 08.jpg</div>
      )}
      <div class="banner-cap">
        <span class="tilde">~ Life OS ~</span>
        <span class="num">
          {props.left} дн. до вылета · {formatDayRu(props.day)}
        </span>
      </div>
      <span class="moon" aria-hidden>
        静
      </span>
    </header>
  );
}

/** Месяц смен: мятные квадраты за смены, рамка на сегодня. */
function MonthGrid(props: { state: AppState; today: DayKey }) {
  const [y, m] = props.today.split('-').map(Number);
  if (y === undefined || m === undefined) return null;
  const first = makeDay(y, m, 1);
  if (!first) return null;
  const lead = weekdayOf(first) - 1;
  const days: (DayKey | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth(y, m) }, (_, i) => makeDay(y, m, i + 1)),
  ];
  const shifts = new Set(
    Object.values(props.state.movements)
      .filter((mv) => !mv.del && mv.kind === 'in' && mv.category === 'shift')
      .map((mv) => mv.day),
  );
  return (
    <section class="cal">
      <h2>— месяц смен</h2>
      <div class="cal-grid">
        {WEEKDAYS.map((w) => (
          <i class="wd" key={w}>
            {w}
          </i>
        ))}
        {days.map((d, i) =>
          d ? (
            <i
              key={d}
              class={shifts.has(d) ? 'on' : d === props.today ? 'today' : ''}
              title={formatDayRu(d)}
            >
              {Number(d.slice(8))}
            </i>
          ) : (
            <i key={`e${i}`} />
          ),
        )}
      </div>
    </section>
  );
}

/** ISO 1–7 без зависимости от dayParts: парсим строку дня. */
function weekdayOf(day: DayKey): number {
  const dt = new Date(`${day}T12:00:00Z`);
  return dt.getUTCDay() === 0 ? 7 : dt.getUTCDay();
}

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [view, setView] = useState<View>('home');
  const [mode, setMode] = useState<Mode | null>(null);
  const [amount, setAmount] = useState('');
  const [hours, setHours] = useState('12');
  const [category, setCategory] = useState<ExpenseCategoryId>('food-out');
  const [note, setNote] = useState('');
  const [yesterday, setYesterday] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  async function reload(): Promise<void> {
    let s = await loadState();
    if (!s) {
      s = seedState();
      await saveFullState(s);
    }
    setState(s);
  }

  useEffect(() => {
    void requestPersistence().catch(() => undefined);
    reload().catch((e: unknown) =>
      setNotice({ ok: false, text: `Не открылась база: ${String(e)}` }),
    );
  }, []);

  const t = today();
  const day: DayKey = yesterday ? addDays(t, -1) : t;

  function pick(m: Mode) {
    if (!state) return;
    if (mode === m) {
      setMode(null);
      return;
    }
    setMode(m);
    setNotice(null);
    setNote('');
    if (m === 'shift') {
      const d = lastShiftDefaults(state);
      setAmount(String(d.amt));
      setHours(String(d.hours));
    } else {
      setAmount('');
    }
  }

  async function submit() {
    if (!state || !mode || busy) return;
    const minor = parseMinor(amount, 'RUB');
    if (minor === null || minor <= 0) {
      setNotice({ ok: false, text: 'Сумма: число больше нуля' });
      return;
    }
    setBusy(true);
    try {
      if (mode === 'shift') {
        const h = Number(hours.replace(',', '.')) || 0;
        await addShift(state, { amtMinor: minor, hours: h, day });
        setNotice({ ok: true, text: `Смена ${formatMoney(minor, 'RUB')} записана` });
      } else if (mode === 'expense') {
        await addExpense(state, { amtMinor: minor, day, category, note: note.trim() });
        setNotice({ ok: true, text: `Расход ${formatMoney(minor, 'RUB')} записан` });
      } else {
        await addRepayment(state, { amtMinor: minor, day });
        setNotice({ ok: true, text: `В долг ${formatMoney(minor, 'RUB')} записано` });
      }
      setMode(null);
      await reload();
    } catch (e: unknown) {
      setNotice({ ok: false, text: `Не записалось: ${String(e)}` });
    } finally {
      setBusy(false);
    }
  }

  async function restore(file: File) {
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        throw new Error(`Файл слишком большой (лимит ${Math.floor(MAX_IMPORT_BYTES / (1024 * 1024))} МБ)`);
      }
      const s = parseBackup(await file.text());
      await saveFullState(s);
      await reload();
      setNotice({ ok: true, text: 'Копия загружена' });
    } catch (e: unknown) {
      setNotice({ ok: false, text: `Файл не загружен: ${String(e)}` });
    }
  }

  if (!state) {
    return (
      <main class="wrap">
        <p class="dim">загрузка…</p>
        {notice && <p class="notice err">{notice.text}</p>}
      </main>
    );
  }

  if (view === 'settings') {
    return (
      <main class="wrap">
        <nav class="bar">
          <button class="ghost slim" onClick={() => setView('home')}>
            ← домой
          </button>
        </nav>
        <div class="settings">
          <SyncPanel state={state} onApplied={() => void reload()} />
          <section class="backup">
            <button class="ghost" onClick={() => downloadBackup(state, t)}>
              Скачать копию
            </button>
            <label class="file">
              Загрузить копию
              <input
                type="file"
                accept="application/json"
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  if (f) void restore(f);
                }}
              />
            </label>
          </section>
          {notice && (
            <p class={notice.ok ? 'notice' : 'notice err'} role="status">
              {notice.text}
            </p>
          )}
        </div>
      </main>
    );
  }

  const tot = totals(state);
  const shift = lastShiftDefaults(state);
  const shiftsLeft = tot.debt > 0 ? Math.ceil(tot.debt / (shift.amt * 100)) : 0;
  const spent = monthFlow(state, monthOf(t)).spent;
  const limit = state.meta.monthlyExpenseLimit ?? 0;
  const ratio = limit > 0 ? Math.min(spent / limit, 1) : 0;
  const warn = ratio >= LIMIT_WARN_RATIO;
  const left = daysBetween(t, DEPARTURE);

  const recent = Object.values(state.movements)
    .filter((mv) => !mv.del)
    .sort((a, b) => b.day.localeCompare(a.day) || b.u.localeCompare(a.u))
    .slice(0, 7);

  return (
    <main class="wrap">
      <Banner day={t} left={left} />

      <p class="quote">«{quoteFor(daysBetween('2026-01-01', t))}»</p>

      <div class="layout">
        <div class="rail">
          <section class="money">
            <h2>— кошелёк</h2>
            <div class="net">
              <span class="dim">чистый баланс</span>
              <b class="big num">{formatMoney(tot.net, 'RUB')}</b>
            </div>
            <div class="line">
              <span>Общий счёт</span>
              <b class="num">{formatMoney(tot.operating, 'RUB')}</b>
            </div>
            <div class="line">
              <span>Копилка Япония</span>
              <b class="num">{formatMoney(tot.savings, 'RUB')}</b>
            </div>
            <div class="line">
              <span>
                Долг{shiftsLeft > 0 && <span class="dim"> · ~{shiftsLeft} см.</span>}
              </span>
              <b class="num">{formatMoney(tot.debt, 'RUB')}</b>
            </div>
            <div class="limit">
              <div class="flat">
                <span>лимит месяца</span>
                <span class="num">
                  {formatMoney(spent, 'RUB')} / {formatMoney(limit, 'RUB')}
                </span>
              </div>
              <div class="meter">
                <i class={warn ? 'warn' : ''} style={{ width: `${ratio * 100}%` }} />
              </div>
            </div>
          </section>

          <section class="capture">
            <h2>— запись</h2>
            <div class="chips">
              {CHIPS.map((c) => (
                <button
                  key={c.mode}
                  class="chip"
                  aria-pressed={mode === c.mode}
                  onClick={() => pick(c.mode)}
                >
                  <span class="mk">{c.mark}</span> {c.label}
                </button>
              ))}
            </div>

            {mode && (
              <div class="form">
                <div class="row">
                  <label class="field">
                    <span>Сумма, ₽</span>
                    <input
                      inputMode="decimal"
                      autoFocus
                      value={amount}
                      onInput={(e) => setAmount(e.currentTarget.value)}
                    />
                  </label>
                  {mode === 'shift' && (
                    <label class="field narrow">
                      <span>Часов</span>
                      <input
                        inputMode="decimal"
                        value={hours}
                        onInput={(e) => setHours(e.currentTarget.value)}
                      />
                    </label>
                  )}
                </div>

                {mode === 'expense' && (
                  <div class="row">
                    <label class="field">
                      <span>Категория</span>
                      <select
                        value={category}
                        onChange={(e) =>
                          setCategory(e.currentTarget.value as ExpenseCategoryId)
                        }
                      >
                        {EXPENSE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {CATEGORY_TITLES[c]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label class="field">
                      <span>Заметка</span>
                      <input value={note} onInput={(e) => setNote(e.currentTarget.value)} />
                    </label>
                  </div>
                )}

                <div class="seg" role="group" aria-label="Дата">
                  <button aria-pressed={!yesterday} onClick={() => setYesterday(false)}>
                    Сегодня
                  </button>
                  <button aria-pressed={yesterday} onClick={() => setYesterday(true)}>
                    Вчера
                  </button>
                </div>

                <button class="primary" disabled={busy} onClick={() => void submit()}>
                  Записать
                </button>
              </div>
            )}

            {notice && (
              <p class={notice.ok ? 'notice' : 'notice err'} role="status">
                {notice.text}
              </p>
            )}
          </section>
        </div>

        <div class="work">
          <MonthGrid state={state} today={t} />

          <section class="recent">
            <h2>— лента</h2>
            {recent.map((mv) => (
              <div class="movement" key={mv.id}>
                <span class="dim num">{formatDayRu(mv.day)}</span>
                <span>
                  <span class="mk">{mv.kind === 'in' ? '✦' : mv.kind === 'out' ? '☾' : '⚑'}</span>{' '}
                  {mv.note || CATEGORY_TITLES[mv.category]}
                </span>
                <b class="num">
                  {mv.kind === 'in' ? '+' : mv.kind === 'out' ? '−' : '→ '}
                  {formatMoney(mv.amt, mv.cur)}
                </b>
              </div>
            ))}
          </section>
        </div>
      </div>

      <nav class="bar foot">
        <span class="dim">Life OS · приватно, в этом браузере</span>
        <button class="ghost slim" onClick={() => setView('settings')}>
          настройки
        </button>
      </nav>
    </main>
  );
}