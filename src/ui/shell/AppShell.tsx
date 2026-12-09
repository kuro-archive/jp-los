import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { syncAgo, useSyncStatus } from '../../sync/auto';
import type { PersistenceStatus } from '../../store/live';
import type { SectionId } from '../dash/model';
import type { ThemeId } from '../dash/theme';
import { BottomSheet } from '../system';
import './shell.css';

export type NavRouteId = '' | SectionId | 'settings';

export interface NavItemDef {
  readonly id: NavRouteId;
  readonly mark: string;
  readonly title: string;
  readonly shortTitle: string;
  readonly compactBadge?: string;
  readonly fullMetric?: string;
}

export interface SyncIndicatorState {
  readonly kind: 'synced' | 'syncing' | 'pending' | 'offline' | 'error' | 'off';
  readonly label: string;
  readonly detail: string;
}

export function resolveSyncIndicator(
  phase: 'off' | 'idle' | 'pending' | 'syncing' | 'error',
  lastAt: number | null,
  message: string,
  nowMs: number,
  online: boolean,
): SyncIndicatorState {
  if (!online && phase !== 'off') {
    return {
      kind: 'offline',
      label: 'Offline',
      detail: 'Нет сети · правки сохранены локально в IndexedDB',
    };
  }
  switch (phase) {
    case 'off':
      return {
        kind: 'off',
        label: 'Локально',
        detail: 'Gist-синк не подключён (данные в IndexedDB)',
      };
    case 'syncing':
      return {
        kind: 'syncing',
        label: 'Syncing…',
        detail: 'Идёт синхронизация с GitHub Gist',
      };
    case 'pending':
      return {
        kind: 'pending',
        label: 'Ожидает синка',
        detail: 'Есть локальные изменения для отправки в Gist',
      };
    case 'error':
      return {
        kind: 'error',
        label: 'Ошибка синка',
        detail: message ? `Ошибка синка: ${message}` : 'Ошибка синхронизации с GitHub Gist',
      };
    case 'idle':
      return {
        kind: 'synced',
        label: lastAt !== null ? `Synced · ${syncAgo(lastAt, nowMs)}` : 'Synced',
        detail: `Gist синхронизирован (${syncAgo(lastAt, nowMs)})`,
      };
  }
}

export interface AppShellProps {
  readonly active: NavRouteId;
  readonly counters: Readonly<Record<SectionId, string>>;
  readonly compactBadges: Readonly<Record<SectionId | 'home', string>>;
  readonly daysToDeparture: number;
  readonly nowMs: number;
  readonly theme: ThemeId;
  readonly onToggleLightDark: () => void;
  readonly snowEnabled: boolean;
  readonly onToggleSnow: () => void;
  readonly persistence: PersistenceStatus;
  readonly onNavigate: (path: string) => void;
  readonly onOpenCapture: () => void;
  readonly onOpenArchiveFan: () => void;
  readonly children: ComponentChildren;
}

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  useEffect(() => {
    const onUp = (): void => setOnline(true);
    const onDown = (): void => setOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);
  return online;
}

export function AppShell({
  active,
  counters,
  compactBadges,
  daysToDeparture,
  nowMs,
  theme,
  onToggleLightDark,
  snowEnabled,
  onToggleSnow,
  persistence,
  onNavigate,
  onOpenCapture,
  onOpenArchiveFan,
  children,
}: AppShellProps): VNode {
  const sync = useSyncStatus();
  const online = useOnlineStatus();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const syncInfo = resolveSyncIndicator(
    sync.phase,
    sync.lastAt,
    sync.message,
    nowMs,
    online,
  );

  const navItems: readonly NavItemDef[] = [
    {
      id: '',
      mark: '静',
      title: 'Сегодня',
      shortTitle: 'Сегодня',
      compactBadge: compactBadges.home,
      fullMetric: `Command Center · ${compactBadges.home}`,
    },
    {
      id: 'finance',
      mark: '金',
      title: 'Финансы',
      shortTitle: 'Финансы',
      compactBadge: compactBadges.finance,
      fullMetric: counters.finance,
    },
    {
      id: 'dotnet',
      mark: '技',
      title: 'Middle .NET',
      shortTitle: '.NET',
      compactBadge: compactBadges.dotnet,
      fullMetric: counters.dotnet,
    },
    {
      id: 'japanese',
      mark: '語',
      title: 'Японский',
      shortTitle: '日本語',
      compactBadge: compactBadges.japanese,
      fullMetric: counters.japanese,
    },
    {
      id: 'projects',
      mark: '道',
      title: 'План JP28',
      shortTitle: 'План',
      compactBadge: compactBadges.projects,
      fullMetric: counters.projects,
    },
    {
      id: 'study',
      mark: '学',
      title: 'Учёба',
      shortTitle: 'Учёба',
      compactBadge: compactBadges.study,
      fullMetric: counters.study,
    },
    {
      id: 'archive',
      mark: '庫',
      title: 'Архив и списки',
      shortTitle: 'Архив',
      compactBadge: compactBadges.archive,
      fullMetric: counters.archive,
    },
  ];

  const activeDef =
    navItems.find((item) => item.id === active) ??
    (active === 'settings'
      ? { id: 'settings' as const, mark: '設', title: 'Настройки', shortTitle: 'Настройки' }
      : navItems[0]!);

  const go = (path: string): void => {
    setMobileMenuOpen(false);
    onNavigate(path);
  };

  return (
    <div class="ui-shell">
      {/* Desktop Sidebar */}
      <aside class="ui-sidebar" aria-label="Основная навигация">
        <div class="ui-sidebar__brand-row">
          <button type="button" class="ui-sidebar__brand" onClick={() => go('')}>
            <span class="ui-sidebar__seal" lang="ja" aria-hidden="true">
              静
            </span>
            <span class="ui-sidebar__brand-txt">
              <span class="ui-sidebar__brand-title">Life OS</span>
              <span class="ui-sidebar__brand-sub">JP28 · {daysToDeparture} дн.</span>
            </span>
          </button>
        </div>

        <button
          type="button"
          class="ui-sidebar__capture"
          onClick={onOpenCapture}
          aria-label="Быстрая запись и глобальный поиск (Ctrl+K)"
        >
          <span class="ui-sidebar__capture-left">
            <span class="ui-sidebar__capture-plus" aria-hidden="true">
              ＋
            </span>
            <span>Быстрый ввод / Поиск</span>
          </span>
          <kbd class="ui-sidebar__kbd">⌘K</kbd>
        </button>

        <div class="ui-sidebar__group-lbl">Разделы</div>
        <nav class="ui-sidebar__nav" aria-label="Разделы системы">
          {navItems.map((item) => {
            const isActive = active === item.id;
            return (
              <button
                key={item.id || 'home'}
                type="button"
                class={isActive ? 'ui-nav-item is-active' : 'ui-nav-item'}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => go(item.id)}
              >
                <span class="ui-nav-item__left">
                  <span class="ui-nav-item__mark" lang="ja" aria-hidden="true">
                    {item.mark}
                  </span>
                  <span class="ui-nav-item__title">{item.title}</span>
                </span>
                {item.compactBadge ? (
                  <span class="ui-nav-item__badge">{item.compactBadge}</span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div class="ui-sidebar__footer">
          <button
            type="button"
            class="ui-sync-pill"
            title={
              !persistence.ok && persistence.error
                ? persistence.error
                : syncInfo.detail
            }
            onClick={() => go('settings')}
          >
            <span class="ui-sync-pill__left">
              <i
                class={`ui-sync-lamp ui-sync-lamp--${!persistence.ok ? 'error' : syncInfo.kind}`}
                aria-hidden="true"
              />
              <span class="ui-sync-pill__txt">
                {!persistence.ok ? 'Ошибка IndexedDB' : syncInfo.label}
              </span>
            </span>
            <span aria-hidden="true">設</span>
          </button>

          <div class="ui-sidebar__tools">
            <button
              type="button"
              class={active === 'settings' ? 'ui-tool-btn is-on' : 'ui-tool-btn'}
              onClick={() => go('settings')}
              title="Настройки, темы и резервные копии"
            >
              <span>設</span>
              <span>Настройки</span>
            </button>
            <button
              type="button"
              class={theme === 'washi' ? 'ui-tool-btn is-on' : 'ui-tool-btn'}
              onClick={onToggleLightDark}
              title={
                theme === 'washi'
                  ? 'Переключить на тёмную тему (Графит)'
                  : 'Переключить на светлую тему (Бумага Васи)'
              }
              aria-label="Переключить светлую/тёмную тему"
            >
              {theme === 'washi' ? '☀' : '☾'}
            </button>
            <button
              type="button"
              class={snowEnabled ? 'ui-tool-btn is-on' : 'ui-tool-btn'}
              onClick={onToggleSnow}
              title="Фоновый снег"
              aria-label="Переключить снег"
              aria-pressed={snowEnabled}
            >
              ❄
            </button>
            <button
              type="button"
              class="ui-tool-btn"
              onClick={onOpenArchiveFan}
              title="Картотека обложек (G)"
              aria-label="Открыть картотеку (G)"
            >
              ▤
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Sticky Top Bar */}
      <header class="ui-mobile-topbar">
        <button type="button" class="ui-mobile-topbar__brand" onClick={() => go('')}>
          <span class="ui-sidebar__seal" lang="ja" aria-hidden="true">
            {activeDef.mark}
          </span>
          <span>{activeDef.title}</span>
        </button>

        <div class="ui-mobile-topbar__right">
          <button
            type="button"
            class="ui-mobile-chip"
            title={syncInfo.detail}
            onClick={() => go('settings')}
          >
            <i
              class={`ui-sync-lamp ui-sync-lamp--${!persistence.ok ? 'error' : syncInfo.kind}`}
              aria-hidden="true"
            />
            <span>{!persistence.ok ? 'IDB!' : syncInfo.kind === 'synced' ? 'Sync' : syncInfo.label}</span>
          </button>
          <button
            type="button"
            class="ui-mobile-chip"
            aria-label="Все разделы и настройки"
            onClick={() => setMobileMenuOpen(true)}
          >
            <span>≡</span>
            <span>Меню</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div class="ui-shell__main">{children}</div>

      {/* Mobile Thumb-Zone Bottom Navigation */}
      <nav class="ui-bottom-nav" aria-label="Нижняя навигация">
        <button
          type="button"
          class={active === '' ? 'ui-bottom-nav__btn is-active' : 'ui-bottom-nav__btn'}
          aria-current={active === '' ? 'page' : undefined}
          onClick={() => go('')}
        >
          <span class="ui-bottom-nav__mark" lang="ja" aria-hidden="true">
            静
          </span>
          <span class="ui-bottom-nav__lbl">Сегодня</span>
        </button>

        <button
          type="button"
          class={active === 'finance' ? 'ui-bottom-nav__btn is-active' : 'ui-bottom-nav__btn'}
          aria-current={active === 'finance' ? 'page' : undefined}
          onClick={() => go('finance')}
        >
          <span class="ui-bottom-nav__mark" lang="ja" aria-hidden="true">
            金
          </span>
          <span class="ui-bottom-nav__lbl">Финансы</span>
        </button>

        <button
          type="button"
          class="ui-bottom-nav__fab"
          aria-label="Быстрый ввод или поиск"
          onClick={onOpenCapture}
        >
          ＋
        </button>

        <button
          type="button"
          class={active === 'dotnet' ? 'ui-bottom-nav__btn is-active' : 'ui-bottom-nav__btn'}
          aria-current={active === 'dotnet' ? 'page' : undefined}
          onClick={() => go('dotnet')}
        >
          <span class="ui-bottom-nav__mark" lang="ja" aria-hidden="true">
            技
          </span>
          <span class="ui-bottom-nav__lbl">.NET</span>
        </button>

        <button
          type="button"
          class={active === 'japanese' ? 'ui-bottom-nav__btn is-active' : 'ui-bottom-nav__btn'}
          aria-current={active === 'japanese' ? 'page' : undefined}
          onClick={() => go('japanese')}
        >
          <span class="ui-bottom-nav__mark" lang="ja" aria-hidden="true">
            語
          </span>
          <span class="ui-bottom-nav__lbl">Японский</span>
        </button>
      </nav>

      {/* Mobile All-Sections Drawer (BottomSheet) */}
      <BottomSheet
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="Разделы · 静 Life OS"
        subtitle={`До вылета JP28: ${daysToDeparture} дн. · ${syncInfo.detail}`}
      >
        <div class="ui-more-list">
          {navItems.map((item) => (
            <button
              key={item.id || 'home'}
              type="button"
              class={active === item.id ? 'ui-more-item is-active' : 'ui-more-item'}
              onClick={() => go(item.id)}
            >
              <span class="ui-more-item__left">
                <span class="ui-sidebar__seal" lang="ja" aria-hidden="true">
                  {item.mark}
                </span>
                <span class="ui-more-item__info">
                  <span class="ui-more-item__title">{item.title}</span>
                  {item.fullMetric ? (
                    <span class="ui-more-item__sub">{item.fullMetric}</span>
                  ) : null}
                </span>
              </span>
              <span aria-hidden="true">→</span>
            </button>
          ))}

          <button
            type="button"
            class={active === 'settings' ? 'ui-more-item is-active' : 'ui-more-item'}
            onClick={() => go('settings')}
          >
            <span class="ui-more-item__left">
              <span class="ui-sidebar__seal" lang="ja" aria-hidden="true">
                設
              </span>
              <span class="ui-more-item__info">
                <span class="ui-more-item__title">Настройки и синхронизация</span>
                <span class="ui-more-item__sub">Темы · Gist-синк · Бэкапы · Приватный профиль</span>
              </span>
            </span>
            <span aria-hidden="true">→</span>
          </button>

          <div class="d-grid-2 d-mt-8">
            <button
              type="button"
              class="ui-btn"
              onClick={() => {
                onToggleLightDark();
              }}
            >
              {theme === 'washi' ? '☾ Тёмная тема' : '☀ Светлая тема'}
            </button>
            <button
              type="button"
              class="ui-btn"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenArchiveFan();
              }}
            >
              ▤ Картотека
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
