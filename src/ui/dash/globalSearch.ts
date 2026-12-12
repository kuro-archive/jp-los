import { codeReviewCases, FLASHCARD_BLOCKS } from '../../data/dotnet';
import type { SectionId } from './model';
import type { UiData } from './data';

export type SearchResultKind =
  | 'net_card'
  | 'code_review'
  | 'jp_card'
  | 'note'
  | 'task'
  | 'study_task'
  | 'list'
  | 'milestone'
  | 'doc';

export interface SearchDeepTarget {
  readonly kind: SearchResultKind;
  /** Целевой раздел (`''` = Главная). */
  readonly section: '' | SectionId;
  readonly id: string;
  readonly subtab?: string;
  readonly queryText?: string;
}

export interface GlobalSearchResult {
  readonly uid: string;
  readonly kind: SearchResultKind;
  readonly badge: string;
  readonly title: string;
  readonly snippet: string;
  readonly target: SearchDeepTarget;
  readonly score: number;
}

let pendingTarget: SearchDeepTarget | null = null;
const targetListeners = new Set<(target: SearchDeepTarget) => void>();

export function dispatchSearchTarget(target: SearchDeepTarget): void {
  pendingTarget = target;
  for (const fn of targetListeners) fn(target);
}

export function consumePendingSearchTarget(
  section?: '' | SectionId,
): SearchDeepTarget | null {
  if (pendingTarget === null) return null;
  if (section !== undefined && pendingTarget.section !== section) return null;
  const out = pendingTarget;
  pendingTarget = null;
  return out;
}

export function subscribeSearchTarget(fn: (target: SearchDeepTarget) => void): () => void {
  targetListeners.add(fn);
  return () => {
    targetListeners.delete(fn);
  };
}

function makeSnippet(body: string, queryLower: string, maxLen = 96): string {
  const clean = body.replace(/\s+/g, ' ').trim();
  if (clean === '') return '';
  if (clean.length <= maxLen) return clean;
  const idx = clean.toLowerCase().indexOf(queryLower);
  if (idx <= 20) return `${clean.slice(0, maxLen - 1)}…`;
  const start = Math.max(0, idx - 24);
  const slice = clean.slice(start, start + maxLen - 2);
  return `${start > 0 ? '…' : ''}${slice}${start + maxLen - 2 < clean.length ? '…' : ''}`;
}

function matchScore(title: string, body: string, tokens: readonly string[], fullLower: string): number {
  const tLow = title.toLowerCase();
  const bLow = body.toLowerCase();
  for (const tok of tokens) {
    if (!tLow.includes(tok) && !bLow.includes(tok)) return 0;
  }
  let score = 10;
  if (tLow === fullLower) score += 60;
  else if (tLow.startsWith(fullLower)) score += 35;
  else if (tLow.includes(fullLower)) score += 22;
  else if (bLow.includes(fullLower)) score += 10;
  for (const tok of tokens) {
    if (tLow.includes(tok)) score += 6;
  }
  return score;
}

/**
 * Мгновенный полнотекстовый поиск по всем ключевым коллекциям Life OS:
 * карточки `.NET`, 16 кейсов `Live Code Review`, колода `Японский`,
 * `Markdown`-заметки (+ быстрый блокнот), личные/учебные задачи и произвольные списки.
 */
export function searchEverything(
  data: UiData,
  rawQuery: string,
  limit = 28,
): GlobalSearchResult[] {
  const normalized = rawQuery.replace(/^\?+/, '').trim();
  if (normalized === '') return [];
  const fullLower = normalized.toLowerCase();
  const tokens = fullLower.split(/\s+/).filter((t) => t !== '');
  if (tokens.length === 0) return [];

  const results: GlobalSearchResult[] = [];

  // 1. Карточки .NET и Японский
  for (const card of data.cards) {
    if (card.deck === 'net') {
      const blockLabel = FLASHCARD_BLOCKS[card.block ?? 1];
      const sc = matchScore(card.front, `${card.back} ${blockLabel}`, tokens, fullLower);
      if (sc > 0) {
        results.push({
          uid: `net_${card.id}`,
          kind: 'net_card',
          badge: `.NET · Б${card.block ?? 1}`,
          title: card.front,
          snippet: makeSnippet(card.back, tokens[0]!),
          score: sc + (card.known ? 0 : 2),
          target: {
            kind: 'net_card',
            section: 'dotnet',
            subtab: 'deck',
            id: card.id,
            queryText: card.front.slice(0, 48),
          },
        });
      }
    } else if (card.deck === 'jp') {
      const sc = matchScore(card.front, card.back, tokens, fullLower);
      if (sc > 0) {
        results.push({
          uid: `jp_${card.id}`,
          kind: 'jp_card',
          badge: '日本語 · Карта',
          title: card.front,
          snippet: makeSnippet(card.back, tokens[0]!),
          score: sc + 3,
          target: {
            kind: 'jp_card',
            section: 'japanese',
            id: card.id,
            queryText: card.front,
          },
        });
      }
    }
  }

  // 2. Кейсы Live Code Review (16 кейсов + личные заметки к ним)
  for (const cr of codeReviewCases) {
    const userNote = data.codeReviewNotes[cr.id] ?? '';
    const body = `${cr.code} ${cr.bugs.join(' ')} ${userNote}`;
    const sc = matchScore(cr.title, body, tokens, fullLower);
    if (sc > 0) {
      results.push({
        uid: `cr_${cr.id}`,
        kind: 'code_review',
        badge: `Code Review · ${cr.id.toUpperCase()}`,
        title: cr.title,
        snippet: makeSnippet(userNote || cr.bugs[0] || cr.code, tokens[0]!),
        score: sc + 4,
        target: {
          kind: 'code_review',
          section: 'dotnet',
          subtab: 'cr',
          id: cr.id,
        },
      });
    }
  }

  // 3. Markdown-заметки + Быстрый блокнот
  for (const note of data.notes) {
    const sc = matchScore(note.title, `${note.body} ${note.collection}`, tokens, fullLower);
    if (sc > 0) {
      results.push({
        uid: `note_${note.id}`,
        kind: 'note',
        badge: note.archived
          ? 'Заметка · Архив'
          : note.collection
            ? `Заметка · ${note.collection}`
            : 'Заметка',
        title: note.title,
        snippet: makeSnippet(note.body, tokens[0]!),
        score: sc + (note.archived ? -3 : 5),
        target: {
          kind: 'note',
          section: 'archive',
          subtab: note.archived ? 'diff' : 'notes',
          id: note.id,
        },
      });
    }
  }

  if (data.inbox.trim() !== '') {
    const sc = matchScore('Быстрый блокнот', data.inbox, tokens, fullLower);
    if (sc > 0) {
      results.push({
        uid: 'inbox_main',
        kind: 'note',
        badge: 'Быстрый блокнот',
        title: 'Быстрый блокнот (Черновики)',
        snippet: makeSnippet(data.inbox, tokens[0]!),
        score: sc + 2,
        target: {
          kind: 'note',
          section: '',
          id: 'inbox',
        },
      });
    }
  }

  // 4. Личные задачи
  for (const task of data.tasks) {
    const sc = matchScore(task.text, task.due ?? '', tokens, fullLower);
    if (sc > 0) {
      results.push({
        uid: `task_${task.id}`,
        kind: 'task',
        badge: task.done ? 'Задача ✓' : 'Задача',
        title: task.text,
        snippet: task.due ? `Срок: ${task.due}` : 'Личные дела на главной',
        score: sc + (task.done ? -2 : 4),
        target: {
          kind: 'task',
          section: '',
          id: task.id,
        },
      });
    }
  }

  // 5. Учебные задачи (Колледж / СПО)
  const subjectById = new Map(data.studySubjects.map((s) => [s.id, s.title]));
  for (const st of data.study) {
    const subjTitle = (st.subjectId ? subjectById.get(st.subjectId) : undefined) ?? 'Учёба';
    const sc = matchScore(st.text, `${subjTitle} ${st.due ?? ''}`, tokens, fullLower);
    if (sc > 0) {
      results.push({
        uid: `study_${st.id}`,
        kind: 'study_task',
        badge: st.done ? 'Учёба ✓' : 'Учёба',
        title: st.text,
        snippet: `${subjTitle}${st.due ? ` · до ${st.due}` : ''}`,
        score: sc + (st.done ? -2 : 3),
        target: {
          kind: 'study_task',
          section: 'study',
          id: st.id,
        },
      });
    }
  }

  // 6. Произвольные коллекции и списки + их элементы
  for (const list of data.lists) {
    const entriesText = list.items.map((e) => `${e.text} ${e.meta}`).join(' · ');
    const sc = matchScore(list.title, entriesText, tokens, fullLower);
    if (sc > 0) {
      const matchedEntry = list.items.find(
        (e) =>
          e.text.toLowerCase().includes(tokens[0]!) ||
          e.meta.toLowerCase().includes(tokens[0]!),
      );
      results.push({
        uid: `list_${list.id}`,
        kind: 'list',
        badge: list.archived ? 'Список · Архив' : `Список (${list.items.length})`,
        title: matchedEntry ? `${list.title} → ${matchedEntry.text}` : list.title,
        snippet: matchedEntry?.meta
          ? makeSnippet(matchedEntry.meta, tokens[0]!)
          : makeSnippet(entriesText, tokens[0]!),
        score: sc + (list.archived ? -2 : 4),
        target: {
          kind: 'list',
          section: 'archive',
          subtab: list.archived ? 'diff' : 'lists',
          id: list.id,
        },
      });
    }
  }

  // 7. Документы CoE / Виза / Щит
  for (const doc of data.docChecklist) {
    const sc = matchScore(doc.title, `${doc.windowHint} ${doc.validityHint} ${doc.note}`, tokens, fullLower);
    if (sc > 0) {
      results.push({
        uid: `doc_${doc.id}`,
        kind: 'doc',
        badge: doc.worldRule === 'world_b' ? 'CoE · Мир Б' : 'Документ CoE',
        title: doc.title,
        snippet: makeSnippet(`${doc.windowHint} · ${doc.note}`, tokens[0]!),
        score: sc + 3,
        target: {
          kind: 'doc',
          section: 'projects',
          subtab: 'docs',
          id: doc.id,
        },
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'ru'));
  return results.slice(0, limit);
}
