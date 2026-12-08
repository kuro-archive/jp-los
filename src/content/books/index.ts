/**
 * Полные учебники по блокам. Файлы `blockN.md` подхватываются автоматически
 * и грузятся лениво отдельными чанками (каждый попадает в precache PWA, офлайн работает,
 * а основной бандл не раздувается). Чтобы добавить блок — положите `blockN.md` рядом.
 */
const loaders = import.meta.glob<string>('./block*.md', { query: '?raw', import: 'default' });

const byBlock = new Map<number, () => Promise<string>>(
  Object.entries(loaders)
    .map(([path, load]) => [Number(/block(\d+)\.md$/.exec(path)?.[1] ?? NaN), load] as const)
    .filter(([n]) => Number.isFinite(n)),
);

export const BOOK_BLOCK_IDS: readonly number[] = [...byBlock.keys()].sort((a, b) => a - b);

const cache = new Map<number, string>();

/** Синхронно — если уже загружен (без мигания при повторном открытии). */
export function getLoadedBook(block: number): string | undefined {
  return cache.get(block);
}

export async function loadBook(block: number): Promise<string> {
  const hit = cache.get(block);
  if (hit !== undefined) return hit;
  const load = byBlock.get(block);
  const text = load ? await load() : '';
  cache.set(block, text);
  return text;
}
