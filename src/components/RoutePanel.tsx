import { useState } from 'react';
import {
  ArrowUp,
  Car,
  ChevronDown,
  ChevronUp,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Footprints,
  Loader2,
  MapPin,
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
  route: RouteResult | null;
  routeLoading: boolean;
  travelMode: TravelMode;
  activeStepId: string | null;
  onChangeMode: (mode: TravelMode) => void;
  onSelectStep: (step: RouteStep) => void;
  onResetPosition: () => void;
  onChangeDestination: () => void;
}

// іконка маневру для покрокової інструкції
function StepIcon({ type, modifier }: { type: string; modifier?: string }) {
  if (type === 'arrive') return <Flag className="h-4 w-4 text-amber-400" />;
  if (type === 'roundabout' || type === 'rotary') {
    return <RotateCw className="h-4 w-4 text-sky-400" />;
  }
  if (modifier === 'uturn') return <RotateCcw className="h-4 w-4 text-sky-400" />;
  if (modifier === 'left' || modifier === 'sharp left' || modifier === 'slight left') {
    return <CornerUpLeft className="h-4 w-4 text-sky-400" />;
  }
  if (modifier === 'right' || modifier === 'sharp right' || modifier === 'slight right') {
    return <CornerUpRight className="h-4 w-4 text-sky-400" />;
  }
  return <ArrowUp className="h-4 w-4 text-emerald-400" />;
}

export function RoutePanel({
  origin,
  destination,
  route,
  routeLoading,
  travelMode,
  activeStepId,
  onChangeMode,
  onSelectStep,
  onResetPosition,
  onChangeDestination,
}: RoutePanelProps) {
  const [stepsExpanded, setStepsExpanded] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      {/* перемикач режиму пересування авто / пішки */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-900/95 p-1 border border-slate-800">
        <button
          type="button"
          onClick={() => onChangeMode('driving')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${
            travelMode === 'driving'
              ? 'bg-sky-500 text-slate-950 shadow'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Car className="h-4 w-4" />
          <span>Авто</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeMode('foot')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${
            travelMode === 'foot'
              ? 'bg-sky-500 text-slate-950 shadow'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Footprints className="h-4 w-4" />
          <span>Пішки</span>
        </button>
      </div>

      {/* основна картка параметрів маршруту */}
      <div className="rounded-2xl border border-slate-700/90 bg-slate-900/90 p-3.5">
        {routeLoading ? (
          <div className="flex items-center gap-2.5 py-2 text-sm text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
            <span>Прокладаємо маршрут...</span>
          </div>
        ) : route ? (
          <div className="flex flex-col gap-2.5">
            {route.isOfflineFallback && (
              <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-200">
                <WifiOff className="h-3.5 w-3.5" />
                <span>Пряма лінія (офлайн або OSRM недоступний)</span>
              </div>
            )}

            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-2xl font-black tracking-tight text-slate-50">
                    {formatDistance(route.distanceMeters)}
                  </span>
                  {route.durationSeconds !== undefined && !route.isOfflineFallback && (
                    <span className="text-lg font-bold text-sky-400">
                      {formatDuration(route.durationSeconds)}
                    </span>
                  )}
                </div>

                <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                  <Compass className="h-3.5 w-3.5 text-amber-300" />
                  <span>
                    Напрямок: <strong className="text-slate-200">{route.cardinalDirection}</strong> ({route.bearingDegrees}°)
                  </span>
                </div>
              </div>

              {/* стрілка азимута до фінішу */}
              <div
                title={`Азимут ${route.bearingDegrees}°`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-700 bg-slate-950"
              >
                <ArrowUp
                  className="h-5 w-5 text-amber-400 transition-transform"
                  style={{ transform: `rotate(${route.bearingDegrees}deg)` }}
                />
              </div>
            </div>

            {/* короткий підсумок точок старт -> фініш */}
            <div className="flex flex-col gap-1 border-t border-slate-800 pt-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-300">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{origin.street || origin.name}</span>
              </div>
              <button
                type="button"
                onClick={onChangeDestination}
                className="flex items-center gap-2 text-left text-amber-200 hover:underline"
              >
                <Flag className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="truncate">{destination.name}</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* розкривний список покрокових поворотів */}
      {route && !route.isOfflineFallback && route.steps.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80">
          <button
            type="button"
            onClick={() => setStepsExpanded((prev) => !prev)}
            className="flex min-h-[46px] w-full items-center justify-between px-3.5 text-sm font-semibold text-slate-200"
          >
            <span>Покрокові повороти ({route.steps.length})</span>
            {stepsExpanded ? (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            )}
          </button>

          {stepsExpanded && (
            <div className="thin-scroll max-h-[28dvh] divide-y divide-slate-800/80 overflow-y-auto border-t border-slate-800">
              {route.steps.map((step) => {
                const isActive = step.id === activeStepId;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onSelectStep(step)}
                    className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition ${
                      isActive ? 'bg-sky-500/15' : 'hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-800">
                      <StepIcon type={step.maneuverType} modifier={step.modifier} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-100 leading-snug">
                        {step.instruction}
                      </div>
                      {step.distanceMeters > 0 && (
                        <div className="text-xs text-slate-400">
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

      {/* кнопка швидкого оновлення позиції при збереженні фінішу */}
      <button
        type="button"
        onClick={onResetPosition}
        className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-emerald-400/50 bg-emerald-500/15 px-4 text-base font-bold text-emerald-200 active:scale-[0.99] transition"
      >
        <RefreshCw className="h-4 w-4" />
        <span>Я вже в іншому місці</span>
      </button>
    </div>
  );
}
