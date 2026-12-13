import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatMoney } from '../../../domain/money';
import { CardTitle } from '../CardTitle';
import { ConfirmDeleteBtn } from '../ConfirmDeleteBtn';
import type { UiApi } from '../data';
import { addDays, formatShort } from '../dates';
import {
  consumePendingSearchTarget,
  subscribeSearchTarget,
} from '../globalSearch';
import type { Ymd } from '../model';
import type { MoneyLive } from '../money';
import { ActivityHeatmap, type HeatmapEntry } from '../widgets';
import {
  addCustomList,
  addListEntry,
  addNote,
  removeCustomList,
  removeListEntry,
  removeNote,
  toggleArchiveList,
  toggleArchiveProject,
  toggleListEntry,
  updateNote,
} from '../ops';

type ArchiveTab = 'lists' | 'notes' | 'diff';

export interface ArchiveScreenProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly money: MoneyLive;
  readonly onNotify: (msg: string) => void;
}

export function ArchiveScreen({ today, ui, money, onNotify }: ArchiveScreenProps) {
  const { data } = ui;
  const [tab, setTab] = useState<ArchiveTab>('lists');
  const [focusListId, setFocusListId] = useState<string | null>(null);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);

  useEffect(() => {
    const applyTarget = (t: ReturnType<typeof consumePendingSearchTarget>): void => {
      if (!t || t.section !== 'archive') return;
      if (t.subtab === 'diff') {
        setTab('diff');
      } else if (t.kind === 'note') {
        setTab('notes');
        setFocusNoteId(t.id);
      } else if (t.kind === 'list') {
        setTab('lists');
        setFocusListId(t.id);
      }
    };
    applyTarget(consumePendingSearchTarget('archive'));
    return subscribeSearchTarget((t) => {
      if (t.section === 'archive') {
        consumePendingSearchTarget('archive');
        applyTarget(t);
      }
    });
  }, []);

  const activeLists = data.lists.filter((l) => !l.archived);
  const activeNotes = data.notes.filter((n) => !n.archived);

  return (
    <div class="d-stack">
      <div class="d-subtabs" role="tablist" aria-label="Списки, заметки и архив">
        <button
          type="button"
          class={tab === 'lists' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('lists')}
        >
          Коллекции и Списки ({activeLists.length})
        </button>
        <button
          type="button"
          class={tab === 'notes' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('notes')}
        >
          Markdown-заметки и Блокнот ({activeNotes.length})
        </button>
        <button
          type="button"
          class={tab === 'diff' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('diff')}
        >
          Архив и Diff за 7 дней
        </button>
      </div>

      <div key={tab} class="d-view-enter">
        {tab === 'lists' ? (
          <ListsTab ui={ui} onNotify={onNotify} focusListId={focusListId} />
        ) : null}
        {tab === 'notes' ? (
          <NotesTab ui={ui} onNotify={onNotify} focusNoteId={focusNoteId} />
        ) : null}
        {tab === 'diff' ? <ArchiveAndDiffTab today={today} ui={ui} money={money} onNotify={onNotify} /> : null}
      </div>
    </div>
  );
}

/* ---------- 1) Произвольные Коллекции / Списки ---------- */

function ListsTab({
  ui,
  onNotify,
  focusListId,
}: {
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
  readonly focusListId?: string | null;
}) {
  const { data, set } = ui;
  const visible = useMemo(() => data.lists.filter((l) => !l.archived), [data.lists]);
  const [selectedId, setSelectedId] = useState<string>(focusListId ?? visible[0]?.id ?? '');

  useEffect(() => {
    if (focusListId) setSelectedId(focusListId);
  }, [focusListId]);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListIcon, setNewListIcon] = useState('冊');
  const [entryText, setEntryText] = useState('');
  const [entryMeta, setEntryMeta] = useState('');

  const current = visible.find((l) => l.id === selectedId) ?? visible[0] ?? null;

  const createList = (e: Event): void => {
    e.preventDefault();
    if (!newListTitle.trim()) return;
    const id = addCustomList(set, newListTitle, newListIcon);
    if (id) setSelectedId(id);
    setNewListTitle('');
    onNotify('Коллекция создана');
  };

  const createEntry = (e: Event): void => {
    e.preventDefault();
    if (!current || !entryText.trim()) return;
    addListEntry(set, current.id, entryText, entryMeta);
    setEntryText('');
    setEntryMeta('');
  };

  return (
    <div class="d-master-detail">
      <div class="d-stack">
        <section class="d-card">
          <CardTitle mark="集" text="Коллекции и списки" aside={`${visible.length}`} />
          <p class="d-empty">
            Книги, учебники, покупки к вылету, фильмы, игры, идеи и чек-листы.
          </p>
          <ul class="d-list">
            {visible.map((lst) => {
              const done = lst.items.filter((i) => i.done).length;
              return (
                <li key={lst.id}>
                  <button
                    type="button"
                    class={lst.id === current?.id ? 'd-note-item is-on' : 'd-note-item'}
                    onClick={() => setSelectedId(lst.id)}
                  >
                    <span class="d-note-item__title">
                      <span class="d-mark d-mr-6" lang="ja">
                        {lst.icon}
                      </span>
                      {lst.title}
                    </span>
                    <span class="d-note-item__sub d-num">
                      {done}/{lst.items.length} отмечено
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section class="d-card">
          <CardTitle mark="新" text="Новый список" />
          <form class="d-form d-form--col" onSubmit={createList}>
            <div class="d-grid-icon-title">
              <input
                class="d-input d-input--compact"
                type="text"
                maxLength={2}
                value={newListIcon}
                title="Кандзи-маркер (1 знак)"
                onInput={(e) => setNewListIcon(e.currentTarget.value)}
              />
                <input
                class="d-input d-input--compact"
                type="text"
                maxLength={80}
                placeholder="Книги, покупки, идеи"
                value={newListTitle}
                onInput={(e) => setNewListTitle(e.currentTarget.value)}
              />
            </div>
            <button type="submit" class="d-btn d-btn--plus">
              + Создать список
            </button>
          </form>
        </section>
      </div>

      <section class="d-card">
        {current === null ? (
          <p class="d-empty">Создайте список слева.</p>
        ) : (
          <>
            <div class="d-row-between d-mb-12">
              <CardTitle mark={current.icon} text={current.title} extra="d-mb-0" />
              <div class="d-row-end">
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => {
                    toggleArchiveList(set, current.id);
                    onNotify('Список перенесён в архив');
                  }}
                >
                  В архив
                </button>
                <ConfirmDeleteBtn
                  label="Удалить"
                  onConfirm={() => removeCustomList(set, current.id)}
                />
              </div>
            </div>

            <form class="d-grid-step d-mb-12" onSubmit={createEntry}>
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Тег / цена"
                value={entryMeta}
                maxLength={40}
                onInput={(e) => setEntryMeta(e.currentTarget.value)}
              />
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="+ Новый пункт в список"
                value={entryText}
                maxLength={160}
                onInput={(e) => setEntryText(e.currentTarget.value)}
              />
              <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                Добавить
              </button>
            </form>

            {current.items.length === 0 ? (
              <p class="d-empty">Список пока пуст.</p>
            ) : (
              <ul class="d-list">
                {current.items.map((it) => (
                  <li key={it.id} class={it.done ? 'd-task is-done' : 'd-task'}>
                    <label class="d-task__main">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={it.done}
                        onChange={() => toggleListEntry(set, current.id, it.id)}
                      />
                      <span class="d-task__text">
                        <span class="d-task__label">{it.text}</span>
                        {it.meta ? <span class="d-task__due">{it.meta}</span> : null}
                      </span>
                    </label>
                    <button
                      type="button"
                      class="d-task__x"
                      aria-label="Удалить пункт"
                      onClick={() => removeListEntry(set, current.id, it.id)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/* ---------- Простой и безопасный рендер Markdown-lite ---------- */

function renderMarkdownBlocks(md: string) {
  const blocks = md.split(/\n{2,}/);
  return blocks.map((block, idx) => {
    const trimmed = block.trim();
    if (trimmed === '') return null;
    if (trimmed.startsWith('```')) {
      const code = trimmed.replace(/^```[^\n]*\n?/, '').replace(/```$/, '');
      return (
        <pre key={idx} class="d-code-block d-num">
          <code>{code}</code>
        </pre>
      );
    }
    if (trimmed.startsWith('# ')) {
      return (
        <h3 key={idx} class="d-md-h">
          {trimmed.slice(2)}
        </h3>
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h4 key={idx} class="d-md-h2">
          {trimmed.slice(3)}
        </h4>
      );
    }
    const lines = trimmed.split('\n');
    if (lines.every((l) => /^[-*•]\s+/.test(l.trim()))) {
      return (
        <ul key={idx} class="d-md-ul">
          {lines.map((l, i) => (
            <li key={i}>{l.trim().replace(/^[-*•]\s+/, '')}</li>
          ))}
        </ul>
      );
    }
    return (
      <p key={idx} class="d-md-p">
        {trimmed}
      </p>
    );
  });
}

/* ---------- 2) Markdown-заметки + перевод строк из Быстрого блокнота ---------- */

const DEFAULT_NOTE_COLLECTIONS = [
  'Конспекты',
  'Идеи',
  'Япония',
  '.NET',
  'Учёба',
  'Личное',
] as const;

function NotesTab({
  ui,
  onNotify,
  focusNoteId,
}: {
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
  readonly focusNoteId?: string | null;
}) {
  const { data, set } = ui;
  const activeNotes = useMemo(
    () =>
      data.notes
        .filter((n) => !n.archived)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [data.notes],
  );

  const [selected, setSelected] = useState<string | null>(
    focusNoteId ?? activeNotes[0]?.id ?? null,
  );
  const [filter, setFilter] = useState('');
  const [preview, setPreview] = useState(false);
  const [collectionMenuOpen, setCollectionMenuOpen] = useState(false);
  const comboRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (focusNoteId) {
      setFilter('');
      setSelected(focusNoteId);
    }
  }, [focusNoteId]);

  useEffect(() => {
    if (!collectionMenuOpen) return;
    const onPointerDown = (e: PointerEvent): void => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setCollectionMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setCollectionMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [collectionMenuOpen]);

  const collections = useMemo(
    () =>
      Array.from(new Set(activeNotes.map((n) => n.collection).filter((c) => c !== ''))).sort(),
    [activeNotes],
  );

  const collectionChoices = useMemo(() => {
    const seen = new Set<string>(collections);
    const merged = [...collections];
    for (const preset of DEFAULT_NOTE_COLLECTIONS) {
      if (!seen.has(preset)) {
        seen.add(preset);
        merged.push(preset);
      }
    }
    return merged;
  }, [collections]);

  // Если выбранная коллекция исчезла (последняя заметка удалена/переименована) — фильтр не «залипает».
  const activeFilter = filter !== '' && collections.includes(filter) ? filter : '';
  const visible = activeNotes.filter((n) => activeFilter === '' || n.collection === activeFilter);
  const current = activeNotes.find((n) => n.id === selected) ?? visible[0] ?? null;

  const inboxLines = useMemo(
    () =>
      data.inbox
        .split('\n')
        .map((line, index) => ({ index, text: line.trim() }))
        .filter((x) => x.text !== ''),
    [data.inbox],
  );

  const convertInboxLineToNote = (lineIndex: number, lineText: string): void => {
    const id = addNote(set, {
      title: lineText.slice(0, 70),
      body: lineText,
      collection: 'Из блокнота',
    });
    const rawLines = data.inbox.split('\n');
    rawLines.splice(lineIndex, 1);
    set('inbox', rawLines.join('\n'));
    setSelected(id);
    setPreview(false);
    onNotify('Строка из блокнота переведена в заметку');
  };

  const convertAllInboxToNote = (): void => {
    if (!data.inbox.trim()) return;
    const firstLine = data.inbox.trim().split('\n')[0] ?? 'Из быстрого блокнота';
    const id = addNote(set, {
      title: firstLine.slice(0, 70),
      body: data.inbox.trim(),
      collection: 'Из блокнота',
    });
    set('inbox', '');
    setSelected(id);
    onNotify('Весь быстрый блокнот сохранён отдельной заметкой');
  };

  return (
    <div class="d-master-detail">
      <div class="d-stack">
        <section class="d-card">
          <CardTitle mark="文" text="Заметки" aside={String(activeNotes.length)} />
          <button
            type="button"
            class="d-btn d-btn--plus d-notes__new"
            onClick={() => {
              setFilter('');
              setSelected(addNote(set));
              setPreview(false);
            }}
          >
            + Новая заметка
          </button>

          {collections.length > 0 ? (
            <div class="d-cats" role="group" aria-label="Коллекции заметок">
              <button
                type="button"
                class={activeFilter === '' ? 'd-cat d-cat--xs is-on' : 'd-cat d-cat--xs'}
                onClick={() => setFilter('')}
              >
                Все
              </button>
              {collections.map((c) => (
                <button
                  type="button"
                  key={c}
                  class={activeFilter === c ? 'd-cat d-cat--xs is-on' : 'd-cat d-cat--xs'}
                  onClick={() => setFilter(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          ) : null}

          {visible.length === 0 ? (
            <p class="d-empty">{activeNotes.length === 0 ? 'Заметок пока нет — создайте первую или переведите строку из блокнота.' : 'В этой коллекции нет заметок.'}</p>
          ) : (
            <ul class="d-list">
              {visible.map((note) => (
                <li key={note.id}>
                  <button
                    type="button"
                    class={note.id === current?.id ? 'd-note-item is-on' : 'd-note-item'}
                    onClick={() => setSelected(note.id)}
                  >
                    <span class="d-note-item__title">
                      {note.title === '' ? 'Без названия' : note.title}
                    </span>
                    {note.collection !== '' ? (
                      <span class="d-note-item__sub">{note.collection}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Интеграция с Быстрым блокнотом главной */}
        <section class="d-card">
          <div class="d-row-between d-mb-12">
            <CardTitle mark="録" text="Строки из Быстрого блокнота" extra="d-mb-0" />
            {inboxLines.length > 0 ? (
              <button type="button" class="d-link-btn" onClick={convertAllInboxToNote}>
                Всё в 1 заметку →
              </button>
            ) : null}
          </div>
          {inboxLines.length === 0 ? (
            <p class="d-empty">Быстрый блокнот на главной сейчас пуст.</p>
          ) : (
            <ul class="d-list">
              {inboxLines.map((ln) => (
                <li key={ln.index} class="d-list__row">
                  <span class="d-dates__label">{ln.text}</span>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => convertInboxLineToNote(ln.index, ln.text)}
                  >
                    → В заметку
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section class="d-card d-note-pane">
        {current === null ? (
          <div class="d-note-empty">
            <span class="d-note-empty__seal" lang="ja" aria-hidden="true">
              文
            </span>
            <h3 class="d-note-empty__title">Конспекты и черновики в Markdown</h3>
            <p class="d-note-empty__sub">
              Записывайте инженерные разборы .NET, грамматику японского, заметки к поездке или переводите сюда быстрые строки с главной.
            </p>
            <button
              type="button"
              class="d-btn d-btn--primary d-note-empty__cta"
              onClick={() => {
                setSelected(addNote(set));
                setPreview(false);
              }}
            >
              + Создать первую заметку
            </button>
          </div>
        ) : (
          <div class="d-form d-form--col">
            <div class="d-row-between">
              <div class="d-seg d-seg--sm">
                <button
                  type="button"
                  class={!preview ? 'is-on' : ''}
                  onClick={() => setPreview(false)}
                >
                  Редактор
                </button>
                <button
                  type="button"
                  class={preview ? 'is-on' : ''}
                  onClick={() => setPreview(true)}
                >
                  Markdown чтение
                </button>
              </div>
              <div class="d-row-end">
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => {
                    updateNote(set, current.id, { archived: true });
                    onNotify('Заметка перенесена в архив');
                  }}
                >
                  В архив
                </button>
                <ConfirmDeleteBtn
                  label="Удалить"
                  onConfirm={() => {
                    removeNote(set, current.id);
                    setSelected(null);
                  }}
                />
              </div>
            </div>

            {preview ? (
              <div class="d-md-view">
                <h2 class="d-title d-mb-8">
                  {current.title || 'Без названия'}
                </h2>
                {current.collection ? (
                  <p class="d-muted-sm d-mb-12">Коллекция: {current.collection}</p>
                ) : null}
                {current.body.trim() === '' ? (
                  <p class="d-empty">Пустая заметка.</p>
                ) : (
                  renderMarkdownBlocks(current.body)
                )}
              </div>
            ) : (
              <>
                <div class="d-grid-2">
                  <input
                    class="d-input d-input--compact"
                    type="text"
                    placeholder="Заголовок заметки"
                    value={current.title}
                    maxLength={120}
                    onInput={(e) =>
                      updateNote(set, current.id, { title: e.currentTarget.value })
                    }
                  />
                  <div class="d-combo" ref={comboRef}>
                    <input
                      class="d-input d-input--compact d-combo__input"
                      type="text"
                      placeholder="Коллекция (Конспекты, Идеи, Япония...)"
                      value={current.collection}
                      maxLength={40}
                      onInput={(e) =>
                        updateNote(set, current.id, { collection: e.currentTarget.value })
                      }
                    />
                    <button
                      type="button"
                      class={collectionMenuOpen ? 'd-combo__toggle is-open' : 'd-combo__toggle'}
                      aria-label="Выбрать коллекцию"
                      aria-expanded={collectionMenuOpen}
                      aria-haspopup="listbox"
                      onClick={() => setCollectionMenuOpen((open) => !open)}
                    >
                      {collectionMenuOpen ? '▴' : '▾'}
                    </button>
                    {collectionMenuOpen ? (
                      <div class="d-combo__menu" role="listbox" aria-label="Коллекции заметок">
                        {collectionChoices.map((choice) => {
                          const isSelected = current.collection === choice;
                          return (
                            <button
                              key={choice}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              class={isSelected ? 'd-combo__item is-on' : 'd-combo__item'}
                              onClick={() => {
                                updateNote(set, current.id, { collection: choice });
                                setCollectionMenuOpen(false);
                              }}
                            >
                              <span>{choice}</span>
                              {isSelected ? <span aria-hidden="true">✓</span> : null}
                            </button>
                          );
                        })}
                        {current.collection !== '' ? (
                          <button
                            type="button"
                            class="d-combo__item d-combo__item--clear"
                            onClick={() => {
                              updateNote(set, current.id, { collection: '' });
                              setCollectionMenuOpen(false);
                            }}
                          >
                            <span>Без коллекции</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
                <DraftTextarea
                  key={current.id}
                  value={current.body}
                  placeholder={'Поддерживается Markdown:\n# Заголовок\n- Список\n```csharp\n// Код\n```'}
                  onCommit={(body) => updateNote(set, current.id, { body })}
                />
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------- 3) Архив и недельная сводка Diff за 7 дней (改善差分) ---------- */

function ArchiveAndDiffTab({
  today,
  ui,
  money,
  onNotify,
}: {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly money: MoneyLive;
  readonly onNotify: (msg: string) => void;
}) {
  const { data, set } = ui;
  const start7 = addDays(today, -6);

  const diff7 = useMemo(() => {
    let jpMins = 0;
    let focusMins = 0;
    let rhythmDays = 0;
    const totalHabits = Math.max(1, data.habitItems.length);
    const dayBars: Array<{
      readonly day: Ymd;
      readonly jp: number;
      readonly habitsCount: number;
      readonly pct: number;
    }> = [];

    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      const jp = data.jpLog[d] ?? 0;
      const focus = data.focus[d] ?? 0;
      const hc = data.habits[d]?.length ?? 0;
      jpMins += jp;
      focusMins += focus;
      if (hc > 0) rhythmDays++;
      dayBars.push({
        day: d,
        jp,
        habitsCount: hc,
        pct: Math.min(100, Math.round((hc / totalHabits) * 100)),
      });
    }

    let shiftsCount = 0;
    let shiftsMinor = 0;
    let incomeMinor = 0;
    let expenseMinor = 0;
    let debtPaidMinor = 0;

    if (money.state) {
      for (const mv of Object.values(money.state.movements)) {
        if (mv.del || mv.day < start7 || mv.day > today) continue;
        if (mv.kind === 'in' && mv.category === 'shift') {
          shiftsCount++;
          shiftsMinor += mv.baseAmt;
        } else if (mv.kind === 'in') {
          incomeMinor += mv.baseAmt;
        } else if (mv.kind === 'out') {
          expenseMinor += mv.baseAmt;
        } else if (mv.kind === 'transfer' && mv.category === 'debt-payment') {
          debtPaidMinor += mv.baseAmt;
        }
      }
    }

    const heat12: Record<string, HeatmapEntry> = {};
    for (let i = 83; i >= 0; i--) {
      const d = addDays(today, -i);
      const hc = data.habits[d]?.length ?? 0;
      const jp = data.jpLog[d] ?? 0;
      const foc = data.focus[d] ?? 0;
      const pts = hc * 15 + jp + Math.round(foc / 2);
      if (pts > 0) {
        heat12[d] = {
          value: pts,
          detail: `прив. ${hc}, JP ${jp}м`,
        };
      }
    }

    const netKnown = data.cards.filter((c) => c.deck === 'net' && c.known).length;
    const jpKnown = data.cards.filter((c) => c.deck === 'jp' && c.known).length;

    return {
      jpHours: Math.round((jpMins / 60) * 10) / 10,
      focusHours: Math.round((focusMins / 60) * 10) / 10,
      rhythmDays,
      rhythmPct: Math.round((rhythmDays / 7) * 100),
      dayBars,
      heat12,
      shiftsCount,
      shiftsMinor,
      incomeMinor,
      expenseMinor,
      debtPaidMinor,
      netKnown,
      jpKnown,
    };
  }, [data, money.state, start7, today]);

  const archivedProjects = data.projects.filter((p) => p.archived);
  const archivedLists = data.lists.filter((l) => l.archived);
  const archivedNotes = data.notes.filter((n) => n.archived);
  const completedTasks = data.tasks.filter((t) => t.done);

  return (
    <div class="d-screen__grid">
      <section class="d-card">
        <CardTitle
          mark="差"
          text="Недельная сводка · Diff за 7 дней (改善差分)"
          aside={`${formatShort(start7)} – ${formatShort(today)}`}
        />

        {/* Мини-визуализация ритма и погружения за 7 дней */}
        <div class="d-diff-viz">
          <div class="d-row-between d-mb-6">
            <span class="d-muted-sm">Пульс ритма и японского по дням</span>
            <span class="d-num is-pos">{diff7.rhythmDays}/7 дн. ({diff7.rhythmPct}%)</span>
          </div>
          <div class="d-diff-bars" aria-label="Ритм по дням недели">
            {diff7.dayBars.map((b) => {
              const barH = Math.max(12, Math.min(100, b.pct > 0 ? b.pct : b.jp > 0 ? 45 : 12));
              const active = b.habitsCount > 0 || b.jp > 0;
              return (
                <div
                  key={b.day}
                  class="d-diff-bar-col"
                  title={`${formatShort(b.day)}: привычки ${b.habitsCount}, JP ${b.jp} мин`}
                >
                  <div class="d-diff-bar-track">
                    <span
                      class={
                        b.pct >= 100
                          ? 'd-diff-bar-fill is-full'
                          : active
                            ? 'd-diff-bar-fill is-on'
                            : 'd-diff-bar-fill'
                      }
                      style={{ height: `${barH}%` }}
                    />
                  </div>
                  <span class="d-diff-bar-lbl d-num">{Number(b.day.slice(8))}</span>
                </div>
              );
            })}
          </div>
          <div class="d-thin-bar d-mt-8" aria-hidden="true">
            <span
              class={diff7.rhythmDays >= 6 ? 'd-thin-bar__fill is-done' : 'd-thin-bar__fill'}
              style={{ width: `${diff7.rhythmPct}%` }}
            />
          </div>
        </div>

        <div class="d-mb-12">
          <ActivityHeatmap
            today={today}
            entries={diff7.heat12}
            weeks={12}
            unit="ед."
            thresholds={[15, 45, 90]}
            caption="Сводная активность за 12 недель (ритм + японский + фокус)"
          />
        </div>

        <dl class="d-rows">
          <div class="d-row">
            <dt>Общий счёт / Чистый баланс</dt>
            <dd class="d-num">
              {money.view.balance.cardLabel} · <strong>{money.view.balance.netLabel}</strong>
            </dd>
          </div>
          <div class="d-row">
            <dt>Дней с закрытым Ритмом дня</dt>
            <dd class="d-num">{diff7.rhythmDays} из 7 дн.</dd>
          </div>
          <div class="d-row">
            <dt>Смены за 7 дней</dt>
            <dd class="d-num d-amt-in">
              {diff7.shiftsCount > 0
                ? `+${diff7.shiftsCount} (${formatMoney(diff7.shiftsMinor, 'RUB', { sign: true })})`
                : '0'}
            </dd>
          </div>
          {diff7.incomeMinor > 0 ? (
            <div class="d-row">
              <dt>Прочие доходы за 7 дней</dt>
              <dd class="d-num d-amt-in">
                {formatMoney(diff7.incomeMinor, 'RUB', { sign: true })}
              </dd>
            </div>
          ) : null}
          <div class="d-row">
            <dt>Расходы за 7 дней</dt>
            <dd class={diff7.expenseMinor > 0 ? 'd-num d-amt-out' : 'd-num'}>
              {diff7.expenseMinor > 0 ? `−${formatMoney(diff7.expenseMinor, 'RUB')}` : '0 ₽'}
            </dd>
          </div>
          <div class="d-row">
            <dt>Погашено долга за 7 дней</dt>
            <dd class="d-num d-amt-tr">
              {diff7.debtPaidMinor > 0 ? formatMoney(diff7.debtPaidMinor, 'RUB') : '0 ₽'}
            </dd>
          </div>
          <div class="d-row">
            <dt>Японский за 7 дней</dt>
            <dd class="d-num is-acc">+{diff7.jpHours} ч</dd>
          </div>
          <div class="d-row">
            <dt>Фокус-сессии по таймеру</dt>
            <dd class="d-num">{diff7.focusHours} ч</dd>
          </div>
          <div class="d-row">
            <dt>Карточек усвоено (.NET / 日本語)</dt>
            <dd class="d-num">
              {diff7.netKnown} .NET · {diff7.jpKnown} JP
            </dd>
          </div>
        </dl>
      </section>

      <div class="d-stack">
        <section class="d-card">
          <CardTitle
            mark="蔵"
            text="Архив проектов, списков и заметок"
            aside={`${archivedProjects.length + archivedLists.length + archivedNotes.length}`}
          />

          {archivedProjects.length === 0 &&
          archivedLists.length === 0 &&
          archivedNotes.length === 0 ? (
            <p class="d-empty">
              Архив пуст. Завершённые проекты, списки и заметки можно отправлять в архив без удаления.
            </p>
          ) : (
            <ul class="d-list">
              {archivedProjects.map((p) => (
                <li key={p.id} class="d-list__row">
                  <span>
                    <span class="d-tag d-mr-6">ПРОЕКТ</span>
                    {p.title}
                  </span>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => {
                      toggleArchiveProject(set, p.id);
                      onNotify('Проект разархивирован');
                    }}
                  >
                    Вернуть
                  </button>
                </li>
              ))}
              {archivedLists.map((l) => (
                <li key={l.id} class="d-list__row">
                  <span>
                    <span class="d-tag d-mr-6">СПИСОК</span>
                    {l.title}
                  </span>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => {
                      toggleArchiveList(set, l.id);
                      onNotify('Список разархивирован');
                    }}
                  >
                    Вернуть
                  </button>
                </li>
              ))}
              {archivedNotes.map((n) => (
                <li key={n.id} class="d-list__row">
                  <span>
                    <span class="d-tag d-mr-6">ЗАМЕТКА</span>
                    {n.title || 'Без названия'}
                  </span>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => {
                      updateNote(set, n.id, { archived: false });
                      onNotify('Заметка разархивирована');
                    }}
                  >
                    Вернуть
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section class="d-card">
          <CardTitle
            mark="完"
            text="Закрытые задачи главной"
            aside={String(completedTasks.length)}
          />
          {completedTasks.length === 0 ? (
            <p class="d-empty">Закрытых задач пока нет.</p>
          ) : (
            <ul class="d-list d-scroll-list">
              {completedTasks.map((t) => (
                <li key={t.id} class="d-list__row">
                  <span class="d-muted-sm">{t.text}</span>
                  {t.due ? <span class="d-muted-sm d-num">{formatShort(t.due)}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** Текст заметки: локальный черновик, запись в базу/синк — через 500 мс тишины и при уходе из поля (а не на каждую букву). */
function DraftTextarea({ value, placeholder, onCommit }: { readonly value: string; readonly placeholder: string; readonly onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const pending = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const flush = (): void => {
    window.clearTimeout(timer.current);
    if (pending.current !== null) {
      commitRef.current(pending.current);
      pending.current = null;
    }
  };
  // Внешнее изменение (синк с другого устройства) применяем, если нет несохранённого ввода.
  useEffect(() => {
    if (pending.current === null) setDraft(value);
  }, [value]);
  useEffect(() => () => flush(), []);
  return (
    <textarea
      class="d-textarea d-textarea--tall"
      placeholder={placeholder}
      value={draft}
      onInput={(e) => {
        const v = e.currentTarget.value;
        setDraft(v);
        pending.current = v;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, 500);
      }}
      onBlur={flush}
    />
  );
}
