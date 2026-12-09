/** Локале-независимое сравнение строк по кодовым единицам UTF-16. */
export function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Детерминированная каноническая JSON-сериализация:
 * ключи всех вложенных объектов отсортированы, поля со значением `undefined` опущены.
 * Гарантирует одинаковый вывод для логически эквивалентных значений независимо от порядка ключей.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalStringify(item))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort(cmpStr);
  const parts: string[] = [];
  for (const key of keys) {
    const val = obj[key];
    if (val === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalStringify(val)}`);
  }
  return `{${parts.join(',')}}`;
}
