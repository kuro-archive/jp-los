import { useEffect, useRef } from 'preact/hooks';
import { notifyFocusTimerStopped } from './ambientAudio';
import type { TimerState, UiApi } from './data';
import type { Ymd } from './model';
import { addFocus, patchNow } from './ops';

export const BASE_DOC_TITLE = '静 · Life OS';
const MINUTE_MS = 60_000;

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function formatTimerMmSs(ms: number): string {
  const totalSec = Math.ceil(Math.max(0, ms) / 1000);
  return `${pad2(Math.floor(totalSec / 60))}:${pad2(totalSec % 60)}`;
}

export function timerModeLabel(mode?: 'focus' | 'jp' | 'net'): string {
  if (mode === 'jp') return 'JP';
  if (mode === 'net') return '.NET';
  return 'Фокус';
}

export function formatTimerTabTitle(
  timer: TimerState | null,
  nowMs: number,
  baseTitle = BASE_DOC_TITLE,
): string {
  if (timer === null) return baseTitle;
  const rem = Math.max(0, timer.endsAt - nowMs);
  return `${formatTimerMmSs(rem)} · ${timerModeLabel(timer.mode)} — ${baseTitle}`;
}

/** Мягкий двунотный колокольчик на Web Audio API без внешних аудиофайлов. */
export function playFocusCompleteChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes: ReadonlyArray<{ readonly freq: number; readonly offset: number }> = [
      { freq: 528, offset: 0 },
      { freq: 792, offset: 0.18 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.offset);

      gain.gain.setValueAtTime(0.0001, now + note.offset);
      gain.gain.exponentialRampToValueAtTime(0.065, now + note.offset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.offset + 1.05);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.offset);
      osc.stop(now + note.offset + 1.08);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1400);
  } catch {
    /* Браузер может блокировать автозвук без жеста пользователя — молча игнорируем. */
  }
}

function sendBackgroundNotification(mins: number, label: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState !== 'hidden') return;
  const title = '静 · Сессия фокуса завершена';
  const options: NotificationOptions = {
    body: `Засчитано +${mins} мин (${label})`,
    silent: true,
    tag: 'jp-los-focus-done',
  };
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.ready
      .then((reg) => reg.showNotification(title, options))
      .catch(() => {
        try {
          new Notification(title, options);
        } catch {
          /* ignore */
        }
      });
    return;
  }
  try {
    new Notification(title, options);
  } catch {
    /* В некоторых мобильных PWA конструктор Notification недоступен напрямую. */
  }
}

/**
 * Глобальный цикл таймера «Сейчас» (живёт в Root, работает во всех разделах):
 * обновляет заголовок вкладки, засчитывает фокус по окончании, играет тихий сигнал.
 */
export function useFocusTimerLifecycle(
  ui: UiApi | null,
  today: Ymd,
  onNotify: (msg: string) => void,
): void {
  const completedEndsAtRef = useRef<number | null>(null);
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const todayRef = useRef(today);
  todayRef.current = today;
  const notifyRef = useRef(onNotify);
  notifyRef.current = onNotify;

  const timer = ui?.data.now.timer ?? null;

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    if (timer === null) {
      document.title = BASE_DOC_TITLE;
      return undefined;
    }

    const step = (): void => {
      const now = Date.now();
      if (now >= timer.endsAt) {
        if (completedEndsAtRef.current === timer.endsAt) return;
        completedEndsAtRef.current = timer.endsAt;
        document.title = BASE_DOC_TITLE;

        const curUi = uiRef.current;
        if (curUi !== null) {
          const mins = Math.max(1, Math.round(timer.totalMs / MINUTE_MS));
          const mode = timer.mode ?? 'focus';
          const label = timerModeLabel(mode);
          addFocus(curUi.set, todayRef.current, mins, mode, curUi.data.habitItems);
          patchNow(curUi.set, { timer: null });
          notifyFocusTimerStopped();
          playFocusCompleteChime();
          sendBackgroundNotification(mins, label);
          notifyRef.current(`Сессия завершена: +${mins} мин (${label})`);
        }
        return;
      }
      document.title = formatTimerTabTitle(timer, now);
    };

    step();
    const id = window.setInterval(step, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [timer]);

  useEffect(
    () => () => {
      if (typeof document !== 'undefined') document.title = BASE_DOC_TITLE;
    },
    [],
  );
}
