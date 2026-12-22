import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronUp, LocateFixed, MapPin, Plus, X } from 'lucide-react';
import type { LandmarkCluster, MapPoint, RouteResult, RouteStep, SavedPlace, TravelMode } from './types';
import { usePoiDatabase } from './hooks/usePoiDatabase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  findLiveLandmarkHighlights,
  triangulateLandmarks,
  type LiveLandmarkHighlight,
} from './lib/triangulate';
import { parseLandmarksPhrase } from './lib/voiceParser';
import { fetchRoutes } from './lib/routing';
import { extractNotablePois } from './lib/routeSummary';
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

  // стан плавного свайпа нижньої панелі вгору/вниз
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const sheetContentRef = useRef<HTMLDivElement | null>(null);
  const swipeRef = useRef<{
    active: boolean;
    startY: number;
    startTime: number;
    lastY: number;
    moved: boolean;
  }>({ active: false, startY: 0, startTime: 0, lastY: 0, moved: false });
  const suppressNextToggleClickRef = useRef(false);

  const [destination, setDestination] = useState<MapPoint | null>(null);
  const [origin, setOrigin] = useState<MapPoint | null>(null);
  const [waypoints, setWaypoints] = useState<MapPoint[]>([]);
  const [pickMode, setPickMode] = useState<MapPickMode>('none');
  const [tappedPoint, setTappedPoint] = useState<MapPoint | null>(null);

  const [landmarkDraft, setLandmarkDraft] = useState('');
  const deferredLandmarkDraft = useDeferredValue(landmarkDraft);
  const [landmarkTags, setLandmarkTags] = useState<string[]>([]);
  const [clusters, setClusters] = useState<LandmarkCluster[]>([]);
  const [missingQueries, setMissingQueries] = useState<string[]>([]);
  const [filteredOutByRoute, setFilteredOutByRoute] = useState(false);
  const [restrictToRoute, setRestrictToRoute] = useState(true);
  const [radiusMeters, setRadiusMeters] = useState(250);
  const [hasSearchedLandmarks, setHasSearchedLandmarks] = useState(false);

  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [routes, setRoutes] = useState<RouteResult[]>([]);
  const [corridorRoute, setCorridorRoute] = useState<RouteResult | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [focusedStep, setFocusedStep] = useState<RouteStep | null>(null);

  const [recentPlaces, setRecentPlaces] = useState<SavedPlace[]>(() => loadRecentPlaces());

  const allPois = poiIndex?.pois ?? [];
  const notablePois = useMemo(() => extractNotablePois(allPois), [allPois]);
  const notablePoisRef = useRef(notablePois);
  notablePoisRef.current = notablePois;

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId],
  );

  // активний коридор маршруту зберігається навіть під час оновлення позиції
  const activeCorridorRoute = selectedRoute ?? corridorRoute;
  const activeCorridorFilter = useMemo(() => {
    if (!restrictToRoute || !activeCorridorRoute) return null;
    if (activeCorridorRoute.geometry.coordinates.length < 2) return null;
    return {
      coordinates: activeCorridorRoute.geometry.coordinates,
      corridorMeters: 450,
    };
  }, [restrictToRoute, activeCorridorRoute]);

  // живе підсвічування підходящих точок на карті під час набору в полі "де я"
  const livePreview = useMemo(() => {
    if (activeTab !== 'landmarks' || !poiIndex) {
      return { items: [] as LiveLandmarkHighlight[], filteredOutByRoute: false };
    }
    const draftParts = parseLandmarksPhrase(deferredLandmarkDraft, 3);
    const combined = [...landmarkTags];
    for (const part of draftParts) {
      if (combined.length >= 3) break;
      if (!combined.some((t) => t.toLowerCase() === part.toLowerCase())) {
        combined.push(part);
      }
    }
    if (combined.length === 0) {
      return { items: [] as LiveLandmarkHighlight[], filteredOutByRoute: false };
    }
    return findLiveLandmarkHighlights(combined, poiIndex, activeCorridorFilter, 14);
  }, [activeTab, poiIndex, deferredLandmarkDraft, landmarkTags, activeCorridorFilter]);

  // початок свайпа на ручці панелі або у верхній частині контенту
  const beginSwipe = (clientY: number) => {
    swipeRef.current = {
      active: true,
      startY: clientY,
      startTime: performance.now(),
      lastY: clientY,
      moved: false,
    };
    setIsDraggingSheet(true);
    setDragOffsetY(0);
  };

  // оновлення зсуву нижньої панелі за пальцем
  const updateSwipe = (clientY: number) => {
    const s = swipeRef.current;
    if (!s.active) return;

    const dy = clientY - s.startY;
    s.lastY = clientY;
    if (Math.abs(dy) > 6) {
      s.moved = true;
    }

    const clamped = sheetCollapsed
      ? Math.max(-140, Math.min(20, dy))
      : Math.max(-24, Math.min(240, dy));
    setDragOffsetY(clamped);
  };

  // завершення свайпа з урахуванням відстані та швидкості руху
  const finishSwipe = () => {
    const s = swipeRef.current;
    if (!s.active) return;
    s.active = false;
    setIsDraggingSheet(false);

    const dy = s.lastY - s.startY;
    const elapsed = Math.max(16, performance.now() - s.startTime);
    const velocity = dy / elapsed;

    if (s.moved) {
      suppressNextToggleClickRef.current = true;
      setTimeout(() => {
        suppressNextToggleClickRef.current = false;
      }, 220);

      if (!sheetCollapsed && (dy > 46 || velocity > 0.35)) {
        setSheetCollapsed(true);
      } else if (sheetCollapsed && (dy < -36 || velocity < -0.35)) {
        setSheetCollapsed(false);
      }
    }

    setDragOffsetY(0);
  };

  const handleGrabberTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    beginSwipe(e.touches[0].clientY);
  };

  const handleGrabberTouchMove = (e: React.TouchEvent) => {
    if (!swipeRef.current.active || e.touches.length !== 1) return;
    updateSwipe(e.touches[0].clientY);
  };

  const handleGrabberTouchEnd = () => {
    finishSwipe();
  };

  const handleGrabberPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    beginSwipe(e.clientY);
  };

  const handleGrabberPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || !swipeRef.current.active) return;
    updateSwipe(e.clientY);
  };

  const handleGrabberPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    finishSwipe();
  };

  // свайп вниз прямо по контенту панелі, коли список прокручений до самого верху
  const handleContentTouchStart = (e: React.TouchEvent) => {
    if (sheetCollapsed || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea')) return;
    if ((sheetContentRef.current?.scrollTop ?? 0) <= 2) {
      swipeRef.current = {
        active: false,
        startY: e.touches[0].clientY,
        startTime: performance.now(),
        lastY: e.touches[0].clientY,
        moved: false,
      };
    }
  };

  const handleContentTouchMove = (e: React.TouchEvent) => {
    if (sheetCollapsed || e.touches.length !== 1) return;
    const s = swipeRef.current;
    if (s.startTime === 0) return;

    const currentY = e.touches[0].clientY;
    const dy = currentY - s.startY;

    if (!s.active) {
      if (dy > 10 && (sheetContentRef.current?.scrollTop ?? 0) <= 2) {
        s.active = true;
        setIsDraggingSheet(true);
      } else {
        return;
      }
    }

    updateSwipe(currentY);
  };

  const handleContentTouchEnd = () => {
    if (swipeRef.current.active) {
      finishSwipe();
    } else {
      swipeRef.current.startTime = 0;
    }
  };

  // встановлення поточної позиції "ви тут"
  const applyOrigin = useCallback(
    (point: MapPoint) => {
      setOrigin(point);
      setLandmarkDraft('');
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

  // вибір підсвіченої точки прямо з карти або живого списку
  const applyHighlightAsOrigin = useCallback(
    (item: LiveLandmarkHighlight) => {
      setClusters([]);
      setLandmarkTags([]);
      setMissingQueries([]);
      setFilteredOutByRoute(false);
      setHasSearchedLandmarks(false);
      applyOrigin({
        name: item.name,
        lat: item.lat,
        lon: item.lon,
        street: item.street || formatCoords(item.lat, item.lon),
        source: 'poi',
      });
    },
    [applyOrigin],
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

  // запуск алгоритму кластеризації орієнтирів (із урахуванням коридору маршруту)
  const runLandmarkSearch = useCallback(
    (nextTags?: string[], nextRadius = 250, nextRestrict?: boolean) => {
      if (!poiIndex) return;
      const queries = nextTags ?? landmarkTags;
      if (queries.length === 0) {
        setClusters([]);
        setMissingQueries([]);
        setFilteredOutByRoute(false);
        setHasSearchedLandmarks(false);
        return;
      }

      const useCorridor = nextRestrict ?? restrictToRoute;
      const corridor =
        useCorridor && activeCorridorRoute && activeCorridorRoute.geometry.coordinates.length >= 2
          ? { coordinates: activeCorridorRoute.geometry.coordinates, corridorMeters: 450 }
          : null;

      const result = triangulateLandmarks(queries, poiIndex, nextRadius, corridor);
      setRadiusMeters(result.radiusMeters);
      setMissingQueries(result.missingQueries);
      setFilteredOutByRoute(result.filteredOutByRoute);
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
    [poiIndex, landmarkTags, restrictToRoute, activeCorridorRoute, applyClusterAsOrigin],
  );

  const handleExpandRadius = useCallback(() => {
    runLandmarkSearch(landmarkTags, 500);
  }, [landmarkTags, runLandmarkSearch]);

  // встановлення пункту призначення
  const handleSelectDestination = useCallback(
    (point: MapPoint) => {
      setDestination(point);
      setCorridorRoute(null);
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

  // додавання проміжної точки маршруту (до 5 точок)
  const handleAddWaypoint = useCallback((point: MapPoint) => {
    setWaypoints((prev) => (prev.length >= 5 ? prev : [...prev, point]));
    setPickMode('none');
    setTappedPoint(null);
    setFocusedStep(null);
    setActiveTab('route');
    setSheetCollapsed(false);
  }, []);

  const handleRemoveWaypoint = useCallback((index: number) => {
    setWaypoints((prev) => prev.filter((_, i) => i !== index));
    setFocusedStep(null);
  }, []);

  const handleMoveWaypoint = useCallback((index: number, direction: -1 | 1) => {
    setWaypoints((prev) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[nextIndex]] = [copy[nextIndex], copy[index]];
      return copy;
    });
    setFocusedStep(null);
  }, []);

  // обробка тапу по карті у режимі вибору старту, фінішу чи проміжної точки
  const handlePickPointOnMap = useCallback(
    (point: MapPoint) => {
      if (pickMode === 'origin') {
        setClusters([]);
        setLandmarkTags([]);
        setHasSearchedLandmarks(false);
        applyOrigin(point);
      } else if (pickMode === 'destination') {
        handleSelectDestination(point);
      } else if (pickMode === 'waypoint') {
        handleAddWaypoint(point);
      }
    },
    [pickMode, applyOrigin, handleSelectDestination, handleAddWaypoint],
  );

  // вибір іншого альтернативного маршруту зі списку або по кліку на лінію
  const handleSelectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
    setFocusedStep(null);
  }, []);

  // швидке скидання поточної позиції зі збереженням фінішу та коридору маршруту
  const handleResetPosition = useCallback(() => {
    if (selectedRoute) {
      setCorridorRoute(selectedRoute);
      setRestrictToRoute(true);
    }
    setOrigin(null);
    setLandmarkDraft('');
    setLandmarkTags([]);
    setClusters([]);
    setMissingQueries([]);
    setFilteredOutByRoute(false);
    setHasSearchedLandmarks(false);
    setRadiusMeters(250);
    setRoutes([]);
    setSelectedRouteId(null);
    setFocusedStep(null);
    setActiveTab('landmarks');
    setSheetCollapsed(false);
  }, [selectedRoute]);

  // автоматична побудова 1-3 альтернативних маршрутів при наявності обох точок
  useEffect(() => {
    if (!origin || !destination) {
      setRoutes([]);
      setSelectedRouteId(null);
      setRouteLoading(false);
      return;
    }

    const controller = new AbortController();
    setRouteLoading(true);
    setFocusedStep(null);

    fetchRoutes(
      origin,
      destination,
      travelMode,
      notablePoisRef.current,
      waypoints,
      controller.signal,
    )
      .then((res) => {
        setRoutes(res);
        setSelectedRouteId(res[0]?.id ?? null);
        setCorridorRoute(null);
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
  }, [origin, destination, waypoints, travelMode, isOnline]);

  const mapBottomPadding = useMemo(() => {
    if (sheetCollapsed) return 96;
    return 310;
  }, [sheetCollapsed]);

  const canShowRouteTab = Boolean(origin && destination);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#f8f9fa]">
      <KyivMap
        pois={allPois}
        origin={origin}
        destination={destination}
        waypoints={waypoints}
        tappedPoint={tappedPoint}
        clusters={clusters}
        liveHighlights={livePreview.items}
        routes={routes}
        corridorRoute={corridorRoute}
        selectedRouteId={selectedRouteId}
        focusedStep={focusedStep}
        pickMode={pickMode}
        bottomPadding={mapBottomPadding}
        onSelectCluster={applyClusterAsOrigin}
        onSelectHighlight={applyHighlightAsOrigin}
        onSelectRoute={handleSelectRoute}
        onPickPoint={handlePickPointOnMap}
        onTapMapFeature={(point) => setTappedPoint(point)}
      />

      <TopBar
        isOnline={isOnline}
        pickMode={pickMode}
        onCancelPick={() => setPickMode('none')}
      />

      {/* нижня панель у мінімалістичному стилі google maps із підтримкою свайпів */}
      <section className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-2 sm:px-3">
        <div className="mx-auto flex max-w-lg flex-col gap-2">
          {/* плаваюча картка при тапі у будь-якому місці карти */}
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
                {origin && destination && waypoints.length < 5 && (
                  <button
                    type="button"
                    onClick={() => handleAddWaypoint(tappedPoint)}
                    className="inline-flex h-9 items-center gap-1 rounded-full bg-emerald-50 px-3 text-xs font-semibold text-[#188038] active:scale-95"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Через</span>
                  </button>
                )}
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

          <div
            style={{
              transform: dragOffsetY !== 0 ? `translateY(${dragOffsetY}px)` : undefined,
              transition: isDraggingSheet ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="pointer-events-auto flex flex-col rounded-t-3xl bg-white shadow-[0_-4px_24px_rgba(0,0,0,0.14)] safe-bottom will-change-transform"
          >
            {/* зона свайпа та тапу для згортання/розгортання панелі */}
            <div
              role="button"
              tabIndex={0}
              aria-label={sheetCollapsed ? 'Розгорнути панель' : 'Згорнути панель'}
              onTouchStart={handleGrabberTouchStart}
              onTouchMove={handleGrabberTouchMove}
              onTouchEnd={handleGrabberTouchEnd}
              onTouchCancel={handleGrabberTouchEnd}
              onPointerDown={handleGrabberPointerDown}
              onPointerMove={handleGrabberPointerMove}
              onPointerUp={handleGrabberPointerUp}
              onPointerCancel={handleGrabberPointerUp}
              onClick={() => {
                if (suppressNextToggleClickRef.current) return;
                setSheetCollapsed((prev) => !prev);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSheetCollapsed((prev) => !prev);
                }
              }}
              className="flex w-full cursor-grab select-none flex-col items-center gap-1 pt-3 pb-2.5 touch-none active:cursor-grabbing"
            >
              <span className="h-1.5 w-10 rounded-full bg-slate-300" />
              {sheetCollapsed && (
                <div className="flex w-full items-center justify-between px-4 pt-1 text-sm font-medium text-[#202124]">
                  <span className="truncate">
                    {selectedRoute
                      ? `${
                          selectedRoute.durationSeconds && !selectedRoute.isOfflineFallback
                            ? `${formatDuration(selectedRoute.durationSeconds)} • `
                            : ''
                        }${selectedRoute.summary || formatDistance(selectedRoute.distanceMeters)}`
                      : destination
                        ? destination.name
                        : 'Пошук і маршрут'}
                  </span>
                  <ChevronUp className="h-4 w-4 shrink-0 text-[#5f6368]" />
                </div>
              )}
            </div>

            {!sheetCollapsed && (
              <div
                ref={sheetContentRef}
                onTouchStart={handleContentTouchStart}
                onTouchMove={handleContentTouchMove}
                onTouchEnd={handleContentTouchEnd}
                onTouchCancel={handleContentTouchEnd}
                className="flex max-h-[64dvh] flex-col gap-3 overflow-y-auto overscroll-contain px-4 pb-3 thin-scroll"
              >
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
                    draft={landmarkDraft}
                    tags={landmarkTags}
                    clusters={clusters}
                    liveHighlights={livePreview.items}
                    missingQueries={missingQueries}
                    filteredOutByRoute={filteredOutByRoute || livePreview.filteredOutByRoute}
                    hasRouteCorridor={Boolean(activeCorridorRoute)}
                    restrictToRoute={restrictToRoute}
                    radiusMeters={radiusMeters}
                    hasSearched={hasSearchedLandmarks}
                    poiLoading={poiLoading}
                    onDraftChange={setLandmarkDraft}
                    onTagsChange={(next) => {
                      setLandmarkTags(next);
                      if (next.length === 0) {
                        setClusters([]);
                        setMissingQueries([]);
                        setFilteredOutByRoute(false);
                        setHasSearchedLandmarks(false);
                      }
                    }}
                    onToggleRestrictToRoute={setRestrictToRoute}
                    onRunSearch={runLandmarkSearch}
                    onExpandRadius={handleExpandRadius}
                    onSelectCluster={applyClusterAsOrigin}
                    onSelectHighlight={applyHighlightAsOrigin}
                    onStartPickOnMap={() => {
                      setTappedPoint(null);
                      setPickMode('origin');
                      setSheetCollapsed(true);
                    }}
                  />
                )}

                {activeTab === 'route' && origin && destination && (
                  <RoutePanel
                    poiIndex={poiIndex}
                    isOnline={isOnline}
                    origin={origin}
                    destination={destination}
                    waypoints={waypoints}
                    routes={routes}
                    selectedRouteId={selectedRouteId}
                    routeLoading={routeLoading}
                    travelMode={travelMode}
                    activeStepId={focusedStep?.id ?? null}
                    onSelectRoute={handleSelectRoute}
                    onChangeMode={setTravelMode}
                    onSelectStep={(step) => setFocusedStep(step)}
                    onAddWaypoint={handleAddWaypoint}
                    onRemoveWaypoint={handleRemoveWaypoint}
                    onMoveWaypoint={handleMoveWaypoint}
                    onStartPickWaypointOnMap={() => {
                      setTappedPoint(null);
                      setPickMode('waypoint');
                      setSheetCollapsed(true);
                    }}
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
