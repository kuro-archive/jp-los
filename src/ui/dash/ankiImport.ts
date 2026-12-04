import type { FlashcardBlockId } from '../../data/dotnet';

export interface ParsedJpAnkiCard {
  readonly front: string;
  readonly back: string;
}

export interface ParsedNetAnkiCard {
  readonly block: FlashcardBlockId;
  readonly front: string;
  readonly back: string;
}

const HTML_ENTITY_MAP: Readonly<Record<string, string>> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

const HTML_TAG_NAMES = new Set<string>([
  'a',
  'b',
  'blockquote',
  'br',
  'code',
  'dd',
  'div',
  'dl',
  'dt',
  'em',
  'font',
  'h1',
  'h2',
  'h3',
  'h4',
  'hr',
  'i',
  'img',
  'li',
  'ol',
  'p',
  'pre',
  'rp',
  'rt',
  'ruby',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]);

/**
 * Очищает поле стандартного экспорта Anki (`.txt` / `.tsv`):
 * убирает `[sound:...]`, заменяет `<br>` и блочные теги на переносы/разделители,
 * удаляет настоящие HTML-теги (сохраняя C#-дженерики вроде `Span<T>` и `Task<IActionResult>`)
 * и декодирует HTML-сущности.
 */
export function cleanAnkiField(raw: string): string {
  let s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1).replace(/""/g, '"');
  }
  s = s.replace(/\[sound:[^\]]*\]/gi, '');
  s = s.replace(/<br\s*\/?>/gi, ' · ');
  s = s.replace(/<\/(div|p|li)>/gi, ' · ');
  s = s.replace(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi, (full, tagName: string) =>
    HTML_TAG_NAMES.has(tagName.toLowerCase()) ? '' : full,
  );
  s = s.replace(/&(nbsp|amp|lt|gt|quot|#39);/gi, (m) => HTML_ENTITY_MAP[m.toLowerCase()] ?? m);
  s = s.replace(/(\s*·\s*){2,}/g, ' · ');
  s = s.replace(/^\s*·\s*|\s*·\s*$/g, '');
  return s.replace(/\s+/g, ' ').trim();
}

function resolveSeparatorDirective(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (v === 'tab' || v === '\\t') return '\t';
  if (v === 'pipe' || v === '|') return '|';
  if (v === 'semicolon' || v === ';') return ';';
  if (v === 'colon' || v === ':') return ':';
  if (v === 'comma' || v === ',') return ',';
  return null;
}

function splitAnkiLine(line: string, forcedSep: string | null): string[] | null {
  if (forcedSep !== null && line.includes(forcedSep)) {
    return line.split(forcedSep);
  }
  if (line.includes('\t')) return line.split('\t');
  if (line.includes('|')) return line.split('|');
  if (line.includes('::')) return line.split('::');
  return null;
}

function parseBlockHint(raw: string): FlashcardBlockId | null {
  const clean = raw.trim();
  if (/^[1-6]$/.test(clean)) return Number(clean) as FlashcardBlockId;
  const m = /^[бb]\s*([1-6])$/i.exec(clean);
  if (m) return Number(m[1]) as FlashcardBlockId;
  return null;
}

/**
 * Разбирает текст или содержимое `.tsv`/`.txt` из Anki для колоды Японского.
 * Поддерживает заголовки `#separator:tab`, `#html:true`, `#deck:...`, разделители `\t`, `|` и `::`,
 * а также 2- и 3-колоночные выгрузки (например `Слово \t Чтение \t Перевод`).
 */
export function parseJpAnkiDeck(rawText: string): ParsedJpAnkiCard[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  let forcedSep: string | null = null;
  const out: ParsedJpAnkiCard[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed === '') continue;
    if (trimmed.startsWith('#')) {
      const m = /^#separator\s*:\s*(.+)$/i.exec(trimmed);
      if (m?.[1]) forcedSep = resolveSeparatorDirective(m[1]);
      continue;
    }
    const cols = splitAnkiLine(rawLine, forcedSep);
    if (!cols || cols.length < 2) continue;

    // В Anki с включённым GUID первая колонка бывает служебной, но стандартный экспорт текста: Front \t Back (\t Extra / Tags)
    const cleaned = cols.map(cleanAnkiField);
    const front = cleaned[0] ?? '';
    // Если 3 колонки (например Kanji \t Kana \t Перевод), склеиваем чтение и перевод, отбрасывая пустые и служебный хвост тегов если колонок >= 4
    const backParts = (cleaned.length >= 4 ? cleaned.slice(1, 3) : cleaned.slice(1)).filter(
      (p) => p !== '',
    );
    const back = backParts.join(' · ').trim();
    if (front !== '' && back !== '') {
      out.push({ front, back });
    }
  }
  return out;
}

/**
 * Разбирает текст или `.tsv`/`.txt` из Anki для колоды `.NET`.
 * Поддерживает `Блок(1..6) \t Вопрос \t Ответ`, `Блок | Вопрос | Ответ` и стандартный 2-колоночный Anki `Вопрос \t Ответ`.
 */
export function parseNetAnkiDeck(
  rawText: string,
  defaultBlock: FlashcardBlockId = 1,
): ParsedNetAnkiCard[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  let forcedSep: string | null = null;
  const out: ParsedNetAnkiCard[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed === '') continue;
    if (trimmed.startsWith('#')) {
      const m = /^#separator\s*:\s*(.+)$/i.exec(trimmed);
      if (m?.[1]) forcedSep = resolveSeparatorDirective(m[1]);
      continue;
    }
    const cols = splitAnkiLine(rawLine, forcedSep);
    if (!cols || cols.length < 2) continue;

    const cleaned = cols.map(cleanAnkiField);
    const firstBlock = parseBlockHint(cleaned[0] ?? '');

    if (firstBlock !== null && cleaned.length >= 3) {
      const front = cleaned[1] ?? '';
      const back = cleaned
        .slice(2)
        .filter((p) => p !== '')
        .join(' | ')
        .trim();
      if (front !== '' && back !== '') {
        out.push({ block: firstBlock, front, back });
      }
    } else {
      const front = cleaned[0] ?? '';
      // В 3+ колонках без номера блока третья колонка в Anki часто содержит теги — проверяем, нет ли там Б1..Б6
      let block = defaultBlock;
      let backSlice = cleaned.slice(1);
      if (cleaned.length >= 3) {
        const tailTagBlock = parseBlockHint(cleaned[cleaned.length - 1] ?? '');
        if (tailTagBlock !== null) {
          block = tailTagBlock;
          backSlice = cleaned.slice(1, -1);
        } else if (rawLine.includes('\t') && cleaned.length === 3) {
          // В Anki экспорт `Front \t Back \t Tags`: если 3-я колонка короткая без пробелов/знаков препинания, это тег
          const maybeTags = cleaned[2] ?? '';
          if (/^[a-zа-яё0-9_:#.-]{1,28}$/i.test(maybeTags)) {
            backSlice = [cleaned[1] ?? ''];
          }
        }
      }
      const back = backSlice.filter((p) => p !== '').join(' · ').trim();
      if (front !== '' && back !== '') {
        out.push({ block, front, back });
      }
    }
  }
  return out;
}
