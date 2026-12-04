export interface SharePayload {
  readonly title: string;
  readonly text: string;
  readonly url: string;
}

/**
 * Разбирает query-строку Web Share Target (`?share_title=...&share_text=...&share_url=...`)
 * и форматирует аккуратную строку для «Быстрого блокнота» (`inbox`).
 * Возвращает `null`, если входящих share-параметров нет.
 */
export function parseShareTargetSearch(search: string): {
  readonly formattedLine: string;
  readonly cleanSearch: string;
} | null {
  if (!search || search === '?') return null;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const title = (params.get('share_title') ?? '').trim();
  const text = (params.get('share_text') ?? '').trim();
  const url = (params.get('share_url') ?? '').trim();

  if (title === '' && text === '' && url === '') return null;

  params.delete('share_title');
  params.delete('share_text');
  params.delete('share_url');
  const rest = params.toString();
  const cleanSearch = rest === '' ? '' : `?${rest}`;

  const parts: string[] = [];
  if (title !== '') parts.push(title);
  if (text !== '' && text !== title && text !== url) parts.push(text);
  if (url !== '' && !text.includes(url)) parts.push(url);

  const formattedLine = parts.join(' — ').replace(/\s+/g, ' ').trim();
  if (formattedLine === '') return null;

  return { formattedLine, cleanSearch };
}
