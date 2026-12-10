import { useState } from 'preact/hooks';
import { CardTitle } from './CardTitle';
import { DateField } from './DateField';
import { openTasksSorted, type Task } from './data';
import { formatShort } from './dates';
import type { Ymd } from './model';

export interface TasksProps {
  readonly mark: string;
  readonly title: string;
  readonly placeholder: string;
  readonly className: string;
  readonly withDue: boolean;
  readonly gentleMode?: boolean;
  readonly today: Ymd;
  readonly tasks: readonly Task[];
  readonly onAdd: (text: string, due: Ymd | null) => void;
  readonly onToggle: (id: string) => void;
  readonly onRemove: (id: string) => void;
}

export function Tasks({
  mark,
  title,
  placeholder,
  className,
  withDue,
  gentleMode = false,
  today,
  tasks,
  onAdd,
  onToggle,
  onRemove,
}: TasksProps) {
  const [text, setText] = useState('');
  const [due, setDue] = useState<string>('');

  const visible = [...openTasksSorted(tasks), ...tasks.filter((t) => t.done).slice(-3)];

  const submit = (event: Event): void => {
    event.preventDefault();
    if (text.trim() === '') return;
    onAdd(text, due === '' ? null : due);
    setText('');
    setDue('');
  };

  return (
    <section
      class={className ? `d-card d-tasks d-tier-list ${className}` : 'd-card d-tasks d-tier-list'}
      aria-label={title}
    >
      <CardTitle mark={mark} text={title} />

      {visible.length === 0 ? <p class="d-empty">Список пуст.</p> : null}

      <ul class="d-tasks__list">
        {visible.map((t) => {
          const isSoftMuted = gentleMode && !t.done && (t.due === null || t.due > today);
          return (
          <li
            key={t.id}
            class={
              t.done
                ? 'd-task is-done'
                : isSoftMuted
                  ? 'd-task is-gentle-muted'
                  : 'd-task'
            }
          >
            <label class="d-task__main">
              <input
                type="checkbox"
                class="d-checkbox"
                checked={t.done}
                onChange={() => onToggle(t.id)}
              />
              <span class="d-task__text">
                <span class="d-task__label">{t.text}</span>
                {t.due !== null ? (
                  <span class={t.due < today && !t.done ? 'd-task__due is-late' : 'd-task__due'}>
                    до {formatShort(t.due)}
                  </span>
                ) : null}
              </span>
            </label>
            <button
              type="button"
              class="d-task__x"
              aria-label="Удалить"
              onClick={() => onRemove(t.id)}
            >
              ×
            </button>
          </li>
          );
        })}
      </ul>

      <form class={withDue ? 'd-tasks__form d-tasks__form--due' : 'd-tasks__form'} onSubmit={submit}>
        <input
          class="d-input d-input--compact"
          type="text"
          enterKeyHint="done"
          placeholder={placeholder}
          value={text}
          maxLength={120}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        {withDue ? (
          <DateField
            value={due}
            today={today}
            allowEmpty
            placeholder="Срок"
            onChange={(v) => setDue(v)}
          />
        ) : null}
      </form>
    </section>
  );
}
