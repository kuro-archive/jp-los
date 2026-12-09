import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  boot,
  clearPersistenceError,
  usePersistenceStatus,
} from '../store/live';
import { startAutoSync } from '../sync/auto';
import { DEPARTURE } from './config';
import './dash/fonts';
import './dash/dashboard.css';
import { useCovers } from './dash/covers';
import { buildCounters, UI_MIGRATIONS, useUiData } from './dash/data';
import { toYmd } from './dash/dates';
import { Dashboard } from './dash/Dashboard';
import { useFocusTimerLifecycle } from './dash/focusTimer';
import { useClock } from './dash/hooks';
import { createLazy } from './dash/lazy';
import type { CaptureKind, SectionId, Ymd } from './dash/model';
import { useMoney } from './dash/money';
import { FolderNav, folderFor } from './dash/FolderNav';
import { QuickCapture } from './dash/QuickCapture';
import { SECTIONS } from './dash/sections';
import { SectionScreen } from './dash/SectionScreen';
import { parseShareTargetSearch } from './dash/shareTarget';
import { appendInbox } from './dash/ops';
import { readSnowEnabled, Snowfall, writeSnowEnabled } from './dash/Snowfall';
import { applyTheme, readTheme, type ThemeId } from './dash/theme';
import {
  applySwUpdate,
  dismissSwUpdate,
  initPwaUpdater,
  subscribeSwUpdate,
} from './pwaUpdate';

const ClassicApp = createLazy(() => import('./App').then((m) => m.App));
const SettingsScreen = createLazy(() =>
  import('./dash/Settings').then((m) => m.SettingsScreen),
);

type Route =
  | { readonly k: 'home' }
  | { readonly k: 'section'; readonly id: SectionId }
  | { readonly k: 'settings' }
  | { readonly k: 'classic' };

function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  if (path === 'classic') return { k: 'classic' };
  if (path === 'settings') return { k: 'settings' };
  const section = SECTIONS.find((s) => s.id === path);
  return section !== undefined ? { k: 'section', id: section.id } : { k: 'home' };
}

function navigate(path: string): void {
  window.location.hash = path === '' ? '/' : `/${path}`;
}

interface CaptureRequest {
  readonly kind: CaptureKind;
  readonly day: Ymd;
}

interface ToastState {
  readonly message: string;
  readonly undo?: () => void;
  readonly actionLabel?: string;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function Root() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const nowMs = useClock(30_000);
  const today = toYmd(new Date(nowMs));
  const ui = useUiData();
  const persistence = usePersistenceStatus();
  const covers = useCovers();
  const money = useMoney(today);
  const [bootError, setBootError] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [capture, setCapture] = useState<CaptureRequest | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [snowEnabled, setSnowEnabled] = useState<boolean>(() => readSnowEnabled());
  const [theme, setTheme] = useState<ThemeId>(() => readTheme());
  const [swNeedRefresh, setSwNeedRefresh] = useState(false);
  const shareHandledRef = useRef(false);
  const toastTimer = useRef<number | undefined>(undefined);
  const prevRoute = useRef(route.k);

  useEffect(() => {
    initPwaUpdater();
    return subscribeSwUpdate((s) => setSwNeedRefresh(s.needRefresh));
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const changeTheme = useCallback((next: ThemeId): void => {
    applyTheme(next);
    setTheme(next);
  }, []);

  useEffect(() => {
    boot(UI_MIGRATIONS)
      .then(() => {
        setBootError(null);
        startAutoSync();
      })
      .catch((error: unknown) => {
        console.error('jp-los: ошибка инициализации базы', error);
        setBootError(error instanceof Error ? error.message : String(error));
      });
  }, []);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const notify = useCallback(
    (message: string, undo?: () => void, actionLabel?: string): void => {
      setToast(
        undo !== undefined
          ? { message, undo, ...(actionLabel !== undefined ? { actionLabel } : {}) }
          : { message },
      );
      window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(
        () => setToast(null),
        undo !== undefined ? 5200 : 2600,
      );
    },
    [],
  );

  useFocusTimerLifecycle(
    ui,
    today,
    useCallback((msg: string) => notify(msg), [notify]),
  );

  // Обработка системного «Поделиться → Life OS» на Android (Web Share Target)
  useEffect(() => {
    if (ui === null || shareHandledRef.current) return;
    shareHandledRef.current = true;
    const shared = parseShareTargetSearch(window.location.search);
    if (shared === null) return;
    appendInbox(ui.set, shared.formattedLine);
    const nextUrl = `${window.location.pathname}${shared.cleanSearch}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
    notify('Сохранено в быстрый блокнот');
  }, [ui, notify]);

  const toggleSnow = useCallback((): void => {
    setSnowEnabled((prev) => {
      const next = !prev;
      writeSnowEnabled(next);
      return next;
    });
  }, []);

  const openCapture = useCallback(
    (kind: CaptureKind = 'shift', day?: Ymd): void => {
      setCapture({ kind, day: day ?? today });
    },
    [today],
  );

  const closeCapture = useCallback((): void => setCapture(null), []);

  const { reload } = money;
  useEffect(() => {
    if (prevRoute.current === 'classic' && route.k !== 'classic') void reload();
    prevRoute.current = route.k;
  }, [route.k, reload]);

  useEffect(() => {
    const onHash = (): void => { setRoute(parseRoute(window.location.hash)); setArchiveOpen(false); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('ds-mode', route.k !== 'classic');
  }, [route.k]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.k, route.k === 'section' ? route.id : '']);

  // Глобальные хоткеи: ⌘K / Ctrl+K из любого места, N (или Т в русской раскладке) вне полей ввода
  useEffect(() => {
    if (route.k === 'classic') return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setArchiveOpen(false);
        setCapture((prev) => (prev !== null ? null : { kind: 'shift', day: today }));
        return;
      }
      if (capture === null && (archiveOpen || document.querySelector('[role=dialog]') === null) && !event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'g' && !isEditableElement(event.target)) {
        event.preventDefault();
        setArchiveOpen((open) => !open);
        return;
      }
      if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        (event.key === 'n' || event.key === 'N' || event.key === 'т' || event.key === 'Т') &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        setArchiveOpen(false);
        setCapture((prev) => (prev !== null ? prev : { kind: 'todo', day: today }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [route.k, today, capture, archiveOpen]);

  const handleSpotlightMove = useCallback((event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const card = target.closest<HTMLElement>('.d-card, .d-tile');
    if (card === null) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${Math.round(event.clientX - rect.left)}px`);
    card.style.setProperty('--my', `${Math.round(event.clientY - rect.top)}px`);
  }, []);

  if (route.k === 'classic') return <ClassicApp />;
  if (ui === null) {
    return (
      <div class="ds">
        {bootError !== null ? (
          <div class="d-sw-bar" role="alert">
            <span>Не удалось открыть базу IndexedDB: {bootError}</span>
          </div>
        ) : null}
      </div>
    );
  }

  const activeNav: '' | SectionId | 'settings' =
    route.k === 'home' ? '' : route.k === 'settings' ? 'settings' : route.id;
  const viewKey = route.k === 'section' ? `sec_${route.id}` : route.k;
  const bgSlot = route.k === 'section' ? route.id : 'banner';
  const ambientBgUrl = covers.urlFor(bgSlot);

  return (
    <div class="ds" style={`--folder-accent:${folderFor(activeNav).color}`} onPointerMove={handleSpotlightMove}>
      <div class="d-ambient-bg" aria-hidden="true">
        <img
          key={ambientBgUrl}
          class="d-ambient-bg__img"
          src={ambientBgUrl}
          alt=""
        />
        <div class="d-ambient-bg__vignette" />
      </div>

      <Snowfall enabled={snowEnabled} />

      <FolderNav
        active={activeNav}
        open={archiveOpen}
        counters={buildCounters(ui.data, `${money.view.balance.cardLabel} · чист. ${money.view.balance.netLabel}`)}
        homeMetric={`${ui.data.tasks.filter((task) => !task.done).length} активных задач`}
        covers={covers}
        nowMs={nowMs}
        snowEnabled={snowEnabled}
        onToggleSnow={toggleSnow}
        onNavigate={(path) => { setArchiveOpen(false); navigate(path); }}
        onOpenCapture={() => { setArchiveOpen(false); openCapture('shift'); }}
        onOpen={() => setArchiveOpen(true)}
        onClose={() => setArchiveOpen(false)}
      />

      <div key={viewKey} class="d-view-enter">
        {route.k === 'settings' ? (
          <SettingsScreen
            covers={covers}
            money={money}
            today={today}
            theme={theme}
            onChangeTheme={changeTheme}
            snowEnabled={snowEnabled}
            onToggleSnow={toggleSnow}
            onBack={() => navigate('')}
            onNotify={(m) => notify(m)}
          />
        ) : route.k === 'section' ? (
          <SectionScreen
            id={route.id}
            today={today}
            nowMs={nowMs}
            ui={ui}
            money={money}
            covers={covers}
            onCapture={(kind) => openCapture(kind)}
            onNotify={notify}
            onNavigate={navigate}
          />
        ) : (
          <Dashboard
            today={today}
            nowMs={nowMs}
            departure={DEPARTURE}
            money={money}
            ui={ui}
            covers={covers}
            onNavigate={navigate}
            onOpenCapture={openCapture}
            onNotify={notify}
          />
        )}
      </div>


      {capture !== null ? (
        <QuickCapture
          initialKind={capture.kind}
          initialDay={capture.day}
          today={today}
          ui={ui}
          money={money}
          onNavigate={navigate}
          onClose={closeCapture}
          onDone={notify}
        />
      ) : null}

      {!persistence.ok && persistence.error !== null ? (
        <div class="d-sw-bar" role="alert">
          <span>{persistence.error}</span>
          <button
            type="button"
            class="d-sw-bar__close"
            aria-label="Скрыть ошибку сохранения"
            onClick={() => clearPersistenceError()}
          >
            ×
          </button>
        </div>
      ) : null}

      {swNeedRefresh ? (
        <div class="d-sw-bar" role="status" aria-live="polite">
          <span>Доступна новая версия</span>
          <span class="d-sw-bar__sep" aria-hidden="true">·</span>
          <button
            type="button"
            class="d-toast__undo"
            onClick={() => void applySwUpdate()}
          >
            Обновить
          </button>
          <button
            type="button"
            class="d-sw-bar__close"
            aria-label="Скрыть уведомление об обновлении"
            onClick={() => dismissSwUpdate()}
          >
            ×
          </button>
        </div>
      ) : null}

      {toast !== null ? (
        <div class="d-toast" role="status">
          <span>{toast.message}</span>
          {toast.undo !== undefined ? (
            <button
              type="button"
              class="d-toast__undo"
              onClick={() => {
                const fn = toast.undo;
                setToast(null);
                window.clearTimeout(toastTimer.current);
                fn?.();
              }}
            >
              {toast.actionLabel ?? 'Отменить'}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
