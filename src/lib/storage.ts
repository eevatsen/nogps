import type { MapPoint, SavedPlace } from '../types';

const SAVED_KEY = 'kyiv_nogps_saved_v1';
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

export function loadSavedPlaces(): SavedPlace[] {
  return readJson<SavedPlace[]>(SAVED_KEY, []);
}

export function saveSavedPlaces(places: SavedPlace[]): void {
  writeJson(SAVED_KEY, places);
}

export function loadRecentPlaces(): SavedPlace[] {
  return readJson<SavedPlace[]>(RECENT_KEY, []);
}

// зберігаємо точку у список останніх напрямків (до 6 записів)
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
  ].slice(0, 6);
  writeJson(RECENT_KEY, next);
  return next;
}

// оновлюємо або додаємо обране місце (дім, робота чи довільне)
export function upsertSavedPlace(
  point: MapPoint,
  slot: 'home' | 'work' | 'favorite',
  customName?: string,
): SavedPlace[] {
  const existing = loadSavedPlaces();
  const withoutSlot =
    slot === 'home' || slot === 'work'
      ? existing.filter((p) => p.slot !== slot)
      : existing.filter(
          (p) =>
            p.slot !== 'favorite' ||
            Math.abs(p.lat - point.lat) > 0.0004 ||
            Math.abs(p.lon - point.lon) > 0.0004,
        );

  const label =
    customName ||
    (slot === 'home' ? 'Дім' : slot === 'work' ? 'Робота' : point.name);

  const entry: SavedPlace = {
    name: label,
    lat: point.lat,
    lon: point.lon,
    street: point.street || (label !== point.name ? point.name : undefined),
    source: 'saved',
    id: `sav-${slot}-${Date.now()}`,
    slot,
    createdAt: Date.now(),
  };

  const next = [entry, ...withoutSlot].slice(0, 12);
  saveSavedPlaces(next);
  return next;
}

export function removeSavedPlace(id: string): SavedPlace[] {
  const next = loadSavedPlaces().filter((p) => p.id !== id);
  saveSavedPlaces(next);
  return next;
}
