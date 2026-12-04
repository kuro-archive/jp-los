import { useEffect, useRef, useState } from 'preact/hooks';
import { CardTitle } from './CardTitle';
import { useClock } from './hooks';

type Weather = { temp: number; code: number; at: number };
type Sound = 'off' | 'rain' | 'wind';
const CITIES = [
  { id: 'vvo', name: 'Владивосток', zone: 'Asia/Vladivostok', lat: 43.1155, lon: 131.8855 },
  { id: 'tyo', name: 'Токио', zone: 'Asia/Tokyo', lat: 35.6762, lon: 139.6503 },
] as const;
const TTL = 30 * 60_000;
const key = (id: string): string => `jp-los:weather:${id}`;
function readWeather(id: string): Weather | null {
  try { const value: unknown = JSON.parse(localStorage.getItem(key(id)) ?? 'null'); if (value && typeof value === 'object' && 'temp' in value && 'code' in value && 'at' in value && typeof value.temp === 'number' && Number.isFinite(value.temp) && typeof value.code === 'number' && typeof value.at === 'number' && Number.isFinite(value.at)) return value as Weather; } catch { /* offline or malformed cache */ }
  return null;
}
function weatherText(code: number): string {
  if (code === 0) return 'ясно'; if (code <= 3) return 'облачно'; if (code <= 48) return 'туман'; if (code <= 67) return 'дождь'; if (code <= 77) return 'снег'; if (code <= 82) return 'ливень'; if (code <= 86) return 'снег'; return 'гроза';
}
export function Air() {
  const now = useClock(30_000);
  const [weather, setWeather] = useState<Record<string, Weather | null>>(() => Object.fromEntries(CITIES.map((c) => [c.id, readWeather(c.id)])));
  const [sound, setSound] = useState<Sound>('off');
  const [volume, setVolume] = useState(0.2);
  const [audioError, setAudioError] = useState(false);
  const audio = useRef<{ context: AudioContext; source: AudioBufferSourceNode; gain: GainNode } | null>(null);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const refresh = (): void => {
      for (const city of CITIES) {
        const cached = readWeather(city.id);
        if (cached && Date.now() - cached.at < TTL && Date.now() >= cached.at) { if (live) setWeather((prev) => ({ ...prev, [city.id]: cached })); continue; }
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,weather_code`;
        void fetch(url, { signal: controller.signal }).then(async (response) => {
          if (!response.ok) throw new Error('weather unavailable');
          const body: unknown = await response.json();
          if (!body || typeof body !== 'object' || !('current' in body) || !body.current || typeof body.current !== 'object' || !('temperature_2m' in body.current) || !('weather_code' in body.current) || typeof body.current.temperature_2m !== 'number' || !Number.isFinite(body.current.temperature_2m) || typeof body.current.weather_code !== 'number' || !Number.isFinite(body.current.weather_code)) throw new Error('invalid weather');
          const next: Weather = { temp: body.current.temperature_2m, code: body.current.weather_code, at: Date.now() };
          try { localStorage.setItem(key(city.id), JSON.stringify(next)); } catch { /* optional cache */ }
          if (live) setWeather((prev) => ({ ...prev, [city.id]: next }));
        }).catch(() => { /* Keep stale data, or show offline placeholder. */ });
      }
    };
    refresh(); const timer = window.setInterval(refresh, TTL);
    return () => { live = false; controller.abort(); window.clearInterval(timer); };
  }, []);
  useEffect(() => () => { const playing = audio.current; if (playing) { playing.source.stop(); void playing.context.close(); audio.current = null; } }, []);
  const choose = (next: Sound): void => {
    const previous = audio.current;
    if (previous) { previous.source.stop(); void previous.context.close(); audio.current = null; }
    setSound('off'); setAudioError(false);
    if (next === 'off') return;
    let context: AudioContext | null = null;
    try {
      context = new AudioContext();
      const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
      const filter = context.createBiquadFilter(); filter.type = next === 'rain' ? 'highpass' : 'lowpass'; filter.frequency.value = next === 'rain' ? 700 : 300;
      const gain = context.createGain(); gain.gain.value = volume * (next === 'rain' ? .35 : .8);
      source.connect(filter); filter.connect(gain); gain.connect(context.destination); source.start();
      const playing = { context, source, gain };
      audio.current = playing; setSound(next);
      void context.resume().catch(() => {
        if (audio.current !== playing) return;
        source.stop(); void playing.context.close().catch(() => {}); audio.current = null;
        setSound('off'); setAudioError(true);
      });
    } catch { if (context) void context.close(); setAudioError(true); }
  };
  return <section class="d-card air" aria-label="Эфир Владивосток и Токио">
    <CardTitle mark="空" text="Эфир · ВЛД ↔ ТЙО" />
    {CITIES.map((city) => { const current = weather[city.id]; const stale = current && now - current.at >= TTL; return <div class="air__city" key={city.id}><span>{city.name}<small>{current ? `${Math.round(current.temp)}° · ${weatherText(current.code)}${stale ? ' · кэш' : ''}` : 'погода недоступна'}</small></span><time>{new Intl.DateTimeFormat('ru-RU', { timeZone: city.zone, hour: '2-digit', minute: '2-digit' }).format(now)}</time></div>; })}
    <div class="air__sound"><div class="air__sound-head"><span>АМБИЕНТ / OFFLINE</span><label>Громкость <input type="range" min="0" max="100" value={Math.round(volume * 100)} aria-label="Громкость эмбиента" onInput={(e) => { const value = Number(e.currentTarget.value) / 100; setVolume(value); if (audio.current) audio.current.gain.gain.setTargetAtTime(value * (sound === 'rain' ? .35 : .8), audio.current.context.currentTime, .03); }} /></label></div><div class="air__modes" role="group" aria-label="Звук фона">{([{ id: 'rain', label: 'Дождь' }, { id: 'wind', label: 'Ночной ветер' }, { id: 'off', label: 'Выкл' }] as const).map((item) => <button type="button" key={item.id} class={sound === item.id ? 'is-on' : ''} aria-pressed={sound === item.id} onClick={() => choose(item.id)}>{item.label}</button>)}</div>{audioError && <small role="status">Звук недоступен в этом браузере.</small>}</div>
  </section>;
}
