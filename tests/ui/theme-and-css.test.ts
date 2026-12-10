import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, readTheme, THEMES } from '../../src/ui/dash/theme';

// node-типы в проекте не подключены: минимальные объявления для node-окружения vitest.
declare const process: { cwd(): string };
interface Fs {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc: 'utf8'): string;
}
interface Path {
  join(...parts: string[]): string;
}
const fsModule = 'node:fs';
const pathModule = 'node:path';
const fs = (await import(/* @vite-ignore */ fsModule)) as Fs;
const path = (await import(/* @vite-ignore */ pathModule)) as Path;

const ROOT = process.cwd();
const DASH_DIR = path.join(ROOT, 'src', 'ui', 'dash');

const CSS_MODULES = [
  'tokens.css',
  'shell.css',
  'dashboard-home.css',
  'widgets.css',
  'screens.css',
] as const;

function readDash(file: string): string {
  return fs.readFileSync(path.join(DASH_DIR, file), 'utf8');
}

function readUi(rel: string): string {
  return fs.readFileSync(path.join(ROOT, 'src', 'ui', rel), 'utf8');
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Извлекает тела CSS-правил (включая вложенные в @media), чей селектор удовлетворяет предикату. */
function collectRuleBodies(css: string, selectorMatch: (selector: string) => boolean): string[] {
  const clean = stripCssComments(css);
  const bodies: string[] = [];

  const scan = (src: string): void => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf('{', i);
      if (open === -1) break;
      const header = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') depth--;
        j++;
      }
      const body = src.slice(open + 1, j - 1);
      if (header.startsWith('@media') || header.startsWith('@supports')) {
        scan(body);
      } else if (selectorMatch(header)) {
        bodies.push(body);
      }
      i = j;
    }
  };

  scan(clean);
  return bodies;
}

const HARDCODED_COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('R1 — Модуляризация CSS и точный порядок каскада', () => {
  it('монолит dashboard.css удалён, а 5 модульных CSS-файлов и отдельные стили Nav/Reader присутствуют', () => {
    expect(fs.existsSync(path.join(DASH_DIR, 'dashboard.css'))).toBe(false);
    for (const file of CSS_MODULES) {
      const full = path.join(DASH_DIR, file);
      expect(fs.existsSync(full), file).toBe(true);
      expect(fs.readFileSync(full, 'utf8').trim().length, file).toBeGreaterThan(0);
    }
    expect(fs.existsSync(path.join(DASH_DIR, 'folder-nav.css'))).toBe(true);
    expect(fs.existsSync(path.join(DASH_DIR, 'book-reader.css'))).toBe(true);
  });

  it('Root.tsx импортирует 5 CSS-слоёв в точном порядке до FolderNav и SectionScreen/BookReader', () => {
    const rootSrc = readUi('Root.tsx');
    expect(rootSrc).not.toContain('./dash/dashboard.css');

    const expectedOrder = [
      "import './dash/tokens.css';",
      "import './dash/shell.css';",
      "import './dash/dashboard-home.css';",
      "import './dash/widgets.css';",
      "import './dash/screens.css';",
    ];
    let prevIdx = -1;
    for (const stmt of expectedOrder) {
      const idx = rootSrc.indexOf(stmt);
      expect(idx, stmt).toBeGreaterThan(-1);
      expect(idx, stmt).toBeGreaterThan(prevIdx);
      prevIdx = idx;
    }

    const folderNavIdx = rootSrc.indexOf("from './dash/FolderNav'");
    const sectionScreenIdx = rootSrc.indexOf("from './dash/SectionScreen'");
    expect(folderNavIdx).toBeGreaterThan(prevIdx);
    expect(sectionScreenIdx).toBeGreaterThan(prevIdx);

    expect(readDash('FolderNav.tsx')).toContain("import './folder-nav.css';");
    expect(readDash('BookReader.tsx')).toContain("import './book-reader.css';");
  });
});

describe('R1 — Отсутствие дубликатов .d-banner и удаление мёртвого CSS-балласта', () => {
  it('содержит единое каноническое определение .d-banner в dashboard-home.css и сохраняет резкость 537b81a', () => {
    for (const file of CSS_MODULES) {
      const bodies = collectRuleBodies(readDash(file), (sel) =>
        sel.split(',').some((s) => s.trim() === '.d-banner'),
      );
      if (file === 'dashboard-home.css') {
        expect(bodies.length).toBe(2); // desktop base + @media (max-width: 768px)
      } else {
        expect(bodies.length, file).toBe(0);
      }
    }

    const homeCss = stripCssComments(readDash('dashboard-home.css'));
    const imgBodies = collectRuleBodies(homeCss, (sel) => sel.trim() === '.d-banner__img');
    expect(imgBodies.length).toBe(1);
    expect(imgBodies[0]).toContain('transform: none');
    expect(imgBodies[0]).toContain('filter: saturate(0.94) contrast(1.03)');
  });

  it('удалён весь верифицированный мёртвый CSS-балласт, но сохранены активные селекторы', () => {
    const allCss = CSS_MODULES.map((f) => stripCssComments(readDash(f))).join('\n');

    const deadSelectorRegexes: readonly RegExp[] = [
      // Старый top/bottom nav
      /\.d-topnav\b/,
      /\.d-snow-btn\b/,
      /\.d-sync-dot\b/,
      /\.d-nav(?![\w-])/,
      /\.d-nav__/,
      // Старый мобильный bottom sheet «Ещё»
      /\.d-sheet-bg\b/,
      /\.d-sheet(?![\w-])/,
      /\.d-sheet__(?:handle|head|title)\b/,
      /\.d-more-(?:list|item|bar|util|snow)\b/,
      // Неиспользуемый Tiles.tsx
      /\.d-tiles\b/,
      /\.d-tile(?![\w-])/,
      /\.d-tile__/,
      // Неиспользуемые артефакты editorial-desk
      /\.desk-stamp\b/,
      /\.desk-hero-icon\b/,
      // Прочие мёртвые селекторы из SPEC §3.3
      /\.d-rule(?![\w-])/,
      /\.d-rule__/,
      /\.d-screen__head\b/,
      /\.d-qc__head-title\b/,
      /\.d-trainer-card(?![\w-])/,
      /\.d-trainer-card\.is-flipped\b/,
      /\.d-list__main\b/,
      /\.is-warn-tx\b/,
      /\.d-qa\[open\]/,
      /\.d-progress\s*>\s*span\b/,
      /\.d-bar\s*>\s*span\b/,
      /\.d-meter\s*>\s*span\b/,
      /\.d-progress__fill\b/,
    ];

    for (const re of deadSelectorRegexes) {
      expect(allCss, re.source).not.toMatch(re);
    }

    // Обязательно сохранённые активные селекторы
    const shellCss = stripCssComments(readDash('shell.css'));
    const screensCss = stripCssComments(readDash('screens.css'));
    expect(shellCss).toContain('.d-sheet__x');
    expect(shellCss).toContain('.d-list__sub');
    expect(screensCss).toContain('.d-trainer-card__side');
    expect(screensCss).toContain('.d-trainer-card__body');
    expect(screensCss).toContain('.d-trainer-card__kanji');
  });
});

describe('R2 — Наследование тем (tokyo, showa, pine) и матовая подложка ночного стола', () => {
  it('tokens.css синхронизирован с матовыми палитрами THEMES из theme.ts', () => {
    const tokensCss = stripCssComments(readDash('tokens.css'));

    const themeExpectations: Record<
      (typeof THEMES)[number]['id'],
      { readonly selector: string; readonly bg: string; readonly surface: string; readonly surface2: string; readonly accent: string }
    > = {
      tokyo: {
        selector: '.ds',
        bg: '#141618',
        surface: '#191c1c',
        surface2: '#222724',
        accent: '#d4a36a',
      },
      showa: {
        selector: "html[data-theme='showa'] .ds",
        bg: '#191614',
        surface: '#201d1a',
        surface2: '#29231f',
        accent: '#c89b6a',
      },
      pine: {
        selector: "html[data-theme='pine'] .ds",
        bg: '#151715',
        surface: '#1b201b',
        surface2: '#222a23',
        accent: '#c89b6a',
      },
      washi: {
        selector: "html[data-theme='washi'] .ds",
        bg: '#f3efe6',
        surface: '#ece6d9',
        surface2: '#e4ddd0',
        accent: '#9e4a35',
      },
    };

    for (const theme of THEMES) {
      const exp = themeExpectations[theme.id];
      const bodies = collectRuleBodies(tokensCss, (sel) => sel.trim() === exp.selector);
      expect(bodies.length, theme.id).toBe(1);
      const body = bodies[0]!;
      expect(body).toContain(`--bg: ${exp.bg};`);
      expect(body).toContain(`--surface: ${exp.surface};`);
      expect(body).toContain(`--surface-2: ${exp.surface2};`);
      expect(body).toContain(`--accent: ${exp.accent};`);
      // Сверяем ключевые свотчи theme.ts
      expect(theme.swatches[0].toLowerCase()).toBe(exp.bg);
      expect(theme.swatches[1].toLowerCase()).toBe(exp.surface2);
      expect(theme.swatches[2].toLowerCase()).toBe(exp.accent);
    }

    // Матовый стол: чистый фон var(--bg) без навязчивых радиальных пятен
    const dsBody = collectRuleBodies(tokensCss, (sel) => sel.trim() === '.ds')[0]!;
    expect(dsBody).toMatch(/background:\s*var\(--bg\)\s*;/);

    // body.ds-mode сохраняет overflow-x: clip
    const bodyMode = collectRuleBodies(tokensCss, (sel) => sel.trim() === 'body.ds-mode')[0]!;
    expect(bodyMode).toContain('overflow-x: clip');

    // Токены тепловой карты определены в .ds
    for (let i = 0; i <= 4; i++) {
      expect(dsBody).toContain(`--heat-${i}:`);
    }
  });

  it('shell.css сохраняет деликатную фоновую подложку .d-ambient-bg__img (opacity: 0.045)', () => {
    const shellCss = stripCssComments(readDash('shell.css'));
    const imgBodies = collectRuleBodies(shellCss, (sel) => sel.trim() === '.d-ambient-bg__img');
    expect(imgBodies.length).toBe(1);
    expect(imgBodies[0]).toContain('opacity: 0.045');
    expect(imgBodies[0]).toContain('animation: none');

    const vigBodies = collectRuleBodies(shellCss, (sel) => sel.trim() === '.d-ambient-bg__vignette');
    expect(vigBodies.length).toBe(1);
    expect(vigBodies[0]).toContain('linear-gradient(180deg, transparent, var(--bg) 85%)');
  });

  it('applyTheme и readTheme корректно переключают data-theme между tokyo, showa и pine', () => {
    const store = new Map<string, string>();
    const attrs = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
      },
    });

    expect(readTheme()).toBe('tokyo');
    for (const id of ['showa', 'pine', 'washi', 'tokyo'] as const) {
      applyTheme(id);
      expect(attrs.get('data-theme')).toBe(id);
      expect(readTheme()).toBe(id);
    }
  });
});

describe('R2 — Токенизация виджетов (без статических hex/rgba)', () => {
  it('ActivityHeatmap (HEAT_COLORS), ProgressRing, OrbitalClock, Pulse и Air в TSX не содержат статических hex/rgb/rgba', () => {
    const widgetsTsx = readDash('widgets.tsx');
    const heatMatch = widgetsTsx.match(/const HEAT_COLORS[^=]*=\s*\[([\s\S]*?)\];/);
    expect(heatMatch).not.toBeNull();
    const heatBlock = heatMatch![1]!;
    for (let i = 0; i <= 4; i++) {
      expect(heatBlock).toContain(`var(--heat-${i})`);
    }
    expect(heatBlock).not.toMatch(HARDCODED_COLOR_RE);

    const ringStart = widgetsTsx.indexOf('export function ProgressRing');
    const ringEnd = widgetsTsx.indexOf('export interface HeatmapEntry');
    expect(ringStart).toBeGreaterThan(-1);
    expect(ringEnd).toBeGreaterThan(ringStart);
    const ringBlock = widgetsTsx.slice(ringStart, ringEnd);
    expect(ringBlock).toContain('stroke="var(--border)"');
    expect(ringBlock).not.toMatch(HARDCODED_COLOR_RE);

    const orbitTsx = readDash('DeskWidgets.tsx');
    expect(orbitTsx).toContain('class="desk-orbit__ring"');
    expect(orbitTsx).toContain('class="desk-orbit__dot"');
    expect(orbitTsx).toContain('class="desk-orbit__dial"');
    expect(orbitTsx).toContain('rotate(${deg} 110 110)');
    expect(orbitTsx).not.toMatch(HARDCODED_COLOR_RE);

    expect(readDash('Pulse.tsx')).not.toMatch(HARDCODED_COLOR_RE);
    expect(readDash('Air.tsx')).not.toMatch(HARDCODED_COLOR_RE);
  });

  it('CSS-правила виджетов токенизированы (с сохранением контрастных чернил #14110d на .d-day--today .d-day__num)', () => {
    const widgetsCss = readDash('widgets.css');
    const homeCss = readDash('dashboard-home.css');

    const widgetSelectors = collectRuleBodies(widgetsCss, (sel) =>
      /\.d-heatmap|\.d-pring__svg/.test(sel),
    );
    expect(widgetSelectors.length).toBeGreaterThanOrEqual(8);
    for (const body of widgetSelectors) {
      expect(body).not.toMatch(HARDCODED_COLOR_RE);
    }

    const homeTokenizedBodies = collectRuleBodies(homeCss, (sel) =>
      /\.pulse|\.air|\.desk-orbit|\.d-rhythm\.is-complete/.test(sel),
    );
    expect(homeTokenizedBodies.length).toBeGreaterThanOrEqual(15);
    for (const body of homeTokenizedBodies) {
      expect(body).not.toMatch(HARDCODED_COLOR_RE);
    }

    const orbitDot = collectRuleBodies(homeCss, (sel) => sel.trim() === '.desk-orbit__dot');
    expect(orbitDot.length).toBe(1);
    expect(orbitDot[0]).toContain('var(--accent)');
    expect(orbitDot[0]).toContain('var(--folder-accent');

    const dayBodies = collectRuleBodies(homeCss, (sel) => sel.trim() === '.d-day');
    expect(dayBodies.length).toBe(2);
    expect(dayBodies[0]).toContain('color-mix(in srgb, var(--surface) 88%, var(--bg))');
    for (const body of dayBodies) {
      expect(body).not.toMatch(HARDCODED_COLOR_RE);
    }

    const todayNum = collectRuleBodies(homeCss, (sel) => sel.trim() === '.d-day--today .d-day__num');
    expect(todayNum.length).toBe(1);
    expect(todayNum[0]).toContain('background: var(--accent)');
    expect(todayNum[0]).toContain('color: #14110d');
  });
});

describe('R3 — Трёхуровневая иерархия поверхностей и сохранение .d-kpi/.d-tpl-card', () => {
  it('все 12 блоков Dashboard.tsx распределены по 3 уровням, а Now реагирует на timer !== null', () => {
    const dashSrc = readDash('Dashboard.tsx');
    for (const tag of [
      '<Air ',
      '<OrbitalClock ',
      '<Rhythm',
      '<Dates',
      '<QuickLine ',
      '<Tasks',
      '<Now ',
      '<Week ',
      '<Balance ',
      '<Pulse ',
      '<Flash',
      '<Inbox',
    ]) {
      expect(dashSrc, tag).toContain(tag);
    }

    // Tier 1: Focus
    expect(readDash('QuickLineBar.tsx')).toContain('class="d-card d-qline d-tier-focus"');
    const nowSrc = readDash('Now.tsx');
    expect(nowSrc).toContain('d-card d-now d-tier-focus is-timer-active');
    expect(nowSrc).toContain('d-card d-now d-tier-focus');

    // Tier 2: Analytical
    expect(readDash('Balance.tsx')).toContain('class="d-card d-balance d-tier-analytical"');
    expect(readDash('Pulse.tsx')).toContain('class="d-card pulse d-tier-analytical"');
    expect(readDash('DeskWidgets.tsx')).toContain('class="d-card desk-orbit d-tier-analytical"');
    expect(readDash('Air.tsx')).toContain('class="d-card air d-tier-analytical"');
    const rhythmSrc = readDash('Rhythm.tsx');
    expect(rhythmSrc).toContain('d-card d-rhythm d-tier-analytical is-complete');
    expect(rhythmSrc).toContain('d-card d-rhythm d-tier-analytical');
    expect(readDash('Week.tsx')).toContain('class="d-card d-week d-tier-analytical"');

    // Tier 3: List
    expect(readDash('Tasks.tsx')).toContain('d-card d-tasks d-tier-list');
    expect(readDash('DatesCard.tsx')).toContain('class="d-card d-dates d-tier-list"');
    expect(readDash('Inbox.tsx')).toContain('class="d-card d-inbox d-tier-list"');
    expect(readDash('Flash.tsx')).toContain('class="d-card d-flash d-tier-list"');
  });

  it('dashboard-home.css сохраняет единый матовый лист без рамок (с деликатной акцентной полосой активного таймера), а screens.css сохраняет padding: 0 для .d-kpi и .d-tpl-card', () => {
    const homeCss = readDash('dashboard-home.css');

    const tierBodies = collectRuleBodies(
      homeCss,
      (sel) =>
        sel.includes('.d-card.d-tier-focus') &&
        sel.includes('.d-card.d-tier-analytical') &&
        sel.includes('.d-card.d-tier-list'),
    );
    expect(tierBodies.length).toBe(1);
    expect(tierBodies[0]).toContain('background: transparent');
    expect(tierBodies[0]).toContain('border: 0');
    expect(tierBodies[0]).toContain('box-shadow: none');
    expect(tierBodies[0]).toContain('padding: 0');

    const timerBodies = collectRuleBodies(
      homeCss,
      (sel) => sel.trim() === '.d-card.d-now.d-tier-focus.is-timer-active',
    );
    expect(timerBodies.length).toBe(1);
    expect(timerBodies[0]).toContain('border-left:');

    const screensCss = readDash('screens.css');
    const kpiBodies = collectRuleBodies(screensCss, (sel) => sel.trim() === '.d-kpi');
    expect(kpiBodies.length).toBe(2);
    for (const body of kpiBodies) {
      expect(body).toContain('padding: 0');
    }
    const tplBodies = collectRuleBodies(screensCss, (sel) => sel.trim() === '.d-tpl-card');
    expect(tplBodies.length).toBe(1);
    expect(tplBodies[0]).toContain('padding: 0');
  });
});
