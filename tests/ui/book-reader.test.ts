import { describe, expect, it } from 'vitest';
import {
  buildUnifiedToc,
  computeReadingStats,
  extractFirstH1,
  parseSections,
  searchUnified,
} from '../../src/ui/dash/BookReader';
import { dotnetBlockGuides, type DotnetBlockGuide } from '../../src/data/dotnet-guides';

declare const process: { cwd(): string };
interface Fs {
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
const readRepo = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

describe('BookReader — извлечение первого H1 и разделов без порчи code fences', () => {
  it('игнорирует # внутри code fences и извлекает только первый незаэкранированный H1', () => {
    const md = [
      '```bash',
      '# 1. Комментарий внутри fenced-блока',
      'echo ok',
      '```',
      '',
      '# Главный заголовок главы',
      '',
      '## 1. Первый раздел',
      'Текст про Outbox.',
      '',
      '~~~yaml',
      '# комментарий в tilde-блоке',
      '## не заголовок',
      '~~~',
      '',
      '# Часть 2: Senior-углубление',
      '',
      '## 2. Второй раздел',
      'Текст второго раздела.',
    ].join('\n');

    const firstH1 = extractFirstH1(md);
    expect(firstH1).toEqual({ title: 'Главный заголовок главы', line: 6 });

    const sections = parseSections(md);
    expect(sections).toHaveLength(2);
    expect(sections[0]).toEqual({
      title: '1. Первый раздел',
      id: 'book-section-8-1-первый-раздел',
      index: 7,
    });
    expect(sections[1]).toEqual({
      title: '2. Второй раздел',
      id: 'book-section-18-2-второй-раздел',
      index: 17,
    });
  });

  it('возвращает null, если в markdown нет H1 вне code fences', () => {
    const md = ['```sh', '# comment only', '```', '## Раздел'].join('\n');
    expect(extractFirstH1(md)).toBeNull();
  });

  it('корректно разбирает реальные учебники block1.md, block4.md и block7.md', () => {
    const b1 = readRepo('src', 'content', 'books', 'block1.md');
    const h1 = extractFirstH1(b1);
    expect(h1).not.toBeNull();
    expect(h1?.line).toBe(1);
    expect(h1?.title).toContain('Блок 1');

    const b1Sections = parseSections(b1);
    expect(b1Sections.length).toBeGreaterThanOrEqual(10);
    expect(b1Sections[0]?.id.startsWith('book-section-')).toBe(true);

    const b4 = readRepo('src', 'content', 'books', 'block4.md');
    const h4 = extractFirstH1(b4);
    expect(h4?.line).toBe(1);

    const b7 = readRepo('src', 'content', 'books', 'block7.md');
    const h7 = extractFirstH1(b7);
    expect(h7?.line).toBe(1);
    expect(parseSections(b7).length).toBeGreaterThanOrEqual(5);
  });
});

describe('BookReader — единое оглавление (dotnet-guides + dotnet-books) и поиск', () => {
  it('объединяет разделы конспекта, ловушки тимлида и разделы учебника в порядке DOM для блоков с guide', () => {
    const guide = dotnetBlockGuides['1']!;
    const b1 = readRepo('src', 'content', 'books', 'block1.md');
    const sections = parseSections(b1);
    const toc = buildUnifiedToc(guide, sections);

    const expectedGuideCount = guide.sections.length + (guide.traps.length > 0 ? 1 : 0);
    expect(toc.length).toBe(expectedGuideCount + sections.length);

    expect(toc[0]).toEqual({
      id: `guide-sec-${guide.sections[0]!.id}`,
      title: guide.sections[0]!.title,
      group: 'guide',
    });

    const trapsIdx = guide.sections.length;
    expect(toc[trapsIdx]).toEqual({
      id: 'guide-traps',
      title: 'Ловушки тимлида',
      group: 'traps',
    });

    expect(toc[trapsIdx + 1]).toEqual({
      id: sections[0]!.id,
      title: sections[0]!.title,
      group: 'book',
    });
  });

  it('строит оглавление только из разделов учебника, если guide отсутствует (блоки 7–9) или не ready', () => {
    const b7 = readRepo('src', 'content', 'books', 'block7.md');
    const sections = parseSections(b7);
    const tocNoGuide = buildUnifiedToc(undefined, sections);
    expect(tocNoGuide).toHaveLength(sections.length);
    expect(tocNoGuide.every((item) => item.group === 'book')).toBe(true);

    const draftGuide: DotnetBlockGuide = {
      blockId: '9',
      title: 'Черновик',
      ready: false,
      sections: [{ id: 's1', title: 'Скрытый', summary: '...', body: ['...'] }],
      traps: [{ question: 'Q', badAnswer: 'B', strongAnswer: 'S' }],
      labs: [],
    };
    const tocDraft = buildUnifiedToc(draftGuide, sections);
    expect(tocDraft).toHaveLength(sections.length);
    expect(tocDraft.every((item) => item.group === 'book')).toBe(true);
  });

  it('searchUnified находит совпадения и в конспекте, и в учебнике', () => {
    const guide = dotnetBlockGuides['1']!;
    const b1 = readRepo('src', 'content', 'books', 'block1.md');
    const sections = parseSections(b1);
    const res = searchUnified(b1, sections, guide, 'LOH');
    expect(res.total).toBeGreaterThan(2);
    expect(res.items.some((item) => item.section.group === 'guide')).toBe(true);
    expect(res.items.some((item) => item.section.group === 'book')).toBe(true);

    const stats = computeReadingStats(b1, guide, guide.sections.length + 1 + sections.length);
    expect(stats.chars).toBeGreaterThan(b1.length);
    expect(stats.minutes).toBeGreaterThanOrEqual(5);
  });
});

describe('R5 — Инварианты редакционного оформления BookReader, шрифтов и CSS', () => {
  it('fonts.ts подключает курсивные начертания IBM Plex Serif (cyrillic и latin)', () => {
    const fontsSrc = readRepo('src', 'ui', 'dash', 'fonts.ts');
    expect(fontsSrc).toContain('@fontsource/ibm-plex-serif/cyrillic-500-italic.css');
    expect(fontsSrc).toContain('@fontsource/ibm-plex-serif/latin-500-italic.css');
    expect(fontsSrc).toContain('@fontsource/ibm-plex-serif/cyrillic-400-italic.css');
    expect(fontsSrc).toContain('@fontsource/ibm-plex-serif/latin-400-italic.css');
  });

  it('book-reader.css соблюдает матовую палитру jp-los (без #000), редакционную типографику и overflow-safe сетку', () => {
    const css = readRepo('src', 'ui', 'dash', 'book-reader.css');
    expect(css).not.toMatch(/#000(?:000)?\b/i);
    expect(css).toContain('--serif-editorial:');
    expect(css).toContain('clamp(26px, 3.6vw, 38px)');
    expect(css).toContain('grid-template-columns: 260px minmax(0, 1fr)');
    expect(css).toContain('min-width: 0');
    expect(css).toContain('.d-book-hero');
    expect(css).toContain('border-bottom: 1px solid var(--border)');
    expect(css).toContain('.d-book-markdown blockquote');
    expect(css).toContain('.d-book-note');
    expect(css).toContain('.d-book-keypoints');
    expect(css).toContain('.d-guide-takeaways');
    expect(css).toContain('.d-book-answer');
    expect(css).toContain('.d-book-trap');
  });

  it('BookReader.tsx и DotnetScreen.tsx сохраняют контракты и унифицируют гайды с учебниками', () => {
    const readerSrc = readRepo('src', 'ui', 'dash', 'BookReader.tsx');
    expect(readerSrc).toContain("import './book-reader.css';");
    expect(readerSrc).toContain('export function CopyButton');
    expect(readerSrc).toContain('export function BookReader');
    expect(readerSrc).toContain('book-section-');
    expect(readerSrc).toContain('book-lab-');
    expect(readerSrc).toContain('node?.position?.start.line === firstH1Line');
    expect(readerSrc).toContain('SelfCheckContext');

    const dotnetSrc = readRepo('src', 'ui', 'dash', 'screens', 'DotnetScreen.tsx');
    expect(dotnetSrc).toContain('guide={dotnetBlockGuides[String(blockFilter)]}');
  });
});
