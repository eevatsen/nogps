import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Compass, LocateFixed } from 'lucide-react';
import type { LandmarkCluster, MapPoint, PoiRecord, RouteResult, RouteStep } from '../types';
import type { LiveLandmarkHighlight } from '../lib/triangulate';
import { bearingDegrees, computeRouteHeading, formatCoords, KYIV_CENTER } from '../lib/geo';
import { buildPoisGeoJson, createPoiDotImageData } from '../lib/poiMapLayer';

// світлі векторні стилі openfreemap у стилі google maps без api-ключів
const PRIMARY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const FALLBACK_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

const ALT_ROUTE_SOURCE_ID = 'nogps-alt-route-source';
const ALT_ROUTE_CASING_LAYER_ID = 'nogps-alt-route-casing';
const ALT_ROUTE_LINE_LAYER_ID = 'nogps-alt-route-line';

const ROUTE_SOURCE_ID = 'nogps-route-source';
const ROUTE_CASING_LAYER_ID = 'nogps-route-casing';
const ROUTE_LINE_LAYER_ID = 'nogps-route-line';

const POIS_SOURCE_ID = 'nogps-pois-source';
const POI_LAYER_SPECS = [
  { id: 'nogps-pois-t1', tier: 1, minzoom: 11.5, textSize: [11, 13], bold: true },
  { id: 'nogps-pois-t2', tier: 2, minzoom: 13.2, textSize: [10.5, 12.5], bold: false },
  { id: 'nogps-pois-t3', tier: 3, minzoom: 14.7, textSize: [10.5, 12], bold: false },
  { id: 'nogps-pois-t4', tier: 4, minzoom: 16.0, textSize: [10, 11.5], bold: false },
] as const;

const POI_LAYER_IDS = POI_LAYER_SPECS.map((s) => s.id);

// кольори категорій орієнтирів у палітрі google maps
const POI_CATEGORY_COLORS: Record<string, string> = {
  m: '#1a73e8',
  p: '#188038',
  s: '#1967d2',
  a: '#e37400',
  l: '#00897b',
};

export type MapPickMode = 'none' | 'origin' | 'destination' | 'waypoint';

interface KyivMapProps {
  pois: PoiRecord[];
  origin: MapPoint | null;
  destination: MapPoint | null;
  waypoints: MapPoint[];
  tappedPoint: MapPoint | null;
  clusters: LandmarkCluster[];
  liveHighlights: LiveLandmarkHighlight[];
  routes: RouteResult[];
  corridorRoute: RouteResult | null;
  selectedRouteId: string | null;
  focusedStep: RouteStep | null;
  pickMode: MapPickMode;
  bottomPadding: number;
  onSelectCluster: (cluster: LandmarkCluster) => void;
  onSelectHighlight: (item: LiveLandmarkHighlight) => void;
  onSelectRoute: (routeId: string) => void;
  onPickPoint: (point: MapPoint) => void;
  onTapMapFeature: (point: MapPoint) => void;
}

// класична синя пульсуюча точка "ви тут" у стилі google maps
function createOriginMarkerEl(): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'relative flex items-center justify-center pointer-events-none';
  root.innerHTML = `
    <span class="you-here-pulse absolute h-10 w-10 rounded-full bg-[#1a73e8]/30"></span>
    <span class="relative h-5 w-5 rounded-full bg-[#1a73e8] border-[3px] border-white shadow-[0_2px_8px_rgba(26,115,232,0.55)]"></span>
  `;
  return root;
}

// червоний маркер фінішу у стилі google maps
function createDestinationMarkerEl(): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'relative flex flex-col items-center pointer-events-none';
  root.innerHTML = `
    <svg width="30" height="38" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg" class="drop-shadow-[0_3px_6px_rgba(0,0,0,0.3)]">
      <path d="M15 0C6.716 0 0 6.716 0 15C0 25.5 15 38 15 38C15 38 30 25.5 30 15C30 6.716 23.284 0 15 0Z" fill="#EA4335"/>
      <circle cx="15" cy="14" r="5.5" fill="#B31412"/>
      <circle cx="15" cy="14" r="3.5" fill="#FFFFFF"/>
    </svg>
  `;
  return root;
}

// пронумерований маркер кластера-кандидата
function createClusterMarkerEl(index: number, label: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.title = label;
  btn.className =
    'flex h-9 w-9 items-center justify-center rounded-full bg-[#1a73e8] text-white font-bold text-sm border-[3px] border-white shadow-[0_3px_10px_rgba(26,115,232,0.45)] active:scale-95 transition-transform cursor-pointer';
  btn.textContent = String(index + 1);
  return btn;
}

// підсвітка обраного кроку маршруту
function createStepMarkerEl(): HTMLDivElement {
  const root = document.createElement('div');
  root.className =
    'h-4 w-4 rounded-full bg-white border-[4px] border-[#1a73e8] shadow-[0_2px_8px_rgba(0,0,0,0.3)]';
  return root;
}

// тимчасова мітка в місці тапу по карті
function createTappedMarkerEl(): HTMLDivElement {
  const root = document.createElement('div');
  root.className =
    'h-4 w-4 rounded-full bg-[#3c4043] border-[3px] border-white shadow-[0_2px_8px_rgba(0,0,0,0.35)] pointer-events-none';
  return root;
}

// маркер проміжної точки маршруту у стилі google maps
function createWaypointMarkerEl(index: number, label: string): HTMLDivElement {
  const root = document.createElement('div');
  root.title = label;
  root.className =
    'flex h-6 w-6 items-center justify-center rounded-full bg-white text-[11px] font-bold text-[#1a73e8] border-[2.5px] border-[#1a73e8] shadow-[0_2px_6px_rgba(0,0,0,0.28)] pointer-events-none';
  root.textContent = String(index + 1);
  return root;
}

// клікабельний підсвічений маркер орієнтира під час вводу в полі "де я"
function createHighlightMarkerEl(label: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.title = label;
  btn.className =
    'flex items-center gap-1 rounded-full bg-[#188038] text-white px-2.5 py-1 text-xs font-semibold border-2 border-white shadow-[0_3px_12px_rgba(24,128,56,0.45)] active:scale-95 transition-transform cursor-pointer max-w-[175px]';

  const dot = document.createElement('span');
  dot.className = 'h-2 w-2 shrink-0 rounded-full bg-white';

  const text = document.createElement('span');
  text.className = 'truncate';
  text.textContent = label;

  btn.append(dot, text);
  return btn;
}

// реєструємо іконки-точки категорій у стилі maplibre
function registerPoiDotImages(map: maplibregl.Map) {
  for (const [cat, hex] of Object.entries(POI_CATEGORY_COLORS)) {
    const imageId = `poi-dot-${cat}`;
    if (!map.hasImage(imageId)) {
      map.addImage(imageId, createPoiDotImageData(hex, 18), { pixelRatio: 2 });
    }
  }
}

// синхронізуємо масштабовані шари підписів закладів та орієнтирів
function syncPoiLayers(
  map: maplibregl.Map,
  geojson: GeoJSON.FeatureCollection<GeoJSON.Point>,
) {
  registerPoiDotImages(map);

  const existing = map.getSource(POIS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(geojson);
  } else {
    map.addSource(POIS_SOURCE_ID, {
      type: 'geojson',
      data: geojson,
      maxzoom: 16,
      buffer: 64,
    });
  }

  for (const spec of POI_LAYER_SPECS) {
    if (map.getLayer(spec.id)) continue;

    map.addLayer({
      id: spec.id,
      type: 'symbol',
      source: POIS_SOURCE_ID,
      minzoom: spec.minzoom,
      filter: ['==', ['get', 'tier'], spec.tier],
      layout: {
        'icon-image': ['concat', 'poi-dot-', ['get', 'cat']],
        'icon-size': 1,
        'icon-allow-overlap': false,
        'text-field': ['get', 'name'],
        'text-font': [spec.bold ? 'Noto Sans Bold' : 'Noto Sans Regular'],
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          spec.minzoom,
          spec.textSize[0],
          18,
          spec.textSize[1],
        ],
        'text-anchor': 'top',
        'text-offset': [0, 0.55],
        'text-max-width': 9,
        'text-padding': 5,
        'text-allow-overlap': false,
        'symbol-sort-key': spec.tier,
      },
      paint: {
        'text-color': [
          'match',
          ['get', 'cat'],
          'm',
          '#1558d6',
          'p',
          '#137333',
          's',
          '#1967d2',
          'a',
          '#b06000',
          'l',
          '#00695c',
          '#3c4043',
        ],
        'text-halo-color': '#ffffff',
        'text-halo-width': 1.8,
        'text-halo-blur': 0.4,
      },
    });
  }
}

// оновлюємо шари обраного маршруту, коридору оновлення та альтернативних ліній під ним
function syncRouteLayers(
  map: maplibregl.Map,
  routes: RouteResult[],
  selectedRouteId: string | null,
  corridorRoute: RouteResult | null,
) {
  const hasActiveRoutes = routes.length > 0;
  const selected = hasActiveRoutes
    ? routes.find((r) => r.id === selectedRouteId) ?? routes[0]
    : corridorRoute;
  const alternatives = hasActiveRoutes
    ? routes.filter((r) => !selected || r.id !== selected.id)
    : [];
  const isGhostCorridor = !hasActiveRoutes && Boolean(corridorRoute);

  const altGeoJson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: alternatives.map((r) => ({
      type: 'Feature',
      properties: { routeId: r.id },
      geometry: r.geometry,
    })),
  };

  const mainGeoJson: GeoJSON.FeatureCollection = selected
    ? {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { routeId: selected.id, offline: selected.isOfflineFallback },
            geometry: selected.geometry,
          },
        ],
      }
    : { type: 'FeatureCollection', features: [] };

  const existingAlt = map.getSource(ALT_ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (existingAlt) {
    existingAlt.setData(altGeoJson);
  } else {
    map.addSource(ALT_ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: altGeoJson,
    });
  }

  const existingMain = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (existingMain) {
    existingMain.setData(mainGeoJson);
  } else {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: mainGeoJson,
    });
  }

  const beforeId = map.getLayer(POI_LAYER_SPECS[0].id) ? POI_LAYER_SPECS[0].id : undefined;

  if (!map.getLayer(ALT_ROUTE_CASING_LAYER_ID)) {
    map.addLayer(
      {
        id: ALT_ROUTE_CASING_LAYER_ID,
        type: 'line',
        source: ALT_ROUTE_SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#64748b',
          'line-width': 8,
          'line-opacity': 0.55,
        },
      },
      beforeId,
    );
  }

  if (!map.getLayer(ALT_ROUTE_LINE_LAYER_ID)) {
    map.addLayer(
      {
        id: ALT_ROUTE_LINE_LAYER_ID,
        type: 'line',
        source: ALT_ROUTE_SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#bdd7fb',
          'line-width': 5,
          'line-opacity': 0.9,
        },
      },
      beforeId,
    );
  }

  if (!map.getLayer(ROUTE_CASING_LAYER_ID)) {
    map.addLayer(
      {
        id: ROUTE_CASING_LAYER_ID,
        type: 'line',
        source: ROUTE_SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#174ea6',
          'line-width': 9.5,
          'line-opacity': 0.9,
        },
      },
      beforeId,
    );
  }

  if (!map.getLayer(ROUTE_LINE_LAYER_ID)) {
    map.addLayer(
      {
        id: ROUTE_LINE_LAYER_ID,
        type: 'line',
        source: ROUTE_SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#4285f4',
          'line-width': 6,
          'line-opacity': 1,
        },
      },
      beforeId,
    );
  }

  if (selected?.isOfflineFallback) {
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-color', '#d97706');
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-dasharray', [2, 2]);
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-opacity', isGhostCorridor ? 0.65 : 1);
    map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-opacity', 0.25);
  } else {
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-color', isGhostCorridor ? '#60a5fa' : '#4285f4');
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-dasharray', [1, 0]);
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-opacity', isGhostCorridor ? 0.8 : 1);
    map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-opacity', isGhostCorridor ? 0.45 : 0.9);
  }
}

// мінімальна різниця між двома кутами азимута у градусах
function angleDelta(a: number, b: number): number {
  const diff = Math.abs((a - b) % 360);
  return diff > 180 ? 360 - diff : diff;
}

export function KyivMap({
  pois,
  origin,
  destination,
  waypoints,
  tappedPoint,
  clusters,
  liveHighlights,
  routes,
  corridorRoute,
  selectedRouteId,
  focusedStep,
  pickMode,
  bottomPadding,
  onSelectCluster,
  onSelectHighlight,
  onSelectRoute,
  onPickPoint,
  onTapMapFeature,
}: KyivMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const fallbackAppliedRef = useRef(false);

  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const waypointMarkersRef = useRef<maplibregl.Marker[]>([]);
  const tappedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const stepMarkerRef = useRef<maplibregl.Marker | null>(null);
  const clusterMarkersRef = useRef<maplibregl.Marker[]>([]);
  const highlightMarkersRef = useRef<maplibregl.Marker[]>([]);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId],
  );

  // зберігаємо останні ключі, щоб не дьоргати камеру без потреби
  const bottomPaddingRef = useRef(bottomPadding);
  bottomPaddingRef.current = bottomPadding;
  const lastOriginKeyRef = useRef<string | null>(null);
  const lastDestKeyRef = useRef<string | null>(null);
  const lastClustersKeyRef = useRef<string>('');
  const lastOrientedRouteKeyRef = useRef<string | null>(null);
  const recenterToggleRef = useRef<'origin' | 'overview'>('origin');

  const poisGeoJson = useMemo(() => buildPoisGeoJson(pois), [pois]);
  const poisGeoJsonRef = useRef(poisGeoJson);
  poisGeoJsonRef.current = poisGeoJson;

  const pickModeRef = useRef(pickMode);
  pickModeRef.current = pickMode;
  const onPickPointRef = useRef(onPickPoint);
  onPickPointRef.current = onPickPoint;
  const onTapMapFeatureRef = useRef(onTapMapFeature);
  onTapMapFeatureRef.current = onTapMapFeature;
  const onSelectClusterRef = useRef(onSelectCluster);
  onSelectClusterRef.current = onSelectCluster;
  const onSelectHighlightRef = useRef(onSelectHighlight);
  onSelectHighlightRef.current = onSelectHighlight;
  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;
  const routesRef = useRef(routes);
  routesRef.current = routes;
  const corridorRouteRef = useRef(corridorRoute);
  corridorRouteRef.current = corridorRoute;
  const selectedRouteIdRef = useRef(selectedRouteId);
  selectedRouteIdRef.current = selectedRouteId;
  const selectedRouteRef = useRef(selectedRoute);
  selectedRouteRef.current = selectedRoute;
  const originRef = useRef(origin);
  originRef.current = origin;
  const destinationRef = useRef(destination);
  destinationRef.current = destination;

  const [bearing, setBearing] = useState(0);

  // ініціалізація світлої векторної карти maplibre gl
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new maplibregl.Map({
      container,
      style: PRIMARY_STYLE_URL,
      center: KYIV_CENTER,
      zoom: 12.2,
      minZoom: 2,
      maxZoom: 18.5,
      attributionControl: { compact: true },
    });

    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();

    const applyCustomLayers = () => {
      styleReadyRef.current = true;
      syncPoiLayers(map, poisGeoJsonRef.current);
      syncRouteLayers(map, routesRef.current, selectedRouteIdRef.current, corridorRouteRef.current);
    };

    map.on('load', applyCustomLayers);
    map.on('style.load', applyCustomLayers);

    map.on('error', () => {
      if (!styleReadyRef.current && !fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(FALLBACK_STYLE_URL);
      }
    });

    map.on('rotate', () => {
      setBearing(map.getBearing());
    });

    // витягуємо назву закладу, якщо користувач тапнув по підпису на карті
    const extractPointFromEvent = (e: maplibregl.MapMouseEvent): MapPoint => {
      const existingPoiLayers = POI_LAYER_IDS.filter((id) => Boolean(map.getLayer(id)));
      const hits =
        existingPoiLayers.length > 0
          ? map.queryRenderedFeatures(e.point, { layers: existingPoiLayers })
          : [];

      const top = hits[0];
      if (top && top.geometry.type === 'Point') {
        const [lon, lat] = top.geometry.coordinates;
        const name = String(top.properties?.name || 'Точка на карті');
        const street = String(top.properties?.street || '') || formatCoords(lat, lon);
        return { name, street, lat, lon, source: 'poi' };
      }

      return {
        name: 'Точка на карті',
        street: formatCoords(e.lngLat.lat, e.lngLat.lng),
        lat: e.lngLat.lat,
        lon: e.lngLat.lng,
        source: 'map',
      };
    };

    map.on('click', (e) => {
      if (pickModeRef.current !== 'none') {
        onPickPointRef.current(extractPointFromEvent(e));
        return;
      }

      // тап по альтернативній сірій лінії маршруту одразу перемикає на неї
      if (map.getLayer(ALT_ROUTE_LINE_LAYER_ID)) {
        const altHits = map.queryRenderedFeatures(
          [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ],
          { layers: [ALT_ROUTE_LINE_LAYER_ID] },
        );
        const hitRouteId = altHits[0]?.properties?.routeId;
        if (typeof hitRouteId === 'string') {
          onSelectRouteRef.current(hitRouteId);
          return;
        }
      }

      // тап у будь-якому місці карти відкриває швидкий вибір "я тут" або "сюди"
      onTapMapFeatureRef.current(extractPointFromEvent(e));
    });

    map.on('contextmenu', (e) => {
      e.preventDefault();
      onTapMapFeatureRef.current(extractPointFromEvent(e));
    });

    mapRef.current = map;

    return () => {
      originMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      waypointMarkersRef.current.forEach((m) => m.remove());
      tappedMarkerRef.current?.remove();
      stepMarkerRef.current?.remove();
      clusterMarkersRef.current.forEach((m) => m.remove());
      highlightMarkersRef.current.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, []);

  // оновлюємо шар орієнтирів після завантаження локальної бази
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    syncPoiLayers(map, poisGeoJson);
  }, [poisGeoJson]);

  // курсор-перехрестя у режимі вказування точки на карті
  useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (!canvas) return;
    canvas.style.cursor = pickMode !== 'none' ? 'crosshair' : '';
  }, [pickMode]);

  // тимчасова мітка в точці, яку користувач щойно тапнув на карті
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    tappedMarkerRef.current?.remove();
    tappedMarkerRef.current = null;

    if (!tappedPoint) return;

    tappedMarkerRef.current = new maplibregl.Marker({
      element: createTappedMarkerEl(),
      anchor: 'center',
    })
      .setLngLat([tappedPoint.lon, tappedPoint.lat])
      .addTo(map);
  }, [tappedPoint]);

  // маркери проміжних точок маршруту (1, 2, 3...)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    waypointMarkersRef.current.forEach((m) => m.remove());
    waypointMarkersRef.current = [];

    waypoints.forEach((wp, idx) => {
      const marker = new maplibregl.Marker({
        element: createWaypointMarkerEl(idx, wp.name),
        anchor: 'center',
      })
        .setLngLat([wp.lon, wp.lat])
        .addTo(map);
      waypointMarkersRef.current.push(marker);
    });
  }, [waypoints]);

  // маркер "ви тут" і плавне переведення карти на обрану точку старту
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    originMarkerRef.current?.remove();
    originMarkerRef.current = null;

    if (!origin) {
      lastOriginKeyRef.current = null;
      return;
    }

    originMarkerRef.current = new maplibregl.Marker({
      element: createOriginMarkerEl(),
      anchor: 'center',
    })
      .setLngLat([origin.lon, origin.lat])
      .addTo(map);

    const originKey = `${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}`;
    if (originKey === lastOriginKeyRef.current) return;
    lastOriginKeyRef.current = originKey;

    const dest = destinationRef.current;
    const nextBearing = dest
      ? Math.round(bearingDegrees(origin.lat, origin.lon, dest.lat, dest.lon))
      : map.getBearing();

    map.easeTo({
      center: [origin.lon, origin.lat],
      zoom: Math.max(map.getZoom(), 15.2),
      bearing: nextBearing,
      pitch: dest ? 22 : 0,
      padding: { top: 64, right: 32, bottom: bottomPaddingRef.current, left: 32 },
      duration: 550,
    });
  }, [origin]);

  // маркер фінішу — рухаємо камеру лише якщо фініш із пошуку або є старт
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    destMarkerRef.current?.remove();
    destMarkerRef.current = null;

    if (!destination) {
      lastDestKeyRef.current = null;
      return;
    }

    destMarkerRef.current = new maplibregl.Marker({
      element: createDestinationMarkerEl(),
      anchor: 'bottom',
    })
      .setLngLat([destination.lon, destination.lat])
      .addTo(map);

    const destKey = `${destination.lat.toFixed(5)},${destination.lon.toFixed(5)}`;
    if (destKey === lastDestKeyRef.current) return;
    lastDestKeyRef.current = destKey;

    const curOrigin = originRef.current;
    if (curOrigin) {
      const nextBearing = Math.round(
        bearingDegrees(curOrigin.lat, curOrigin.lon, destination.lat, destination.lon),
      );
      map.easeTo({
        center: [curOrigin.lon, curOrigin.lat],
        bearing: nextBearing,
        pitch: 22,
        padding: { top: 64, right: 32, bottom: bottomPaddingRef.current, left: 32 },
        duration: 550,
      });
    } else if (destination.source !== 'map') {
      map.easeTo({
        center: [destination.lon, destination.lat],
        zoom: Math.max(map.getZoom(), 14.5),
        padding: { top: 64, right: 32, bottom: bottomPaddingRef.current, left: 32 },
        duration: 550,
      });
    }
  }, [destination]);

  // пронумеровані маркери кандидатів, коли знайдено кілька кластерів
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    clusterMarkersRef.current.forEach((m) => m.remove());
    clusterMarkersRef.current = [];

    if (clusters.length <= 1) {
      lastClustersKeyRef.current = '';
      return;
    }

    const bounds = new maplibregl.LngLatBounds();

    clusters.forEach((cluster, index) => {
      const el = createClusterMarkerEl(
        index,
        cluster.street || cluster.pois.map((p) => p.n).join(' + '),
      );
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectClusterRef.current(cluster);
      });

      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'center',
      })
        .setLngLat([cluster.lon, cluster.lat])
        .addTo(map);

      clusterMarkersRef.current.push(marker);
      if (index < 10) {
        bounds.extend([cluster.lon, cluster.lat]);
      }
    });

    const clustersKey = clusters.map((c) => c.id).join('|');
    if (clustersKey !== lastClustersKeyRef.current && !bounds.isEmpty()) {
      lastClustersKeyRef.current = clustersKey;
      map.fitBounds(bounds, {
        bearing: 0,
        pitch: 0,
        padding: { top: 76, right: 48, bottom: bottomPaddingRef.current + 16, left: 48 },
        maxZoom: 14.5,
        duration: 550,
      });
    }
  }, [clusters]);

  // живі підсвічені маркери закладів під час вводу назви у "де я" (без дьоргання камери)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    highlightMarkersRef.current.forEach((m) => m.remove());
    highlightMarkersRef.current = [];

    if (clusters.length > 1 || liveHighlights.length === 0) return;

    for (const item of liveHighlights) {
      const el = createHighlightMarkerEl(item.name);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectHighlightRef.current(item);
      });

      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
      })
        .setLngLat([item.lon, item.lat])
        .addTo(map);

      highlightMarkersRef.current.push(marker);
    }
  }, [liveHighlights, clusters.length]);

  // оновлюємо всі лінії маршрутів; камеру м'яко підвертаємо лише при зміні маршруту чи пари точок
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    syncRouteLayers(map, routes, selectedRouteId, corridorRoute);

    const curOrigin = originRef.current;
    const curDest = destinationRef.current;
    if (!selectedRoute || !curOrigin || !curDest || selectedRoute.geometry.coordinates.length < 2) {
      if (!curOrigin || !curDest) lastOrientedRouteKeyRef.current = null;
      return;
    }

    const wpKey = waypoints.map((w) => `${w.lat.toFixed(4)},${w.lon.toFixed(4)}`).join(';');
    const routeKey = `${curOrigin.lat.toFixed(5)},${curOrigin.lon.toFixed(5)}->${wpKey}->${curDest.lat.toFixed(5)},${curDest.lon.toFixed(5)}#${selectedRoute.id}`;
    if (routeKey === lastOrientedRouteKeyRef.current) return;
    lastOrientedRouteKeyRef.current = routeKey;

    const travelBearing = computeRouteHeading(
      selectedRoute.geometry.coordinates,
      curOrigin,
      curDest,
    );

    if (angleDelta(map.getBearing(), travelBearing) > 15) {
      map.easeTo({
        bearing: travelBearing,
        pitch: 22,
        duration: 450,
      });
    }
  }, [routes, corridorRoute, selectedRouteId, selectedRoute, waypoints]);

  // плавний перехід до конкретного повороту при тапі у списку кроків
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    stepMarkerRef.current?.remove();
    stepMarkerRef.current = null;

    if (!focusedStep) return;

    stepMarkerRef.current = new maplibregl.Marker({
      element: createStepMarkerEl(),
      anchor: 'center',
    })
      .setLngLat(focusedStep.location)
      .addTo(map);

    let stepBearing = map.getBearing();
    const curRoute = selectedRouteRef.current;
    const curDest = destinationRef.current;
    if (curRoute && curDest) {
      const idx = curRoute.steps.findIndex((s) => s.id === focusedStep.id);
      const nextLoc =
        idx >= 0 && idx < curRoute.steps.length - 1
          ? curRoute.steps[idx + 1].location
          : ([curDest.lon, curDest.lat] as [number, number]);
      stepBearing = Math.round(
        bearingDegrees(focusedStep.location[1], focusedStep.location[0], nextLoc[1], nextLoc[0]),
      );
    }

    map.easeTo({
      center: focusedStep.location,
      zoom: Math.max(map.getZoom(), 16.2),
      bearing: stepBearing,
      pitch: 24,
      padding: { top: 68, right: 32, bottom: bottomPaddingRef.current, left: 32 },
      duration: 500,
    });
  }, [focusedStep]);

  const handleResetNorth = () => {
    mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 350 });
  };

  // кнопка центрування чергує вигляд на "ви тут" по напрямку руху та огляд всього маршруту
  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;

    const curOrigin = originRef.current;
    const curDest = destinationRef.current;
    const curRoute = selectedRouteRef.current;

    if (curRoute && curOrigin && curDest && curRoute.geometry.coordinates.length >= 2) {
      const travelBearing = computeRouteHeading(
        curRoute.geometry.coordinates,
        curOrigin,
        curDest,
      );

      if (recenterToggleRef.current === 'overview') {
        recenterToggleRef.current = 'origin';
        const bounds = new maplibregl.LngLatBounds();
        for (const coord of curRoute.geometry.coordinates) bounds.extend(coord);
        map.fitBounds(bounds, {
          bearing: travelBearing,
          pitch: 18,
          padding: { top: 76, right: 48, bottom: bottomPaddingRef.current + 20, left: 48 },
          maxZoom: 16,
          duration: 550,
        });
      } else {
        recenterToggleRef.current = 'overview';
        map.easeTo({
          center: [curOrigin.lon, curOrigin.lat],
          zoom: 15.5,
          bearing: travelBearing,
          pitch: 22,
          padding: { top: 64, right: 32, bottom: bottomPaddingRef.current, left: 32 },
          duration: 550,
        });
      }
      return;
    }

    const focus = curOrigin || curDest;
    if (focus) {
      map.easeTo({
        center: [focus.lon, focus.lat],
        zoom: 15.2,
        bearing: 0,
        pitch: 0,
        padding: { top: 64, right: 32, bottom: bottomPaddingRef.current, left: 32 },
        duration: 500,
      });
    } else {
      map.easeTo({ center: KYIV_CENTER, zoom: 12.2, bearing: 0, pitch: 0, duration: 500 });
    }
  };

  const isRotated = Math.abs(bearing) > 1.5;

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* мінімальні круглі кнопки праворуч у стилі google maps */}
      <div className="pointer-events-auto fixed right-3 top-20 z-20 flex flex-col gap-2.5">
        {isRotated && (
          <button
            type="button"
            onClick={handleResetNorth}
            aria-label="Повернути карту на північ"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-slate-700 shadow-[0_2px_10px_rgba(0,0,0,0.18)] active:scale-95 transition"
          >
            <Compass
              className="h-5 w-5 text-[#ea4335] transition-transform"
              style={{ transform: `rotate(${-bearing}deg)` }}
            />
          </button>
        )}

        {(origin || destination) && (
          <button
            type="button"
            onClick={handleRecenter}
            aria-label="Центрувати на позиції або маршруті"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#1a73e8] shadow-[0_2px_10px_rgba(0,0,0,0.18)] active:scale-95 transition"
          >
            <LocateFixed className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
}
