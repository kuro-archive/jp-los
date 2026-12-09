import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { lowEnergyActions, type LowEnergyAction } from '../../data/plan';
import { Button, IconButton, Modal } from '../system';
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
import './command-center.css';

export type HubTab =
  | 'expense'
  | 'shift'
  | 'income_transfer'
  | 'jp'
  | 'todo'
  | 'note_list'
  | 'wish'
  | 'focus';

interface HubDef {
  readonly id: HubTab;
  readonly label: string;
}

const HUB_TABS: readonly HubDef[] = [
  { id: 'expense', label: '− Расход' },
  { id: 'shift', label: '+ Смена' },
  { id: 'income_transfer', label: '→ Копилка ¥ / Доход' },
  { id: 'jp', label: '語 Японский' },
  { id: 'todo', label: 'Задача' },
  { id: 'note_list', label: 'Заметка / Список' },
  { id: 'wish', label: 'Карантин 72ч' },
  { id: 'focus', label: 'Таймер' },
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
const JPY_INT_RE = /^\d+$/;
const HOURS_RE = /^\d+(?:[.,]\d)?$/;
const squash = (v: string): string => v.replace(/[\s\u00a0]/g, '');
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
  const [customJpy, setCustomJpy] = useState('');
  const [hours, setHours] = useState(lastShift.hoursText);
  const [category, setCategory] = useState<CaptureCategory>('groceries');
  const [incomeSub, setIncomeSub] = useState<'income' | 'transfer'>(
    initialKind === 'income' ? 'income' : 'transfer',
  );
  const [note, setNote] = useState('');
  const [day, setDay] = useState<Ymd>(initialDay > today ? today : initialDay);

  // Задача
  const [taskTarget, setTaskTarget] = useState<'tasks' | 'study'>('tasks');
  const [text, setText] = useState('');
  const [due, setDue] = useState<string>(initialDay > today ? initialDay : '');

  // Японский
  const [jpMins, setJpMins] = useState<number>(45);
  const [jpCustomMins, setJpCustomMins] = useState<string>('45');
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
    if (nextMode === mode && !(nextMode === 'create' && smartLine.trimStart().startsWith('?'))) {
      return;
    }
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

  const switchTab = (next: HubTab): void => {
    setTab(next);
    setError(null);
    if (next === 'shift') {
      setAmount(lastShift.amountText);
    } else if (next === 'expense' || next === 'income_transfer' || next === 'wish') {
      setAmount('');
      setCustomJpy('');
    }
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

  // Live-подсказки и расчёт валюты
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

  const customJpyClean = squash(customJpy);
  const effectiveJpy =
    customJpyClean !== '' && JPY_INT_RE.test(customJpyClean)
      ? Number(customJpyClean)
      : liveJpy;
  const effectiveTransferRate =
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    effectiveJpy !== null &&
    effectiveJpy > 0
      ? (parsedAmount / effectiveJpy).toFixed(4).replace('.', ',')
      : rateRubPerJpy.toFixed(2).replace('.', ',');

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
        setError('Введите сумму в рублях, например 5000 или 350.');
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
        } else {
          if (customJpyClean !== '' && (!JPY_INT_RE.test(customJpyClean) || Number(customJpyClean) <= 0)) {
            setError('Сумма зачисления в ¥ должна быть целым положительным числом.');
            setBusy(false);
            return;
          }
          const jpyTarget =
            customJpyClean !== ''
              ? customJpyClean
              : liveJpy !== null && liveJpy > 0
                ? String(liveJpy)
                : undefined;
          res = await money.capture({
            kind: 'transfer',
            day,
            amountText,
            toJpyText: jpyTarget,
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
      const minsVal = Math.round(Number(jpCustomMins.replace(',', '.')) || jpMins);
      if (!Number.isFinite(minsVal) || minsVal <= 0 || minsVal > 720) {
        setError('Укажите длительность сессии от 1 до 720 минут.');
        return;
      }
      const wordsDelta = jpAddWords ? 10 : 0;
      const kanjiDelta = jpAddKanji ? 5 : 0;
      addJpMinutes(set, today, minsVal, jpType, data.habitItems);
      if (wordsDelta > 0) bumpJpVocab(set, 'words', wordsDelta);
      if (kanjiDelta > 0) bumpJpVocab(set, 'kanji', kanjiDelta);
      const parts = [`+${minsVal}м`];
      if (wordsDelta > 0) parts.push(`+${wordsDelta} слов`);
      if (kanjiDelta > 0) parts.push(`+${kanjiDelta} кандзи`);
      onClose();
      onDone(`Японский: ${parts.join(' · ')}`, () => {
        addJpMinutes(set, today, -minsVal, undefined, data.habitItems);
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
    <Modal
      open={true}
      onClose={onClose}
      ariaLabel="Быстрый ввод и глобальный поиск"
      initialFocusRef={smartRef}
      size="md"
    >
      <div class="qc-modal-head">
        <div class="d-qc__mode-switch" role="tablist" aria-label="Режим окна">
          <button
            type="button"
            role="tab"
            aria-selected={!effectiveSearchMode}
            class={!effectiveSearchMode ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
            onClick={() => toggleMode('create')}
          >
            Быстрая запись
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveSearchMode}
            class={effectiveSearchMode ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
            onClick={() => toggleMode('search')}
          >
            Поиск
          </button>
          <span class="d-muted-sm d-only-desktop">Tab / ?</span>
        </div>
        <IconButton label="Закрыть окно" size="sm" onClick={onClose}>
          ×
        </IconButton>
      </div>

      {/* Умная командная строка / Глобальный поиск */}
      <form
        class="qc-smart-form"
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
          class="d-input"
          type="text"
          autoComplete="off"
          placeholder={
            effectiveSearchMode
              ? 'Поиск по .NET, Code Review, Японскому, заметкам, задачам и спискам…'
              : 'Команда (+5000 смена · 350 кофе · jp 45 · задача) или ?поиск'
          }
          value={mode === 'search' ? searchQuery : smartLine}
          onKeyDown={(e) => {
            if (
              e.key === 'Tab' &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.altKey &&
              !e.metaKey
            ) {
              e.preventDefault();
              toggleMode(effectiveSearchMode ? 'create' : 'search');
              return;
            }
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
        <Button
          type="submit"
          size="sm"
          variant="primary"
          disabled={
            effectiveSearchMode
              ? searchHits.length === 0
              : busy || smartLine.trim() === ''
          }
        >
          ↵
        </Button>
      </form>

      {effectiveSearchMode ? (
        <div class="d-qc__search-body">
          {activeQuery.trim() === '' ? (
            <p class="d-empty">
              Начните печатать — поиск мгновенно проверяет карточки .NET, кейсы Code Review,
              колоду 日本語, конспекты, задачи и списки.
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
                    class={idx === selectedHitIdx ? 'd-qc__hit is-active' : 'd-qc__hit'}
                    onMouseEnter={() => setSelectedHitIdx(idx)}
                    onClick={() => jumpToResult(hit)}
                  >
                    <div class="d-row-between">
                      <span class="d-tag">{hit.badge}</span>
                      <span class="d-muted-sm">Перейти →</span>
                    </div>
                    <div class="d-qc__hit-title">{hit.title}</div>
                    {hit.snippet !== '' ? <div class="d-qc__hit-sub">{hit.snippet}</div> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <div class="qc-tabs" role="tablist" aria-label="Сценарии записи">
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
            {/* 1. − Расход */}
            {tab === 'expense' ? (
              <>
                <label class="d-field">
                  <span class="d-field__label">Сумма расхода, ₽ (RUB)</span>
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
                  <div class="d-cats" role="group" aria-label="Категория расхода">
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
                      placeholder="Кофе, продукты, транспорт"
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

            {/* 2. + Смена */}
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

            {/* 3. → В копилку Японии (¥) / + Доход */}
            {tab === 'income_transfer' ? (
              <>
                <div class="d-cats">
                  <button
                    type="button"
                    class={incomeSub === 'transfer' ? 'd-cat is-on' : 'd-cat'}
                    onClick={() => setIncomeSub('transfer')}
                  >
                    → В копилку Японии (RUB → JPY)
                  </button>
                  <button
                    type="button"
                    class={incomeSub === 'income' ? 'd-cat is-on' : 'd-cat'}
                    onClick={() => setIncomeSub('income')}
                  >
                    + Доход на карту (RUB)
                  </button>
                </div>

                {incomeSub === 'transfer' ? (
                  <>
                    <div class="d-grid-2">
                      <label class="d-field">
                        <span class="d-field__label">Списание с карты, ₽</span>
                        <input
                          class="d-input d-input--amount d-num"
                          type="text"
                          inputMode="decimal"
                          placeholder="15000"
                          value={amount}
                          onInput={(e) => setAmount(e.currentTarget.value)}
                        />
                      </label>
                      <label class="d-field">
                        <span class="d-field__label">Зачисление в копилку, ¥</span>
                        <input
                          class="d-input d-input--amount d-num"
                          type="text"
                          inputMode="numeric"
                          placeholder={liveJpy !== null ? String(liveJpy) : '20000'}
                          value={customJpy}
                          onInput={(e) => setCustomJpy(e.currentTarget.value)}
                        />
                      </label>
                    </div>
                    <div class="qc-fx-preview">
                      <span>
                        Курс операции: <strong>{effectiveTransferRate} ₽/¥</strong>
                      </span>
                      <span>
                        {effectiveJpy !== null && effectiveJpy > 0
                          ? `К зачислению: +¥${effectiveJpy.toLocaleString('ru-RU')}`
                          : `Базовый курс: ${rateRubPerJpy.toFixed(2).replace('.', ',')} ₽/¥`}
                      </span>
                    </div>
                  </>
                ) : (
                  <label class="d-field">
                    <span class="d-field__label">Сумма дохода, ₽</span>
                    <input
                      class="d-input d-input--amount d-num"
                      type="text"
                      inputMode="decimal"
                      placeholder="25000"
                      value={amount}
                      onInput={(e) => setAmount(e.currentTarget.value)}
                    />
                  </label>
                )}

                <div class="d-grid-2">
                  <label class="d-field">
                    <span class="d-field__label">Комментарий</span>
                    <input
                      class="d-input"
                      type="text"
                      maxLength={80}
                      placeholder={incomeSub === 'transfer' ? 'Покупка иен в копилку' : 'ЗП / возврат / фриланс'}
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

            {/* 4. Японский */}
            {tab === 'jp' ? (
              <>
                <div class="d-field">
                  <span class="d-field__label">Длительность сессии (мин)</span>
                  <div class="d-cats">
                    {([15, 30, 45, 60, 90] as const).map((m) => (
                      <button
                        type="button"
                        key={m}
                        class={Number(jpCustomMins) === m ? 'd-cat is-on d-num' : 'd-cat d-num'}
                        onClick={() => {
                          setJpMins(m);
                          setJpCustomMins(String(m));
                        }}
                      >
                        {m === 60 ? '+1 ч' : m === 90 ? '+1.5 ч' : `+${m} м`}
                      </button>
                    ))}
                    <input
                      class="d-input d-input--sm d-num"
                      style={{ width: '92px' }}
                      type="number"
                      min={1}
                      max={720}
                      aria-label="Свои минуты японского"
                      placeholder="Мин"
                      value={jpCustomMins}
                      onInput={(e) => {
                        const v = e.currentTarget.value;
                        setJpCustomMins(v);
                        const n = Math.round(Number(v));
                        if (Number.isFinite(n) && n > 0) setJpMins(n);
                      }}
                    />
                  </div>
                </div>
                <div class="d-field">
                  <span class="d-field__label">Категория практики</span>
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
                  <span class="d-field__label">Словарь (по желанию)</span>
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

            {/* 5. Задача */}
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
                    Учёба (СПО / Школа 21)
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
                    {data.lists
                      .filter((l) => !l.archived)
                      .map((l) => (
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

            {/* 7. Карантин хотелок 72ч */}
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

            {/* 8. Таймер фокуса / Мало сил */}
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
              <Button variant="secondary" onClick={onClose}>
                Отмена
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                {tab === 'focus' ? `Старт ${focusDur}м` : 'Записать'}
              </Button>
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}
