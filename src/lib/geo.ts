// радіус землі у метрах
const EARTH_RADIUS_M = 6371000;

// межі києва для валідації та nominatim
export const KYIV_CENTER: [number, number] = [30.5234, 50.4501];
export const KYIV_BOUNDS = {
  south: 50.21,
  west: 30.23,
  north: 50.59,
  east: 30.82,
};

// відстань між двома точками за формулою гаверсинуса у метрах
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

// початковий азимут у градусах від 0 до 360
export function bearingDegrees(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);
  const dLon = toRad(lon2 - lon1);

  const y = Math.sin(dLon) * Math.cos(rLat2);
  const x =
    Math.cos(rLat1) * Math.sin(rLat2) -
    Math.sin(rLat1) * Math.cos(rLat2) * Math.cos(dLon);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

// перетворення градусів азимута на українську сторону світу
export function bearingToUkrainian(degrees: number): string {
  const dirs = [
    'Пн',
    'Пн-Сх',
    'Сх',
    'Пд-Сх',
    'Пд',
    'Пд-Зх',
    'Зх',
    'Пн-Зх',
  ];
  const index = Math.round(((degrees % 360) / 45)) % 8;
  return dirs[index];
}

// форматування відстані у метри або кілометри
export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.max(1, Math.round(meters))} м`;
  }
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} км` : `${Math.round(km)} км`;
}

// форматування тривалості маршруту
export function formatDuration(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) {
    return `${mins} хв`;
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hours} год ${rem} хв` : `${hours} год`;
}

// форматування координат для компактного виводу
export function formatCoords(lat: number, lon: number): string {
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

// азимут напрямку руху вздовж початкової ділянки маршруту (~120 м уперед)
export function computeRouteHeading(
  coordinates: [number, number][],
  fallbackFrom: { lat: number; lon: number },
  fallbackTo: { lat: number; lon: number },
): number {
  if (coordinates.length < 2) {
    return Math.round(
      bearingDegrees(fallbackFrom.lat, fallbackFrom.lon, fallbackTo.lat, fallbackTo.lon),
    );
  }

  const [startLon, startLat] = coordinates[0];
  let traveled = 0;

  for (let i = 1; i < coordinates.length; i += 1) {
    const [prevLon, prevLat] = coordinates[i - 1];
    const [lon, lat] = coordinates[i];
    traveled += haversineMeters(prevLat, prevLon, lat, lon);
    if (traveled >= 120 || i === coordinates.length - 1) {
      return Math.round(bearingDegrees(startLat, startLon, lat, lon));
    }
  }

  return Math.round(
    bearingDegrees(fallbackFrom.lat, fallbackFrom.lon, fallbackTo.lat, fallbackTo.lon),
  );
}

// наближена відстань у метрах від точки до одного відрізка лінії
export function pointToSegmentMeters(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number,
): number {
  const cosLat = Math.cos(pLat * (Math.PI / 180));
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * cosLat;

  const ax = (aLon - pLon) * mPerDegLon;
  const ay = (aLat - pLat) * mPerDegLat;
  const bx = (bLon - pLon) * mPerDegLon;
  const by = (bLat - pLat) * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(ax, ay);

  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// межі прямокутника навколо полілінії для швидкого відсікання далеких точок
export interface PolylineBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export function computePolylineBounds(coords: [number, number][]): PolylineBounds {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const [lon, lat] of coords) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  return { minLat, maxLat, minLon, maxLon };
}

// мінімальна відстань у метрах від точки до маршруту (полілінії [lon, lat][])
export function distanceToPolylineMeters(
  lat: number,
  lon: number,
  coords: [number, number][],
  bounds?: PolylineBounds,
  maxDistanceMeters?: number,
): number {
  if (coords.length === 0) return Infinity;
  if (coords.length === 1) {
    return haversineMeters(lat, lon, coords[0][1], coords[0][0]);
  }

  // швидка перевірка по bbox перед обходом усіх відрізків маршруту
  if (bounds && maxDistanceMeters !== undefined) {
    const padLat = maxDistanceMeters / 110500 + 0.0003;
    const padLon = maxDistanceMeters / 69500 + 0.0005;
    if (
      lat < bounds.minLat - padLat ||
      lat > bounds.maxLat + padLat ||
      lon < bounds.minLon - padLon ||
      lon > bounds.maxLon + padLon
    ) {
      return Infinity;
    }
  }

  let best = Infinity;
  for (let i = 1; i < coords.length; i += 1) {
    const d = pointToSegmentMeters(
      lat,
      lon,
      coords[i - 1][1],
      coords[i - 1][0],
      coords[i][1],
      coords[i][0],
    );
    if (d < best) {
      best = d;
      if (best <= 25) break;
    }
  }

  return best;
}
