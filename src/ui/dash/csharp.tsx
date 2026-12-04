import type { ComponentChildren } from 'preact';

export type CSharpTokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'attr'
  | 'keyword'
  | 'type'
  | 'number';

export interface CSharpToken {
  readonly kind: CSharpTokenKind;
  readonly text: string;
}

const CSHARP_KEYWORDS = new Set([
  'public',
  'private',
  'protected',
  'internal',
  'static',
  'readonly',
  'const',
  'class',
  'struct',
  'record',
  'interface',
  'enum',
  'async',
  'await',
  'return',
  'var',
  'new',
  'using',
  'if',
  'else',
  'foreach',
  'for',
  'while',
  'in',
  'try',
  'catch',
  'finally',
  'throw',
  'override',
  'virtual',
  'abstract',
  'sealed',
  'null',
  'true',
  'false',
  'this',
  'base',
  'where',
  'out',
  'ref',
  'is',
  'as',
  'nameof',
  'typeof',
  'lock',
]);

const CSHARP_BUILTIN_TYPES = new Set([
  'void',
  'bool',
  'byte',
  'int',
  'long',
  'float',
  'double',
  'decimal',
  'string',
  'object',
  'char',
  'Guid',
  'DateTime',
  'DateTimeOffset',
  'TimeSpan',
  'Task',
  'ValueTask',
  'CancellationToken',
  'IActionResult',
  'ActionResult',
  'List',
  'Dictionary',
  'ConcurrentDictionary',
  'IEnumerable',
  'IQueryable',
  'Expression',
  'Func',
  'Action',
  'Span',
  'Memory',
  'ReadOnlySpan',
  'ReadOnlyMemory',
  'HttpClient',
  'IHttpClientFactory',
  'SemaphoreSlim',
  'PeriodicTimer',
  'BackgroundService',
  'IServiceScopeFactory',
  'Exception',
  'JsonSerializer',
  'Thread',
]);

const TOKEN_RE =
  /(\/\/[^\n]*)|(\$?"(?:\\.|[^"\\])*")|^\s*(\[[A-Za-z_][\w.]*(?:\([^)\n]*\))?\])|(\b\d+(?:\.\d+)?[mMdDfFlL]?\b)|(\b[A-Za-z_]\w*\b)/gm;

export function tokenizeCSharpLine(line: string): readonly CSharpToken[] {
  const tokens: CSharpToken[] = [];
  TOKEN_RE.lastIndex = 0;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    const idx = match.index;
    const full = match[0];

    if (idx > last) {
      tokens.push({ kind: 'plain', text: line.slice(last, idx) });
    }

    if (match[1] !== undefined) {
      tokens.push({ kind: 'comment', text: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ kind: 'string', text: match[2] });
    } else if (match[3] !== undefined) {
      const leadLen = full.length - match[3].length;
      if (leadLen > 0) tokens.push({ kind: 'plain', text: full.slice(0, leadLen) });
      tokens.push({ kind: 'attr', text: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ kind: 'number', text: match[4] });
    } else if (match[5] !== undefined) {
      const word = match[5];
      if (CSHARP_KEYWORDS.has(word)) {
        tokens.push({ kind: 'keyword', text: word });
      } else if (
        CSHARP_BUILTIN_TYPES.has(word) ||
        (/^[A-Z]/.test(word) && line[idx + word.length] !== '(')
      ) {
        tokens.push({ kind: 'type', text: word });
      } else {
        tokens.push({ kind: 'plain', text: word });
      }
    } else {
      tokens.push({ kind: 'plain', text: full });
    }

    last = idx + full.length;
  }

  if (last < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(last) });
  }
  return tokens;
}

export function CSharpCodeView({ code }: { readonly code: string }) {
  const lines = code.split('\n');
  return (
    <div class="d-cs-code d-num" role="region" aria-label="Код C#">
      {lines.map((line, i) => {
        const tokens = tokenizeCSharpLine(line);
        return (
          <div key={i} class="d-cs-line">
            <span class="d-cs-ln" aria-hidden="true">
              {i + 1}
            </span>
            <code class="d-cs-src">
              {tokens.length === 0 ? ' ' : null}
              {tokens.map((tok, j) =>
                tok.kind === 'plain' ? (
                  tok.text
                ) : (
                  <span key={j} class={`d-cs-tok d-cs-tok--${tok.kind}`}>
                    {tok.text}
                  </span>
                ),
              )}
            </code>
          </div>
        );
      })}
    </div>
  );
}

const INLINE_CODE_RE = /`([^`\n]+)`|'([A-Za-z_][\w.<>,\s?()[\]:-]{1,48})'/g;

/**
 * Рендерит текст карточки или разбора багов, оборачивая C#-конструкции в `backticks`
 * или одиночных кавычках в аккуратные моноширинные `<code>`-пилюли.
 */
export function renderRichCodeText(text: string): ComponentChildren {
  const parts: ComponentChildren[] = [];
  INLINE_CODE_RE.lastIndex = 0;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = INLINE_CODE_RE.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    const snippet = match[1] ?? match[2] ?? '';
    parts.push(
      <code key={key++} class="d-inline-code">
        {snippet}
      </code>,
    );
    last = match.index + match[0].length;
  }

  if (last === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
