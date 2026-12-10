import { createContext } from 'preact';
import { memo } from 'preact/compat';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getLoadedBook, loadBook } from '../../content/books';
import type { DotnetBlockGuide, GuideTrap } from '../../data/dotnet-guides';
import type { UiApi } from './data';
import type { ComponentChildren, VNode } from 'preact';
import './book-reader.css';

/* ---------- Разбор Markdown и унификация оглавления (конспект + учебник) ---------- */

/** Формат id раздела не меняется: `book-section-<номер строки>-<slug>` (используется якорями TOC). */
function slug(text: string, index: number): string {
  return `book-section-${index + 1}-${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
}

function headingText(line: string): string {
  return line.replace(/^##\s+/, '').replace(/\s+#+\s*$/, '').trim();
}

const FENCE_RE = /^\s*(```|~~~)/;

export interface Section {
  readonly title: string;
  readonly id: string;
  readonly index: number;
}

export interface FirstH1 {
  readonly title: string;
  readonly line: number;
}

export type TocGroup = 'guide' | 'traps' | 'book';

export interface TocItem {
  readonly id: string;
  readonly title: string;
  readonly group: TocGroup;
}

export function extractFirstH1(markdown: string): FirstH1 | null {
  let inFence = false;
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && /^#\s+/.test(line)) {
      const title = line.replace(/^#\s+/, '').replace(/\s+#+\s*$/, '').trim();
      if (title) return { title, line: i + 1 };
    }
  }
  return null;
}

export function parseSections(markdown: string): Section[] {
  let inFence = false;
  return markdown.split(/\r?\n/).flatMap((line, index) => {
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      return [];
    }
    return !inFence && line.startsWith('## ')
      ? [{ title: headingText(line), id: slug(headingText(line), index), index }]
      : [];
  });
}

export function buildUnifiedToc(
  guide: DotnetBlockGuide | undefined,
  sections: readonly Section[],
): TocItem[] {
  const items: TocItem[] = [];
  if (guide?.ready) {
    for (const sec of guide.sections) {
      items.push({ id: `guide-sec-${sec.id}`, title: sec.title, group: 'guide' });
    }
    if (guide.traps.length > 0) {
      items.push({ id: 'guide-traps', title: 'Ловушки тимлида', group: 'traps' });
    }
  }
  for (const sec of sections) {
    items.push({ id: sec.id, title: sec.title, group: 'book' });
  }
  return items;
}

export function computeReadingStats(
  markdown: string,
  guide?: DotnetBlockGuide,
  tocCount?: number,
): { readonly chars: number; readonly minutes: number; readonly sections: number } {
  let guideChars = 0;
  let guideSections = 0;
  if (guide?.ready) {
    guideSections = guide.sections.length + (guide.traps.length > 0 ? 1 : 0);
    for (const s of guide.sections) {
      guideChars += s.title.length + s.summary.length + s.body.join(' ').length;
      if (s.code) guideChars += s.code.snippet.length;
      if (s.keyTakeaways) guideChars += s.keyTakeaways.join(' ').length;
    }
    for (const t of guide.traps) {
      guideChars += t.question.length + t.badAnswer.length + t.strongAnswer.length;
    }
  }
  const chars = markdown.length + guideChars;
  const minutes = Math.max(1, Math.round(chars / 1500));
  const sections = tocCount ?? guideSections;
  return { chars, minutes, sections };
}

function plainText(line: string): string {
  return line
    .replace(/^\s*(?:[>*#-]+|\d+\.)\s*/, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\s)[*_](\S)/g, '$1$2')
    .replace(/(\S)[*_](?=\s|$|[.,:;!?»])/g, '$1')
    .trim();
}

interface SearchResult {
  readonly section: TocItem;
  readonly text: string;
}

function clipResult(text: string): string {
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

export function searchUnified(
  markdown: string,
  sections: readonly Section[],
  guide: DotnetBlockGuide | undefined,
  query: string,
): { readonly items: SearchResult[]; readonly total: number } {
  const q = query.trim().toLocaleLowerCase();
  if (q.length < 2) return { items: [], total: 0 };

  const items: SearchResult[] = [];
  let total = 0;

  if (guide?.ready) {
    for (const sec of guide.sections) {
      const target: TocItem = { id: `guide-sec-${sec.id}`, title: sec.title, group: 'guide' };
      const pool = [
        sec.title,
        sec.summary,
        ...sec.body,
        ...(sec.keyTakeaways ?? []),
        ...(sec.code ? [sec.code.snippet] : []),
      ];
      for (const chunk of pool) {
        if (!chunk.toLocaleLowerCase().includes(q)) continue;
        const text = plainText(chunk);
        if (!text) continue;
        total += 1;
        if (items.length < 30) items.push({ section: target, text: clipResult(text) });
      }
    }
    if (guide.traps.length > 0) {
      const target: TocItem = { id: 'guide-traps', title: 'Ловушки тимлида', group: 'traps' };
      for (const trap of guide.traps) {
        for (const chunk of [trap.question, trap.badAnswer, trap.strongAnswer]) {
          if (!chunk.toLocaleLowerCase().includes(q)) continue;
          const text = plainText(chunk);
          if (!text) continue;
          total += 1;
          if (items.length < 30) items.push({ section: target, text: clipResult(text) });
        }
      }
    }
  }

  const byLine = new Map(sections.map((s) => [s.index, s]));
  let current: Section | undefined = sections[0];
  markdown.split(/\r?\n/).forEach((line, index) => {
    const heading = byLine.get(index);
    if (heading) current = heading;
    if (!current || !line.toLocaleLowerCase().includes(q)) return;
    const text = plainText(line);
    if (!text) return;
    total += 1;
    if (items.length < 30) {
      items.push({
        section: { id: current.id, title: current.title, group: 'book' },
        text: clipResult(text),
      });
    }
  });

  return { items, total };
}

function extractPractice(markdown: string): Array<{ title: string; id: string; content: string }> {
  const lines = markdown.split(/\r?\n/);
  const sections: Array<{ title: string; id: string; content: string }> = [];
  let insideLabs = false;
  let inFence = false;
  let active: { title: string; id: string; content: string[] } | null = null;
  let labIndex = 0;
  const save = (): void => {
    if (active) sections.push({ title: active.title, id: active.id, content: active.content.join('\n').trim() });
  };
  for (const line of lines) {
    if (FENCE_RE.test(line)) inFence = !inFence;
    if (!inFence && line.startsWith('## ')) {
      if (insideLabs) save();
      insideLabs = /^##\s+Практические/.test(line);
      active = null;
      continue;
    }
    if (!inFence && insideLabs && line.startsWith('### ')) {
      save();
      const title = line.replace(/^###\s+/, '').trim();
      // ВНИМАНИЕ: формат id хранится в прогрессе пользователя (dotnetLabsDone) — не менять.
      active = { title, id: `book-lab-${++labIndex}-${slug(title, labIndex)}`, content: [line] };
      continue;
    }
    if (insideLabs && active) active.content.push(line);
  }
  if (insideLabs) save();
  return sections;
}

/* ---------- Утилиты ---------- */

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function scrollToId(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  el.classList.remove('is-target');
  // Перезапуск анимации подсветки цели перехода.
  void el.offsetWidth;
  el.classList.add('is-target');
  window.setTimeout(() => el.classList.remove('is-target'), 1600);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback ниже */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Кнопка копирования со статусом; таймер сбрасывается при размонтировании. */
export function CopyButton({ text, label = 'Копировать' }: { readonly text: string; readonly label?: string }): VNode {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onClick = async (): Promise<void> => {
    const ok = await copyText(text);
    setState(ok ? 'ok' : 'fail');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 1600);
  };
  return (
    <button
      type="button"
      class={state === 'ok' ? 'd-btn d-btn--sm d-copy-btn is-ok' : state === 'fail' ? 'd-btn d-btn--sm d-copy-btn is-fail' : 'd-btn d-btn--sm d-copy-btn'}
      onClick={() => void onClick()}
      aria-live="polite"
    >
      {state === 'ok' ? '✓ Скопировано' : state === 'fail' ? 'Не удалось' : label}
    </button>
  );
}

function CodeBlock({ language, text, caption }: { language: string; text: string; caption?: string }): VNode {
  return (
    <div class="d-book-code">
      <div class="d-book-code__bar">
        <span>{caption ? `${language} · ${caption}` : language}</span>
        <CopyButton text={text} />
      </div>
      <pre><code class={`language-${language}`}>{text}</code></pre>
    </div>
  );
}

/* ---------- hast-хелперы (react-markdown передаёт `node`) ---------- */

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  position?: { start: { line: number } };
}

function hastText(node: HastNode | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(hastText).join('');
}

const ANSWER_RE = /^\s*Сильный ответ(?: мидла| сеньора)?\s*:/;

const SelfCheckContext = createContext(false);

function AnswerParagraph({ children }: { children: ComponentChildren }): VNode {
  const selfCheck = useContext(SelfCheckContext);
  if (!selfCheck) return <p class="d-book-answer-text">{children}</p>;
  return <details class="d-book-answer"><summary>Показать сильный ответ</summary><p>{children}</p></details>;
}

function AnswerItem({ children }: { children: ComponentChildren }): VNode {
  const selfCheck = useContext(SelfCheckContext);
  if (!selfCheck) return <li class="d-book-answer-text">{children}</li>;
  return <li class="d-book-answer-li"><details class="d-book-answer"><summary>Показать сильный ответ</summary><div>{children}</div></details></li>;
}

type MdProps = { node?: HastNode; children?: ComponentChildren };

const MarkdownView = memo(function MarkdownView({
  markdown,
  sections,
  firstH1Line,
}: {
  markdown: string;
  sections: readonly Section[];
  firstH1Line?: number;
}): VNode {
  const Markdown = ReactMarkdown as unknown as (props: { remarkPlugins: unknown[]; components: unknown; children: string }) => VNode;
  const components = useMemo(() => {
    const byLine = new Map(sections.map((s) => [s.index + 1, s]));
    return {
      h1: ({ node, children }: MdProps) => {
        if (firstH1Line !== undefined && node?.position?.start.line === firstH1Line) {
          return null;
        }
        return <h1>{children}</h1>;
      },
      h2: ({ node, children }: MdProps) => {
        const line = node?.position?.start.line;
        const section = line !== undefined ? byLine.get(line) : undefined;
        return <h2 id={section?.id} tabIndex={-1}>{children}</h2>;
      },
      h3: ({ children }: MdProps) => <h3>{children}</h3>,
      p: ({ node, children }: MdProps) => {
        const text = hastText(node);
        if (ANSWER_RE.test(text)) return <AnswerParagraph>{children}</AnswerParagraph>;
        const cls = /^\s*\*?\(?Примечание(?: по источникам)?:/i.test(text) ? 'd-book-note' : /^\s*Ключевые тезисы:/i.test(text) ? 'd-book-keypoints' : undefined;
        return <p class={cls}>{children}</p>;
      },
      li: ({ node, children }: MdProps) => {
        const loose = (node?.children ?? []).some((c) => c.type === 'element' && c.tagName === 'p');
        if (!loose && ANSWER_RE.test(hastText(node))) return <AnswerItem>{children}</AnswerItem>;
        return <li>{children}</li>;
      },
      table: ({ children }: MdProps) => (
        <div class="d-book-table-wrap" tabIndex={0} role="region" aria-label="Таблица">
          <table>{children}</table>
        </div>
      ),
      pre: ({ node }: MdProps) => {
        const code = node?.children?.find((c) => c.type === 'element' && c.tagName === 'code');
        const cls = code?.properties?.['className'];
        const langClass = Array.isArray(cls) ? cls.map(String).find((c) => c.startsWith('language-')) : undefined;
        return <CodeBlock language={langClass?.slice('language-'.length) || 'text'} text={hastText(code).replace(/\n$/, '')} />;
      },
      code: ({ children }: MdProps) => <code class="d-book-inline-code">{children}</code>,
      blockquote: ({ children }: MdProps) => <blockquote>{children}</blockquote>,
      a: ({ node, children }: MdProps) => {
        const href = typeof node?.properties?.['href'] === 'string' ? (node.properties['href'] as string) : undefined;
        return href?.startsWith('#')
          ? <a href={href}>{children}</a>
          : <a href={href} target="_blank" rel="noreferrer">{children}</a>;
      },
    };
  }, [sections, firstH1Line]);
  return <div class="d-book-markdown"><Markdown remarkPlugins={[remarkGfm]} components={components}>{markdown}</Markdown></div>;
});

/* ---------- Редакционный конспект (блоки 1–6) ---------- */

function GuideTrapCard({ trap }: { readonly trap: GuideTrap }): VNode {
  const selfCheck = useContext(SelfCheckContext);
  return (
    <article class="d-book-trap">
      <h3 class="d-book-trap__q">{trap.question}</h3>
      <div class={selfCheck ? 'd-book-trap__answers is-selfcheck' : 'd-book-trap__answers'}>
        <div class="d-book-trap__bad">
          <span class="d-book-callout-label">Слабый ответ</span>
          <p>{trap.badAnswer}</p>
        </div>
        {selfCheck ? (
          <details class="d-book-answer">
            <summary>Показать сильный ответ</summary>
            <p>{trap.strongAnswer}</p>
          </details>
        ) : (
          <div class="d-book-trap__strong">
            <span class="d-book-callout-label">Ответ мидла</span>
            <p>{trap.strongAnswer}</p>
          </div>
        )}
      </div>
    </article>
  );
}

function EditorialGuideBody({ guide }: { readonly guide: DotnetBlockGuide }): VNode {
  if (!guide.ready) {
    return (
      <div class="d-book-guide-empty">
        <span class="d-book-callout-label">Конспект</span>
        <p>Конспект этого блока ещё не загружен.</p>
      </div>
    );
  }
  if (guide.sections.length === 0 && guide.traps.length === 0) {
    return (
      <div class="d-book-guide-empty">
        <span class="d-book-callout-label">Конспект</span>
        <p>В этом блоке пока нет разделов конспекта.</p>
      </div>
    );
  }
  return (
    <div class="d-book-guide" aria-label="Конспект блока">
      <div class="d-book-guide__eyebrow">Конспект блока · {guide.sections.length} тем</div>
      {guide.sections.map((section) => (
        <article class="d-book-guide-sec" key={section.id}>
          <h2 id={`guide-sec-${section.id}`} tabIndex={-1}>{section.title}</h2>
          <p class="d-book-guide-lead">{section.summary}</p>
          {section.body.map((paragraph, index) => (
            <p key={`${section.id}-${index}`}>{paragraph}</p>
          ))}
          {section.code ? (
            <CodeBlock
              language={section.code.lang}
              text={section.code.snippet}
              caption={section.code.caption}
            />
          ) : null}
          {section.keyTakeaways && section.keyTakeaways.length > 0 ? (
            <div class="d-book-takeaways-wrap">
              <span class="d-book-callout-label">Ключевые выводы</span>
              <ul class="d-guide-takeaways">
                {section.keyTakeaways.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </article>
      ))}
      {guide.traps.length > 0 ? (
        <section class="d-book-traps" aria-label="Ловушки тимлида">
          <h2 id="guide-traps" tabIndex={-1}>Ловушки тимлида</h2>
          <div class="d-book-traps__list">
            {guide.traps.map((trap, index) => (
              <GuideTrapCard key={`${guide.blockId}-trap-${index}`} trap={trap} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/* ---------- Подсветка совпадений в поиске ---------- */

function Highlight({ text, query }: { text: string; query: string }): VNode {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const lower = text.toLocaleLowerCase();
  const needle = q.toLocaleLowerCase();
  const parts: ComponentChildren[] = [];
  let from = 0;
  let idx = lower.indexOf(needle, from);
  while (idx !== -1 && parts.length < 20) {
    if (idx > from) parts.push(text.slice(from, idx));
    parts.push(<mark key={idx}>{text.slice(idx, idx + q.length)}</mark>);
    from = idx + q.length;
    idx = lower.indexOf(needle, from);
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

/* ---------- Прогресс чтения и текущий раздел ---------- */

function useReadingProgress(
  containerRef: { current: HTMLElement | null },
  toc: readonly TocItem[],
): { pct: number; current: TocItem | undefined } {
  const [state, setState] = useState<{ pct: number; current: TocItem | undefined }>({
    pct: 0,
    current: toc[0],
  });
  useEffect(() => {
    let raf = 0;
    const measure = (): void => {
      raf = 0;
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const viewport = window.innerHeight || 1;
      const total = Math.max(1, rect.height - viewport * 0.6);
      const pct = Math.min(100, Math.max(0, Math.round((-rect.top / total) * 100)));
      let current: TocItem | undefined;
      for (const item of toc) {
        const h = document.getElementById(item.id);
        if (!h) continue;
        if (h.getBoundingClientRect().top <= 130) current = item;
        else break;
      }
      setState((prev) => (prev.pct === pct && prev.current === current ? prev : { pct, current }));
    };
    const onScroll = (): void => { if (!raf) raf = window.requestAnimationFrame(measure); };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [containerRef, toc]);
  return state;
}

/* ---------- Компонент ---------- */

export interface BookReaderProps {
  readonly block: number;
  readonly ui: UiApi;
  readonly mode?: 'guide' | 'practice';
  readonly guide?: DotnetBlockGuide;
}

export function BookReader(props: BookReaderProps): VNode {
  const { block } = props;
  const [markdown, setMarkdown] = useState<string | undefined>(() => getLoadedBook(block));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    setMarkdown(getLoadedBook(block));
    loadBook(block)
      .then((text) => { if (alive) setMarkdown(text); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [block]);
  if (failed) return <section class="d-card"><p class="d-empty">Не удалось загрузить учебник блока {block}. Проверьте соединение и откройте вкладку снова.</p></section>;
  if (markdown === undefined) {
    return (
      <section class="d-card d-book-skeleton" aria-busy="true" aria-label="Загрузка учебника">
        <span /><span /><span /><span />
      </section>
    );
  }
  return <BookReaderLoaded {...props} markdown={markdown} />;
}

function BookReaderLoaded({
  block,
  ui,
  mode = 'guide',
  guide,
  markdown,
}: BookReaderProps & { readonly markdown: string }): VNode {
  const firstH1 = useMemo(() => extractFirstH1(markdown), [markdown]);
  const sections = useMemo(() => parseSections(markdown), [markdown]);
  const toc = useMemo(() => buildUnifiedToc(guide, sections), [guide, sections]);
  const labs = useMemo(() => extractPractice(markdown), [markdown]);
  const [tocOpen, setTocOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchUnified(markdown, sections, guide, query), [markdown, sections, guide, query]);
  const [selfCheck, setSelfCheck] = useState(false);
  const railRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLElement | null>(null);
  const { pct, current } = useReadingProgress(bodyRef, mode === 'guide' ? toc : EMPTY_TOC);
  const { data, set } = ui;
  const labsDone = labs.filter((lab) => data.dotnetLabsDone[lab.id]).length;
  const stats = useMemo(() => computeReadingStats(markdown, guide, toc.length), [markdown, guide, toc.length]);

  const hasSelfCheckContent =
    /Сильный ответ/.test(markdown) || Boolean(guide?.ready && guide.traps.length > 0);

  const backToTools = (): void => {
    setTocOpen(true);
    railRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  const handleTocClick = (id: string): void => {
    scrollToId(id);
    setTocOpen(false);
  };

  if (!markdown && !guide?.ready) {
    return <section class="d-card"><p class="d-empty">Учебник для блока {block} пока не загружен.</p></section>;
  }

  if (mode === 'practice') {
    if (labs.length === 0) return <section class="d-card"><p class="d-empty">В учебнике этого блока нет практических лабораторных.</p></section>;
    return (
      <section class="d-card d-book-practice">
        <div class="d-row-between">
          <CardBookTitle block={block} count={labs.length} practice />
          <span class="d-book-progress-pill d-num">{labsDone}/{labs.length}</span>
        </div>
        <div class="d-book-progress" aria-hidden="true"><span style={{ width: `${Math.round((labsDone / labs.length) * 100)}%` }} /></div>
        <p class="d-muted-sm">Задания извлечены из учебника; отметки сохраняются отдельно от лаб конспекта.</p>
        {labs.map((lab) => {
          const done = Boolean(data.dotnetLabsDone[lab.id]);
          return (
            <article class={done ? 'd-book-lab is-done' : 'd-book-lab'} key={lab.id}>
              <label>
                <input type="checkbox" class="d-checkbox" checked={done} onChange={() => set('dotnetLabsDone', (prev) => ({ ...prev, [lab.id]: !prev[lab.id] }))} />
                <strong>{lab.title}</strong>
              </label>
              <MarkdownView markdown={lab.content.replace(/^###[^\n]*\n?/, '')} sections={EMPTY_SECTIONS} />
            </article>
          );
        })}
      </section>
    );
  }

  const heroTitle = guide?.title || firstH1?.title || `Блок ${block}`;
  const heroSubtitle = guide?.ready && firstH1?.title && guide.title !== firstH1.title
    ? firstH1.title
    : undefined;
  const guideToc = toc.filter((item) => item.group !== 'book');
  const bookToc = toc.filter((item) => item.group === 'book');

  return (
    <div class="d-book-reader">
      <header class="d-book-hero">
        <div class="d-book-hero__eyebrow">
          <span>БЛОК {block} · {block >= 7 ? 'SENIOR · ARCHITECTURE .NET' : 'MIDDLE .NET BACKEND'}</span>
          <span class="d-book-hero__meta">
            ~{stats.minutes} мин чтения · {stats.sections} разделов · {stats.chars.toLocaleString('ru-RU')} зн.
          </span>
        </div>
        <h1 class="d-book-hero__title">{heroTitle}</h1>
        {heroSubtitle ? <p class="d-book-hero__sub">{heroSubtitle}</p> : null}
      </header>

      <div class="d-book-layout">
        <aside class="d-book-rail" ref={railRef} aria-label="Навигация и оглавление главы">
          <div class="d-book-rail__head">
            <span class="d-book-rail__label">Table of Contents · {toc.length}</span>
            <button
              type="button"
              class={tocOpen ? 'd-btn d-btn--sm d-book-rail__toggle is-on' : 'd-btn d-btn--sm d-book-rail__toggle'}
              aria-expanded={tocOpen}
              onClick={() => setTocOpen((v) => !v)}
            >
              {tocOpen ? 'Скрыть' : `Оглавление · ${toc.length}`}
            </button>
          </div>

          <label class="d-book-search">
            <span class="d-book-search__lbl">Поиск в блоке</span>
            <span class="d-book-search__field">
              <input
                class="d-input d-input--sm"
                type="search"
                value={query}
                placeholder="LOH, Outbox, EXPLAIN…"
                onInput={(e) => setQuery(e.currentTarget.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
              />
              {query ? (
                <button
                  type="button"
                  class="d-book-search__clear"
                  aria-label="Очистить поиск"
                  onClick={() => setQuery('')}
                >
                  ×
                </button>
              ) : null}
            </span>
          </label>

          {query.trim().length >= 2 ? (
            <div class="d-book-results" aria-live="polite">
              {results.items.length ? (
                <>
                  <p class="d-muted-sm">
                    Найдено: {results.total}
                    {results.total > results.items.length ? ` · первые ${results.items.length}` : ''}
                  </p>
                  {results.items.map((result, i) => (
                    <button
                      type="button"
                      key={`${result.section.id}-${i}`}
                      onClick={() => handleTocClick(result.section.id)}
                    >
                      <strong>{result.section.title}</strong>
                      <span><Highlight text={result.text} query={query} /></span>
                    </button>
                  ))}
                </>
              ) : (
                <p class="d-muted-sm">Совпадений не найдено.</p>
              )}
            </div>
          ) : query.trim() ? (
            <p class="d-muted-sm">Введите минимум 2 символа.</p>
          ) : null}

          {hasSelfCheckContent ? (
            <label class="d-book-selfcheck">
              <input
                type="checkbox"
                class="d-checkbox"
                checked={selfCheck}
                onChange={(e) => setSelfCheck(e.currentTarget.checked)}
              />
              <span>Режим самопроверки</span>
              <small>
                {selfCheck
                  ? 'Сильные ответы скрыты — сначала ответь вслух, потом раскрывай.'
                  : 'Сильные ответы и разбор ловушек видны сразу.'}
              </small>
            </label>
          ) : null}

          <nav
            class={tocOpen ? 'd-book-toc is-open' : 'd-book-toc'}
            aria-label="Оглавление блока"
          >
            {guideToc.length > 0 ? (
              <div class="d-book-toc__group">
                <div class="d-book-toc__heading">Конспект</div>
                {guideToc.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    class={current?.id === item.id ? 'is-current' : undefined}
                    aria-current={current?.id === item.id ? 'true' : undefined}
                    onClick={() => handleTocClick(item.id)}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            ) : null}
            {bookToc.length > 0 ? (
              <div class="d-book-toc__group">
                {guideToc.length > 0 ? <div class="d-book-toc__heading">Учебник</div> : null}
                {bookToc.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    class={current?.id === item.id ? 'is-current' : undefined}
                    aria-current={current?.id === item.id ? 'true' : undefined}
                    onClick={() => handleTocClick(item.id)}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            ) : null}
          </nav>
        </aside>

        <div class="d-book-main">
          <div class="d-book-sticky" role="navigation" aria-label="Положение в учебнике">
            <button
              type="button"
              class="d-book-sticky__btn"
              onClick={backToTools}
              title="К оглавлению и поиску"
            >
              <span class="d-book-sticky__title">{current?.title ?? heroTitle}</span>
              <span class="d-book-sticky__pct d-num">{pct}%</span>
            </button>
            <span
              class="d-book-sticky__bar"
              style={{ transform: `scaleX(${pct / 100})` }}
              aria-hidden="true"
            />
          </div>

          <section class="d-card d-book-body" ref={bodyRef}>
            <SelfCheckContext.Provider value={selfCheck}>
              {guide ? <EditorialGuideBody guide={guide} /> : null}
              {markdown ? (
                <MarkdownView
                  markdown={markdown}
                  sections={sections}
                  firstH1Line={firstH1?.line}
                />
              ) : null}
            </SelfCheckContext.Provider>
            <div class="d-book-end">
              <button type="button" class="d-btn d-btn--sm" onClick={backToTools}>
                ↑ К оглавлению
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

const EMPTY_SECTIONS: readonly Section[] = [];
const EMPTY_TOC: readonly TocItem[] = [];

function CardBookTitle({ block, count, practice = false }: { block: number; count: number; practice?: boolean }): VNode {
  return <h2 class="d-book-title">{practice ? `Лабы из учебника · Блок ${block}` : `Учебник · Блок ${block}`} <span>{count} {practice ? 'заданий' : 'разделов'}</span></h2>;
}
