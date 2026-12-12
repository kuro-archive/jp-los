import { useEffect, useState } from 'preact/hooks';
import { openTasksSorted, type UiApi } from './data';
import { formatHeaderDate } from './dates';
import {
  buildEveningReviewMarkdown,
  DAY_MODE_LABELS,
  type DayMode,
} from './dayMode';
import type { Ymd } from './model';
import { ModalPortal } from './ModalPortal';
import { addNote, addTaskReturningId, patchNow, updateNote } from './ops';

export interface EveningReviewProps {
  readonly today: Ymd;
  readonly mode: DayMode;
  readonly habitsDone: number;
  readonly habitsTotal: number;
  readonly shiftsToday: number;
  readonly ui: UiApi;
  readonly onClose: () => void;
  readonly onNotify: (msg: string) => void;
}

export function EveningReview({
  today,
  mode,
  habitsDone,
  habitsTotal,
  shiftsToday,
  ui,
  onClose,
  onNotify,
}: EveningReviewProps) {
  const { data, set } = ui;
  const openTasks = openTasksSorted(data.tasks);
  const [reflection, setReflection] = useState('');
  const [pickedTaskId, setPickedTaskId] = useState<string>(
    data.now.pinned ?? openTasks[0]?.id ?? '',
  );
  const [newTaskText, setNewTaskText] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const jpMinutes = data.jpLog[today] ?? 0;
  const focusMinutes = data.focus[today] ?? 0;
  const flashCount = data.flashLog[today] ?? 0;
  const dateLabel = formatHeaderDate(today);

  const submit = (e: Event): void => {
    e.preventDefault();
    let tomorrowTitle = '';
    const custom = newTaskText.trim();
    if (custom !== '') {
      const id = addTaskReturningId(set, 'tasks', custom, null);
      if (id !== '') patchNow(set, { pinned: id });
      tomorrowTitle = custom;
    } else if (pickedTaskId !== '') {
      const picked = openTasks.find((t) => t.id === pickedTaskId);
      if (picked !== undefined) {
        patchNow(set, { pinned: picked.id });
        tomorrowTitle = picked.text;
      }
    }

    const title = `Итог · ${today}`;
    const body = buildEveningReviewMarkdown({
      today,
      dateLabel,
      mode,
      habitsDone,
      habitsTotal,
      jpMinutes,
      focusMinutes,
      flashCount,
      shiftsToday,
      openTasksCount: openTasks.length,
      reflection,
      tomorrowTask: tomorrowTitle,
    });

    const existing = data.notes.find(
      (n) => !n.archived && n.collection === 'Ревью' && n.title === title,
    );
    if (existing !== undefined) {
      updateNote(set, existing.id, { body });
    } else {
      addNote(set, { title, collection: 'Ревью', body });
    }

    onNotify(
      tomorrowTitle !== ''
        ? 'Итог сохранён в Архив → Ревью, фокус на завтра закреплён'
        : 'Итог дня сохранён в Архив → Ревью',
    );
    onClose();
  };

  return (
    <ModalPortal>
      <div
        class="d-modal-bg"
        role="dialog"
        aria-modal="true"
        aria-label="Вечерний итог дня"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <form class="d-review-modal d-modal" onSubmit={submit}>
          <div class="d-modal__grip" aria-hidden="true" />
          <div class="d-review-modal__head d-modal__head">
          <div>
            <span class="d-review-modal__mark" aria-hidden="true">反省</span>
            <strong>Итог дня · {dateLabel}</strong>
          </div>
          <button
            type="button"
            class="d-sheet__x"
            aria-label="Закрыть"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div class="d-review-stats" aria-label="Факт дня">
          <div>
            <span>Режим</span>
            <strong>{DAY_MODE_LABELS[mode]}</strong>
          </div>
          <div>
            <span>Ритм</span>
            <strong class="d-num">{habitsDone}/{habitsTotal}</strong>
          </div>
          <div>
            <span>Японский</span>
            <strong class="d-num">{jpMinutes} мин</strong>
          </div>
          <div>
            <span>Фокус</span>
            <strong class="d-num">{focusMinutes} мин</strong>
          </div>
          <div>
            <span>Карточки</span>
            <strong class="d-num">{flashCount}</strong>
          </div>
          {shiftsToday > 0 ? (
            <div>
              <span>Смены</span>
              <strong class="d-num">{shiftsToday}</strong>
            </div>
          ) : null}
        </div>

        <label class="d-review-field">
          <span>1–2 строки итога (что сработало / что мешало)</span>
          <textarea
            class="d-textarea"
            rows={3}
            placeholder="Например: после смены хватило на 15 мин Anki, завтра утром сначала C#..."
            value={reflection}
            onInput={(e) => setReflection(e.currentTarget.value)}
          />
        </label>

        <div class="d-review-field">
          <span>1 главная задача на завтра (закрепится в «Сейчас»)</span>
          {openTasks.length > 0 ? (
            <select
              class="d-input"
              value={pickedTaskId}
              onChange={(e) => setPickedTaskId(e.currentTarget.value)}
            >
              <option value="">— Не менять фокус —</option>
              {openTasks.slice(0, 12).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.text}
                </option>
              ))}
            </select>
          ) : null}
          <input
            type="text"
            class="d-input"
            maxLength={120}
            placeholder="Или напиши новую главную задачу на завтра..."
            value={newTaskText}
            onInput={(e) => setNewTaskText(e.currentTarget.value)}
          />
        </div>

          <div class="d-review-modal__foot d-modal__foot">
            <button type="button" class="d-btn" onClick={onClose}>
              Позже
            </button>
            <button type="submit" class="d-btn d-btn--acc">
              Сохранить в Архив → Ревью
            </button>
          </div>
        </form>
      </div>
    </ModalPortal>
  );
}
