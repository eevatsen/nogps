import type { MapPoint, RouteResult, RouteStep, TravelMode } from '../types';
import { bearingDegrees, bearingToUkrainian, haversineMeters } from './geo';

interface OsrmManeuver {
  type: string;
  modifier?: string;
  exit?: number;
  bearing_after?: number;
  location: [number, number];
}

interface OsrmStep {
  name?: string;
  distance: number;
  duration: number;
  maneuver: OsrmManeuver;
}

interface OsrmResponse {
  code: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: {
      type: 'LineString';
      coordinates: [number, number][];
    };
    legs: Array<{
      steps: OsrmStep[];
    }>;
  }>;
}

// сервери osrm з окремою підтримкою авто та піших маршрутів
const OSRM_BASES: Record<TravelMode, string[]> = {
  driving: [
    'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    'https://router.project-osrm.org/route/v1/driving',
  ],
  foot: ['https://routing.openstreetmap.de/routed-foot/route/v1/foot'],
};

// перекладаємо напрямок початку руху за азимутом
function bearingDirectionText(deg?: number): string {
  if (typeof deg !== 'number') return '';
  const dirs = [
    'на північ',
    'на північний схід',
    'на схід',
    'на південний схід',
    'на південь',
    'на південний захід',
    'на захід',
    'на північний захід',
  ];
  return dirs[Math.round((deg % 360) / 45) % 8];
}

// перекладаємо osrm-маневр на зрозумілу українську інструкцію
export function formatOsrmStepInstruction(step: OsrmStep, mode: TravelMode): string {
  const { type, modifier, exit, bearing_after: bearingAfter } = step.maneuver;
  const street = step.name?.trim() || '';
  const verbGo = mode === 'foot' ? 'Йдіть' : 'Їдьте';
  const onStreet = street ? ` по ${street}` : '';
  const ontoStreet = street ? ` на ${street}` : '';

  if (type === 'depart') {
    const dir = bearingDirectionText(bearingAfter);
    return `Почніть рух${dir ? ` ${dir}` : ''}${onStreet}`;
  }

  if (type === 'arrive') {
    return 'Ви прибули до пункту призначення';
  }

  if (type === 'roundabout' || type === 'rotary') {
    const exitPart = exit ? ` — з'їзд №${exit}` : '';
    return `На кільці${exitPart}${ontoStreet}`;
  }

  if (type === 'new name' || type === 'continue') {
    if (modifier === 'uturn') return `Розверніться${ontoStreet}`;
    return `Продовжуйте прямо${onStreet}`;
  }

  if (type === 'merge') {
    return `Виїдьте на смугу${ontoStreet}`;
  }

  switch (modifier) {
    case 'left':
      return `Поверніть ліворуч${ontoStreet}`;
    case 'right':
      return `Поверніть праворуч${ontoStreet}`;
    case 'slight left':
      return `Тримайтесь ліворуч${ontoStreet}`;
    case 'slight right':
      return `Тримайтесь праворуч${ontoStreet}`;
    case 'sharp left':
      return `Різкий поворот ліворуч${ontoStreet}`;
    case 'sharp right':
      return `Різкий поворот праворуч${ontoStreet}`;
    case 'uturn':
      return `Розверніться${ontoStreet}`;
    default:
      return `${verbGo} прямо${onStreet}`;
  }
}

// формуємо офлайн-фолбек у вигляді прямої лінії та азимута
export function buildOfflineRoute(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
): RouteResult {
  const dist = haversineMeters(from.lat, from.lon, to.lat, to.lon);
  const deg = Math.round(bearingDegrees(from.lat, from.lon, to.lat, to.lon));
  return {
    mode,
    isOfflineFallback: true,
    distanceMeters: dist,
    bearingDegrees: deg,
    cardinalDirection: bearingToUkrainian(deg),
    geometry: {
      type: 'LineString',
      coordinates: [
        [from.lon, from.lat],
        [to.lon, to.lat],
      ],
    },
    steps: [],
  };
}

// побудова маршруту через osrm з автоматичним офлайн-фолбеком
export async function fetchRoute(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
  signal?: AbortSignal,
): Promise<RouteResult> {
  if (!navigator.onLine) {
    return buildOfflineRoute(from, to, mode);
  }

  const coords = `${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}`;
  const deg = Math.round(bearingDegrees(from.lat, from.lon, to.lat, to.lon));

  for (const base of OSRM_BASES[mode]) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const url = `${base}/${coords}?overview=full&geometries=geojson&steps=true`;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) continue;

      const data = (await response.json()) as OsrmResponse;
      const route = data.routes?.[0];
      if (data.code !== 'Ok' || !route) continue;

      const rawSteps = route.legs?.[0]?.steps ?? [];
      const steps: RouteStep[] = rawSteps
        .filter((s, idx) => s.distance >= 5 || s.maneuver.type === 'arrive' || idx === 0)
        .map((s, idx) => ({
          id: `step-${idx}`,
          instruction: formatOsrmStepInstruction(s, mode),
          street: s.name?.trim() || '',
          distanceMeters: s.distance,
          durationSeconds: s.duration,
          maneuverType: s.maneuver.type,
          modifier: s.maneuver.modifier,
          location: s.maneuver.location,
        }));

      return {
        mode,
        isOfflineFallback: false,
        distanceMeters: route.distance,
        durationSeconds: route.duration,
        bearingDegrees: deg,
        cardinalDirection: bearingToUkrainian(deg),
        geometry: route.geometry,
        steps,
      };
    } catch {
      if (signal?.aborted) {
        throw new DOMException('aborted', 'AbortError');
      }
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return buildOfflineRoute(from, to, mode);
}
