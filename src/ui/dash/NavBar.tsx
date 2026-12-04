import { useState } from 'preact/hooks';
import { runSync, syncAgo, useSyncStatus } from '../../sync/auto';
import { IconSnowflake } from './icons';
import type { SectionId } from './model';

interface NavItem {
  readonly path: '' | SectionId | 'settings';
  readonly mark?: string;
  readonly label: string;
}

const DESKTOP_ITEMS: readonly NavItem[] = [
  { path: '', label: 'Главная' },
  { path: 'finance', mark: '金', label: 'Финансы' },
  { path: 'dotnet', mark: '技', label: '.NET' },
  { path: 'japanese', mark: '語', label: 'Язык' },
  { path: 'projects', mark: '道', label: 'Проекты' },
  { path: 'study', mark: '学', label: 'Учёба' },
  { path: 'archive', mark: '庫', label: 'Списки' },
  { path: 'settings', label: 'Настройки' },
];

const MORE_ITEMS: ReadonlyArray<{
  readonly path: SectionId | 'settings';
  readonly mark: string;
  readonly label: string;
  readonly sub: string;
}> = [
  { path: 'japanese', mark: '語', label: 'Японский', sub: 'JLPT N5→N3 · карточки · таймер' },
  { path: 'projects', mark: '道', label: 'Проекты', sub: 'Маршрут JP28 · вехи · протоколы' },
  { path: 'study', mark: '学', label: 'Учёба', sub: 'Школа 21 · колледж · дедлайны' },
  { path: 'archive', mark: '庫', label: 'Списки', sub: 'Коллекции · заметки · книга памяти' },
  { path: 'settings', mark: '設', label: 'Настройки', sub: 'Gist-синк · обложки · бэкап JSON' },
];

export interface TopNavProps {
  readonly active: '' | SectionId | 'settings';
  readonly nowMs: number;
  readonly snowEnabled: boolean;
  readonly onToggleSnow: () => void;
  readonly onNavigate: (path: string) => void;
  readonly onOpenCapture: () => void;
}

export function TopNav({
  active,
  nowMs,
  snowEnabled,
  onToggleSnow,
  onNavigate,
  onOpenCapture,
}: TopNavProps) {
  const sync = useSyncStatus();

  const syncTitle =
    sync.phase === 'off'
      ? 'Синк не подключён'
      : sync.phase === 'syncing'
        ? 'Синхронизация с Gist…'
        : sync.phase === 'pending'
          ? 'Есть несохранённые в Gist изменения'
          : sync.phase === 'error'
            ? `Ошибка синка: ${sync.message}`
            : `Синк: ${syncAgo(sync.lastAt, nowMs)}`;

  return (
    <nav class="d-topnav" aria-label="Разделы приложения">
      <div class="ds-wrap d-topnav__inner">
        <button
          type="button"
          class="d-topnav__brand"
          onClick={() => onNavigate('')}
          title="На главную"
        >
          <span class="d-topnav__seal" lang="ja">
            静
          </span>
          <span>
            JP28<span class="d-sep">·</span>OS
          </span>
        </button>

        <div class="d-topnav__links" role="menubar">
          {DESKTOP_ITEMS.map((item) => {
            const isOn = active === item.path;
            return (
              <button
                type="button"
                key={item.path || 'home'}
                class={isOn ? 'd-topnav__link is-on' : 'd-topnav__link'}
                aria-current={isOn ? 'page' : undefined}
                onClick={() => onNavigate(item.path)}
              >
                {item.mark !== undefined ? (
                  <span class="d-topnav__mark" lang="ja">
                    {item.mark}
                  </span>
                ) : null}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div class="d-topnav__right">
          <button
            type="button"
            class={snowEnabled ? 'd-snow-btn is-on' : 'd-snow-btn'}
            title={snowEnabled ? 'Снег включён (нажмите, чтобы скрыть)' : 'Включить тихий снег'}
            aria-label="Переключить снег"
            aria-pressed={snowEnabled}
            onClick={onToggleSnow}
          >
            <IconSnowflake size={15} />
          </button>

          <button
            type="button"
            class={`d-sync-dot d-sync-dot--${sync.phase}`}
            title={syncTitle}
            onClick={() => onNavigate('settings')}
          >
            <span class="d-sync-dot__lamp" aria-hidden="true" />
            <span class="d-sync-dot__label d-num">
              {sync.phase === 'off'
                ? 'локально'
                : sync.phase === 'syncing'
                  ? 'синк…'
                  : sync.phase === 'error'
                    ? 'ошибка'
                    : 'gist'}
            </span>
          </button>

          <button
            type="button"
            class="d-topnav__plus"
            aria-label="Быстрый захват (N или ⌘K)"
            title="Быстрый захват (N / ⌘K)"
            onClick={onOpenCapture}
          >
            <span>＋</span>
            <kbd class="d-num">⌘K</kbd>
          </button>
        </div>
      </div>
    </nav>
  );
}

export interface MobileNavProps {
  readonly active: '' | SectionId | 'settings';
  readonly nowMs: number;
  readonly snowEnabled: boolean;
  readonly onToggleSnow: () => void;
  readonly onNavigate: (path: string) => void;
  readonly onOpenCapture: () => void;
  readonly onNotify: (msg: string) => void;
}

export function MobileNav({
  active,
  nowMs,
  snowEnabled,
  onToggleSnow,
  onNavigate,
  onOpenCapture,
  onNotify,
}: MobileNavProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const sync = useSyncStatus();

  const isMoreActive =
    active === 'japanese' ||
    active === 'projects' ||
    active === 'study' ||
    active === 'archive' ||
    active === 'settings';

  const pick = (path: string): void => {
    setMoreOpen(false);
    onNavigate(path);
  };

  const triggerSync = async (): Promise<void> => {
    if (sync.phase === 'off') {
      setMoreOpen(false);
      onNavigate('settings');
      onNotify('Подключите GitHub Gist в настройках');
      return;
    }
    try {
      await runSync();
      onNotify('Синхронизация с Gist выполнена');
    } catch (e: unknown) {
      onNotify(`Ошибка синка: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const syncLabel =
    sync.phase === 'off'
      ? 'Не подключён · открыть'
      : sync.phase === 'syncing'
        ? 'Синхронизация…'
        : sync.phase === 'error'
          ? 'Ошибка · повторить'
          : sync.phase === 'pending'
            ? 'Есть правки · отправить'
            : `Синк: ${syncAgo(sync.lastAt, nowMs)}`;

  return (
    <>
      <nav class="d-nav" aria-label="Нижняя навигация">
        <button
          type="button"
          class={active === '' && !moreOpen ? 'd-nav__item is-on' : 'd-nav__item'}
          onClick={() => pick('')}
        >
          Главная
        </button>
        <button
          type="button"
          class={active === 'finance' && !moreOpen ? 'd-nav__item is-on' : 'd-nav__item'}
          onClick={() => pick('finance')}
        >
          Финансы
        </button>
        <button
          type="button"
          class="d-nav__plus"
          aria-label="Быстрая запись"
          onClick={() => {
            setMoreOpen(false);
            onOpenCapture();
          }}
        >
          ＋
        </button>
        <button
          type="button"
          class={active === 'dotnet' && !moreOpen ? 'd-nav__item is-on' : 'd-nav__item'}
          onClick={() => pick('dotnet')}
        >
          .NET
        </button>
        <button
          type="button"
          class={moreOpen || isMoreActive ? 'd-nav__item is-on' : 'd-nav__item'}
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
        >
          Ещё
        </button>
      </nav>

      {moreOpen ? (
        <div
          class="d-sheet-bg"
          role="dialog"
          aria-modal="true"
          aria-label="Разделы и быстрые переключатели"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div class="d-sheet d-more-sheet">
            <div class="d-sheet__handle" aria-hidden="true" />
            <div class="d-sheet__head">
              <span class="d-sheet__title">Разделы · JP28</span>
              <button
                type="button"
                class="d-sheet__x"
                aria-label="Закрыть меню"
                onClick={() => setMoreOpen(false)}
              >
                ×
              </button>
            </div>

            <div class="d-more-list">
              {MORE_ITEMS.map((item) => {
                const on = active === item.path;
                return (
                  <button
                    type="button"
                    key={item.path}
                    class={on ? 'd-more-item is-on' : 'd-more-item'}
                    onClick={() => pick(item.path)}
                  >
                    <span class="d-more-item__seal" lang="ja">
                      {item.mark}
                    </span>
                    <span class="d-more-item__body">
                      <span class="d-more-item__title">{item.label}</span>
                      <span class="d-more-item__sub">{item.sub}</span>
                    </span>
                    <span class="d-more-item__chev" aria-hidden="true">
                      ›
                    </span>
                  </button>
                );
              })}
            </div>

            <div class="d-more-bar">
              <button
                type="button"
                class={`d-more-util d-sync-dot--${sync.phase}`}
                disabled={sync.phase === 'syncing'}
                onClick={() => void triggerSync()}
              >
                <span class="d-sync-dot__lamp" aria-hidden="true" />
                <span class="d-more-util__text">
                  <strong>Sync Gist</strong>
                  <small class="d-num">{syncLabel}</small>
                </span>
              </button>

              <button
                type="button"
                class={snowEnabled ? 'd-more-snow is-on' : 'd-more-snow'}
                aria-pressed={snowEnabled}
                onClick={onToggleSnow}
              >
                <IconSnowflake size={14} />
                <span>{snowEnabled ? 'Снег: ВКЛ' : 'Снег: ВЫКЛ'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
