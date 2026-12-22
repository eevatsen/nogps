import { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Clock,
  Crosshair,
  Globe,
  Home,
  Loader2,
  MapPin,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { DestinationCandidate, MapPoint, PoiCategory, SavedPlace } from '../types';
import type { PoiIndex } from '../lib/poiIndex';
import { searchNominatimKyiv } from '../lib/nominatim';

interface DestinationPanelProps {
  poiIndex: PoiIndex | null;
  isOnline: boolean;
  destination: MapPoint | null;
  savedPlaces: SavedPlace[];
  recentPlaces: SavedPlace[];
  onSelectDestination: (point: MapPoint) => void;
  onStartPickOnMap: () => void;
  onSavePlace: (point: MapPoint, slot: 'home' | 'work' | 'favorite') => void;
  onRemoveSavedPlace: (id: string) => void;
}

// українська мітка категорії орієнтира
function categoryLabel(cat?: PoiCategory): string | null {
  switch (cat) {
    case 'm':
      return 'Метро';
    case 's':
      return 'Магазин';
    case 'a':
      return 'Заклад';
    case 'p':
      return 'Парк';
    case 'l':
      return 'Орієнтир';
    default:
      return null;
  }
}

export function DestinationPanel({
  poiIndex,
  isOnline,
  destination,
  savedPlaces,
  recentPlaces,
  onSelectDestination,
  onStartPickOnMap,
  onSavePlace,
  onRemoveSavedPlace,
}: DestinationPanelProps) {
  const [query, setQuery] = useState('');
  const [nominatimResults, setNominatimResults] = useState<DestinationCandidate[]>([]);
  const [nominatimLoading, setNominatimLoading] = useState(false);

  const localResults = useMemo(() => {
    if (!poiIndex || query.trim().length < 2) return [];
    return poiIndex.searchDestinations(query, 10);
  }, [poiIndex, query]);

  // фолбек-пошук адрес у nominatim, коли є інтернет і введено >= 3 символи
  useEffect(() => {
    const trimmed = query.trim();
    if (!isOnline || trimmed.length < 3) {
      setNominatimResults([]);
      setNominatimLoading(false);
      return;
    }

    const controller = new AbortController();
    setNominatimLoading(true);

    const timer = setTimeout(async () => {
      try {
        const res = await searchNominatimKyiv(trimmed, controller.signal);
        setNominatimResults(res);
      } catch {
        // ігноруємо скасований чи мережевий запит
      } finally {
        setNominatimLoading(false);
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOnline]);

  const homePlace = savedPlaces.find((p) => p.slot === 'home');
  const workPlace = savedPlaces.find((p) => p.slot === 'work');
  const favoritePlaces = savedPlaces.filter((p) => p.slot === 'favorite');

  const handleChooseCandidate = (item: DestinationCandidate) => {
    onSelectDestination({
      name: item.name,
      lat: item.lat,
      lon: item.lon,
      street: item.subtitle,
      source: item.source,
    });
    setQuery('');
    setNominatimResults([]);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* поле пошуку пункту призначення + вибір на карті */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Куди їдемо? Заклад, метро або адреса"
            className="min-h-[50px] w-full rounded-2xl border border-slate-700 bg-slate-900/95 pl-10 pr-10 text-base text-slate-100 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setNominatimResults([]);
              }}
              aria-label="Очистити пошук"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onStartPickOnMap}
          className="flex min-h-[50px] shrink-0 items-center gap-1.5 rounded-2xl border border-amber-400/40 bg-amber-400/15 px-3.5 text-sm font-semibold text-amber-200 active:scale-95 transition"
        >
          <Crosshair className="h-4 w-4" />
          <span className="hidden xs:inline sm:inline">На карті</span>
        </button>
      </div>

      {/* збереження поточного фінішу як дім / робота / обране */}
      {destination && !query && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
              Обраний фініш
            </div>
            <div className="truncate text-sm font-bold text-slate-100">{destination.name}</div>
            {destination.street && (
              <div className="truncate text-xs text-slate-400">{destination.street}</div>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSavePlace(destination, 'home')}
              title="Зберегти як Дім"
              className="flex h-9 items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 active:scale-95"
            >
              <Home className="h-3.5 w-3.5 text-sky-400" />
              Дім
            </button>
            <button
              type="button"
              onClick={() => onSavePlace(destination, 'work')}
              title="Зберегти як Роботу"
              className="flex h-9 items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 active:scale-95"
            >
              <Briefcase className="h-3.5 w-3.5 text-emerald-400" />
              Робота
            </button>
            <button
              type="button"
              onClick={() => onSavePlace(destination, 'favorite')}
              title="Додати в обране"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-amber-300 active:scale-95"
            >
              <Star className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* результати пошуку, коли користувач вводить текст */}
      {query.trim().length >= 2 ? (
        <div className="thin-scroll flex max-h-[34dvh] flex-col gap-1.5 overflow-y-auto pr-0.5">
          {localResults.map((item) => {
            const cat = categoryLabel(item.category);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleChooseCandidate(item)}
                className="flex min-h-[52px] items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-left hover:border-slate-700 active:scale-[0.99] transition"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <MapPin className="h-4 w-4 shrink-0 text-amber-400" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-100">
                      {item.name}
                    </div>
                    {item.subtitle && (
                      <div className="truncate text-xs text-slate-400">{item.subtitle}</div>
                    )}
                  </div>
                </div>
                {cat && (
                  <span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                    {cat}
                  </span>
                )}
              </button>
            );
          })}

          {/* секція адрес із nominatim */}
          {isOnline && query.trim().length >= 3 && (
            <div className="mt-1 flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Globe className="h-3.5 w-3.5 text-sky-400" />
                <span>Адреси Києва (Nominatim)</span>
                {nominatimLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />}
              </div>

              {nominatimResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleChooseCandidate(item)}
                  className="flex min-h-[52px] items-center justify-between gap-2 rounded-2xl border border-sky-500/20 bg-slate-900/80 px-3.5 py-2.5 text-left hover:border-sky-400/40 active:scale-[0.99] transition"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Globe className="h-4 w-4 shrink-0 text-sky-400" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-100">
                        {item.name}
                      </div>
                      {item.subtitle && (
                        <div className="truncate text-xs text-slate-400">{item.subtitle}</div>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-300">
                    Адреса
                  </span>
                </button>
              ))}
            </div>
          )}

          {localResults.length === 0 && !nominatimLoading && nominatimResults.length === 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-4 text-center text-sm text-slate-400">
              Нічого не знайдено. Спробуйте іншу назву або оберіть точку прямо на карті.
            </div>
          )}
        </div>
      ) : (
        /* швидкі збережені та останні напрямки */
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!homePlace}
              onClick={() => homePlace && onSelectDestination(homePlace)}
              className={`flex min-h-[50px] items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left transition ${
                homePlace
                  ? 'border-slate-700/90 bg-slate-900/90 text-slate-100 active:scale-95'
                  : 'border-slate-800/70 bg-slate-900/40 text-slate-500'
              }`}
            >
              <Home className="h-4 w-4 shrink-0 text-sky-400" />
              <div className="min-w-0">
                <div className="text-sm font-semibold">Дім</div>
                <div className="truncate text-[11px] text-slate-400">
                  {homePlace ? homePlace.street || 'Збережено' : 'Не задано'}
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={!workPlace}
              onClick={() => workPlace && onSelectDestination(workPlace)}
              className={`flex min-h-[50px] items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left transition ${
                workPlace
                  ? 'border-slate-700/90 bg-slate-900/90 text-slate-100 active:scale-95'
                  : 'border-slate-800/70 bg-slate-900/40 text-slate-500'
              }`}
            >
              <Briefcase className="h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <div className="text-sm font-semibold">Робота</div>
                <div className="truncate text-[11px] text-slate-400">
                  {workPlace ? workPlace.street || 'Збережено' : 'Не задано'}
                </div>
              </div>
            </button>
          </div>

          {favoritePlaces.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Обрані місця
              </div>
              <div className="flex flex-wrap gap-1.5">
                {favoritePlaces.map((place) => (
                  <div
                    key={place.id}
                    className="inline-flex items-center rounded-xl border border-slate-700/80 bg-slate-900/90 text-xs font-medium text-slate-200"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDestination(place)}
                      className="flex items-center gap-1.5 px-3 py-2 active:scale-95"
                    >
                      <Star className="h-3.5 w-3.5 text-amber-400" />
                      <span className="max-w-[160px] truncate">{place.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSavedPlace(place.id)}
                      aria-label={`Видалити ${place.name}`}
                      className="pr-2.5 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recentPlaces.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Останні напрямки
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1 thin-scroll">
                {recentPlaces.map((place) => (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => onSelectDestination(place)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 active:scale-95"
                  >
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    <span className="max-w-[160px] truncate">{place.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
