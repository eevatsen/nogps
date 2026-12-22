import type { MapPoint, RouteResult, RouteStep, TravelMode } from '../types';
import { bearingDegrees, bearingToUkrainian, haversineMeters } from './geo';
import { describeRoutes, type NotablePoi } from './routeSummary';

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

interface OsrmRawRoute {
  distance: number;
  duration: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  legs: Array<{
    summary?: string;
    steps: OsrmStep[];
  }>;
}

interface OsrmResponse {
  code: string;
  routes?: OsrmRawRoute[];
}

// сервери osrm з окремою підтримкою авто та піших маршрутів
const OSRM_BASES: Record<TravelMode, string[]> = {
  driving: [
    'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    'https://router.project-osrm.org/route/v1/driving',
  ],
  foot: ['https://routing.openstreetmap.de/routed-foot/route/v1/foot'],
};

// основні автомобільні мости через дніпро у києві для підбору альтернатив
const KYIV_BRIDGES: Array<{ name: string; lat: number; lon: number }> = [
  { name: 'Північний міст', lat: 50.4907, lon: 30.5356 },
  { name: 'Подільський міст', lat: 50.4728, lon: 30.5396 },
  { name: 'Міст Метро', lat: 50.443, lon: 30.5642 },
  { name: 'Міст Патона', lat: 50.4272, lon: 30.5829 },
  { name: 'Дарницький міст', lat: 50.415, lon: 30.5914 },
  { name: 'Південний міст', lat: 50.3949, lon: 30.5891 },
];

// наближена довгота русла дніпра в межах києва для визначення берегів
function dniproLonAtLat(lat: number): number {
  return 30.562 + (50.45 - lat) * 0.55;
}

function isOppositeDniproBanks(from: MapPoint, to: MapPoint): boolean {
  const fromLeft = from.lon > dniproLonAtLat(from.lat);
  const toLeft = to.lon > dniproLonAtLat(to.lat);
  return fromLeft !== toLeft;
}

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

// конвертуємо сиру відповідь osrm (включно з 2-сегментними через via-точку) у RouteResult
function parseOsrmRoute(
  raw: OsrmRawRoute,
  id: string,
  mode: TravelMode,
  deg: number,
): RouteResult {
  const allSteps: OsrmStep[] = [];
  raw.legs.forEach((leg, legIdx) => {
    const isLastLeg = legIdx === raw.legs.length - 1;
    const isFirstLeg = legIdx === 0;
    for (const s of leg.steps) {
      // пропускаємо штучні arrive/depart на проміжній via-точці
      if (!isLastLeg && s.maneuver.type === 'arrive') continue;
      if (!isFirstLeg && s.maneuver.type === 'depart') continue;
      allSteps.push(s);
    }
  });

  const steps: RouteStep[] = allSteps
    .filter((s, idx) => s.distance >= 5 || s.maneuver.type === 'arrive' || idx === 0)
    .map((s, idx) => ({
      id: `${id}-step-${idx}`,
      instruction: formatOsrmStepInstruction(s, mode),
      street: s.name?.trim() || '',
      distanceMeters: s.distance,
      durationSeconds: s.duration,
      maneuverType: s.maneuver.type,
      modifier: s.maneuver.modifier,
      location: s.maneuver.location,
    }));

  const osrmSummary = raw.legs
    .map((l) => l.summary?.trim())
    .filter(Boolean)
    .join(', ');

  return {
    id,
    mode,
    isOfflineFallback: false,
    distanceMeters: raw.distance,
    durationSeconds: raw.duration,
    bearingDegrees: deg,
    cardinalDirection: bearingToUkrainian(deg),
    summary: '',
    osrmSummary,
    geometry: raw.geometry,
    steps,
  };
}

// перевіряємо, чи проходить лінія маршруту поруч із заданою точкою
function routePassesNear(
  coords: [number, number][],
  lat: number,
  lon: number,
  thresholdMeters: number,
): boolean {
  const stride = Math.max(1, Math.floor(coords.length / 80));
  for (let i = 0; i < coords.length; i += stride) {
    if (haversineMeters(coords[i][1], coords[i][0], lat, lon) <= thresholdMeters) {
      return true;
    }
  }
  return false;
}

// оцінюємо, чи суттєво відрізняється геометрія нового маршруту від уже наявних
function isDistinctRoute(candidate: RouteResult, existing: RouteResult[]): boolean {
  const coords = candidate.geometry.coordinates;
  if (coords.length < 4) return false;

  const sampleCount = 24;
  const stride = Math.max(1, Math.floor(coords.length / sampleCount));
  const samples: [number, number][] = [];
  for (let i = stride; i < coords.length - stride; i += stride) {
    samples.push(coords[i]);
  }
  if (samples.length === 0) return false;

  for (const other of existing) {
    let diffPoints = 0;
    for (const [lon, lat] of samples) {
      if (!routePassesNear(other.geometry.coordinates, lat, lon, 170)) {
        diffPoints += 1;
      }
    }
    if (diffPoints / samples.length < 0.22) {
      return false;
    }
  }

  return true;
}

// один запит до osrm із таймаутом
async function queryOsrmOnce(
  base: string,
  coordsPath: string,
  alternatives: number,
  signal?: AbortSignal,
): Promise<OsrmRawRoute[] | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7500);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const altParam = alternatives > 1 ? `&alternatives=${alternatives}` : '';
    const url = `${base}/${coordsPath}?overview=full&geometries=geojson&steps=true${altParam}`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;

    const data = (await response.json()) as OsrmResponse;
    if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) return null;
    return data.routes;
  } catch {
    if (signal?.aborted) {
      throw new DOMException('aborted', 'AbortError');
    }
    return null;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onAbort);
  }
}

// будуємо проміжні via-точки для пошуку реальних альтернатив (мости дніпра або сусідні магістралі)
function buildAlternativeViaPoints(
  from: MapPoint,
  to: MapPoint,
  primary: RouteResult,
  mode: TravelMode,
): Array<{ lat: number; lon: number }> {
  const directDist = haversineMeters(from.lat, from.lon, to.lat, to.lon);
  if (directDist < 1200) return [];

  const midLat = (from.lat + to.lat) / 2;
  const midLon = (from.lon + to.lon) / 2;

  // якщо поїздка авто між різними берегами дніпра — пробуємо найближчі інші мости
  if (mode === 'driving' && isOppositeDniproBanks(from, to)) {
    const unusedBridges = KYIV_BRIDGES.filter(
      (b) => !routePassesNear(primary.geometry.coordinates, b.lat, b.lon, 450),
    )
      .map((b) => ({
        ...b,
        distToMid: haversineMeters(midLat, midLon, b.lat, b.lon),
      }))
      .sort((a, b) => a.distToMid - b.distToMid);

    return unusedBridges.slice(0, 2).map((b) => ({ lat: b.lat, lon: b.lon }));
  }

  // для поїздок на одному березі — дві симетричні точки ліворуч і праворуч від прямої
  const dLat = to.lat - from.lat;
  const dLon = to.lon - from.lon;
  const scale = Math.min(0.24, Math.max(0.14, 1800 / directDist));
  const cosLat = Math.cos(midLat * (Math.PI / 180));
  const perpLat = (-dLon * cosLat) * scale;
  const perpLon = (dLat / cosLat) * scale;

  return [
    { lat: midLat + perpLat, lon: midLon + perpLon },
    { lat: midLat - perpLat, lon: midLon - perpLon },
  ];
}

// формуємо офлайн-фолбек у вигляді прямої лінії та азимута
export function buildOfflineRoute(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
): RouteResult {
  const dist = haversineMeters(from.lat, from.lon, to.lat, to.lon);
  const deg = Math.round(bearingDegrees(from.lat, from.lon, to.lat, to.lon));
  const cardinal = bearingToUkrainian(deg);
  return {
    id: 'route-offline',
    mode,
    isOfflineFallback: true,
    distanceMeters: dist,
    bearingDegrees: deg,
    cardinalDirection: cardinal,
    summary: `Пряма лінія (${cardinal})`,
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

// побудова 1-3 альтернативних маршрутів через osrm із простими українськими описами
export async function fetchRoutes(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
  notablePois: NotablePoi[],
  signal?: AbortSignal,
): Promise<RouteResult[]> {
  if (!navigator.onLine) {
    return [buildOfflineRoute(from, to, mode)];
  }

  const startCoord = `${from.lon.toFixed(6)},${from.lat.toFixed(6)}`;
  const endCoord = `${to.lon.toFixed(6)},${to.lat.toFixed(6)}`;
  const deg = Math.round(bearingDegrees(from.lat, from.lon, to.lat, to.lon));

  let workingBase: string | null = null;
  let initialRaw: OsrmRawRoute[] | null = null;

  for (const base of OSRM_BASES[mode]) {
    const res = await queryOsrmOnce(base, `${startCoord};${endCoord}`, 3, signal);
    if (res && res.length > 0) {
      workingBase = base;
      initialRaw = res;
      break;
    }
  }

  if (!workingBase || !initialRaw) {
    return [buildOfflineRoute(from, to, mode)];
  }

  const parsedRoutes: RouteResult[] = initialRaw.map((raw, i) =>
    parseOsrmRoute(raw, `route-${i}`, mode, deg),
  );

  // якщо osrm повернув менше 2 варіантів, паралельно шукаємо реальні об'їзди через мости чи сусідні вулиці
  if (parsedRoutes.length < 2) {
    const viaPoints = buildAlternativeViaPoints(from, to, parsedRoutes[0], mode);
    if (viaPoints.length > 0) {
      const altResponses = await Promise.all(
        viaPoints.map((via) =>
          queryOsrmOnce(
            workingBase,
            `${startCoord};${via.lon.toFixed(6)},${via.lat.toFixed(6)};${endCoord}`,
            1,
            signal,
          ).catch(() => null),
        ),
      );

      const bestDuration = parsedRoutes[0].durationSeconds ?? Infinity;
      const bestDistance = parsedRoutes[0].distanceMeters;

      altResponses.forEach((rawList, idx) => {
        const raw = rawList?.[0];
        if (!raw) return;
        // відкидаємо надто довгі або безглузді об'їзди
        if (raw.duration > bestDuration * 1.55 || raw.distance > bestDistance * 1.55) {
          return;
        }
        const candidate = parseOsrmRoute(raw, `route-alt-${idx}`, mode, deg);
        if (isDistinctRoute(candidate, parsedRoutes)) {
          parsedRoutes.push(candidate);
        }
      });
    }
  }

  // сортуємо за часом і залишаємо до 3 найкращих варіантів
  parsedRoutes.sort(
    (a, b) =>
      (a.durationSeconds ?? Infinity) - (b.durationSeconds ?? Infinity) ||
      a.distanceMeters - b.distanceMeters,
  );

  const topRoutes = parsedRoutes.slice(0, 3);
  return describeRoutes(topRoutes, notablePois);
}
