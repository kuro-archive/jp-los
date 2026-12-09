export type ThemeId = 'tokyo' | 'pine' | 'showa' | 'washi';

const THEME_KEY = 'jp-los:theme';

export interface ThemeMeta {
  readonly id: ThemeId;
  readonly mark: string;
  readonly title: string;
  readonly sub: string;
  readonly scheme: 'dark' | 'light';
  readonly themeColor: string;
  readonly swatches: readonly [string, string, string, string];
}

export const THEMES: readonly ThemeMeta[] = [
  {
    id: 'tokyo',
    mark: '静',
    title: 'Графит и Индиго',
    sub: 'Угольно-графитовый фон, чёткие 1px грани и холодный индиго 藍',
    scheme: 'dark',
    themeColor: '#0C0E12',
    swatches: ['#0C0E12', '#181D26', '#738ADB', '#58B383'],
  },
  {
    id: 'pine',
    mark: '松',
    title: 'Ночная Хвоя',
    sub: 'Глубокий хвойный графит, индиго и спокойный шалфей',
    scheme: 'dark',
    themeColor: '#0D110F',
    swatches: ['#0D110F', '#19211D', '#738ADB', '#58B383'],
  },
  {
    id: 'showa',
    mark: '盤',
    title: 'Тёплый Обсидиан',
    sub: 'Тёплый угольный тон с мягким контрастом поверхностей',
    scheme: 'dark',
    themeColor: '#100F0E',
    swatches: ['#100F0E', '#1F1D1B', '#738ADB', '#D6A24C'],
  },
  {
    id: 'washi',
    mark: '紙',
    title: 'Бумага Васи (Light)',
    sub: 'Светлая дневная тема: японская бумага и классический индиго',
    scheme: 'light',
    themeColor: '#F5F4F0',
    swatches: ['#F5F4F0', '#FFFFFF', '#3F56A6', '#1D7A4C'],
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return value === 'tokyo' || value === 'pine' || value === 'showa' || value === 'washi';
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]!;
}

export function readTheme(): ThemeId {
  if (typeof window === 'undefined') return 'tokyo';
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    return isThemeId(raw) ? raw : 'tokyo';
  } catch {
    return 'tokyo';
  }
}

export function applyTheme(theme: ThemeId): void {
  const meta = getThemeMeta(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', meta.id);
    document.documentElement.style.colorScheme = meta.scheme;
    const schemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (schemeMeta) schemeMeta.setAttribute('content', meta.scheme);
    const colorMeta = document.querySelector('meta[name="theme-color"]');
    if (colorMeta) colorMeta.setAttribute('content', meta.themeColor);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_KEY, meta.id);
    } catch {
      /* ignore storage quota */
    }
  }
}
