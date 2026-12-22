import type { MapPoint, RouteResult, RouteStep, TravelMode } from '../types';
import { bearingDegrees, bearingToUkrainian, haversineMeters } from './geo';
import { describeRoutes, type NotablePoi } from './routeSummary';

const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';

// резервні сервери osrm на випадок недоступності valhalla
const OSRM_BASES: Record<TravelMode, string[]> = {
  driving: [
    'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    'https://router.project-osrm.org/route/v1/driving',
  ],
  foot: ['https://routing.openstreetmap.de/routed-foot/route/v1/foot'],
};

interface ValhallaManeuver {
  type: number;
  instruction: string;
  street_names?: string[];
  length: number;
  time: number;
  begin_shape_index: number;
}

interface ValhallaTrip {
  summary: {
    length: number;
    time: number;
  };
  legs: Array<{
    shape: string;
    maneuvers: ValhallaManeuver[];
  }>;
}

interface ValhallaResponse {
  trip?: ValhallaTrip;
  alternates?: Array<{ trip: ValhallaTrip }>;
}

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

// декодуємо закодовану геометрію valhalla polyline6 у geojson координати [lon, lat]
export function decodePolyline6(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lon += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lon / 1e6, lat / 1e6]);
  }

  return coords;
}

// перетворюємо числовий код маневру valhalla на тип і модифікатор іконки
function mapValhallaManeuver(code: number): { type: string; modifier?: string } {
  if (code === 1 || code === 2 || code === 3) return { type: 'depart' };
  if (code === 4 || code === 5 || code === 6) return { type: 'arrive' };
  if (code === 9 || code === 18 || code === 20 || code === 23) {
    return { type: 'turn', modifier: 'slight right' };
  }
  if (code === 10) return { type: 'turn', modifier: 'right' };
  if (code === 11) return { type: 'turn', modifier: 'sharp right' };
  if (code === 12 || code === 13) return { type: 'turn', modifier: 'uturn' };
  if (code === 14) return { type: 'turn', modifier: 'sharp left' };
  if (code === 15) return { type: 'turn', modifier: 'left' };
  if (code === 16 || code === 19 || code === 21 || code === 24) {
    return { type: 'turn', modifier: 'slight left' };
  }
  if (code === 26 || code === 27) return { type: 'roundabout' };
  if (code === 25) return { type: 'merge' };
  return { type: 'continue', modifier: 'straight' };
}

// перекладаємо напрямок початку руху за азимутом (для фолбеку osrm)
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
  if (type === 'arrive') return 'Ви прибули до пункту призначення';
  if (type === 'roundabout' || type === 'rotary') {
    const exitPart = exit ? ` — з'їзд №${exit}` : '';
    return `На кільці${exitPart}${ontoStreet}`;
  }
  if (type === 'new name' || type === 'continue') {
    if (modifier === 'uturn') return `Розверніться${ontoStreet}`;
    return `Продовжуйте прямо${onStreet}`;
  }
  if (type === 'merge') return `Виїдьте на смугу${ontoStreet}`;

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

// парсимо маршрут valhalla (включно з коректним зшиванням усіх сегментів і кроків)
function parseValhallaTrip(
  trip: ValhallaTrip,
  id: string,
  mode: TravelMode,
  deg: number,
): RouteResult {
  const allCoords: [number, number][] = [];
  const steps: RouteStep[] = [];
  let stepIdx = 0;

  trip.legs.forEach((leg, legIdx) => {
    const legCoords = decodePolyline6(leg.shape);
    const baseOffset = allCoords.length;

    if (legIdx > 0 && legCoords.length > 0) {
      allCoords.push(...legCoords.slice(1));
    } else {
      allCoords.push(...legCoords);
    }

    for (const m of leg.maneuvers) {
      const mapped = mapValhallaManeuver(m.type);
      const coordIndex = Math.min(
        Math.max(0, baseOffset + m.begin_shape_index - (legIdx > 0 ? 1 : 0)),
        Math.max(0, allCoords.length - 1),
      );
      const location: [number, number] = allCoords[coordIndex] ?? [30.5234, 50.4501];

      // беремо першу непорожню не-технічну назву вулиці з масиву
      const street =
        (m.street_names ?? []).find((s) => !/^(?:[EMHРНТМP]\s*-?\s*\d{1,3})$/i.test(s.trim())) ||
        m.street_names?.[0] ||
        '';

      steps.push({
        id: `${id}-step-${stepIdx++}`,
        instruction: m.instruction.replace(/\.$/, ''),
        street,
        distanceMeters: Math.round(m.length * 1000),
        durationSeconds: Math.round(m.time),
        maneuverType: mapped.type,
        modifier: mapped.modifier,
        location,
      });
    }
  });

  return {
    id,
    mode,
    isOfflineFallback: false,
    distanceMeters: Math.round(trip.summary.length * 1000),
    durationSeconds: Math.round(trip.summary.time),
    bearingDegrees: deg,
    cardinalDirection: bearingToUkrainian(deg),
    summary: '',
    geometry: {
      type: 'LineString',
      coordinates: allCoords,
    },
    steps,
  };
}

// запит маршруту через valhalla з м'яким снаппінгом на розділених дорогах і мостах
async function queryValhalla(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
  waypoints: MapPoint[],
  strictRoadClass: boolean,
  signal?: AbortSignal,
): Promise<ValhallaTrip[] | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 9000);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  const isDriving = mode === 'driving';

  // для проміжних точок авто використовуємо type=through + radius, щоб не робити розворотів на мостах/парковках
  const locations = [
    {
      lat: from.lat,
      lon: from.lon,
      type: 'break',
      radius: isDriving ? 55 : 30,
      preferred_side: 'either',
    },
    ...waypoints.map((wp) => ({
      lat: wp.lat,
      lon: wp.lon,
      type: 'through',
      radius: isDriving ? 130 : 60,
      preferred_side: 'either',
      ...(isDriving && strictRoadClass
        ? { search_filter: { min_road_class: 'residential' } }
        : {}),
    })),
    {
      lat: to.lat,
      lon: to.lon,
      type: 'break',
      radius: isDriving ? 55 : 30,
      preferred_side: 'either',
    },
  ];

  // профіль taxi коректно проходить північний міст (де в osm стоїть psv=yes), водночас поважає access=no
  const costing = isDriving ? 'taxi' : 'pedestrian';

  const body = {
    locations,
    costing,
    directions_options: {
      units: 'kilometers',
      language: 'uk-UA',
    },
    alternates: waypoints.length === 0 ? 2 : 0,
  };

  try {
    const response = await fetch(VALHALLA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const data = (await response.json()) as ValhallaResponse;
    if (!data.trip) return null;

    const trips: ValhallaTrip[] = [data.trip];
    if (Array.isArray(data.alternates)) {
      for (const alt of data.alternates) {
        if (alt?.trip) trips.push(alt.trip);
      }
    }
    return trips;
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

// парсинг резервної відповіді osrm
function parseOsrmRoute(
  raw: OsrmRawRoute,
  id: string,
  mode: TravelMode,
  deg: number,
  userWaypoints: MapPoint[] = [],
): RouteResult {
  const steps: RouteStep[] = [];
  let stepCounter = 0;

  raw.legs.forEach((leg, legIdx) => {
    const isLastLeg = legIdx === raw.legs.length - 1;
    const isFirstLeg = legIdx === 0;
    const waypointAtLegEnd = userWaypoints[legIdx];

    for (const s of leg.steps) {
      if (!isFirstLeg && s.maneuver.type === 'depart') continue;
      if (!isLastLeg && s.maneuver.type === 'arrive') {
        if (waypointAtLegEnd) {
          steps.push({
            id: `${id}-step-${stepCounter++}`,
            instruction: `Через точку: ${waypointAtLegEnd.name}`,
            street: waypointAtLegEnd.street || '',
            distanceMeters: 0,
            durationSeconds: 0,
            maneuverType: 'waypoint',
            location: [waypointAtLegEnd.lon, waypointAtLegEnd.lat],
          });
        }
        continue;
      }
      if (s.distance < 5 && s.maneuver.type !== 'arrive' && stepCounter > 0) continue;

      steps.push({
        id: `${id}-step-${stepCounter++}`,
        instruction: formatOsrmStepInstruction(s, mode),
        street: s.name?.trim() || '',
        distanceMeters: s.distance,
        durationSeconds: s.duration,
        maneuverType: s.maneuver.type,
        modifier: s.maneuver.modifier,
        location: s.maneuver.location,
      });
    }
  });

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

// резервний запит до osrm на випадок, якщо valhalla недоступний
async function queryOsrmFallback(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
  waypoints: MapPoint[],
  deg: number,
  signal?: AbortSignal,
): Promise<RouteResult[] | null> {
  const chain = [from, ...waypoints, to];
  const coordsPath = chain.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const altParam = waypoints.length === 0 ? '&alternatives=3' : '';

  for (const base of OSRM_BASES[mode]) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7500);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const url = `${base}/${coordsPath}?overview=full&geometries=geojson&steps=true${altParam}`;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) continue;

      const data = (await response.json()) as OsrmResponse;
      if (data.code !== 'Ok' || !data.routes?.length) continue;

      return data.routes.map((raw, i) =>
        parseOsrmRoute(raw, `osrm-${i}`, mode, deg, waypoints),
      );
    } catch {
      if (signal?.aborted) {
        throw new DOMException('aborted', 'AbortError');
      }
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return null;
}

// формуємо офлайн-фолбек у вигляді ламаної прямої (включно з проміжними точками)
export function buildOfflineRoute(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
  waypoints: MapPoint[] = [],
): RouteResult {
  const chain = [from, ...waypoints, to];
  let totalDist = 0;
  for (let i = 1; i < chain.length; i += 1) {
    totalDist += haversineMeters(chain[i - 1].lat, chain[i - 1].lon, chain[i].lat, chain[i].lon);
  }

  const firstTarget = waypoints[0] ?? to;
  const deg = Math.round(bearingDegrees(from.lat, from.lon, firstTarget.lat, firstTarget.lon));
  const cardinal = bearingToUkrainian(deg);

  const summary =
    waypoints.length > 0
      ? `Через ${waypoints.map((w) => w.name).join(' і ')} (пряма)`
      : `Пряма лінія (${cardinal})`;

  return {
    id: 'route-offline',
    mode,
    isOfflineFallback: true,
    distanceMeters: totalDist,
    bearingDegrees: deg,
    cardinalDirection: cardinal,
    summary,
    geometry: {
      type: 'LineString',
      coordinates: chain.map((p) => [p.lon, p.lat]),
    },
    steps: [],
  };
}

// побудова маршруту (valhalla -> osrm -> офлайн-пряма) із простими українськими описами
export async function fetchRoutes(
  from: MapPoint,
  to: MapPoint,
  mode: TravelMode,
  notablePois: NotablePoi[],
  waypoints: MapPoint[] = [],
  signal?: AbortSignal,
): Promise<RouteResult[]> {
  if (!navigator.onLine) {
    return [buildOfflineRoute(from, to, mode, waypoints)];
  }

  const firstTarget = waypoints[0] ?? to;
  const deg = Math.round(bearingDegrees(from.lat, from.lon, firstTarget.lat, firstTarget.lon));

  // 1. основний рушій — valhalla (точний снаппінг на мостах/розділених дорогах і живі альтернативи)
  let trips = await queryValhalla(from, to, mode, waypoints, true, signal);
  if (!trips && waypoints.length > 0 && mode === 'driving') {
    // м'яка повторна спроба без обмеження класу дороги (наприклад, для лісових чи дачних доріг)
    trips = await queryValhalla(from, to, mode, waypoints, false, signal);
  }

  let parsedRoutes: RouteResult[] | null = null;
  if (trips && trips.length > 0) {
    parsedRoutes = trips.map((trip, idx) => parseValhallaTrip(trip, `val-${idx}`, mode, deg));
  } else {
    // 2. резервний рушій — osrm
    parsedRoutes = await queryOsrmFallback(from, to, mode, waypoints, deg, signal);
  }

  if (!parsedRoutes || parsedRoutes.length === 0) {
    return [buildOfflineRoute(from, to, mode, waypoints)];
  }

  parsedRoutes.sort(
    (a, b) =>
      (a.durationSeconds ?? Infinity) - (b.durationSeconds ?? Infinity) ||
      a.distanceMeters - b.distanceMeters,
  );

  const topRoutes = parsedRoutes.slice(0, 3);

  // коли користувач явно вказав проміжні точки — чітко показуємо їх в описі маршруту
  if (waypoints.length > 0) {
    const waypointLabel = waypoints.map((w) => w.name).slice(0, 3).join(' і ');
    return topRoutes.map((route) => ({
      ...route,
      summary: `Через ${waypointLabel}`,
    }));
  }

  return describeRoutes(topRoutes, notablePois);
}
