import { useMemo, useState } from 'preact/hooks';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { block1Book, block2Book, block3Book, block4Book, block5Book, block6Book } from '../../content/books';
import type { UiApi } from './data';
import type { ComponentChildren, VNode } from 'preact';
import './book-reader.css';

const BOOKS: Readonly<Record<number, string>> = {
  1: block1Book, 2: block2Book, 3: block3Book, 4: block4Book, 5: block5Book, 6: block6Book,
};

function slug(text: string, index: number): string {
  return `book-section-${index + 1}-${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
}

function headingText(line: string): string {
  return line.replace(/^##\s+/, '').replace(/\s+#+\s*$/, '').trim();
}

interface Section { title: string; id: string; index: number }

function parseSections(markdown: string): Section[] {
  return markdown.split(/\r?\n/).flatMap((line, index) => line.startsWith('## ')
    ? [{ title: headingText(line), id: slug(headingText(line), index), index }]
    : []);
}

function searchSections(markdown: string, sections: readonly Section[], query: string): Array<{ section: Section; text: string }> {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  const lines = markdown.split(/\r?\n/);
  let sectionIndex = 0;
  let current = sections[sectionIndex];
  const results: Array<{ section: Section; text: string }> = [];
  for (const line of lines) {
    if (line.startsWith('## ')) current = sections[sectionIndex++];
    if (line.toLocaleLowerCase().includes(q) && current) {
      const text = line.replace(/^\s*[>*#-]+\s*/, '').trim();
      if (text) results.push({ section: current, text: text.slice(0, 220) });
    }
  }
  return results.slice(0, 20);
}

function CodeBlock({ className, children }: { className?: string; children?: unknown }): VNode {
  const [copied, setCopied] = useState(false);
  const language = /language-([\w-]+)/.exec(className ?? '')?.[1] ?? 'text';
  const text = String(children ?? '').replace(/\n$/, '');
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { setCopied(false); }
  };
  return (
    <div class="d-book-code">
      <div class="d-book-code__bar"><span>{language}</span><button type="button" class="d-btn d-btn--sm" onClick={() => void copy()}>{copied ? 'Скопировано' : 'Копировать'}</button></div>
      <pre><code class={className}>{text}</code></pre>
    </div>
  );
}

function nodeText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (node && typeof node === 'object' && 'props' in node) return nodeText((node as { props?: { children?: unknown } }).props?.children);
  return '';
}

function MarkdownView({ markdown, sections, selfCheck = false }: { markdown: string; sections: readonly Section[]; selfCheck?: boolean }): VNode {
  let h2Index = 0;
  const Markdown = ReactMarkdown as unknown as (props: { remarkPlugins: unknown[]; components: unknown; children: string }) => VNode;
  const components = {
    h1: ({ children }: { children: ComponentChildren }) => <h1>{children}</h1>,
    h2: ({ children }: { children: ComponentChildren }) => {
      const section = sections[h2Index++];
      return <h2 id={section?.id}>{children}</h2>;
    },
    h3: ({ children }: { children: ComponentChildren }) => <h3>{children}</h3>,
    p: ({ children }: { children: ComponentChildren }) => {
      const text = nodeText(children);
      if (selfCheck && text.includes('Сильный ответ мидла:')) return <details class="d-book-answer"><summary>Показать ответ мидла</summary><p>{children}</p></details>;
      return <p class={/Примечание(?: по источникам)?:/i.test(text) ? 'd-book-note' : /Ключевые тезисы:/i.test(text) ? 'd-book-keypoints' : undefined}>{children}</p>;
    },
    table: ({ children }: { children: ComponentChildren }) => <div class="d-book-table-wrap"><table>{children}</table></div>,
    pre: ({ children }: { children: ComponentChildren }) => <>{children}</>,
    code: ({ className, children, inline }: { className?: string; children?: ComponentChildren; inline?: boolean }) => (inline ?? !className)
      ? <code class="d-book-inline-code">{children}</code>
      : <CodeBlock className={className}>{children}</CodeBlock>,
    blockquote: ({ children }: { children: ComponentChildren }) => <blockquote>{children}</blockquote>,
    a: ({ href, children }: { href?: string; children: ComponentChildren }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
  };
  return <div class="d-book-markdown"><Markdown remarkPlugins={[remarkGfm]} components={components}>{markdown}</Markdown></div>;
}

function extractPractice(markdown: string): Array<{ title: string; id: string; content: string }> {
  const lines = markdown.split(/\r?\n/);
  const sections: Array<{ title: string; id: string; content: string }> = [];
  let insideLabs = false;
  let active: { title: string; id: string; content: string[] } | null = null;
  let labIndex = 0;
  const save = (): void => {
    if (active) sections.push({ title: active.title, id: active.id, content: active.content.join('\n').trim() });
  };
  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (insideLabs) save();
      insideLabs = /^##\s+Практические/.test(line);
      active = null;
      continue;
    }
    if (insideLabs && line.startsWith('### ')) {
      save();
      const title = line.replace(/^###\s+/, '').trim();
      active = { title, id: `book-lab-${++labIndex}-${slug(title, labIndex)}`, content: [line] };
      continue;
    }
    if (insideLabs && active) active.content.push(line);
  }
  if (insideLabs) save();
  return sections;
}

export function BookReader({ block, ui, mode = 'guide' }: { readonly block: number; readonly ui: UiApi; readonly mode?: 'guide' | 'practice' }): VNode {
  const markdown = BOOKS[block] ?? '';
  const sections = useMemo(() => parseSections(markdown), [markdown]);
  const labs = useMemo(() => extractPractice(markdown), [markdown]);
  const [tocOpen, setTocOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchSections(markdown, sections, query), [markdown, sections, query]);
  const [selfCheck, setSelfCheck] = useState(false);
  const { data, set } = ui;
  const jumpTo = (id: string): void => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div class="d-stack d-book-reader">
      {mode === 'guide' ? <section class="d-card d-book-tools">
        <div class="d-row-between"><CardBookTitle block={block} count={sections.length} /><button type="button" class="d-btn d-btn--sm" onClick={() => setTocOpen((v) => !v)}>{tocOpen ? 'Скрыть оглавление' : `Оглавление · ${sections.length}`}</button></div>
        {tocOpen ? <nav class="d-book-toc" aria-label="Оглавление блока">{sections.map((section) => <button type="button" key={section.id} onClick={() => jumpTo(section.id)}>{section.title}</button>)}</nav> : null}
        <label class="d-book-search"><span>Поиск в блоке</span><input class="d-input d-input--sm" type="search" value={query} placeholder="LOH, Outbox, EXPLAIN…" onInput={(e) => setQuery(e.currentTarget.value)} /></label>
        {query.trim() ? <div class="d-book-results" aria-live="polite">{results.length ? results.map((result, i) => <button type="button" key={`${result.section.id}-${i}`} onClick={() => jumpTo(result.section.id)}><strong>{result.section.title}</strong><span>{result.text}</span></button>) : <p class="d-muted-sm">Совпадений не найдено.</p>}</div> : null}
        {sections.some((s) => /Каверзные вопросы от тимлида/i.test(s.title)) ? <label class="d-book-selfcheck"><input type="checkbox" checked={selfCheck} onChange={(e) => setSelfCheck(e.currentTarget.checked)} /> Режим самопроверки <small>{selfCheck ? 'Подготовь ответ вслух перед раскрытием ответа в тексте.' : 'Ответы отображаются полностью.'}</small></label> : null}
        <p class="d-muted-sm">Источник: полный Markdown · {markdown.length.toLocaleString('ru-RU')} символов · {sections.length} заголовков разделов</p>
      </section> : null}
      {mode === 'guide' ? <section class="d-card"><MarkdownView markdown={markdown} sections={sections} selfCheck={selfCheck} /></section> : null}
      {mode === 'practice' && labs.length ? <section class="d-card d-book-practice"><CardBookTitle block={block} count={labs.length} practice /><p class="d-muted-sm">Задания полностью извлечены из исходного учебника; отметки независимы от прежнего прогресса лабораторных.</p>{labs.map((lab) => <article class="d-book-lab" key={lab.id}><label><input type="checkbox" checked={Boolean(data.dotnetLabsDone[lab.id])} onChange={() => set('dotnetLabsDone', (prev) => ({ ...prev, [lab.id]: !prev[lab.id] }))} /><strong>{lab.title}</strong></label><MarkdownView markdown={lab.content} sections={[]} /></article>)}</section> : null}
    </div>
  );
}

function CardBookTitle({ block, count, practice = false }: { block: number; count: number; practice?: boolean }): VNode {
  return <h2 class="d-book-title">{practice ? `Лабы и задания · Блок ${block}` : `Учебник · Блок ${block}`} <span>{count} {practice ? 'заданий' : 'разделов'}</span></h2>;
}
