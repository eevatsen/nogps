import { useState } from 'react';
import {
  ArrowUp,
  Car,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Footprints,
  Loader2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  WifiOff,
} from 'lucide-react';
import type { MapPoint, RouteResult, RouteStep, TravelMode } from '../types';
import { formatDistance, formatDuration } from '../lib/geo';

interface RoutePanelProps {
  origin: MapPoint;
  destination: MapPoint;
  routes: RouteResult[];
  selectedRouteId: string | null;
  routeLoading: boolean;
  travelMode: TravelMode;
  activeStepId: string | null;
  onSelectRoute: (routeId: string) => void;
  onChangeMode: (mode: TravelMode) => void;
  onSelectStep: (step: RouteStep) => void;
  onResetPosition: () => void;
  onChangeDestination: () => void;
}

// іконка маневру для покрокової інструкції
function StepIcon({ type, modifier }: { type: string; modifier?: string }) {
  if (type === 'arrive') return <Flag className="h-4 w-4 text-[#ea4335]" />;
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
  origin,
  destination,
  routes,
  selectedRouteId,
  routeLoading,
  travelMode,
  activeStepId,
  onSelectRoute,
  onChangeMode,
  onSelectStep,
  onResetPosition,
  onChangeDestination,
}: RoutePanelProps) {
  const [stepsExpanded, setStepsExpanded] = useState(false);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;
  const fastestSeconds = routes[0]?.durationSeconds;

  return (
    <div className="flex flex-col gap-3">
      {/* верхній рядок: точки маршруту та компактний перемикач авто/пішки */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs text-[#5f6368]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#1a73e8]" />
            <span className="truncate">{origin.street || origin.name}</span>
          </div>
          <button
            type="button"
            onClick={onChangeDestination}
            className="mt-0.5 flex max-w-full items-center gap-1.5 text-left text-xs font-medium text-[#202124] hover:underline"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#ea4335]" />
            <span className="truncate">{destination.name}</span>
          </button>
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
