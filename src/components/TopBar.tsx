import { Crosshair, WifiOff, X } from 'lucide-react';
import type { MapPickMode } from './KyivMap';

interface TopBarProps {
  isOnline: boolean;
  pickMode: MapPickMode;
  onCancelPick: () => void;
}

export function TopBar({ isOnline, pickMode, onCancelPick }: TopBarProps) {
  if (isOnline && pickMode === 'none') {
    return null;
  }

  const pickLabel =
    pickMode === 'origin'
      ? 'Торкніться карти, де ви зараз'
      : pickMode === 'waypoint'
        ? 'Торкніться карти — точка через яку їхати'
        : 'Торкніться карти для вибору фінішу';

  const pickColor =
    pickMode === 'origin'
      ? 'text-[#1a73e8]'
      : pickMode === 'waypoint'
        ? 'text-[#188038]'
        : 'text-[#ea4335]';

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 px-3 safe-top">
      <div className="mx-auto flex max-w-lg flex-col items-center gap-2">
        {!isOnline && (
          <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-amber-700 shadow-[0_2px_10px_rgba(0,0,0,0.14)]">
            <WifiOff className="h-3.5 w-3.5" />
            <span>Офлайн-режим</span>
          </div>
        )}

        {pickMode !== 'none' && (
          <div className="pointer-events-auto flex w-full items-center justify-between gap-2 rounded-full bg-white px-4 py-2.5 text-slate-800 shadow-[0_4px_16px_rgba(0,0,0,0.18)]">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Crosshair className={`h-4 w-4 shrink-0 ${pickColor}`} />
              <span>{pickLabel}</span>
            </div>
            <button
              type="button"
              onClick={onCancelPick}
              aria-label="Скасувати вибір на карті"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 active:scale-95"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
