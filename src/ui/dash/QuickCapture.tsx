import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { lowEnergyActions, type LowEnergyAction } from '../../data/plan';
import type { JpSessionType, UiApi } from './data';
import { DateField } from './DateField';
import { addDays } from './dates';
import {
  dispatchSearchTarget,
  searchEverything,
  type GlobalSearchResult,
} from './globalSearch';
import type { CaptureCategory, CaptureKind, CaptureResult, Ymd } from './model';
import type { MoneyLive } from './money';
import {
  addJpMinutes,
  addListEntry,
  addTaskReturningId,
  addWish,
  appendInbox,
  bumpJpVocab,
  patchNow,
  removeTask,
  removeWish,
  startNowTimer,
} from './ops';
import { parseQuickLine } from './quickline';

export type HubTab =
  | 'shift'
  | 'expense'
  | 'income_transfer'
  | 'todo'
  | 'jp'
  | 'note_list'
  | 'wish'
  | 'focus';

interface HubDef {
  readonly id: HubTab;
  readonly label: string;
}

const HUB_TABS: readonly HubDef[] = [
  { id: 'shift', label: '+ Смена' },
  { id: 'expense', label: '− Расход' },
  { id: 'income_transfer', label: '+ Доход / ¥' },
  { id: 'todo', label: 'Задача' },
  { id: 'jp', label: 'Японский' },
  { id: 'note_list', label: 'Заметка / Список' },
  { id: 'wish', label: 'Хотелка 72ч' },
  { id: 'focus', label: 'Фокус / Мало сил' },
];

const CATEGORIES: ReadonlyArray<{ readonly id: CaptureCategory; readonly label: string }> = [
  { id: 'groceries', label: 'Продукты' },
  { id: 'food-out', label: 'Кафе' },
  { id: 'transport', label: 'Транспорт' },
  { id: 'health', label: 'Здоровье' },
  { id: 'other', label: 'Прочее' },
];

const JP_TYPES: ReadonlyArray<{ readonly id: JpSessionType; readonly label: string }> = [
  { id: 'anki', label: 'Anki' },
  { id: 'grammar', label: 'Грамматика' },
  { id: 'reading', label: 'Чтение' },
  { id: 'listening', label: 'Аудирование' },
];

const AMOUNT_RE = /^\d+(?:[.,]\d{1,2})?$/;
const HOURS_RE = /^\d+(?:[.,]\d)?$/;
const squash = (v: string): string => v.replace(/[\s\u00a0\u202f]/g, '');
const parseNum = (v: string): number => Number(squash(v).replace(',', '.'));

function mapInitialTab(kind: CaptureKind): HubTab {
  if (kind === 'expense') return 'expense';
  if (kind === 'income' || kind === 'transfer' || kind === 'repayment') return 'income_transfer';
  if (kind === 'todo') return 'todo';
  if (kind === 'wish') return 'wish';
  return 'shift';
}

export interface QuickCaptureProps {
  readonly initialKind: CaptureKind;
  readonly initialDay: Ymd;
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly money: MoneyLive;
  readonly onNavigate?: (path: string) => void;
  readonly onClose: () => void;
  readonly onDone: (message: string, undo?: () => void) => void;
}

export function QuickCapture({
  initialKind,
  initialDay,
  today,
  ui,
  money,
  onNavigate,
  onClose,
  onDone,
}: QuickCaptureProps) {
  const { data, set } = ui;
  const lastShift = money.view.lastShift;
  const jpyRateMicro = money.view.balance.jpyRateMicro;
  const rateRubPerJpy = jpyRateMicro > 0 ? jpyRateMicro / 1_000_000 : 0.75;
  const avgShiftRub = Math.max(
    1000,
    Math.round((lastShift.avgShiftMinor ?? Number(lastShift.amountText) * 100) / 100),
  );

  const [tab, setTab] = useState<HubTab>(() => mapInitialTab(initialKind));
  const [mode, setMode] = useState<'create' | 'search'>('create');
  const [smartLine, setSmartLine] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedHitIdx, setSelectedHitIdx] = useState(0);

  // Финансы
  const [amount, setAmount] = useState(
    initialKind === 'shift' ? lastShift.amountText : '',
  );
  const [hours, setHours] = useState(lastShift.hoursText);
  const [category, setCategory] = useState<CaptureCategory>('groceries');
  const [incomeSub, setIncomeSub] = useState<'income' | 'transfer' | 'repayment'>(
    initialKind === 'transfer'
      ? 'transfer'
      : initialKind === 'repayment'
        ? 'repayment'
        : 'income',
  );
  const [note, setNote] = useState('');
  const [day, setDay] = useState<Ymd>(initialDay > today ? today : initialDay);

  // Задача
  const [taskTarget, setTaskTarget] = useState<'tasks' | 'study'>('tasks');
  const [text, setText] = useState('');
  const [due, setDue] = useState<string>(initialDay > today ? initialDay : '');

  // Японский
  const [jpMins, setJpMins] = useState<number>(45);
  const [jpType, setJpType] = useState<JpSessionType>(data.jpTypeLog[today] ?? 'anki');
  const [jpAddWords, setJpAddWords] = useState(false);
  const [jpAddKanji, setJpAddKanji] = useState(false);

  // Заметка / Список
  const [noteTarget, setNoteTarget] = useState<string>('inbox');
  const [listNoteMeta, setListNoteMeta] = useState('');

  // Фокус / Мало сил
  const [focusDur, setFocusDur] = useState<25 | 45>(25);
  const [focusTag, setFocusTag] = useState<'JP' | '.NET' | 'Фокус'>('JP');
  const [microIdx, setMicroIdx] = useState<number>(() =>
    Math.floor(Math.random() * lowEnergyActions.length),
  );

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const smartRef = useRef<HTMLInputElement>(null);

  const effectiveSearchMode = mode === 'search' || smartLine.trimStart().startsWith('?');
  const activeQuery = mode === 'search' ? searchQuery : smartLine.replace(/^\s*\?+\s*/, '');
  const searchHits = useMemo<GlobalSearchResult[]>(
    () => (effectiveSearchMode ? searchEverything(data, activeQuery, 24) : []),
    [effectiveSearchMode, data, activeQuery],
  );

  useEffect(() => {
    setSelectedHitIdx(0);
  }, [activeQuery, effectiveSearchMode]);

  const jumpToResult = (hit: GlobalSearchResult): void => {
    dispatchSearchTarget(hit.target);
    onClose();
    if (onNavigate !== undefined) {
      onNavigate(hit.target.section);
    } else {
      window.location.hash = hit.target.section === '' ? '/' : `/${hit.target.section}`;
    }
  };

  const toggleMode = (nextMode: 'create' | 'search'): void => {
    setError(null);
    if (nextMode === mode) return;
    if (nextMode === 'search') {
      if (smartLine.trim() !== '') {
        setSearchQuery(smartLine.replace(/^\s*\?+\s*/, ''));
      }
      setMode('search');
    } else {
      if (smartLine.trimStart().startsWith('?')) {
        setSmartLine(smartLine.replace(/^\s*\?+\s*/, ''));
      }
      setMode('create');
    }
    window.setTimeout(() => smartRef.current?.focus(), 0);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        setMode((prev) => {
          const next = prev === 'create' ? 'search' : 'create';
          if (next === 'search' && smartRef.current) {
            const raw = smartRef.current.value.trim();
            if (raw !== '') setSearchQuery(raw.replace(/^\?+\s*/, ''));
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  useEffect(() => {
    smartRef.current?.focus();
  }, []);

  const switchTab = (next: HubTab): void => {
    setTab(next);
    setError(null);
    if (next === 'shift') setAmount(lastShift.amountText);
    else if (next === 'expense' || next === 'income_transfer' || next === 'wish') setAmount('');
  };

  // Умная строка сверху (по Enter)
  const submitSmartLine = async (event: Event): Promise<void> => {
    event.preventDefault();
    const raw = smartLine.trim();
    if (raw === '' || busy) return;
    const parsed = parseQuickLine(raw);
    if (parsed.kind === 'empty') return;
    if (parsed.kind === 'invalid') {
      setError(parsed.message);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      let res: CaptureResult;
      let undo: (() => void) | undefined;

      switch (parsed.kind) {
        case 'shift':
          res = await money.capture({
            kind: 'shift',
            day: today,
            amountText: parsed.amountText,
            hoursText: lastShift.hoursText,
          });
          if (res.ok && res.movementId !== undefined) {
            const mvId = res.movementId;
            undo = () => void money.deleteMovement(mvId);
          }
          break;
        case 'expense':
          res = await money.capture({
            kind: 'expense',
            day: today,
            amountText: parsed.amountText,
            category: parsed.category,
            note: parsed.note,
          });
          if (res.ok && res.movementId !== undefined) {
            const mvId = res.movementId;
            undo = () => void money.deleteMovement(mvId);
          }
          break;
        case 'jp':
          addJpMinutes(set, today, parsed.minutes, jpType, data.habitItems);
          res = { ok: true, message: `Японский: +${parsed.minutes} мин записано` };
          undo = () => addJpMinutes(set, today, -parsed.minutes, undefined, data.habitItems);
          break;
        case 'wish': {
          const wId = addWish(set, parsed.text, parsed.priceText);
          res = { ok: true, message: 'Хотелка отправлена в карантин 72ч' };
          if (wId !== '') undo = () => removeWish(set, wId);
          break;
        }
        case 'link': {
          const prevInbox = data.inbox;
          appendInbox(set, parsed.text);
          res = { ok: true, message: 'Ссылка сохранена в блокнот' };
          undo = () => set('inbox', prevInbox);
          break;
        }
        case 'task': {
          const tId = addTaskReturningId(set, 'tasks', parsed.text, null);
          res = { ok: true, message: 'Задача добавлена' };
          if (tId !== '') undo = () => removeTask(set, 'tasks', tId);
          break;
        }
      }

      if (res.ok) {
        onClose();
        onDone(res.message, undo);
      } else {
        setError(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  // Live-подсказки
  const parsedAmount = parseNum(amount);
  const parsedHours = parseNum(hours);
  const shiftHourlyLive =
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    Number.isFinite(parsedHours) &&
    parsedHours > 0
      ? Math.round(parsedAmount / parsedHours)
      : null;

  const liveJpy =
    Number.isFinite(parsedAmount) && parsedAmount > 0 && rateRubPerJpy > 0
      ? Math.round(parsedAmount / rateRubPerJpy)
      : null;

  const wishShiftsLive =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? (parsedAmount / avgShiftRub).toFixed(1).replace('.0', '')
      : null;

  const currentMicro: LowEnergyAction | undefined =
    lowEnergyActions[microIdx % lowEnergyActions.length];

  const submitForm = async (event: Event): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setError(null);

    if (tab === 'shift' || tab === 'expense' || tab === 'income_transfer') {
      const amountText = squash(amount);
      if (!AMOUNT_RE.test(amountText)) {
        setError('Введите сумму, например 5000 или 350.');
        return;
      }
      setBusy(true);
      try {
        let res: CaptureResult;
        if (tab === 'shift') {
          const hoursText = squash(hours);
          if (!HOURS_RE.test(hoursText)) {
            setError('Укажите часы смены, например 12.');
            setBusy(false);
            return;
          }
          res = await money.capture({
            kind: 'shift',
            day,
            amountText,
            hoursText,
            note: note.trim() || undefined,
          });
        } else if (tab === 'expense') {
          res = await money.capture({
            kind: 'expense',
            day,
            amountText,
            category,
            note: note.trim(),
          });
        } else if (incomeSub === 'income') {
          res = await money.capture({
            kind: 'income',
            day,
            amountText,
            note: note.trim() || 'Доход',
          });
        } else if (incomeSub === 'repayment') {
          res = await money.capture({
            kind: 'repayment',
            day,
            amountText,
            note: note.trim() || undefined,
          });
        } else {
          const jpyEst = liveJpy !== null && liveJpy > 0 ? String(liveJpy) : undefined;
          res = await money.capture({
            kind: 'transfer',
            day,
            amountText,
            toJpyText: jpyEst,
            note: note.trim() || 'В копилку Японии',
          });
        }

        if (!res.ok) {
          setError(res.message);
          return;
        }
        const mvId = res.movementId;
        onClose();
        onDone(res.message, mvId !== undefined ? () => void money.deleteMovement(mvId) : undefined);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (tab === 'todo') {
      const clean = text.trim();
      if (clean === '') {
        setError('Опишите задачу.');
        return;
      }
      const dueVal = due === '' ? null : due;
      const tId = addTaskReturningId(set, taskTarget, clean, dueVal);
      onClose();
      onDone(
        taskTarget === 'study' ? 'Учебная задача добавлена' : 'Личная задача добавлена',
        tId !== '' ? () => removeTask(set, taskTarget, tId) : undefined,
      );
      return;
    }

    if (tab === 'jp') {
      const wordsDelta = jpAddWords ? 10 : 0;
      const kanjiDelta = jpAddKanji ? 5 : 0;
      addJpMinutes(set, today, jpMins, jpType, data.habitItems);
      if (wordsDelta > 0) bumpJpVocab(set, 'words', wordsDelta);
      if (kanjiDelta > 0) bumpJpVocab(set, 'kanji', kanjiDelta);
      const parts = [`+${jpMins}м`];
      if (wordsDelta > 0) parts.push(`+${wordsDelta} слов`);
      if (kanjiDelta > 0) parts.push(`+${kanjiDelta} кандзи`);
      onClose();
      onDone(`Японский: ${parts.join(' · ')}`, () => {
        addJpMinutes(set, today, -jpMins, undefined, data.habitItems);
        if (wordsDelta > 0) bumpJpVocab(set, 'words', -wordsDelta);
        if (kanjiDelta > 0) bumpJpVocab(set, 'kanji', -kanjiDelta);
      });
      return;
    }

    if (tab === 'note_list') {
      const clean = text.trim();
      if (clean === '') {
        setError('Введите текст заметки или название элемента списка.');
        return;
      }
      if (noteTarget === 'inbox') {
        const prevInbox = data.inbox;
        appendInbox(set, clean);
        onClose();
        onDone('Сохранено в быстрый блокнот', () => set('inbox', prevInbox));
      } else {
        const listObj = data.lists.find((l) => l.id === noteTarget);
        addListEntry(set, noteTarget, clean, listNoteMeta.trim());
        onClose();
        onDone(`Добавлено в список «${listObj?.title ?? 'Коллекция'}»`);
      }
      return;
    }

    if (tab === 'wish') {
      const clean = text.trim();
      if (clean === '') {
        setError('Что хочется купить?');
        return;
      }
      const price = squash(amount);
      if (price !== '' && !AMOUNT_RE.test(price)) {
        setError('Цена: число, например 4500.');
        return;
      }
      const wId = addWish(set, clean, price);
      onClose();
      onDone(
        'Отправлено в карантин на 72 часа',
        wId !== '' ? () => removeWish(set, wId) : undefined,
      );
      return;
    }

    if (tab === 'focus') {
      const modeVal: 'jp' | 'net' | 'focus' =
        focusTag === 'JP' ? 'jp' : focusTag === '.NET' ? 'net' : 'focus';
      startNowTimer(set, focusDur, modeVal);
      onClose();
      onDone(`Таймер запущен: ${focusTag} · ${focusDur}м`);
    }
  };

  const tomorrow = addDays(today, 1);

  return (
    <div class="d-qc" onClick={onClose}>
      <div
        class="d-qc__sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Быстрый хаб действий"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="d-qc__grip" aria-hidden="true" />

        <div class="d-qc__head">
          <div class="d-qc__mode-switch" role="tablist" aria-label="Режим окна">
            <button
              type="button"
              role="tab"
              aria-selected={!effectiveSearchMode}
              class={!effectiveSearchMode ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
              onClick={() => toggleMode('create')}
            >
              Создать
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveSearchMode}
              class={effectiveSearchMode ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
              onClick={() => toggleMode('search')}
            >
              Найти
            </button>
            <span class="d-muted-sm d-only-desktop">? · Alt+S</span>
          </div>
          <button type="button" class="d-sheet__x" aria-label="Закрыть" onClick={onClose}>
            ×
          </button>
        </div>

        {/* Умная строка / Поле глобального поиска */}
        <form
          class="d-qc__smart"
          onSubmit={(event) => {
            if (effectiveSearchMode) {
              event.preventDefault();
              const hit = searchHits[selectedHitIdx] ?? searchHits[0];
              if (hit !== undefined) jumpToResult(hit);
              return;
            }
            void submitSmartLine(event);
          }}
        >
          <input
            ref={smartRef}
            class="d-input d-qc__smart-inp"
            type="text"
            autoComplete="off"
            placeholder={
              effectiveSearchMode
                ? 'Поиск по .NET, Code Review, Японскому, заметкам, задачам и спискам…'
                : 'Быстрый ввод (+5000 смена · 350 кофе · jp 45) или ?запрос для поиска'
            }
            value={mode === 'search' ? searchQuery : smartLine}
            onKeyDown={(e) => {
              if (!effectiveSearchMode || searchHits.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedHitIdx((i) => (i + 1) % searchHits.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedHitIdx((i) => (i - 1 + searchHits.length) % searchHits.length);
              }
            }}
            onInput={(e) => {
              const val = e.currentTarget.value;
              if (mode === 'search') setSearchQuery(val);
              else setSmartLine(val);
            }}
          />
          <button
            type="submit"
            class="d-btn d-btn--sm d-btn--primary"
            disabled={
              effectiveSearchMode
                ? searchHits.length === 0
                : busy || smartLine.trim() === ''
            }
          >
            ↵
          </button>
        </form>

        {effectiveSearchMode ? (
          <div class="d-qc__body d-qc__search-body">
            {activeQuery.trim() === '' ? (
              <p class="d-empty">
                Начните печатать — мгновенный поиск ищет сразу по 186+ карточкам `.NET`, 16 кейсам
                `Code Review`, колоде `日本語`, `Markdown`-заметкам, задачам и коллекциям.
              </p>
            ) : searchHits.length === 0 ? (
              <p class="d-empty">Ничего не найдено по запросу «{activeQuery.trim()}».</p>
            ) : (
              <ul class="d-list d-qc__results" role="listbox" aria-label="Результаты поиска">
                {searchHits.map((hit, idx) => (
                  <li key={hit.uid}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={idx === selectedHitIdx}
                      class={
                        idx === selectedHitIdx
                          ? 'd-qc__hit is-active'
                          : 'd-qc__hit'
                      }
                      onMouseEnter={() => setSelectedHitIdx(idx)}
                      onClick={() => jumpToResult(hit)}
                    >
                      <div class="d-row-between">
                        <span class="d-tag">{hit.badge}</span>
                        <span class="d-muted-sm">Перейти →</span>
                      </div>
                      <div class="d-qc__hit-title">{hit.title}</div>
                      {hit.snippet !== '' ? (
                        <div class="d-qc__hit-sub">{hit.snippet}</div>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
        {/* Чипы 8 быстрых сценариев */}
        <div class="d-strip d-qc__tabs" role="tablist" aria-label="Сценарии записи">
          {HUB_TABS.map((t) => (
            <button
              type="button"
              role="tab"
              key={t.id}
              class={tab === t.id ? 'd-chip is-on' : 'd-chip'}
              aria-selected={tab === t.id}
              onClick={() => switchTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form class="d-qc__body" onSubmit={submitForm}>
          {/* 1. + Смена */}
          {tab === 'shift' ? (
            <>
              <div class="d-grid-2">
                <label class="d-field">
                  <span class="d-field__label">
                    Сумма смены, ₽
                    {shiftHourlyLive !== null ? (
                      <strong class="d-field__live is-pos d-num">≈ {shiftHourlyLive} ₽/ч</strong>
                    ) : null}
                  </span>
                  <input
                    class="d-input d-input--amount d-num"
                    type="text"
                    inputMode="decimal"
                    placeholder="5000"
                    value={amount}
                    onInput={(e) => setAmount(e.currentTarget.value)}
                  />
                </label>
                <label class="d-field">
                  <span class="d-field__label">Часы</span>
                  <input
                    class="d-input d-input--amount d-num"
                    type="text"
                    inputMode="decimal"
                    placeholder="12"
                    value={hours}
                    onInput={(e) => setHours(e.currentTarget.value)}
                  />
                </label>
              </div>
              <div class="d-grid-2">
                <label class="d-field">
                  <span class="d-field__label">Подпись</span>
                  <input
                    class="d-input"
                    type="text"
                    maxLength={60}
                    placeholder="Смена Ozon"
                    value={note}
                    onInput={(e) => setNote(e.currentTarget.value)}
                  />
                </label>
                <div class="d-field">
                  <span class="d-field__label">День</span>
                  <DateField
                    value={day}
                    today={today}
                    max={today}
                    quickYesterday
                    onChange={(v) => {
                      if (v !== '') setDay(v);
                    }}
                  />
                </div>
              </div>
            </>
          ) : null}

          {/* 2. − Расход */}
          {tab === 'expense' ? (
            <>
              <label class="d-field">
                <span class="d-field__label">Сумма расхода, ₽</span>
                <input
                  class="d-input d-input--amount d-num"
                  type="text"
                  inputMode="decimal"
                  placeholder="350"
                  value={amount}
                  onInput={(e) => setAmount(e.currentTarget.value)}
                />
              </label>
              <div class="d-field">
                <span class="d-field__label">Категория в 1 тап</span>
                <div class="d-cats" role="group" aria-label="Категория">
                  {CATEGORIES.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      class={category === c.id ? 'd-cat is-on' : 'd-cat'}
                      aria-pressed={category === c.id}
                      onClick={() => setCategory(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
              <div class="d-grid-2">
                <label class="d-field">
                  <span class="d-field__label">Заметка</span>
                  <input
                    class="d-input"
                    type="text"
                    maxLength={80}
                    placeholder="Кофе, продукты, автобус"
                    value={note}
                    onInput={(e) => setNote(e.currentTarget.value)}
                  />
                </label>
                <div class="d-field">
                  <span class="d-field__label">День</span>
                  <DateField
                    value={day}
                    today={today}
                    max={today}
                    quickYesterday
                    onChange={(v) => {
                      if (v !== '') setDay(v);
                    }}
                  />
                </div>
              </div>
            </>
          ) : null}

          {/* 3. + Доход / Перевод в копилку ¥ */}
          {tab === 'income_transfer' ? (
            <>
              <div class="d-cats">
                <button
                  type="button"
                  class={incomeSub === 'income' ? 'd-cat is-on' : 'd-cat'}
                  onClick={() => setIncomeSub('income')}
                >
                  + Доход на карту
                </button>
                <button
                  type="button"
                  class={incomeSub === 'transfer' ? 'd-cat is-on' : 'd-cat'}
                  onClick={() => setIncomeSub('transfer')}
                >
                  → В копилку Японии (¥)
                </button>
                <button
                  type="button"
                  class={incomeSub === 'repayment' ? 'd-cat is-on' : 'd-cat'}
                  onClick={() => setIncomeSub('repayment')}
                >
                  → Погашение долга
                </button>
              </div>
              <label class="d-field">
                <span class="d-field__label">
                  Сумма, ₽
                  {incomeSub === 'transfer' && liveJpy !== null ? (
                    <strong class="d-field__live is-acc d-num">
                      ≈ ¥{liveJpy.toLocaleString('ru-RU')} по {rateRubPerJpy.toFixed(2).replace('.', ',')} ₽/¥
                    </strong>
                  ) : null}
                </span>
                <input
                  class="d-input d-input--amount d-num"
                  type="text"
                  inputMode="decimal"
                  placeholder={incomeSub === 'transfer' ? '15000' : '25000'}
                  value={amount}
                  onInput={(e) => setAmount(e.currentTarget.value)}
                />
              </label>
              <div class="d-grid-2">
                <label class="d-field">
                  <span class="d-field__label">Комментарий</span>
                  <input
                    class="d-input"
                    type="text"
                    maxLength={80}
                    placeholder={incomeSub === 'transfer' ? 'Покупка иен' : 'ЗП / возврат / фриланс'}
                    value={note}
                    onInput={(e) => setNote(e.currentTarget.value)}
                  />
                </label>
                <div class="d-field">
                  <span class="d-field__label">День</span>
                  <DateField
                    value={day}
                    today={today}
                    max={today}
                    quickYesterday
                    onChange={(v) => {
                      if (v !== '') setDay(v);
                    }}
                  />
                </div>
              </div>
            </>
          ) : null}

          {/* 4. Задача (Личная / Учёба + Сегодня / Завтра / Дата) */}
          {tab === 'todo' ? (
            <>
              <div class="d-cats">
                <button
                  type="button"
                  class={taskTarget === 'tasks' ? 'd-cat is-on' : 'd-cat'}
                  onClick={() => setTaskTarget('tasks')}
                >
                  Личная задача
                </button>
                <button
                  type="button"
                  class={taskTarget === 'study' ? 'd-cat is-on' : 'd-cat'}
                  onClick={() => setTaskTarget('study')}
                >
                  Учёба (Школа 21 / колледж)
                </button>
              </div>
              <label class="d-field">
                <span class="d-field__label">Что сделать</span>
                <input
                  class="d-input"
                  type="text"
                  maxLength={140}
                  placeholder="Например: сдать CRUD №2 или забрать справку"
                  value={text}
                  onInput={(e) => setText(e.currentTarget.value)}
                />
              </label>
              <div class="d-field">
                <span class="d-field__label">Срок</span>
                <div class="d-cats d-mb-6">
                  <button
                    type="button"
                    class={due === today ? 'd-cat is-on' : 'd-cat'}
                    onClick={() => setDue(today)}
                  >
                    Сегодня
                  </button>
                  <button
                    type="button"
                    class={due === tomorrow ? 'd-cat is-on' : 'd-cat'}
                    onClick={() => setDue(tomorrow)}
                  >
                    Завтра
                  </button>
                  <button
                    type="button"
                    class={due === '' ? 'd-cat is-on' : 'd-cat'}
                    onClick={() => setDue('')}
                  >
                    Без срока
                  </button>
                </div>
                <DateField
                  value={due}
                  today={today}
                  allowEmpty
                  placeholder="Выбрать дату"
                  onChange={(v) => setDue(v)}
                />
              </div>
            </>
          ) : null}

          {/* 5. Японский (+15/+30/+45/+60м + тип + слова/кандзи) */}
          {tab === 'jp' ? (
            <>
              <div class="d-field">
                <span class="d-field__label">Длительность сессии</span>
                <div class="d-cats">
                  {([15, 30, 45, 60] as const).map((m) => (
                    <button
                      type="button"
                      key={m}
                      class={jpMins === m ? 'd-cat is-on d-num' : 'd-cat d-num'}
                      onClick={() => setJpMins(m)}
                    >
                      {m === 60 ? '+1 ч' : `+${m} м`}
                    </button>
                  ))}
                </div>
              </div>
              <div class="d-field">
                <span class="d-field__label">Тип практики</span>
                <div class="d-cats">
                  {JP_TYPES.map((tp) => (
                    <button
                      type="button"
                      key={tp.id}
                      class={jpType === tp.id ? 'd-cat is-on' : 'd-cat'}
                      onClick={() => setJpType(tp.id)}
                    >
                      {tp.label}
                    </button>
                  ))}
                </div>
              </div>
              <div class="d-field">
                <span class="d-field__label">Прогресс словаря (по желанию)</span>
                <div class="d-cats">
                  <button
                    type="button"
                    class={jpAddWords ? 'd-cat is-on d-num' : 'd-cat d-num'}
                    aria-pressed={jpAddWords}
                    onClick={() => setJpAddWords((v) => !v)}
                  >
                    +10 слов
                  </button>
                  <button
                    type="button"
                    class={jpAddKanji ? 'd-cat is-on d-num' : 'd-cat d-num'}
                    aria-pressed={jpAddKanji}
                    onClick={() => setJpAddKanji((v) => !v)}
                  >
                    +5 кандзи
                  </button>
                </div>
              </div>
            </>
          ) : null}

          {/* 6. Заметка / Список */}
          {tab === 'note_list' ? (
            <>
              <div class="d-field">
                <span class="d-field__label">Куда сохранить</span>
                <div class="d-strip">
                  <button
                    type="button"
                    class={noteTarget === 'inbox' ? 'd-cat is-on' : 'd-cat'}
                    onClick={() => setNoteTarget('inbox')}
                  >
                    Быстрый блокнот
                  </button>
                  {data.lists.map((l) => (
                    <button
                      type="button"
                      key={l.id}
                      class={noteTarget === l.id ? 'd-cat is-on' : 'd-cat'}
                      onClick={() => setNoteTarget(l.id)}
                    >
                      {l.title}
                    </button>
                  ))}
                </div>
              </div>
              <label class="d-field">
                <span class="d-field__label">
                  {noteTarget === 'inbox' ? 'Мысль, ссылка или черновик' : 'Название в коллекцию'}
                </span>
                <input
                  class="d-input"
                  type="text"
                  maxLength={200}
                  placeholder={
                    noteTarget === 'inbox'
                      ? 'Записать в блокнот…'
                      : 'Например: Yotsuba&! том 1 / Steins;Gate'
                  }
                  value={text}
                  onInput={(e) => setText(e.currentTarget.value)}
                />
              </label>
              {noteTarget !== 'inbox' ? (
                <label class="d-field">
                  <span class="d-field__label">Тег, автор или пометка (необязательно)</span>
                  <input
                    class="d-input"
                    type="text"
                    maxLength={100}
                    placeholder="Тег, автор или цена"
                    value={listNoteMeta}
                    onInput={(e) => setListNoteMeta(e.currentTarget.value)}
                  />
                </label>
              ) : null}
            </>
          ) : null}

          {/* 7. Хотелка 72ч */}
          {tab === 'wish' ? (
            <>
              <label class="d-field">
                <span class="d-field__label">Что хочется купить</span>
                <input
                  class="d-input"
                  type="text"
                  maxLength={120}
                  placeholder="Например: наушники, картридж 3DS"
                  value={text}
                  onInput={(e) => setText(e.currentTarget.value)}
                />
              </label>
              <label class="d-field">
                <span class="d-field__label">
                  Цена, ₽
                  {wishShiftsLive !== null ? (
                    <strong class="d-field__live is-acc d-num">
                      ≈ {wishShiftsLive} смен (по {avgShiftRub.toLocaleString('ru-RU')} ₽)
                    </strong>
                  ) : null}
                </span>
                <input
                  class="d-input d-input--amount d-num"
                  type="text"
                  inputMode="decimal"
                  placeholder="4500"
                  value={amount}
                  onInput={(e) => setAmount(e.currentTarget.value)}
                />
              </label>
            </>
          ) : null}

          {/* 8. Фокус / Мало сил */}
          {tab === 'focus' ? (
            <>
              <div class="d-field">
                <span class="d-field__label">Таймер глубокого фокуса</span>
                <div class="d-cats">
                  {(['JP', '.NET', 'Фокус'] as const).map((tg) => (
                    <button
                      type="button"
                      key={tg}
                      class={focusTag === tg ? 'd-cat is-on' : 'd-cat'}
                      onClick={() => setFocusTag(tg)}
                    >
                      {tg}
                    </button>
                  ))}
                  {([25, 45] as const).map((m) => (
                    <button
                      type="button"
                      key={m}
                      class={focusDur === m ? 'd-cat is-on d-num' : 'd-cat d-num'}
                      onClick={() => setFocusDur(m)}
                    >
                      {m} мин
                    </button>
                  ))}
                </div>
              </div>

              {currentMicro !== undefined ? (
                <div class="d-micro-box">
                  <div class="d-row-between">
                    <span class="d-field__label">
                      Мало сил после смены ({currentMicro.mins}м · {currentMicro.tag})
                    </span>
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => setMicroIdx((i) => i + 1)}
                    >
                      Другой шаг ↻
                    </button>
                  </div>
                  <p class="d-micro-box__title">{currentMicro.title}</p>
                  <p class="d-muted-sm">{currentMicro.hint}</p>
                  <div class="d-row-end d-mt-8">
                    <button
                      type="button"
                      class="d-btn d-btn--sm d-btn--primary"
                      onClick={() => {
                        const tId = addTaskReturningId(set, 'tasks', currentMicro.title, today);
                        if (tId !== '') patchNow(set, { pinned: tId });
                        const modeVal: 'jp' | 'net' | 'focus' =
                          currentMicro.tag === 'JP'
                            ? 'jp'
                            : currentMicro.tag === '.NET'
                              ? 'net'
                              : 'focus';
                        startNowTimer(set, currentMicro.mins, modeVal);
                        onClose();
                        onDone(`Микро-шаг в фокусе (${currentMicro.mins}м)`);
                      }}
                    >
                      Взять на {currentMicro.mins}м
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {error !== null ? (
            <p class="d-error" role="alert">
              {error}
            </p>
          ) : null}

          <div class="d-qc__actions">
            <button type="button" class="d-btn" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" class="d-btn d-btn--primary" disabled={busy}>
              {tab === 'focus' ? `Старт ${focusDur}м` : 'Записать'}
            </button>
          </div>
        </form>
          </>
        )}
      </div>
    </div>
  );
}
