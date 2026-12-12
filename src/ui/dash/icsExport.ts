// ══════════════════════════════════════════════════════════════════════════════
// ОФЛАЙН-ГЕНЕРАТОР КАЛЕНДАРЯ .ICS (RFC 5545)
// Экспортирует критические 5-дневные окна JP28, график долгов Т-Банка,
// дедлайны учёбы и задач с настраиваемыми напоминаниями (VALARM).
// ══════════════════════════════════════════════════════════════════════════════

import { addDays } from './dates';

export interface IcsEventInput {
  readonly uid: string;
  readonly title: string;
  /** ISO дата начала YYYY-MM-DD (all-day event) */
  readonly startDate: string;
  /** ISO дата конца включительно YYYY-MM-DD (если не задана — 1 день) */
  readonly endDateInclusive?: string;
  readonly description?: string;
  readonly location?: string;
  /** За сколько дней до события ставить VALARM-напоминания (например [14, 7, 2]) */
  readonly alarmDaysBefore?: readonly number[];
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function toIcsDate(iso: string): string {
  return iso.replace(/-/g, '').slice(0, 8);
}

function formatUtcStamp(nowMs: number): string {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Сворачивает длинные строки по RFC 5545 (~73 символа + CRLF + пробел). */
function foldLine(line: string): string {
  if (line.length <= 73) return line;
  const parts: string[] = [];
  let idx = 0;
  while (idx < line.length) {
    const chunkLen = idx === 0 ? 73 : 72;
    parts.push((idx === 0 ? '' : ' ') + line.slice(idx, idx + chunkLen));
    idx += chunkLen;
  }
  return parts.join('\r\n');
}

/** Генерирует валидный RFC 5545 `.ics` файл (CRLF). */
export function buildIcsCalendar(
  events: readonly IcsEventInput[],
  calendarName = 'JP28 · Life OS',
  nowMs = Date.now(),
): string {
  const stamp = formatUtcStamp(nowMs);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//JP28 Life OS//Calendar Export 1.0//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const ev of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.startDate)) continue;
    const endInclusive =
      ev.endDateInclusive && /^\d{4}-\d{2}-\d{2}$/.test(ev.endDateInclusive)
        ? ev.endDateInclusive
        : ev.startDate;
    // По RFC 5545 DTEND для VALUE=DATE — исключительная дата (следующий день после последнего)
    const dtEnd = addDays(endInclusive, 1);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(ev.uid)}@jp-los.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${toIcsDate(ev.startDate)}`);
    lines.push(`DTEND;VALUE=DATE:${toIcsDate(dtEnd)}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }
    const alarms = ev.alarmDaysBefore ?? [7, 1];
    for (const days of alarms) {
      const cleanDays = Math.max(0, Math.floor(days));
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(
        `TRIGGER:${cleanDays === 0 ? '-PT0M' : `-P${cleanDays}D`}`,
      );
      lines.push(
        `DESCRIPTION:${escapeIcsText(`Напоминание: ${ev.title}`)}`,
      );
      lines.push('END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Скачивает `.ics` файл в браузере (100% офлайн). */
export function downloadIcsFile(filename: string, icsContent: string): void {
  const safeName = filename.endsWith('.ics') ? filename : `${filename}.ics`;
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 500);
}
