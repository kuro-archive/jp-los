import { h } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyTheme,
  getThemeMeta,
  isThemeId,
  readTheme,
  THEMES,
} from '../../src/ui/dash/theme';
import {
  acquireBodyScrollLock,
  Badge,
  BottomSheet,
  buildBadgeClassName,
  buildButtonClassName,
  buildCardClassName,
  Button,
  Card,
  computeProgressMetrics,
  Field,
  IconButton,
  Input,
  Modal,
  ProgressBar,
  Textarea,
  Toast,
  ToastViewport,
} from '../../src/ui/system';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Фаза 1 — Темы (Dark-first + опциональная светлая Washi)', () => {
  it('содержит 3 тёмные темы и опциональную светлую тему washi с валидными метаданными', () => {
    expect(THEMES.map((t) => t.id)).toEqual(['tokyo', 'pine', 'showa', 'washi']);
    expect(getThemeMeta('tokyo').scheme).toBe('dark');
    expect(getThemeMeta('washi').scheme).toBe('light');
    expect(isThemeId('washi')).toBe(true);
    expect(isThemeId('unknown')).toBe(false);
  });

  it('readTheme и applyTheme синхронизируют localStorage, data-theme, colorScheme и meta theme-color', () => {
    const store = new Map<string, string>();
    const attrs = new Map<string, string>();
    const schemeMetaAttrs = new Map<string, string>();
    const colorMetaAttrs = new Map<string, string>();
    const docStyle = { colorScheme: 'dark' };

    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    vi.stubGlobal('document', {
      documentElement: {
        style: docStyle,
        setAttribute: (k: string, v: string) => attrs.set(k, v),
      },
      querySelector: (sel: string) => {
        if (sel === 'meta[name="color-scheme"]') {
          return { setAttribute: (k: string, v: string) => schemeMetaAttrs.set(k, v) };
        }
        if (sel === 'meta[name="theme-color"]') {
          return { setAttribute: (k: string, v: string) => colorMetaAttrs.set(k, v) };
        }
        return null;
      },
    });

    expect(readTheme()).toBe('tokyo');

    applyTheme('washi');
    expect(readTheme()).toBe('washi');
    expect(attrs.get('data-theme')).toBe('washi');
    expect(docStyle.colorScheme).toBe('light');
    expect(schemeMetaAttrs.get('content')).toBe('light');
    expect(colorMetaAttrs.get('content')).toBe('#F5F4F0');

    applyTheme('tokyo');
    expect(attrs.get('data-theme')).toBe('tokyo');
    expect(docStyle.colorScheme).toBe('dark');
    expect(colorMetaAttrs.get('content')).toBe('#0C0E12');
  });
});

describe('Фаза 1 — Примитивы дизайн-системы (Card, Button, Badge, ProgressBar, Modal, Toast)', () => {
  it('формирует консистентные CSS-классы для Card, Button и Badge', () => {
    expect(
      buildCardClassName({ surface: 2, padding: 'sm', tone: 'accent', interactive: true }),
    ).toBe('ui-card ui-card--surface-2 ui-card--pad-sm ui-card--tone-accent ui-card--interactive');

    expect(
      buildButtonClassName({ variant: 'primary', size: 'lg', fullWidth: true }),
    ).toBe('ui-btn ui-btn--primary ui-btn--lg ui-btn--full');

    expect(buildBadgeClassName({ tone: 'positive', size: 'md', mono: true })).toBe(
      'ui-badge ui-badge--positive ui-badge--md ui-badge--mono',
    );
  });

  it('computeProgressMetrics безопасно зажимает границы и вычисляет auto-тон для цели и бюджета', () => {
    // Режим цели (goal): < 100% -> accent, >= 100% -> positive
    expect(computeProgressMetrics(475, 950, 'auto', 'goal')).toMatchObject({
      percent: 50,
      resolvedTone: 'accent',
    });
    expect(computeProgressMetrics(2_100_000, 2_000_000, 'auto', 'goal')).toMatchObject({
      clampedValue: 2_000_000,
      percent: 100,
      resolvedTone: 'positive',
    });

    // Режим лимита бюджета (budget): < 80% -> positive, >= 80% -> warning, >= 100% -> danger
    expect(computeProgressMetrics(700, 1000, 'auto', 'budget').resolvedTone).toBe('positive');
    expect(computeProgressMetrics(850, 1000, 'auto', 'budget').resolvedTone).toBe('warning');
    expect(computeProgressMetrics(1050, 1000, 'auto', 'budget').resolvedTone).toBe('danger');

    // Защита от NaN и нулевого максимума
    expect(computeProgressMetrics(Number.NaN, 0)).toMatchObject({
      clampedValue: 0,
      safeMax: 1,
      percent: 0,
    });
  });

  it('acquireBodyScrollLock использует счётчик ссылок и корректно восстанавливает overflow для вложенных модалок', () => {
    const bodyStyle = { overflow: 'auto' };
    vi.stubGlobal('document', { body: { style: bodyStyle } });

    const releaseOuter = acquireBodyScrollLock();
    expect(bodyStyle.overflow).toBe('hidden');

    const releaseInner = acquireBodyScrollLock();
    expect(bodyStyle.overflow).toBe('hidden');

    // Закрытие внутренней модалки не должно разблокировать скролл раньше внешней
    releaseInner();
    expect(bodyStyle.overflow).toBe('hidden');

    // Идемпотентный повторный вызов releaseInner безопасен
    releaseInner();
    expect(bodyStyle.overflow).toBe('hidden');

    releaseOuter();
    expect(bodyStyle.overflow).toBe('auto');
  });

  it('корректно создаёт VNode-деревья примитивов с ARIA-атрибутами', () => {
    const cardVNode = Card({ mark: '金', title: 'Финансы', aside: '¥2 000 000', children: 'ok' });
    expect(cardVNode.type).toBe('section');

    const btnVNode = Button({ variant: 'primary', loading: true, kbd: '⌘K', children: 'Записать' });
    expect((btnVNode.props as Record<string, unknown>)['disabled']).toBe(true);
    expect((btnVNode.props as Record<string, unknown>)['aria-busy']).toBe(true);

    const iconBtnVNode = IconButton({ label: 'Закрыть окно', children: '×' });
    expect((iconBtnVNode.props as Record<string, unknown>)['aria-label']).toBe('Закрыть окно');

    const badgeVNode = Badge({ tone: 'positive', dot: true, mono: true, children: 'Synced' });
    expect((badgeVNode.props as Record<string, unknown>)['class']).toContain('ui-badge--positive');

    const barVNode = ProgressBar({ value: 380, max: 950, label: 'Японский', showPercent: true });
    expect((barVNode.props as Record<string, unknown>)['class']).toContain('ui-progress');

    const fieldVNode = Field({
      label: 'Сумма',
      liveHint: '≈ ¥2 300',
      error: 'Введите число',
      children: 'inp',
    });
    expect((fieldVNode.props as Record<string, unknown>)['class']).toBe('ui-field');

    const inputElement = h(Input, { label: 'Курс', numeric: true, suffix: '₽/¥' });
    expect(inputElement.type).toBe(Input);

    const textareaElement = h(Textarea, { label: 'Заметка', rows: 3 });
    expect(textareaElement.type).toBe(Textarea);

    const modalElement = h(Modal, { open: false, onClose: () => undefined, children: 'x' });
    expect(modalElement.type).toBe(Modal);

    const sheetElement = h(BottomSheet, { open: false, onClose: () => undefined, children: 'x' });
    expect(sheetElement.type).toBe(BottomSheet);

    const alertToast = Toast({ tone: 'danger', message: 'QuotaExceededError' });
    expect((alertToast.props as Record<string, unknown>)['role']).toBe('alert');
    expect((alertToast.props as Record<string, unknown>)['aria-live']).toBe('assertive');

    const viewport = ToastViewport({ children: alertToast });
    expect((viewport.props as Record<string, unknown>)['class']).toBe('ui-toast-viewport');
  });
});
