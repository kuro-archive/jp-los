import { daysBetween, toYmd } from './dates';
import { useClock } from './hooks';

export function OrbitalClock() {
  const ms = useClock(1000);
  const date = new Date(ms);
  const start = new Date(date.getFullYear(), 0, 1).getTime();
  const end = new Date(date.getFullYear() + 1, 0, 1).getTime();
  const fractions = [
    date.getSeconds() / 60,
    (date.getMinutes() + date.getSeconds() / 60) / 60,
    ((date.getHours() % 12) + date.getMinutes() / 60) / 12,
    (ms - start) / Math.max(1, end - start),
  ];
  const radii = [43, 59, 75, 91];
  const time = date.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const days = daysBetween(toYmd(date), '2028-10-01');
  return (
    <section class="d-card desk-orbit d-tier-analytical" aria-label={`Время ${time}, ${days} дней до 1 октября 2028`}>
      <div class="desk-orbit__dial">
        <svg viewBox="0 0 220 220" aria-hidden="true">
          {radii.map((r, i) => {
            const deg = Math.round((fractions[i] ?? 0) * 3600) / 10;
            return (
              <g key={r}>
                <circle
                  class="desk-orbit__ring"
                  cx="110"
                  cy="110"
                  r={r}
                  fill="none"
                  stroke-width=".8"
                  stroke-dasharray="2 4"
                />
                <g transform={`rotate(${deg} 110 110)`}>
                  <circle class="desk-orbit__dot" cx="110" cy={110 - r} r={i === 0 ? 3 : 2.4} />
                </g>
              </g>
            );
          })}
        </svg>
        <div class="desk-orbit__center">
          <strong>{time}</strong>
          <span>{days} дн. до 01.10.28</span>
        </div>
      </div>
    </section>
  );
}
