import { useEffect, useState } from 'preact/hooks';
import {
  ACTIVE_AMBIENT_SCENES,
  AMBIENT_SCENES,
  getAmbientSnapshot,
  setAmbientAutoWithTimer,
  setAmbientSound,
  setAmbientVolume,
  subscribeAmbient,
} from './ambientAudio';
import { CardTitle } from './CardTitle';
import { useClock } from './hooks';

type Weather = { temp: number; code: number; at: number };
const CITIES = [
  { id: 'vvo', name: 'Владивосток', zone: 'Asia/Vladivostok', lat: 43.1155, lon: 131.8855 },
  { id: 'tyo', name: 'Токио', zone: 'Asia/Tokyo', lat: 35.6762, lon: 139.6503 },
] as const;
const TTL = 30 * 60_000;
const key = (id: string): string => `jp-los:weather:${id}`;

function readWeather(id: string): Weather | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(id)) ?? 'null');
    if (
      value &&
      typeof value === 'object' &&
      'temp' in value &&
      'code' in value &&
      'at' in value &&
      typeof value.temp === 'number' &&
      Number.isFinite(value.temp) &&
      typeof value.code === 'number' &&
      typeof value.at === 'number' &&
      Number.isFinite(value.at)
    ) {
      return value as Weather;
    }
  } catch {
    /* offline or malformed cache */
  }
  return null;
}

function weatherText(code: number): string {
  if (code === 0) return 'ясно';
  if (code <= 3) return 'облачно';
  if (code <= 48) return 'туман';
  if (code <= 67) return 'дождь';
  if (code <= 77) return 'снег';
  if (code <= 82) return 'ливень';
  if (code <= 86) return 'снег';
  return 'гроза';
}

export function Air() {
  const now = useClock(30_000);
  const [weather, setWeather] = useState<Record<string, Weather | null>>(() =>
    Object.fromEntries(CITIES.map((c) => [c.id, readWeather(c.id)])),
  );
  const [ambient, setAmbient] = useState(() => getAmbientSnapshot());
  const [soundOpen, setSoundOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 768 : true,
  );

  useEffect(() => subscribeAmbient(() => setAmbient(getAmbientSnapshot())), []);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const refresh = (): void => {
      for (const city of CITIES) {
        const cached = readWeather(city.id);
        if (cached && Date.now() - cached.at < TTL && Date.now() >= cached.at) {
          if (live) setWeather((prev) => ({ ...prev, [city.id]: cached }));
          continue;
        }
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,weather_code`;
        void fetch(url, { signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) throw new Error('weather unavailable');
            const body: unknown = await response.json();
            if (
              !body ||
              typeof body !== 'object' ||
              !('current' in body) ||
              !body.current ||
              typeof body.current !== 'object' ||
              !('temperature_2m' in body.current) ||
              !('weather_code' in body.current) ||
              typeof body.current.temperature_2m !== 'number' ||
              !Number.isFinite(body.current.temperature_2m) ||
              typeof body.current.weather_code !== 'number' ||
              !Number.isFinite(body.current.weather_code)
            ) {
              throw new Error('invalid weather');
            }
            const next: Weather = {
              temp: body.current.temperature_2m,
              code: body.current.weather_code,
              at: Date.now(),
            };
            try {
              localStorage.setItem(key(city.id), JSON.stringify(next));
            } catch {
              /* optional cache */
            }
            if (live) setWeather((prev) => ({ ...prev, [city.id]: next }));
          })
          .catch(() => {
            /* Keep stale data, or show offline placeholder. */
          });
      }
    };
    refresh();
    const timer = window.setInterval(refresh, TTL);
    return () => {
      live = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  const activeScene = AMBIENT_SCENES.find((item) => item.id === ambient.sound);
  const activeSceneLabel = activeScene?.label ?? 'Тишина';

  return (
    <section class="d-card air d-tier-analytical" aria-label="Эфир Владивосток и Токио">
      <div class="air__head">
        <CardTitle mark="空" text="Эфир · ВЛД ↔ ТЙО" />
        <button
          type="button"
          class={ambient.sound !== 'off' ? 'air__sound-toggle is-active' : 'air__sound-toggle'}
          aria-expanded={soundOpen}
          onClick={() => setSoundOpen((v) => !v)}
        >
          {ambient.sound !== 'off' ? `Фон: ${activeSceneLabel}` : 'Фон'} {soundOpen ? '▴' : '▾'}
        </button>
      </div>
      <div class="air__cities">
        {CITIES.map((city) => {
          const current = weather[city.id];
          const stale = current && now - current.at >= TTL;
          return (
            <div class="air__city" key={city.id}>
              <span>
                {city.name}
                <small>
                  {current
                    ? `${Math.round(current.temp)}° · ${weatherText(current.code)}${stale ? ' · кэш' : ''}`
                    : 'нет сети'}
                </small>
              </span>
              <time class="d-num">
                {new Intl.DateTimeFormat('ru-RU', {
                  timeZone: city.zone,
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(now)}
              </time>
            </div>
          );
        })}
      </div>
      {soundOpen ? (
        <div class="air__sound">
          <div class="air__sound-head">
            <span>Эмбиент офлайн</span>
            <div class="air__sound-head-right">
              {ambient.sound !== 'off' ? (
                <button
                  type="button"
                  class="air__sound-off"
                  onClick={() => setAmbientSound('off')}
                >
                  Выкл
                </button>
              ) : null}
              <label>
                Громкость{' '}
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round(ambient.volume * 100)}
                  aria-label="Громкость эмбиента"
                  onInput={(e) => setAmbientVolume(Number(e.currentTarget.value) / 100)}
                />
              </label>
            </div>
          </div>
          <div class="air__modes" role="group" aria-label="Звук фона">
            {ACTIVE_AMBIENT_SCENES.map((item) => {
              const isOn = ambient.sound === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  class={isOn ? 'is-on' : ''}
                  aria-pressed={isOn}
                  title={item.desc}
                  onClick={() => setAmbientSound(isOn ? 'off' : item.id)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          {activeScene && ambient.sound !== 'off' ? (
            <p class="air__scene-desc">{activeScene.desc}</p>
          ) : null}
          <label class="air__auto">
            <input
              type="checkbox"
              checked={ambient.autoWithTimer}
              onChange={(e) => setAmbientAutoWithTimer(e.currentTarget.checked)}
            />
            <span>Авто с таймером «Сейчас»</span>
          </label>
          {ambient.error && <small role="status">Звук недоступен в этом браузере.</small>}
        </div>
      ) : null}
    </section>
  );
}
