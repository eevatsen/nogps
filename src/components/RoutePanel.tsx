import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Car,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Footprints,
  Globe,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import type { DestinationCandidate, MapPoint, RouteResult, RouteStep, TravelMode } from '../types';
import type { PoiIndex } from '../lib/poiIndex';
import { searchNominatimKyiv } from '../lib/nominatim';
import { formatDistance, formatDuration } from '../lib/geo';

interface RoutePanelProps {
  poiIndex: PoiIndex | null;
  isOnline: boolean;
  origin: MapPoint;
  destination: MapPoint;
  waypoints: MapPoint[];
  routes: RouteResult[];
  selectedRouteId: string | null;
  routeLoading: boolean;
  travelMode: TravelMode;
  activeStepId: string | null;
  onSelectRoute: (routeId: string) => void;
  onChangeMode: (mode: TravelMode) => void;
  onSelectStep: (step: RouteStep) => void;
  onAddWaypoint: (point: MapPoint) => void;
  onRemoveWaypoint: (index: number) => void;
  onMoveWaypoint: (index: number, direction: -1 | 1) => void;
  onStartPickWaypointOnMap: () => void;
  onResetPosition: () => void;
  onChangeDestination: () => void;
}

// іконка маневру для покрокової інструкції
function StepIcon({ type, modifier }: { type: string; modifier?: string }) {
  if (type === 'arrive') return <Flag className="h-4 w-4 text-[#ea4335]" />;
  if (type === 'waypoint') return <MapPin className="h-4 w-4 text-[#188038]" />;
  if (type === 'roundabout' || type === 'rotary') {
    return <RotateCw className="h-4 w-4 text-[#1a73e8]" />;
  }
  if (modifier === 'uturn') return <RotateCcw className="h-4 w-4 text-[#1a73e8]" />;
  if (modifier === 'left' || modifier === 'sharp left' || modifier === 'slight left') {
    return <CornerUpLeft className="h-4 w-4 text-[#1a73e8]" />;
  }
  if (modifier === 'right' || modifier === 'sharp right' || modifier === 'slight right') {
    return <CornerUpRight className="h-4 w-4 text-[#1a73e8]" />;
  }
  return <ArrowUp className="h-4 w-4 text-[#188038]" />;
}

export function RoutePanel({
  poiIndex,
  isOnline,
  origin,
  destination,
  waypoints,
  routes,
  selectedRouteId,
  routeLoading,
  travelMode,
  activeStepId,
  onSelectRoute,
  onChangeMode,
  onSelectStep,
  onAddWaypoint,
  onRemoveWaypoint,
  onMoveWaypoint,
  onStartPickWaypointOnMap,
  onResetPosition,
  onChangeDestination,
}: RoutePanelProps) {
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const [addingWaypoint, setAddingWaypoint] = useState(false);
  const [viaQuery, setViaQuery] = useState('');
  const [viaNominatim, setViaNominatim] = useState<DestinationCandidate[]>([]);
  const [viaLoading, setViaLoading] = useState(false);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;
  const fastestSeconds = routes[0]?.durationSeconds;

  const viaLocalResults = useMemo(() => {
    if (!addingWaypoint || !poiIndex || viaQuery.trim().length < 2) return [];
    return poiIndex.searchDestinations(viaQuery, 8);
  }, [addingWaypoint, poiIndex, viaQuery]);

  // фолбек-пошук адрес у nominatim для проміжної точки
  useEffect(() => {
    const trimmed = viaQuery.trim();
    if (!addingWaypoint || !isOnline || trimmed.length < 3) {
      setViaNominatim([]);
      setViaLoading(false);
      return;
    }

    const controller = new AbortController();
    setViaLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchNominatimKyiv(trimmed, controller.signal);
        setViaNominatim(res);
      } catch {
        // ігноруємо скасований чи мережевий запит
      } finally {
        setViaLoading(false);
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addingWaypoint, viaQuery, isOnline]);

  const handleChooseVia = (item: DestinationCandidate) => {
    onAddWaypoint({
      name: item.name,
      lat: item.lat,
      lon: item.lon,
      street: item.subtitle,
      source: item.source,
    });
    setViaQuery('');
    setViaNominatim([]);
    setAddingWaypoint(false);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* верхній рядок: ланцюжок точок маршруту + компактний перемикач авто/пішки */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center gap-2 text-xs text-[#5f6368]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#1a73e8]" />
            <span className="truncate">{origin.street || origin.name}</span>
          </div>

          {/* проміжні точки маршруту, задані користувачем */}
          {waypoints.map((wp, idx) => (
            <div
              key={`${wp.lat}-${wp.lon}-${idx}`}
              className="flex items-center gap-1.5 text-xs text-[#202124]"
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[#1a73e8] bg-white text-[10px] font-bold text-[#1a73e8]">
                {idx + 1}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{wp.name}</span>
              {waypoints.length > 1 && (
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveWaypoint(idx, -1)}
                    aria-label="Підняти точку вище"
                    className="rounded p-0.5 text-[#5f6368] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === waypoints.length - 1}
                    onClick={() => onMoveWaypoint(idx, 1)}
                    aria-label="Опустити точку нижче"
                    className="rounded p-0.5 text-[#5f6368] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => onRemoveWaypoint(idx)}
                aria-label={`Прибрати ${wp.name}`}
                className="rounded-full p-0.5 text-[#5f6368] hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={onChangeDestination}
            className="flex max-w-full items-center gap-2 text-left text-xs font-medium text-[#202124] hover:underline"
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#ea4335]" />
            <span className="truncate">{destination.name}</span>
          </button>

          {/* компактна кнопка додавання проміжної точки (до 5 точок) */}
          {waypoints.length < 5 && !addingWaypoint && (
            <button
              type="button"
              onClick={() => setAddingWaypoint(true)}
              className="mt-0.5 inline-flex w-fit items-center gap-1 rounded-full bg-[#f1f3f4] px-2.5 py-1 text-xs font-medium text-[#1a73e8] hover:bg-[#e8f0fe] active:scale-95 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Додати точку через</span>
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center rounded-full bg-[#f1f3f4] p-1">
          <button
            type="button"
            onClick={() => onChangeMode('driving')}
            aria-label="Авто"
            className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
              travelMode === 'driving'
                ? 'bg-white text-[#1a73e8] shadow-sm'
                : 'text-[#5f6368]'
            }`}
          >
            <Car className="h-4 w-4" />
            <span>Авто</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('foot')}
            aria-label="Пішки"
            className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
              travelMode === 'foot'
                ? 'bg-white text-[#1a73e8] shadow-sm'
                : 'text-[#5f6368]'
            }`}
          >
            <Footprints className="h-4 w-4" />
            <span>Пішки</span>
          </button>
        </div>
      </div>

      {/* інлайн-пошук проміжної точки (міст, заклад, адреса або тап по карті) */}
      {addingWaypoint && (
        <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-[#f8f9fa] p-2.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
              <input
                type="text"
                autoFocus
                value={viaQuery}
                onChange={(e) => setViaQuery(e.target.value)}
                placeholder="Через що їхати? Напр: Північний міст"
                className="min-h-[42px] w-full rounded-full bg-white pl-9 pr-8 text-base text-[#202124] placeholder:text-[#5f6368] focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
              />
              {viaQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setViaQuery('');
                    setViaNominatim([]);
                  }}
                  aria-label="Очистити"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#5f6368]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setAddingWaypoint(false);
                setViaQuery('');
                onStartPickWaypointOnMap();
              }}
              className="flex min-h-[42px] shrink-0 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#202124] shadow-xs active:scale-95"
            >
              <MapPin className="h-3.5 w-3.5 text-[#188038]" />
              <span>На карті</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAddingWaypoint(false);
                setViaQuery('');
              }}
              aria-label="Закрити"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#5f6368] hover:bg-slate-200/70"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {viaQuery.trim().length >= 2 && (
            <div className="thin-scroll flex max-h-[24dvh] flex-col divide-y divide-slate-200/70 overflow-y-auto rounded-xl bg-white px-2">
              {viaLocalResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleChooseVia(item)}
                  className="flex min-h-[44px] items-center gap-2.5 py-2 text-left active:bg-slate-50"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-[#188038]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-[#202124]">{item.name}</div>
                    {item.subtitle && (
                      <div className="truncate text-xs text-[#5f6368]">{item.subtitle}</div>
                    )}
                  </div>
                </button>
              ))}

              {isOnline && viaQuery.trim().length >= 3 && (viaLoading || viaNominatim.length > 0) && (
                <div className="py-1.5">
                  <div className="flex items-center gap-1 text-[11px] text-[#5f6368]">
                    <Globe className="h-3 w-3 text-[#1a73e8]" />
                    <span>Адреси</span>
                    {viaLoading && <Loader2 className="h-3 w-3 animate-spin text-[#1a73e8]" />}
                  </div>
                  {viaNominatim.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleChooseVia(item)}
                      className="flex min-h-[44px] w-full items-center gap-2.5 py-2 text-left active:bg-slate-50"
                    >
                      <Globe className="h-4 w-4 shrink-0 text-[#1a73e8]" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-[#202124]">
                          {item.name}
                        </div>
                        {item.subtitle && (
                          <div className="truncate text-xs text-[#5f6368]">{item.subtitle}</div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {viaLocalResults.length === 0 && !viaLoading && viaNominatim.length === 0 && (
                <div className="py-3 text-center text-xs text-[#5f6368]">
                  Нічого не знайдено — вкажіть точку через кнопку «На карті».
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* список доступних варіантів маршруту з простими українськими описами */}
      {routeLoading ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#f8f9fa] px-3.5 py-3.5 text-sm text-[#5f6368]">
          <Loader2 className="h-4 w-4 animate-spin text-[#1a73e8]" />
          <span>Підбираємо маршрути...</span>
        </div>
      ) : routes.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {routes.map((item, idx) => {
            const isSelected = selectedRoute?.id === item.id;
            const deltaMins =
              idx > 0 &&
              typeof fastestSeconds === 'number' &&
              typeof item.durationSeconds === 'number'
                ? Math.round((item.durationSeconds - fastestSeconds) / 60)
                : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectRoute(item.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition active:scale-[0.99] ${
                  isSelected
                    ? 'bg-[#e8f0fe]/80 ring-2 ring-[#1a73e8]'
                    : 'bg-[#f8f9fa] hover:bg-[#f1f3f4]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {item.isOfflineFallback && (
                      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <span className="truncate text-sm font-semibold text-[#202124]">
                      {item.summary}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-[#5f6368]">
                    <span>{formatDistance(item.distanceMeters)}</span>
                    {item.isOfflineFallback ? (
                      <span className="inline-flex items-center gap-1">
                        • {item.cardinalDirection} ({item.bearingDegrees}°)
                        <ArrowUp
                          className="h-3 w-3 text-[#1a73e8]"
                          style={{ transform: `rotate(${item.bearingDegrees}deg)` }}
                        />
                      </span>
                    ) : idx === 0 && routes.length > 1 ? (
                      <span className="font-medium text-[#188038]">• найшвидший</span>
                    ) : deltaMins > 0 ? (
                      <span>• +{deltaMins} хв</span>
                    ) : null}
                  </div>
                </div>

                {!item.isOfflineFallback && item.durationSeconds !== undefined && (
                  <div
                    className={`shrink-0 text-base font-bold ${
                      idx === 0 ? 'text-[#188038]' : 'text-[#202124]'
                    }`}
                  >
                    {formatDuration(item.durationSeconds)}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* розкривні покрокові повороти для обраного маршруту */}
      {selectedRoute && !selectedRoute.isOfflineFallback && selectedRoute.steps.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setStepsExpanded((prev) => !prev)}
            className="flex min-h-[44px] w-full items-center justify-between px-3.5 text-sm font-medium text-[#202124]"
          >
            <span>Кроки маршруту ({selectedRoute.steps.length})</span>
            {stepsExpanded ? (
              <ChevronDown className="h-4 w-4 text-[#5f6368]" />
            ) : (
              <ChevronUp className="h-4 w-4 text-[#5f6368]" />
            )}
          </button>

          {stepsExpanded && (
            <div className="thin-scroll max-h-[26dvh] divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
              {selectedRoute.steps.map((step) => {
                const isActive = step.id === activeStepId;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onSelectStep(step)}
                    className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition ${
                      isActive ? 'bg-[#e8f0fe]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f1f3f4]">
                      <StepIcon type={step.maneuverType} modifier={step.modifier} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-[#202124] leading-snug">
                        {step.instruction}
                      </div>
                      {step.distanceMeters > 0 && (
                        <div className="text-xs text-[#5f6368]">
                          {formatDistance(step.distanceMeters)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* швидке оновлення позиції зі збереженням фінішу */}
      <button
        type="button"
        onClick={onResetPosition}
        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#e8f0fe] px-4 text-sm font-semibold text-[#1a73e8] active:scale-[0.99] transition"
      >
        <RefreshCw className="h-4 w-4" />
        <span>Я вже в іншому місці</span>
      </button>
    </div>
  );
}
