import { useEffect, useRef, useState } from 'preact/hooks';
import { syncAgo, useSyncStatus } from '../../sync/auto';
import {
  AMBIENT_SCENES,
  getAmbientSnapshot,
  setAmbientSound,
  subscribeAmbient,
} from './ambientAudio';
import { usePlainFolders, type CoversApi } from './covers';
import type { TimerState } from './data';
import { formatTimerMmSs, timerModeLabel } from './focusTimer';
import type { FolderCoverId, PosterSlot, SectionId } from './model';
import { hideBrokenImage } from './photos';
import { initPaperTexture } from './paperTexture';
import { setArchiveActive } from './archiveActivity';
import './folder-nav.css';

export type FolderPath = '' | SectionId | 'settings';
interface Folder { path: FolderPath; title: string; code: string; short: string; color: string; ink: string }
export const FOLDERS: readonly Folder[] = [
  { path: '', title: 'Dashboard', code: 'DASHBOARD', short: 'HOME', color: '#8D917E', ink: '#161815' },
  { path: 'finance', title: 'Финансы', code: 'ФИНАНСЫ', short: 'FIN', color: '#A58562', ink: '#181410' },
  { path: 'dotnet', title: 'Middle .NET', code: 'MIDDLE .NET', short: '.NET', color: '#6E7F91', ink: '#111820' },
  { path: 'japanese', title: '日本語', code: '日本語', short: 'JP', color: '#D5CEBC', ink: '#191815' },
  { path: 'projects', title: 'Проекты', code: 'ПРОЕКТЫ', short: 'PLAN', color: '#3A483F', ink: '#E9EAE4' },
  { path: 'study', title: 'Учёба', code: 'УЧЁБА', short: 'STUDY', color: '#8E6459', ink: '#F2ECE8' },
  { path: 'archive', title: 'Списки', code: 'СПИСКИ', short: 'LIST', color: '#52585B', ink: '#ECEEEB' },
  { path: 'settings', title: 'Настройки', code: 'НАСТРОЙКИ', short: 'CFG', color: '#2E3330', ink: '#D8DBD5' },
];
export const folderFor = (path: FolderPath): Folder => FOLDERS.find((folder) => folder.path === path) ?? FOLDERS[0]!;

interface Props {
  active: FolderPath; open: boolean; counters: Readonly<Record<SectionId, string>>;
  homeMetric: string; covers: CoversApi; nowMs: number; snowEnabled: boolean;
  timer?: TimerState | null;
  onToggleSnow: () => void; onNavigate: (path: string) => void; onOpenCapture: () => void;
  onOpen: () => void; onClose: () => void;
}
function metric(folder: Folder, props: Props): string {
  if (folder.path === '') return props.homeMetric;
  if (folder.path === 'settings') return 'Обложки · тема · синхронизация';
  return props.counters[folder.path];
}
export function folderCoverId(path: FolderPath): FolderCoverId { return path === '' ? 'home' : path; }
export function folderPosterSlot(path: FolderPath): PosterSlot { return `folder_${folderCoverId(path)}`; }
function cover(folder: Folder, covers: CoversApi): string { return covers.urlFor(folderPosterSlot(folder.path)); }
function folderStyle(folder: Folder, index: number): string {
  return `--paper:${folder.color};--ink:${folder.ink};--idx:${index};--tab:${index % 4}`;
}

export function MobileFolderDeck(props: Props & { readonly plainFolders: readonly FolderCoverId[] }) {
  return <div class="folder-deck" aria-label="Папки картотеки">
    <div class="folder-deck__intro"><span>JP28 / ARCHIVE</span><h1>Картотека</h1><p>Восемь папок для жизни, которую ты строишь.</p></div>
    {FOLDERS.map((folder, index) => <button type="button" key={folder.code} class={props.active === folder.path ? "folder-mobile paper-texture is-current" : "folder-mobile paper-texture"} style={folderStyle(folder, index)} onClick={() => props.onNavigate(folder.path)} aria-current={props.active === folder.path ? "page" : undefined} aria-label={`${folder.title}: ${metric(folder, props)}`}>
      <span class="folder-mobile__tab">CODE_0{index} // {folder.code}</span>
      <span class="folder-mobile__body"><span class="folder-mobile__number">JP28_0{index} / DOSSIER</span><strong>{folder.title}</strong><span class="folder-mobile__metric">{metric(folder, props)}</span><span class="folder-mobile__open">ОТКРЫТЬ ↗</span></span>
      {props.plainFolders.includes(folderCoverId(folder.path)) ? null : <img class="folder-mobile__cover" key={cover(folder, props.covers)} src={cover(folder, props.covers)} alt="" onError={hideBrokenImage} />}
    </button>)}
    <div class="folder-deck__end">JP28 / 00—07 · 静</div>
  </div>;
}

export function FolderNav(props: Props) {
  const sync = useSyncStatus();
  const plainFolders = usePlainFolders();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [timerTick, setTimerTick] = useState(() => Date.now());
  const [ambient, setAmbient] = useState(() => getAmbientSnapshot());
  useEffect(() => subscribeAmbient(() => setAmbient(getAmbientSnapshot())), []);
  useEffect(() => {
    if (!props.timer) return undefined;
    setTimerTick(Date.now());
    const id = window.setInterval(() => setTimerTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [props.timer]);
  useEffect(() => { if (!props.open) setHoveredIdx(null); }, [props.open]);
  useEffect(() => { initPaperTexture(); }, []);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;
  const [mounted, setMounted] = useState(props.open);

  useEffect(() => {
    if (props.open) {
      setMounted(true);
      return undefined;
    }
    if (!mounted) return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setMounted(false), reduced ? 0 : 280);
    return () => window.clearTimeout(timer);
  }, [props.open, mounted]);

  useEffect(() => {
    if (!mounted) return undefined;
    setArchiveActive(true);
    return () => setArchiveActive(false);
  }, [mounted]);

  useEffect(() => {
    if (!props.open || !mounted) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); return; }
      if (e.key !== 'Tab') return;
      const buttons = Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
        .filter((button) => button.getClientRects().length > 0 && !button.disabled);
      if (buttons.length === 0) return;
      const first = buttons[0]!;
      const last = buttons[buttons.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = previousOverflow; previous?.focus({ preventScroll: true }); };
  }, [props.open, mounted]);
  const timerBadge = props.timer
    ? `${formatTimerMmSs(Math.max(0, props.timer.endsAt - timerTick))} · ${timerModeLabel(props.timer.mode)}`
    : null;
  const ambientLabel =
    ambient.sound !== 'off'
      ? (AMBIENT_SCENES.find((s) => s.id === ambient.sound)?.label ?? 'Звук')
      : null;
  const syncTitle = sync.phase === 'error' ? `Ошибка синка: ${sync.message}` : sync.phase === 'off' ? 'Синхронизация не подключена' : sync.phase === 'syncing' ? 'Синхронизация…' : sync.phase === 'pending' ? 'Есть несохранённые изменения' : `Синк: ${syncAgo(sync.lastAt, props.nowMs)}`;
  return <>
    <nav class="folder-rack" aria-label="Разделы картотеки">
      <button type="button" class="folder-rack__menu" onClick={props.onOpen} title="Картотека (G)" aria-label="Открыть картотеку">≡<span>Картотека</span></button>
      <div class="folder-rack__spines">{FOLDERS.map((folder, index) => <button type="button" key={folder.code} class={props.active === folder.path ? 'folder-spine paper-texture is-active' : 'folder-spine paper-texture'} style={folderStyle(folder, index)} onClick={() => props.onNavigate(folder.path)} aria-current={props.active === folder.path ? 'page' : undefined} aria-label={`${folder.title}: ${metric(folder, props)}`}><span>0{index} // {folder.short}</span><span class="folder-spine__tooltip">{folder.title}<small>{metric(folder, props)}</small></span></button>)}</div>
    </nav>
    <div class="folder-utilities" aria-label="Утилиты">
      {timerBadge !== null ? (
        <button
          type="button"
          class="folder-timer-pill"
          title="Активный фокус-таймер · перейти к «Сейчас»"
          onClick={() => props.onNavigate('')}
        >
          <i class="folder-timer-dot" aria-hidden="true" /> {timerBadge}
        </button>
      ) : null}
      {ambientLabel !== null ? (
        <button
          type="button"
          class="folder-ambient-pill"
          title={`Эмбиент: ${ambientLabel} · нажми, чтобы выключить`}
          onClick={() => setAmbientSound('off')}
        >
          ♪ {ambientLabel}
        </button>
      ) : null}
      <button type="button" title={syncTitle} onClick={() => props.onNavigate('settings')}><i class={`folder-sync folder-sync--${sync.phase}`} /> {sync.phase === 'off' ? 'локально' : sync.phase === 'error' ? 'ошибка' : sync.phase === 'syncing' ? 'синк…' : 'gist'}</button>
      <button type="button" aria-label="Переключить снег" aria-pressed={props.snowEnabled} onClick={props.onToggleSnow}>❄</button>
      <button type="button" onClick={props.onOpenCapture} aria-label="Быстрая запись или поиск">＋ <kbd>⌘K</kbd></button>
    </div>
    <div class="folder-mobile-edge" style={`--paper:${folderFor(props.active).color};--ink:${folderFor(props.active).ink}`}>
      <button type="button" onClick={props.onOpen}>↑ К папкам</button>
      {timerBadge !== null ? (
        <button type="button" class="folder-mobile-timer" onClick={() => props.onNavigate('')}>
          ● {timerBadge}
        </button>
      ) : (
        <span>JP28 // {folderFor(props.active).code}</span>
      )}
    </div>
    <nav class="folder-bottom" aria-label="Нижняя навигация"><button type="button" onClick={props.onOpen}>▤ <span>Папки</span></button><button type="button" class="folder-bottom__plus" onClick={props.onOpenCapture} aria-label="Быстрая запись или поиск">＋</button><button type="button" onClick={() => props.onNavigate('')}>静 <span>Главная</span></button></nav>
    {mounted && <div ref={dialogRef} class={props.open ? "folder-overlay is-open" : "folder-overlay is-closing"} role="dialog" aria-modal="true" aria-label="Картотека" aria-hidden={!props.open}>
      <button ref={closeRef} type="button" class="folder-overlay__close" onClick={props.onClose} aria-label="Закрыть картотеку">× <span>Закрыть</span></button>
      <MobileFolderDeck {...props} plainFolders={plainFolders} />
      <div class="folder-fan">
        <div class="folder-fan__heading">
          <div><span class="folder-fan__eyebrow">JP28 / PERSONAL ARCHIVE <i>●</i> VOL. 01</span><h1>Картотека<span> 00—07</span></h1><p>Восемь папок. Одна история.</p></div>
          <div class="folder-fan__hint">НАВЕДИТЕ, ЧТОБЫ ПРИОТКРЫТЬ<br /><span>ВЫБЕРИТЕ ПАПКУ ↗</span></div>
        </div>
        <div class="folder-fan__items" onMouseLeave={() => setHoveredIdx(null)}><div class="folder-binding paper-texture" aria-hidden="true"><strong>JP28 DAILY_00–07</strong><small>FILE_00 //</small></div>{FOLDERS.map((folder, index) => <button type="button" key={folder.code} class={['folder-fan__item', 'paper-texture', props.active === folder.path ? 'is-current' : '', hoveredIdx === index ? 'is-peek' : '', hoveredIdx !== null && index > hoveredIdx ? 'is-shifted' : '', plainFolders.includes(folderCoverId(folder.path)) ? 'is-plain' : ''].filter(Boolean).join(' ')} style={folderStyle(folder, index)} onMouseEnter={() => setHoveredIdx(index)} onFocus={() => setHoveredIdx(index)} onBlur={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.parentElement?.contains(event.relatedTarget)) setHoveredIdx(null); }} onClick={() => props.onNavigate(folder.path)} aria-label={`${folder.title}: ${metric(folder, props)}`} aria-current={props.active === folder.path ? 'page' : undefined}>
          <span class="folder-fan__tab">CODE_00{index} // {folder.short}</span>
          <span class="folder-fan__surface">
            <span class="folder-fan__top"><span class="folder-fan__log">LOG / <span>0{index}–A</span></span></span>
            {plainFolders.includes(folderCoverId(folder.path)) ? <span class="folder-fan__plain"><strong>{folder.title}</strong><small>{metric(folder, props)}</small></span> : <span class="folder-fan__image"><img key={cover(folder, props.covers)} src={cover(folder, props.covers)} alt="" onError={hideBrokenImage} /></span>}
            <span class="folder-fan__caption"><strong>{folder.title}</strong><small>{metric(folder, props)}</small></span>
            <span class="folder-fan__foot">ARCHIVE / 0{index} <span>静</span></span>
          </span>
        </button>)}</div>
      </div>
    </div>}
  </>;
}
