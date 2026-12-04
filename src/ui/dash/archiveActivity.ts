let active = false;
const listeners = new Set<(value: boolean) => void>();
export function isArchiveActive(): boolean { return active; }
export function setArchiveActive(value: boolean): void {
  if (active === value) return;
  active = value;
  listeners.forEach((listener) => listener(value));
}
export function subscribeArchiveActivity(listener: (value: boolean) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
