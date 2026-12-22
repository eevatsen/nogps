import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronUp, LocateFixed, MapPin, X } from 'lucide-react';
import type { LandmarkCluster, MapPoint, RouteResult, RouteStep, SavedPlace, TravelMode } from './types';
import { usePoiDatabase } from './hooks/usePoiDatabase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { triangulateLandmarks } from './lib/triangulate';
import { fetchRoute } from './lib/routing';
import { loadRecentPlaces, pushRecentPlace } from './lib/storage';
import { formatCoords, formatDistance, formatDuration } from './lib/geo';
import { KyivMap, type MapPickMode } from './components/KyivMap';
import { TopBar } from './components/TopBar';
import { DestinationPanel } from './components/DestinationPanel';
import { LandmarksPanel } from './components/LandmarksPanel';
import { RoutePanel } from './components/RoutePanel';

type ActiveTab = 'destination' | 'landmarks' | 'route';

export function App() {
  const { index: poiIndex, loading: poiLoading, error: poiError } = usePoiDatabase();
  const isOnline = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<ActiveTab>('destination');
  const [sheetCollapsed, setSheetCollapsed] = useState(false);

  const [destination, setDestination] = useState<MapPoint | null>(null);
  const [origin, setOrigin] = useState<MapPoint | null>(null);
  const [pickMode, setPickMode] = useState<MapPickMode>('none');
  const [tappedPoint, setTappedPoint] = useState<MapPoint | null>(null);

  const [landmarkTags, setLandmarkTags] = useState<string[]>([]);
  const [clusters, setClusters] = useState<LandmarkCluster[]>([]);
  const [missingQueries, setMissingQueries] = useState<string[]>([]);
  const [radiusMeters, setRadiusMeters] = useState(250);
  const [hasSearchedLandmarks, setHasSearchedLandmarks] = useState(false);

  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [focusedStep, setFocusedStep] = useState<RouteStep | null>(null);

  const [recentPlaces, setRecentPlaces] = useState<SavedPlace[]>(() => loadRecentPlaces());

  // встановлення поточної позиції "ви тут"
  const applyOrigin = useCallback(
    (point: MapPoint) => {
      setOrigin(point);
      setPickMode('none');
      setTappedPoint(null);
      setFocusedStep(null);
      if (destination) {
        setActiveTab('route');
      }
      setSheetCollapsed(false);
    },
    [destination],
  );

  // вибір знайденого кластера як поточної позиції
  const applyClusterAsOrigin = useCallback(
    (cluster: LandmarkCluster) => {
      setClusters([cluster]);
      applyOrigin({
        name: cluster.pois.map((p) => p.n).join(' + '),
        lat: cluster.lat,
        lon: cluster.lon,
        street: cluster.street || formatCoords(cluster.lat, cluster.lon),
        source: 'cluster',
      });
    },
    [applyOrigin],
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

  // встановлення пункту призначення
  const handleSelectDestination = useCallback(
    (point: MapPoint) => {
      setDestination(point);
      setPickMode('none');
      setTappedPoint(null);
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

  // обробка тапу по карті у режимі вибору старту чи фінішу
  const handlePickPointOnMap = useCallback(
    (point: MapPoint) => {
      if (pickMode === 'origin') {
        setClusters([]);
        setLandmarkTags([]);
        setHasSearchedLandmarks(false);
        applyOrigin(point);
      } else if (pickMode === 'destination') {
        handleSelectDestination(point);
      }
    },
    [pickMode, applyOrigin, handleSelectDestination],
  );

  // швидке скидання поточної позиції зі збереженням фінішу
  const handleResetPosition = useCallback(() => {
    setOrigin(null);
    setLandmarkTags([]);
    setClusters([]);
    setMissingQueries([]);
    setHasSearchedLandmarks(false);
    setRadiusMeters(250);
    setRoute(null);
    setFocusedStep(null);
    setActiveTab('landmarks');
    setSheetCollapsed(false);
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

  const mapBottomPadding = useMemo(() => {
    if (sheetCollapsed) return 96;
    return 310;
  }, [sheetCollapsed]);

  const canShowRouteTab = Boolean(origin && destination);
  const allPois = poiIndex?.pois ?? [];

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#f8f9fa]">
      <KyivMap
        pois={allPois}
        origin={origin}
        destination={destination}
        clusters={clusters}
        route={route}
        focusedStep={focusedStep}
        pickMode={pickMode}
        bottomPadding={mapBottomPadding}
        onSelectCluster={applyClusterAsOrigin}
        onPickPoint={handlePickPointOnMap}
        onTapMapFeature={(point) => setTappedPoint(point)}
      />

      <TopBar
        isOnline={isOnline}
        pickMode={pickMode}
        onCancelPick={() => setPickMode('none')}
      />

      {/* нижня панель у мінімалістичному стилі google maps */}
      <section className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-2 sm:px-3">
        <div className="mx-auto flex max-w-lg flex-col gap-2">
          {/* плаваюча картка при тапі по закладу чи довгому тапі по карті */}
          {tappedPoint && (
            <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2.5 shadow-[0_4px_18px_rgba(0,0,0,0.18)]">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-[#202124]">
                  {tappedPoint.name}
                </div>
                {tappedPoint.street && (
                  <div className="truncate text-xs text-[#5f6368]">{tappedPoint.street}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setClusters([]);
                    setLandmarkTags([]);
                    setHasSearchedLandmarks(false);
                    applyOrigin(tappedPoint);
                  }}
                  className="inline-flex h-9 items-center gap-1 rounded-full bg-[#e8f0fe] px-3 text-xs font-semibold text-[#1a73e8] active:scale-95"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                  <span>Я тут</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDestination(tappedPoint)}
                  className="inline-flex h-9 items-center gap-1 rounded-full bg-[#1a73e8] px-3 text-xs font-semibold text-white active:scale-95"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>Сюди</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTappedPoint(null)}
                  aria-label="Закрити"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[#5f6368] hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <div className="pointer-events-auto flex flex-col rounded-t-3xl bg-white shadow-[0_-4px_24px_rgba(0,0,0,0.14)] safe-bottom">
            {/* ручка згортання/розгортання панелі */}
            <button
              type="button"
              onClick={() => setSheetCollapsed((prev) => !prev)}
              aria-label={sheetCollapsed ? 'Розгорнути панель' : 'Згорнути панель'}
              className="flex w-full flex-col items-center gap-1 pt-2.5 pb-2"
            >
              <span className="h-1 w-9 rounded-full bg-slate-300" />
              {sheetCollapsed && (
                <div className="flex w-full items-center justify-between px-4 pt-1 text-sm font-medium text-[#202124]">
                  <span className="truncate">
                    {route
                      ? `${
                          route.durationSeconds && !route.isOfflineFallback
                            ? `${formatDuration(route.durationSeconds)} • `
                            : ''
                        }${formatDistance(route.distanceMeters)}`
                      : destination
                        ? destination.name
                        : 'Пошук і маршрут'}
                  </span>
                  <ChevronUp className="h-4 w-4 shrink-0 text-[#5f6368]" />
                </div>
              )}
            </button>

            {!sheetCollapsed && (
              <div className="flex max-h-[64dvh] flex-col gap-3 overflow-y-auto px-4 pb-3 thin-scroll">
                {/* прості мінімалістичні вкладки */}
                <div className="grid grid-flow-col auto-cols-fr gap-1 rounded-full bg-[#f1f3f4] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('destination')}
                    className={`min-h-[38px] rounded-full text-sm font-medium transition ${
                      activeTab === 'destination'
                        ? 'bg-white text-[#1a73e8] shadow-sm'
                        : 'text-[#5f6368]'
                    }`}
                  >
                    Куди
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('landmarks')}
                    className={`min-h-[38px] rounded-full text-sm font-medium transition ${
                      activeTab === 'landmarks'
                        ? 'bg-white text-[#1a73e8] shadow-sm'
                        : 'text-[#5f6368]'
                    }`}
                  >
                    Де я
                  </button>
                  {canShowRouteTab && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('route')}
                      className={`min-h-[38px] rounded-full text-sm font-medium transition ${
                        activeTab === 'route'
                          ? 'bg-white text-[#1a73e8] shadow-sm'
                          : 'text-[#5f6368]'
                      }`}
                    >
                      Маршрут
                    </button>
                  )}
                </div>

                {poiError && (
                  <div className="rounded-2xl bg-red-50 px-3 py-2 text-xs text-red-700">
                    Помилка завантаження бази: {poiError}
                  </div>
                )}

                {activeTab === 'destination' && (
                  <DestinationPanel
                    poiIndex={poiIndex}
                    isOnline={isOnline}
                    recentPlaces={recentPlaces}
                    onSelectDestination={handleSelectDestination}
                    onStartPickOnMap={() => {
                      setTappedPoint(null);
                      setPickMode('destination');
                      setSheetCollapsed(true);
                    }}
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
                    onStartPickOnMap={() => {
                      setTappedPoint(null);
                      setPickMode('origin');
                      setSheetCollapsed(true);
                    }}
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
        </div>
      </section>
    </div>
  );
}

export default App;
