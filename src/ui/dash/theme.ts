export type ThemeId = 'tokyo' | 'showa' | 'pine';

const THEME_KEY = 'jp-los:theme';

export interface ThemeMeta {
  readonly id: ThemeId;
  readonly mark: string;
  readonly title: string;
  readonly sub: string;
  readonly swatches: readonly [string, string, string, string];
}

export const THEMES: readonly ThemeMeta[] = [
  {
    id: 'tokyo',
    mark: '夜',
    title: 'Ночной Токио',
    sub: 'Угольно-индиго, тёплый янтарь и холодный неон',
    swatches: ['#0A0D12', '#18202D', '#D4A36A', '#7BA4C7'],
  },
  {
    id: 'showa',
    mark: '盤',
    title: 'Сёва / Винил',
    sub: 'Тёплый обсидиан, старая латунь и киноварь',
    swatches: ['#100E0D', '#221E1B', '#C89B6A', '#C96A5E'],
  },
  {
    id: 'pine',
    mark: '松',
    title: 'Ночная Хвоя',
    sub: 'Глубокий хвойный графит, бумага и шалфей',
    swatches: ['#0E1311', '#1B241F', '#C89B6A', '#7DA88B'],
  },
];

export function readTheme(): ThemeId {
  if (typeof window === 'undefined') return 'tokyo';
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    if (raw === 'tokyo' || raw === 'showa' || raw === 'pine') return raw;
    return 'tokyo';
  } catch {
    return 'tokyo';
  }
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore storage quota */
    }
  }
}
