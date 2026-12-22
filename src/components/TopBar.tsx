import { Crosshair, Flag, Radar, WifiOff, X } from 'lucide-react';
import type { MapPoint } from '../types';

interface TopBarProps {
  isOnline: boolean;
  poiCount: number;
  poiLoading: boolean;
  destination: MapPoint | null;
  pickFinishMode: boolean;
  onOpenDestination: () => void;
  onCancelPickFinish: () => void;
}

export function TopBar({
  isOnline,
  poiCount,
  poiLoading,
  destination,
  pickFinishMode,
  onOpenDestination,
  onCancelPickFinish,
}: TopBarProps) {
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 px-3 safe-top">
      <div className="mx-auto flex max-w-xl flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          {/* бейдж застосунку та статус локальної бази */}
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-700/80 bg-slate-950/85 px-3 py-2 shadow-lg backdrop-blur-md">
            <Radar className="h-4 w-4 text-emerald-400 shrink-0" />
            <span className="text-sm font-bold tracking-tight text-slate-100">
              Київ Без GPS
            </span>
            {!isOnline ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                <WifiOff className="h-3 w-3" />
                Офлайн
              </span>
            ) : poiLoading ? (
              <span className="text-[11px] text-slate-400">база...</span>
            ) : (
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                {poiCount >= 1000
                  ? `${(poiCount / 1000).toFixed(1)}k точок`
                  : `${poiCount} точок`}
              </span>
            )}
          </div>

          {/* компактна плашка активного фінішу */}
          {destination && (
            <button
              type="button"
              onClick={onOpenDestination}
              className="pointer-events-auto flex max-w-[52%] items-center gap-1.5 rounded-2xl border border-amber-400/40 bg-slate-950/90 px-3 py-2 text-left shadow-lg backdrop-blur-md active:scale-95 transition"
            >
              <Flag className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="truncate text-xs font-semibold text-amber-100">
                {destination.name}
              </span>
            </button>
          )}
        </div>

        {/* банер режиму вибору точки на карті */}
        {pickFinishMode && (
          <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-2xl border border-amber-400/60 bg-amber-400/95 px-3.5 py-2.5 text-slate-950 shadow-xl">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Crosshair className="h-4 w-4 shrink-0" />
              <span>Торкніться карти, щоб поставити фініш</span>
            </div>
            <button
              type="button"
              onClick={onCancelPickFinish}
              aria-label="Скасувати вибір на карті"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/15 hover:bg-slate-950/25"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
