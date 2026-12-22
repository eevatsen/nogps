import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Flag, LocateFixed, Navigation } from 'lucide-react';
import type { LandmarkCluster, MapPoint, RouteResult, RouteStep, SavedPlace, TravelMode } from './types';
import { usePoiDatabase } from './hooks/usePoiDatabase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { triangulateLandmarks } from './lib/triangulate';
import { fetchRoute } from './lib/routing';
import {
  loadRecentPlaces,
  loadSavedPlaces,
  pushRecentPlace,
  removeSavedPlace,
  upsertSavedPlace,
} from './lib/storage';
import { formatCoords, formatDistance, formatDuration } from './lib/geo';
import { KyivMap } from './components/KyivMap';
import { TopBar } from './components/TopBar';
import { DestinationPanel } from './components/DestinationPanel';
import { LandmarksPanel } from './components/LandmarksPanel';
import { RoutePanel } from './components/RoutePanel';

type ActiveTab = 'landmarks' | 'destination' | 'route';

export function App() {
  const { index: poiIndex, count: poiCount, loading: poiLoading, error: poiError } = usePoiDatabase();
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<ActiveTab>('destination');
  const [sheetCollapsed, setSheetCollapsed] = useState(false);

  const [destination, setDestination] = useState<MapPoint | null>(null);
  const [origin, setOrigin] = useState<MapPoint | null>(null);
  const [pickFinishMode, setPickFinishMode] = useState(false);

  const [landmarkTags, setLandmarkTags] = useState<string[]>([]);
  const [clusters, setClusters] = useState<LandmarkCluster[]>([]);
  const [missingQueries, setMissingQueries] = useState<string[]>([]);
  const [radiusMeters, setRadiusMeters] = useState(250);
  const [hasSearchedLandmarks, setHasSearchedLandmarks] = useState(false);
  const [selectedClusterPois, setSelectedClusterPois] = useState<
    Array<{ name: string; lat: number; lon: number }>
  >([]);

  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [focusedStep, setFocusedStep] = useState<RouteStep | null>(null);

  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>(() => loadSavedPlaces());
  const [recentPlaces, setRecentPlaces] = useState<SavedPlace[]>(() => loadRecentPlaces());

  // вибір знайденого кластера як поточної позиції "ви тут"
  const applyClusterAsOrigin = useCallback(
    (cluster: LandmarkCluster) => {
      const point: MapPoint = {
        name: cluster.pois.map((p) => p.n).join(' + '),
        lat: cluster.lat,
        lon: cluster.lon,
        street: cluster.street || formatCoords(cluster.lat, cluster.lon),
        source: 'cluster',
      };
      setOrigin(point);
      setClusters([cluster]);
      setSelectedClusterPois(
        cluster.pois.map((p) => ({ name: p.n, lat: p.la, lon: p.lo })),
      );
      setFocusedStep(null);
      if (destination) {
        setActiveTab('route');
      }
    },
    [destination],
  );

  // запуск алгоритму кластеризації орієнтирів
  const runLandmarkSearch = useCallback(
    (nextTags?: string[], nextRadius = 250) => {
      if (!poiIndex) return;
      const queries = nextTags ?? landmarkTags;
      if (queries.length === 0) {
        setClusters([]);
        setMissingQueries([]);
        setHasSearchedLandmarks(false);
        return;
      }

      const result = triangulateLandmarks(queries, poiIndex, nextRadius);
      setRadiusMeters(result.radiusMeters);
      setMissingQueries(result.missingQueries);
      setHasSearchedLandmarks(true);

      if (result.clusters.length === 1) {
        applyClusterAsOrigin(result.clusters[0]);
      } else {
        setClusters(result.clusters);
        setSelectedClusterPois([]);
        if (result.clusters.length === 0) {
          setOrigin(null);
        }
      }
    },
    [poiIndex, landmarkTags, applyClusterAsOrigin],
  );

  const handleExpandRadius = useCallback(() => {
    runLandmarkSearch(landmarkTags, 500);
  }, [landmarkTags, runLandmarkSearch]);

  // вибір пункту призначення з пошуку або збережених
  const handleSelectDestination = useCallback(
    (point: MapPoint) => {
      setDestination(point);
      setPickFinishMode(false);
      setFocusedStep(null);
      setRecentPlaces(pushRecentPlace(point));

      if (origin) {
        setActiveTab('route');
      } else {
        setActiveTab('landmarks');
      }
      setSheetCollapsed(false);
    },
    [origin],
  );

  // вибір фінішу тапом по карті
  const handlePickFinishOnMap = useCallback(
    (lat: number, lon: number) => {
      const point: MapPoint = {
        name: `Точка на карті`,
        street: formatCoords(lat, lon),
        lat,
        lon,
        source: 'map',
      };
      handleSelectDestination(point);
    },
    [handleSelectDestination],
  );

  // швидке скидання поточної позиції зі збереженням фінішу
  const handleResetPosition = useCallback(() => {
    setOrigin(null);
    setLandmarkTags([]);
    setClusters([]);
    setMissingQueries([]);
    setSelectedClusterPois([]);
    setHasSearchedLandmarks(false);
    setRadiusMeters(250);
    setRoute(null);
    setFocusedStep(null);
    setActiveTab('landmarks');
    setSheetCollapsed(false);
  }, []);

  const handleSavePlace = useCallback(
    (point: MapPoint, slot: 'home' | 'work' | 'favorite') => {
      setSavedPlaces(upsertSavedPlace(point, slot));
    },
    [],
  );

  const handleRemoveSavedPlace = useCallback((id: string) => {
    setSavedPlaces(removeSavedPlace(id));
  }, []);

  // автоматична побудова маршруту при наявності обох точок
  useEffect(() => {
    if (!origin || !destination) {
      setRoute(null);
      setRouteLoading(false);
      return;
    }

    const controller = new AbortController();
    setRouteLoading(true);
    setFocusedStep(null);

    fetchRoute(origin, destination, travelMode, controller.signal)
      .then((res) => {
        setRoute(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setRouteLoading(false);
        }
      });

    return () => controller.abort();
  }, [origin, destination, travelMode, isOnline]);

  // підбираємо нижній відступ карти залежно від стану шторки
  const mapBottomPadding = useMemo(() => {
    if (sheetCollapsed) return 105;
    return 340;
  }, [sheetCollapsed]);

  const canShowRouteTab = Boolean(origin && destination);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#090d16]">
      <KyivMap
        origin={origin}
        destination={destination}
        clusters={clusters}
        activeClusterPois={selectedClusterPois}
        route={route}
        focusedStep={focusedStep}
        pickFinishMode={pickFinishMode}
        bottomPadding={mapBottomPadding}
        onSelectCluster={applyClusterAsOrigin}
        onPickFinishOnMap={handlePickFinishOnMap}
        onTogglePickFinishMode={() => setPickFinishMode((prev) => !prev)}
      />

      <TopBar
        isOnline={isOnline}
        poiCount={poiCount}
        poiLoading={poiLoading}
        destination={destination}
        pickFinishMode={pickFinishMode}
        onOpenDestination={() => {
          setActiveTab('destination');
          setSheetCollapsed(false);
        }}
        onCancelPickFinish={() => setPickFinishMode(false)}
      />

      {/* нижня панель керування (bottom sheet) під великий палець */}
      <section className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-2 sm:px-3">
        <div className="pointer-events-auto mx-auto flex max-w-xl flex-col rounded-t-3xl border border-b-0 border-slate-700/80 bg-[#0c1220]/95 shadow-[0_-12px_40px_rgba(0,0,0,0.65)] backdrop-blur-xl safe-bottom">
          {/* верхня ручка згортання/розгортання панелі */}
          <button
            type="button"
            onClick={() => setSheetCollapsed((prev) => !prev)}
            aria-label={sheetCollapsed ? 'Розгорнути панель' : 'Згорнути панель'}
            className="flex w-full flex-col items-center gap-1 pt-2.5 pb-2"
          >
            <span className="h-1.5 w-11 rounded-full bg-slate-600" />
            {sheetCollapsed && (
              <div className="flex w-full items-center justify-between px-4 pt-1 text-xs font-semibold text-slate-200">
                <span className="truncate">
                  {route
                    ? `${formatDistance(route.distanceMeters)}${
                        route.durationSeconds && !route.isOfflineFallback
                          ? ` • ${formatDuration(route.durationSeconds)}`
                          : ` • ${route.cardinalDirection}`
                      }`
                    : destination
                      ? `Фініш: ${destination.name}`
                      : 'Відкрити пошук і орієнтири'}
                </span>
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
              </div>
            )}
          </button>

          {!sheetCollapsed && (
            <div className="flex max-h-[68dvh] flex-col gap-3 overflow-y-auto px-3.5 pb-3 thin-scroll">
              {/* вкладки навігації нижньої панелі */}
              <div className="flex items-center gap-1.5">
                <div className="grid flex-1 grid-cols-2 gap-1.5 rounded-2xl bg-slate-950/90 p-1 border border-slate-800/90">
                  <button
                    type="button"
                    onClick={() => setActiveTab('destination')}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition ${
                      activeTab === 'destination'
                        ? 'bg-amber-400 text-slate-950 shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>Куди їдемо</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('landmarks')}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition ${
                      activeTab === 'landmarks'
                        ? 'bg-emerald-400 text-slate-950 shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <LocateFixed className="h-3.5 w-3.5" />
                    <span>Де я (1–3)</span>
                  </button>
                </div>

                {canShowRouteTab && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('route')}
                    className={`flex min-h-[50px] items-center justify-center gap-1.5 rounded-2xl border px-3 text-xs sm:text-sm font-bold transition ${
                      activeTab === 'route'
                        ? 'border-sky-400 bg-sky-500 text-slate-950 shadow'
                        : 'border-slate-700 bg-slate-900 text-sky-300'
                    }`}
                  >
                    <Navigation className="h-4 w-4" />
                    <span>Маршрут</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSheetCollapsed(true)}
                  aria-label="Сховати панель"
                  className="flex h-[50px] w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/80 text-slate-400"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>

              {poiError && (
                <div className="rounded-2xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                  Помилка завантаження локальної бази: {poiError}
                </div>
              )}

              {/* вміст активної вкладки */}
              {activeTab === 'destination' && (
                <DestinationPanel
                  poiIndex={poiIndex}
                  isOnline={isOnline}
                  destination={destination}
                  savedPlaces={savedPlaces}
                  recentPlaces={recentPlaces}
                  onSelectDestination={handleSelectDestination}
                  onStartPickOnMap={() => {
                    setPickFinishMode(true);
                    setSheetCollapsed(true);
                  }}
                  onSavePlace={handleSavePlace}
                  onRemoveSavedPlace={handleRemoveSavedPlace}
                />
              )}

              {activeTab === 'landmarks' && (
                <LandmarksPanel
                  tags={landmarkTags}
                  clusters={clusters}
                  missingQueries={missingQueries}
                  radiusMeters={radiusMeters}
                  hasSearched={hasSearchedLandmarks}
                  poiLoading={poiLoading}
                  onTagsChange={(next) => {
                    setLandmarkTags(next);
                    if (next.length === 0) {
                      setClusters([]);
                      setMissingQueries([]);
                      setHasSearchedLandmarks(false);
                    }
                  }}
                  onRunSearch={runLandmarkSearch}
                  onExpandRadius={handleExpandRadius}
                  onSelectCluster={applyClusterAsOrigin}
                />
              )}

              {activeTab === 'route' && origin && destination && (
                <RoutePanel
                  origin={origin}
                  destination={destination}
                  route={route}
                  routeLoading={routeLoading}
                  travelMode={travelMode}
                  activeStepId={focusedStep?.id ?? null}
                  onChangeMode={setTravelMode}
                  onSelectStep={(step) => setFocusedStep(step)}
                  onResetPosition={handleResetPosition}
                  onChangeDestination={() => setActiveTab('destination')}
                />
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default App;
