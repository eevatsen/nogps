import type { MapPoint, SavedPlace } from '../types';

const RECENT_KEY = 'kyiv_nogps_recent_v1';

// безпечне читання json із localstorage
function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// безпечний запис у localstorage
function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ігноруємо помилку квоти в приватному режимі
  }
}

export function loadRecentPlaces(): SavedPlace[] {
  return readJson<SavedPlace[]>(RECENT_KEY, []);
}

// зберігаємо точку у список останніх напрямків (до 5 записів)
export function pushRecentPlace(point: MapPoint): SavedPlace[] {
  const existing = loadRecentPlaces();
  const filtered = existing.filter(
    (item) =>
      Math.abs(item.lat - point.lat) > 0.0004 ||
      Math.abs(item.lon - point.lon) > 0.0004,
  );
  const next: SavedPlace[] = [
    {
      ...point,
      id: `rec-${Date.now()}`,
      source: 'saved' as const,
      createdAt: Date.now(),
    },
    ...filtered,
  ].slice(0, 5);
  writeJson(RECENT_KEY, next);
  return next;
}
