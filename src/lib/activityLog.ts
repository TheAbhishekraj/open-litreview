export type ActivityLevel = "info" | "success" | "warning" | "error";

export interface ActivityEntry {
  id: string;
  level: ActivityLevel;
  message: string;
  hint?: string;
  timestamp: string;
}

const STORAGE_KEY = "openlitreview.activity-log.v1";
const MAX_ENTRIES = 80;
const listeners = new Set<() => void>();

let cache: ActivityEntry[] | null = null;

function readEntries(): ActivityEntry[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cache = [];
      return cache;
    }
    const parsed: unknown = JSON.parse(raw);
    cache = Array.isArray(parsed)
      ? parsed.filter((item): item is ActivityEntry => (
          typeof item === "object"
          && item !== null
          && typeof (item as ActivityEntry).id === "string"
          && typeof (item as ActivityEntry).message === "string"
          && typeof (item as ActivityEntry).timestamp === "string"
        ))
      : [];
    return cache;
  } catch {
    cache = [];
    return cache;
  }
}

function writeEntries(entries: ActivityEntry[]) {
  cache = entries.slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors; keep in-memory log.
  }
  for (const listener of listeners) {
    listener();
  }
}

export function getActivityLog(): ActivityEntry[] {
  return readEntries();
}

export function logActivity(level: ActivityLevel, message: string, hint?: string): void {
  const entry: ActivityEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    level,
    message,
    ...(hint ? { hint } : {}),
    timestamp: new Date().toISOString(),
  };
  writeEntries([entry, ...readEntries()]);
}

export function clearActivityLog(): void {
  writeEntries([]);
}

export function subscribeActivityLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
