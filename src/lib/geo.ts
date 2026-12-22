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
