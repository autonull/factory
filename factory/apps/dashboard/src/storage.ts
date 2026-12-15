/** localStorage access (throws in private mode — degrade to no persistence). */
export function readLocal(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function writeLocal(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable: does not persist */ }
}
export function removeLocal(key: string) {
  try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
}
export function readJSON<T>(key: string): T | null {
  try { return JSON.parse(readLocal(key) ?? 'null') as T | null; } catch { return null; }
}
