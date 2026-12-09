import { useState } from 'preact/hooks';
import type { CaptureResult } from './model';
import { parseQuickLine, type QuickParse } from './quickline';

export interface QuickLineProps {
  readonly onSubmit: (parsed: QuickParse) => Promise<CaptureResult>;
}

export function QuickLine({ onSubmit }: QuickLineProps) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<CaptureResult | null>(null);

  const submit = async (event: Event): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const parsed = parseQuickLine(text);
    if (parsed.kind === 'empty') return;
    if (parsed.kind === 'invalid') {
      setStatus({ ok: false, message: parsed.message });
      return;
    }
    setBusy(true);
    try {
      const result = await onSubmit(parsed);
      if (result.ok) setText('');
      setStatus(result);
    } catch (error: unknown) {
      setStatus({ ok: false, message: error instanceof Error ? error.message : 'Не удалось записать.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="d-card d-qline d-tier-focus" aria-label="Быстрая строка">
      <form class="d-qline__form" onSubmit={submit}>
        <input
          class="d-input"
          type="text"
          enterKeyHint="send"
          autoComplete="off"
          placeholder="350 кофе · +5000 смена · дело · ссылка"
          value={text}
          onInput={(e) => {
            setText(e.currentTarget.value);
            setStatus(null);
          }}
        />
        <button type="submit" class="d-btn d-btn--plus" disabled={busy}>
          Записать
        </button>
      </form>
      {status !== null ? (
        <p class={status.ok ? 'd-qline__msg' : 'd-qline__msg is-error'} role="status">
          {status.message}
        </p>
      ) : null}
    </section>
  );
}