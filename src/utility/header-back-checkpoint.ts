// Keep only an entry's Back eligibility, never its URL, account or router data.
// Unlike sessionStorage this survives browsers restoring a closed session.
const PREFIX = 'media-panel:header-back:v1:';
const LIMIT = 256;
let writes = 0;
const storageKey = (key: unknown) => typeof key === 'string' && key.length > 0 && key.length <= 128
  ? PREFIX + encodeURIComponent(key) : undefined;

export function readHeaderBackCheckpoint(keys: unknown[]): boolean | undefined {
  try {
    for (const key of keys) {
      const name = storageKey(key);
      if (!name) continue;
      try {
        const value = JSON.parse(localStorage.getItem(name) ?? 'null');
        if (value?.version === 1 && typeof value.back === 'boolean') return value.back;
      } catch { /* Another surviving browser-entry key can still be usable. */ }
    }
  } catch { /* Private browsing and unavailable storage must not block Back. */ }
}

export function saveHeaderBackCheckpoint(keys: unknown[], back: boolean) {
  try {
    const names = new Set(keys.map(storageKey).filter((key): key is string => Boolean(key)));
    if (!names.size) return;
    const value = JSON.stringify({ version: 1, back, at: Date.now() });
    for (const name of names) localStorage.setItem(name, value);
    // Separate per-entry keys avoid one tab overwriting another tab's trail.
    // Bound storage occasionally rather than scanning on every scroll/event.
    if (++writes % 32 !== 0 || localStorage.length <= LIMIT) return;
    const entries: { key: string; at: number }[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(PREFIX) && !names.has(key)) {
        let at = 0;
        try { at = Number(JSON.parse(localStorage.getItem(key) ?? 'null')?.at) || 0; } catch {}
        entries.push({ key, at });
      }
    }
    entries.sort((a, b) => a.at - b.at);
    for (const entry of entries.slice(0, Math.max(0, entries.length + names.size - LIMIT)))
      localStorage.removeItem(entry.key);
  } catch { /* Quota/permissions errors must leave ordinary navigation usable. */ }
}
