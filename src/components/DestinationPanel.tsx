import { useEffect, useMemo, useState } from 'react';
import { Clock, Globe, Loader2, MapPin, Search, X } from 'lucide-react';
import type { DestinationCandidate, MapPoint, PoiCategory, SavedPlace } from '../types';
import type { PoiIndex } from '../lib/poiIndex';
import { searchNominatimKyiv } from '../lib/nominatim';

interface DestinationPanelProps {
  poiIndex: PoiIndex | null;
  isOnline: boolean;
  recentPlaces: SavedPlace[];
  onSelectDestination: (point: MapPoint) => void;
  onStartPickOnMap: () => void;
}

// коротка підказка категорії
function categoryLabel(cat?: PoiCategory): string | null {
  switch (cat) {
    case 'm':
      return 'Метро';
    case 'p':
      return 'Парк';
    case 's':
      return 'Магазин';
    case 'a':
      return 'Заклад';
    case 'l':
      return 'Орієнтир';
    default:
      return null;
  }
}

export function DestinationPanel({
  poiIndex,
  isOnline,
  recentPlaces,
  onSelectDestination,
  onStartPickOnMap,
}: DestinationPanelProps) {
  const [query, setQuery] = useState('');
  const [nominatimResults, setNominatimResults] = useState<DestinationCandidate[]>([]);
  const [nominatimLoading, setNominatimLoading] = useState(false);

  const localResults = useMemo(() => {
    if (!poiIndex || query.trim().length < 2) return [];
    return poiIndex.searchDestinations(query, 10);
  }, [poiIndex, query]);

  // фолбек-пошук конкретних адрес у nominatim, коли є інтернет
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
    <div className="flex flex-col gap-2.5">
      {/* пошуковий рядок у стилі google maps + вибір на карті */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Куди їдемо?"
            className="min-h-[48px] w-full rounded-full bg-[#f1f3f4] pl-10 pr-10 text-base text-[#202124] placeholder:text-[#5f6368] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setNominatimResults([]);
              }}
              aria-label="Очистити пошук"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-[#5f6368] hover:bg-slate-200/70"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onStartPickOnMap}
          className="flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-full bg-[#f1f3f4] px-3.5 text-sm font-medium text-[#202124] hover:bg-[#e8eaed] active:scale-95 transition"
        >
          <MapPin className="h-4 w-4 text-[#ea4335]" />
          <span>На карті</span>
        </button>
      </div>

      {/* результати пошуку */}
      {query.trim().length >= 2 ? (
        <div className="thin-scroll flex max-h-[36dvh] flex-col divide-y divide-slate-100 overflow-y-auto">
          {localResults.map((item) => {
            const cat = categoryLabel(item.category);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleChooseCandidate(item)}
                className="flex min-h-[50px] items-center justify-between gap-2 px-1 py-2.5 text-left active:bg-slate-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f1f3f4] text-[#5f6368]">
                    <MapPin className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#202124]">
                      {item.name}
                    </div>
                    {item.subtitle && (
                      <div className="truncate text-xs text-[#5f6368]">{item.subtitle}</div>
                    )}
                  </div>
                </div>
                {cat && (
                  <span className="shrink-0 text-[11px] font-medium text-[#5f6368]">{cat}</span>
                )}
              </button>
            );
          })}

          {isOnline && query.trim().length >= 3 && (nominatimLoading || nominatimResults.length > 0) && (
            <div className="pt-2">
              <div className="flex items-center gap-1.5 px-1 pb-1 text-[11px] font-medium text-[#5f6368]">
                <Globe className="h-3.5 w-3.5 text-[#1a73e8]" />
                <span>Адреси</span>
                {nominatimLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1a73e8]" />}
              </div>

              {nominatimResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleChooseCandidate(item)}
                  className="flex min-h-[50px] w-full items-center gap-3 px-1 py-2.5 text-left active:bg-slate-50"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e8f0fe] text-[#1a73e8]">
                    <Globe className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#202124]">{item.name}</div>
                    {item.subtitle && (
                      <div className="truncate text-xs text-[#5f6368]">{item.subtitle}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {localResults.length === 0 && !nominatimLoading && nominatimResults.length === 0 && (
            <div className="py-5 text-center text-sm text-[#5f6368]">
              Нічого не знайдено — спробуйте іншу назву або вкажіть точку на карті.
            </div>
          )}
        </div>
      ) : recentPlaces.length > 0 ? (
        /* останні напрямки показуємо лише коли вони є */
        <div className="flex flex-col divide-y divide-slate-100">
          {recentPlaces.map((place) => (
            <button
              key={place.id}
              type="button"
              onClick={() => onSelectDestination(place)}
              className="flex min-h-[44px] items-center gap-3 px-1 py-2 text-left active:bg-slate-50"
            >
              <Clock className="h-4 w-4 shrink-0 text-[#5f6368]" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-[#202124]">{place.name}</div>
                {place.street && (
                  <div className="truncate text-xs text-[#5f6368]">{place.street}</div>
                )}
              </div>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
