import { createContext } from 'preact';
import { memo } from 'preact/compat';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getLoadedBook, loadBook } from '../../content/books';
import type { UiApi } from './data';
import type { ComponentChildren, VNode } from 'preact';
import './book-reader.css';

/* ---------- Разбор Markdown: разделы, поиск, лабы ---------- */

/** Формат id раздела не меняется: `book-section-<номер строки>-<slug>` (используется якорями TOC). */
function slug(text: string, index: number): string {
  return `book-section-${index + 1}-${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
}

function headingText(line: string): string {
  return line.replace(/^##\s+/, '').replace(/\s+#+\s*$/, '').trim();
}

const FENCE_RE = /^\s*(```|~~~)/;

interface Section { title: string; id: string; index: number }

function parseSections(markdown: string): Section[] {
  let inFence = false;
  return markdown.split(/\r?\n/).flatMap((line, index) => {
    if (FENCE_RE.test(line)) { inFence = !inFence; return []; }
    return !inFence && line.startsWith('## ')
      ? [{ title: headingText(line), id: slug(headingText(line), index), index }]
      : [];
  });
}

function plainText(line: string): string {
  return line
    .replace(/^\s*(?:[>*#-]+|\d+\.)\s*/, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\s)[*_](\S)/g, '$1$2')
    .replace(/(\S)[*_](?=\s|$|[.,:;!?»])/g, '$1')
    .trim();
}

interface SearchResult { section: Section; text: string }

function searchSections(markdown: string, sections: readonly Section[], query: string): { items: SearchResult[]; total: number } {
  const q = query.trim().toLocaleLowerCase();
  if (q.length < 2) return { items: [], total: 0 };
  const byLine = new Map(sections.map((s) => [s.index, s]));
  let current: Section | undefined = sections[0];
  const items: SearchResult[] = [];
  let total = 0;
  markdown.split(/\r?\n/).forEach((line, index) => {
    const heading = byLine.get(index);
    if (heading) current = heading;
    if (!current || !line.toLocaleLowerCase().includes(q)) return;
    const text = plainText(line);
    if (!text) return;
    total += 1;
    if (items.length < 30) items.push({ section: current, text: text.length > 240 ? `${text.slice(0, 240)}…` : text });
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

function CodeBlock({ language, text }: { language: string; text: string }): VNode {
  return (
    <div class="d-book-code">
      <div class="d-book-code__bar"><span>{language}</span><CopyButton text={text} /></div>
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

const MarkdownView = memo(function MarkdownView({ markdown, sections }: { markdown: string; sections: readonly Section[] }): VNode {
  const Markdown = ReactMarkdown as unknown as (props: { remarkPlugins: unknown[]; components: unknown; children: string }) => VNode;
  const components = useMemo(() => {
    const byLine = new Map(sections.map((s) => [s.index + 1, s]));
    return {
      h1: ({ children }: MdProps) => <h1>{children}</h1>,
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
      table: ({ children }: MdProps) => <div class="d-book-table-wrap" tabIndex={0}><table>{children}</table></div>,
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
  }, [sections]);
  return <div class="d-book-markdown"><Markdown remarkPlugins={[remarkGfm]} components={components}>{markdown}</Markdown></div>;
});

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

function useReadingProgress(containerRef: { current: HTMLElement | null }, sections: readonly Section[]): { pct: number; current: Section | undefined } {
  const [state, setState] = useState<{ pct: number; current: Section | undefined }>({ pct: 0, current: undefined });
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
      let current: Section | undefined;
      for (const s of sections) {
        const h = document.getElementById(s.id);
        if (!h) continue;
        if (h.getBoundingClientRect().top <= 120) current = s;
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
  }, [containerRef, sections]);
  return state;
}

/* ---------- Компонент ---------- */

export function BookReader(props: { readonly block: number; readonly ui: UiApi; readonly mode?: 'guide' | 'practice' }): VNode {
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

function BookReaderLoaded({ block, ui, mode = 'guide', markdown }: { readonly block: number; readonly ui: UiApi; readonly mode?: 'guide' | 'practice'; readonly markdown: string }): VNode {
  const sections = useMemo(() => parseSections(markdown), [markdown]);
  const labs = useMemo(() => extractPractice(markdown), [markdown]);
  const [tocOpen, setTocOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchSections(markdown, sections, query), [markdown, sections, query]);
  const [selfCheck, setSelfCheck] = useState(false);
  const toolsRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLElement | null>(null);
  const { pct, current } = useReadingProgress(bodyRef, mode === 'guide' ? sections : []);
  const { data, set } = ui;
  const labsDone = labs.filter((lab) => data.dotnetLabsDone[lab.id]).length;

  const backToTools = (): void => {
    setTocOpen(true);
    toolsRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  if (!markdown) {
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

  return (
    <div class="d-stack d-book-reader">
      <section class="d-card d-book-tools" ref={toolsRef}>
        <div class="d-row-between">
          <CardBookTitle block={block} count={sections.length} />
          <button type="button" class={tocOpen ? 'd-btn d-btn--sm is-on' : 'd-btn d-btn--sm'} aria-expanded={tocOpen} onClick={() => setTocOpen((v) => !v)}>
            {tocOpen ? 'Скрыть оглавление' : `Оглавление · ${sections.length}`}
          </button>
        </div>
        {tocOpen ? (
          <nav class="d-book-toc" aria-label="Оглавление блока">
            {sections.map((section) => (
              <button type="button" key={section.id} class={current?.id === section.id ? 'is-current' : undefined} onClick={() => scrollToId(section.id)}>{section.title}</button>
            ))}
          </nav>
        ) : null}
        <label class="d-book-search">
          <span>Поиск в блоке</span>
          <span class="d-book-search__field">
            <input class="d-input d-input--sm" type="search" value={query} placeholder="LOH, Outbox, EXPLAIN…" onInput={(e) => setQuery(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }} />
            {query ? <button type="button" class="d-book-search__clear" aria-label="Очистить поиск" onClick={() => setQuery('')}>×</button> : null}
          </span>
        </label>
        {query.trim().length >= 2 ? (
          <div class="d-book-results" aria-live="polite">
            {results.items.length ? (
              <>
                <p class="d-muted-sm">Найдено: {results.total}{results.total > results.items.length ? ` · показаны первые ${results.items.length}` : ''}</p>
                {results.items.map((result, i) => (
                  <button type="button" key={`${result.section.id}-${i}`} onClick={() => scrollToId(result.section.id)}>
                    <strong>{result.section.title}</strong>
                    <span><Highlight text={result.text} query={query} /></span>
                  </button>
                ))}
              </>
            ) : <p class="d-muted-sm">Совпадений не найдено.</p>}
          </div>
        ) : query.trim() ? <p class="d-muted-sm">Введите минимум 2 символа.</p> : null}
        {/Сильный ответ/.test(markdown) ? (
          <label class="d-book-selfcheck">
            <input type="checkbox" class="d-checkbox" checked={selfCheck} onChange={(e) => setSelfCheck(e.currentTarget.checked)} />
            <span>Режим самопроверки</span>
            <small>{selfCheck ? 'Сильные ответы спрятаны — сначала ответь вслух, потом раскрывай.' : 'Ответы в «Каверзных вопросах» отображаются полностью.'}</small>
          </label>
        ) : null}
        <p class="d-muted-sm">Полный текст · {markdown.length.toLocaleString('ru-RU')} символов · {sections.length} разделов · ≈{Math.max(1, Math.round(markdown.length / 1500))} мин чтения</p>
      </section>

      <div class="d-book-sticky" role="navigation" aria-label="Положение в учебнике">
        <button type="button" class="d-book-sticky__btn" onClick={backToTools} title="К оглавлению и поиску">
          <span class="d-book-sticky__title">{current?.title ?? `Учебник · Блок ${block}`}</span>
          <span class="d-book-sticky__pct d-num">{pct}%</span>
        </button>
        <span class="d-book-sticky__bar" style={{ transform: `scaleX(${pct / 100})` }} aria-hidden="true" />
      </div>

      <section class="d-card d-book-body" ref={bodyRef}>
        <SelfCheckContext.Provider value={selfCheck}>
          <MarkdownView markdown={markdown} sections={sections} />
        </SelfCheckContext.Provider>
        <div class="d-book-end">
          <button type="button" class="d-btn d-btn--sm" onClick={backToTools}>↑ К оглавлению</button>
        </div>
      </section>
    </div>
  );
}

const EMPTY_SECTIONS: readonly Section[] = [];

function CardBookTitle({ block, count, practice = false }: { block: number; count: number; practice?: boolean }): VNode {
  return <h2 class="d-book-title">{practice ? `Лабы из учебника · Блок ${block}` : `Учебник · Блок ${block}`} <span>{count} {practice ? 'заданий' : 'разделов'}</span></h2>;
}
