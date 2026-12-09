import { useRef, useState } from 'preact/hooks';
import { CardTitle } from './CardTitle';

export interface InboxProps {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly onToTask: (text: string) => void;
  readonly onOpenNotes?: () => void;
}

export function Inbox({ value, onChange, onToTask, onOpenNotes }: InboxProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [hint, setHint] = useState<string | null>(null);

  const takeLine = (): void => {
    const el = ref.current;
    if (el === null) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    let from = start;
    let to = end;
    if (start === end) {
      from = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
      const newline = value.indexOf('\n', start);
      to = newline === -1 ? value.length : newline;
    }
    const picked = value.slice(from, to).trim();
    if (picked === '') {
      setHint('Поставьте курсор на строку или выделите текст.');
      return;
    }
    onToTask(picked.slice(0, 120));
    onChange(value.slice(0, from) + value.slice(to).replace(/^\n/, ''));
    setHint(null);
  };

  return (
    <section class="d-card d-inbox d-tier-list" aria-label="Быстрый блокнот">
      <CardTitle mark="録" text="Быстрый блокнот" aside="сохраняется сам" />
      <textarea
        ref={ref}
        class="d-textarea"
        placeholder="Мысли, ссылки, обрывки заметок"
        value={value}
        onInput={(e) => {
          onChange(e.currentTarget.value);
          setHint(null);
        }}
      />
      <div class="d-inbox__bar">
        <span class="d-inbox__hint">{hint ?? 'Курсор на строке → «В задачу»'}</span>
        <div class="d-inbox__btns">
          {onOpenNotes ? (
            <button type="button" class="d-btn d-btn--sm" onClick={onOpenNotes}>
              Все заметки ›
            </button>
          ) : null}
          <button type="button" class="d-btn d-btn--sm d-btn--plus" onClick={takeLine}>
            В задачу
          </button>
        </div>
      </div>
    </section>
  );
}