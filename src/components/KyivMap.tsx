import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Compass, Crosshair, Maximize2, Minus, Plus } from 'lucide-react';
import type { LandmarkCluster, MapPoint, RouteResult, RouteStep } from '../types';
import { KYIV_CENTER } from '../lib/geo';

// основний і резервний темні векторні стилі без api-ключів
const PRIMARY_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const FALLBACK_STYLE_URL = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

const ROUTE_SOURCE_ID = 'nogps-route-source';
const ROUTE_CASING_LAYER_ID = 'nogps-route-casing';
const ROUTE_LINE_LAYER_ID = 'nogps-route-line';

interface KyivMapProps {
  origin: MapPoint | null;
  destination: MapPoint | null;
  clusters: LandmarkCluster[];
  activeClusterPois: Array<{ name: string; lat: number; lon: number }>;
  route: RouteResult | null;
  focusedStep: RouteStep | null;
  pickFinishMode: boolean;
  bottomPadding: number;
  onSelectCluster: (cluster: LandmarkCluster) => void;
  onPickFinishOnMap: (lat: number, lon: number) => void;
  onTogglePickFinishMode: () => void;
}

// створюємо dom-елемент маркера "ви тут"
function createOriginMarkerEl(): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'relative flex items-center justify-center pointer-events-auto';
  root.innerHTML = `
    <span class="you-here-pulse absolute h-9 w-9 rounded-full bg-emerald-400/45"></span>
    <span class="relative h-5 w-5 rounded-full bg-emerald-400 border-[3px] border-[#090d16] shadow-[0_0_18px_rgba(16,185,129,0.9)]"></span>
    <span class="absolute -top-8 whitespace-nowrap rounded-full bg-emerald-500 px-2.5 py-0.5 text-[11px] font-bold text-slate-950 shadow-lg">Ви тут</span>
  `;
  return root;
}

// створюємо dom-елемент маркера "фініш"
function createDestinationMarkerEl(): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'relative flex flex-col items-center pointer-events-auto';
  root.innerHTML = `
    <span class="whitespace-nowrap rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-bold text-slate-950 shadow-lg mb-1">Фініш</span>
    <span class="flex h-7 w-7 items-center justify-center rounded-full bg-amber-400 text-slate-950 border-[3px] border-[#090d16] shadow-[0_0_18px_rgba(251,191,36,0.85)] font-black text-xs">⚑</span>
  `;
  return root;
}

// створюємо dom-елемент пронумерованого кластера-кандидата
function createClusterMarkerEl(index: number, label: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.title = label;
  btn.className =
    'flex h-9 w-9 items-center justify-center rounded-full bg-sky-500 text-slate-950 font-extrabold text-sm border-[3px] border-[#090d16] shadow-[0_0_16px_rgba(56,189,248,0.85)] active:scale-95 transition-transform cursor-pointer';
  btn.textContent = String(index + 1);
  return btn;
}

// створюємо dom-елемент орієнтира, що увійшов у визначений кластер
function createMatchedPoiMarkerEl(name: string): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'flex flex-col items-center pointer-events-none';
  root.innerHTML = `
    <span class="rounded-md bg-slate-950/90 border border-emerald-400/40 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200 whitespace-nowrap max-w-[140px] truncate mb-0.5">${name.replace(/</g, '&lt;')}</span>
    <span class="h-2.5 w-2.5 rounded-full bg-emerald-300 border-2 border-[#090d16]"></span>
  `;
  return root;
}

// створюємо dom-елемент підсвітки обраного кроку маршруту
function createStepMarkerEl(): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'h-4 w-4 rounded-full bg-sky-300 border-[3px] border-[#090d16] shadow-[0_0_14px_rgba(125,211,252,0.95)]';
  return root;
}

// оновлюємо або створюємо geojson-шар лінії маршруту
function syncRouteLayers(map: maplibregl.Map, route: RouteResult | null) {
  if (!map.isStyleLoaded()) return;

  const emptyGeoJson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [],
  };

  const routeGeoJson: GeoJSON.FeatureCollection = route
    ? {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {
              offline: route.isOfflineFallback,
            },
            geometry: route.geometry,
          },
        ],
      }
    : emptyGeoJson;

  const existingSource = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (existingSource) {
    existingSource.setData(routeGeoJson);
  } else {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: routeGeoJson,
    });
  }

  if (!map.getLayer(ROUTE_CASING_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_CASING_LAYER_ID,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': '#082f49',
        'line-width': 9,
        'line-opacity': 0.85,
      },
    });
  }

  if (!map.getLayer(ROUTE_LINE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_LINE_LAYER_ID,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': '#38bdf8',
        'line-width': 5,
        'line-opacity': 0.95,
      },
    });
  }

  // перемикаємо стиль лінії між онлайн-маршрутом і пунктирною офлайн-прямою
  if (route?.isOfflineFallback) {
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-color', '#fbbf24');
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-dasharray', [2, 2]);
    map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-opacity', 0.35);
  } else {
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-color', '#38bdf8');
    map.setPaintProperty(ROUTE_LINE_LAYER_ID, 'line-dasharray', [1, 0]);
    map.setPaintProperty(ROUTE_CASING_LAYER_ID, 'line-opacity', 0.85);
  }
}

export function KyivMap({
  origin,
  destination,
  clusters,
  activeClusterPois,
  route,
  focusedStep,
  pickFinishMode,
  bottomPadding,
  onSelectCluster,
  onPickFinishOnMap,
  onTogglePickFinishMode,
}: KyivMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const fallbackAppliedRef = useRef(false);

  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const stepMarkerRef = useRef<maplibregl.Marker | null>(null);
  const clusterMarkersRef = useRef<maplibregl.Marker[]>([]);
  const poiMarkersRef = useRef<maplibregl.Marker[]>([]);

  const pickModeRef = useRef(pickFinishMode);
  pickModeRef.current = pickFinishMode;
  const onPickRef = useRef(onPickFinishOnMap);
  onPickRef.current = onPickFinishOnMap;
  const onSelectClusterRef = useRef(onSelectCluster);
  onSelectClusterRef.current = onSelectCluster;
  const routeRef = useRef(route);
  routeRef.current = route;

  const [bearing, setBearing] = useState(0);

  // ініціалізація карти maplibre gl
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new maplibregl.Map({
      container,
      style: PRIMARY_STYLE_URL,
      center: KYIV_CENTER,
      zoom: 12,
      minZoom: 9.5,
      maxZoom: 18.5,
      attributionControl: { compact: true },
    });

    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();

    map.on('load', () => {
      styleReadyRef.current = true;
      syncRouteLayers(map, routeRef.current);
    });

    map.on('style.load', () => {
      styleReadyRef.current = true;
      syncRouteLayers(map, routeRef.current);
    });

    // якщо основний стиль недоступний, автоматично підключаємо резервний
    map.on('error', () => {
      if (!styleReadyRef.current && !fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(FALLBACK_STYLE_URL);
      }
    });

    map.on('rotate', () => {
      setBearing(map.getBearing());
    });

    map.on('click', (e) => {
      if (!pickModeRef.current) return;
      onPickRef.current(e.lngLat.lat, e.lngLat.lng);
    });

    // правий клік або довгий тап дозволяє швидко задати фініш
    map.on('contextmenu', (e) => {
      e.preventDefault();
      onPickRef.current(e.lngLat.lat, e.lngLat.lng);
    });

    mapRef.current = map;

    return () => {
      originMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      stepMarkerRef.current?.remove();
      clusterMarkersRef.current.forEach((m) => m.remove());
      poiMarkersRef.current.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, []);

  // підсвічуємо курсор-перехрестя у режимі вибору фінішу на карті
  useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (!canvas) return;
    canvas.style.cursor = pickFinishMode ? 'crosshair' : '';
  }, [pickFinishMode]);

  // маркер "ви тут" і плавний переліт до позиції
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    originMarkerRef.current?.remove();
    originMarkerRef.current = null;

    if (!origin) return;

    const marker = new maplibregl.Marker({
      element: createOriginMarkerEl(),
      anchor: 'center',
    })
      .setLngLat([origin.lon, origin.lat])
      .addTo(map);

    originMarkerRef.current = marker;

    // якщо фініш ще не заданий, одразу плавно летимо до поточної позиції
    if (!destination) {
      map.flyTo({
        center: [origin.lon, origin.lat],
        zoom: Math.max(map.getZoom(), 15.2),
        padding: { top: 80, right: 40, bottom: bottomPadding, left: 40 },
        duration: 900,
      });
    }
  }, [origin, destination, bottomPadding]);

  // маркер фінішу
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    destMarkerRef.current?.remove();
    destMarkerRef.current = null;

    if (!destination) return;

    const marker = new maplibregl.Marker({
      element: createDestinationMarkerEl(),
      anchor: 'bottom',
    })
      .setLngLat([destination.lon, destination.lat])
      .addTo(map);

    destMarkerRef.current = marker;

    if (!origin) {
      map.flyTo({
        center: [destination.lon, destination.lat],
        zoom: Math.max(map.getZoom(), 14.5),
        padding: { top: 80, right: 40, bottom: bottomPadding, left: 40 },
        duration: 850,
      });
    }
  }, [destination, origin, bottomPadding]);

  // маркери орієнтирів обраного кластера
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    poiMarkersRef.current.forEach((m) => m.remove());
    poiMarkersRef.current = [];

    for (const poi of activeClusterPois) {
      const marker = new maplibregl.Marker({
        element: createMatchedPoiMarkerEl(poi.name),
        anchor: 'bottom',
      })
        .setLngLat([poi.lon, poi.lat])
        .addTo(map);
      poiMarkersRef.current.push(marker);
    }
  }, [activeClusterPois]);

  // пронумеровані маркери кандидатів, коли знайдено кілька кластерів
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    clusterMarkersRef.current.forEach((m) => m.remove());
    clusterMarkersRef.current = [];

    if (clusters.length <= 1) return;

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

    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: { top: 90, right: 55, bottom: bottomPadding + 20, left: 55 },
        maxZoom: 14.5,
        duration: 800,
      });
    }
  }, [clusters, bottomPadding]);

  // синхронізація лінії маршруту та підгонка камери під весь маршрут
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    syncRouteLayers(map, route);

    if (!route || route.geometry.coordinates.length < 2) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const coord of route.geometry.coordinates) {
      bounds.extend(coord);
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: { top: 96, right: 56, bottom: bottomPadding + 24, left: 56 },
        maxZoom: 16,
        duration: 850,
      });
    }
  }, [route, bottomPadding]);

  // переліт до конкретного повороту при тапі у списку покрокових інструкцій
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    stepMarkerRef.current?.remove();
    stepMarkerRef.current = null;

    if (!focusedStep) return;

    const marker = new maplibregl.Marker({
      element: createStepMarkerEl(),
      anchor: 'center',
    })
      .setLngLat(focusedStep.location)
      .addTo(map);
    stepMarkerRef.current = marker;

    map.flyTo({
      center: focusedStep.location,
      zoom: 16.5,
      padding: { top: 80, right: 40, bottom: bottomPadding, left: 40 },
      duration: 650,
    });
  }, [focusedStep, bottomPadding]);

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, duration: 220 });
  };

  const handleResetNorth = () => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ bearing: 0, pitch: 0, duration: 350 });
  };

  const handleFitView = () => {
    const map = mapRef.current;
    if (!map) return;

    if (route && route.geometry.coordinates.length >= 2) {
      const bounds = new maplibregl.LngLatBounds();
      for (const coord of route.geometry.coordinates) bounds.extend(coord);
      map.fitBounds(bounds, {
        padding: { top: 96, right: 56, bottom: bottomPadding + 24, left: 56 },
        maxZoom: 16,
        duration: 650,
      });
      return;
    }

    const focus = origin || destination;
    if (focus) {
      map.flyTo({
        center: [focus.lon, focus.lat],
        zoom: 15,
        padding: { top: 80, right: 40, bottom: bottomPadding, left: 40 },
        duration: 650,
      });
    } else {
      map.flyTo({ center: KYIV_CENTER, zoom: 12, duration: 650 });
    }
  };

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* кнопки швидкого керування картою праворуч */}
      <div className="pointer-events-auto fixed right-3 top-24 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={handleResetNorth}
          aria-label="Скинути обертання карти на північ"
          className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-700/80 bg-slate-950/85 text-slate-100 shadow-lg backdrop-blur-md active:scale-95 transition"
        >
          <Compass
            className="h-5 w-5 text-sky-400 transition-transform"
            style={{ transform: `rotate(${-bearing}deg)` }}
          />
        </button>

        <button
          type="button"
          onClick={() => handleZoom(1)}
          aria-label="Наблизити карту"
          className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-700/80 bg-slate-950/85 text-slate-100 shadow-lg backdrop-blur-md active:scale-95 transition"
        >
          <Plus className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => handleZoom(-1)}
          aria-label="Віддалити карту"
          className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-700/80 bg-slate-950/85 text-slate-100 shadow-lg backdrop-blur-md active:scale-95 transition"
        >
          <Minus className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={handleFitView}
          aria-label="Показати маршрут повністю"
          className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-700/80 bg-slate-950/85 text-slate-100 shadow-lg backdrop-blur-md active:scale-95 transition"
        >
          <Maximize2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onTogglePickFinishMode}
          aria-label="Вказати фініш тапом по карті"
          className={`flex h-11 w-11 items-center justify-center rounded-2xl border shadow-lg backdrop-blur-md active:scale-95 transition ${
            pickFinishMode
              ? 'border-amber-400 bg-amber-400 text-slate-950'
              : 'border-slate-700/80 bg-slate-950/85 text-amber-300'
          }`}
        >
          <Crosshair className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
