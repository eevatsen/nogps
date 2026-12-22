// категорія орієнтира у компактній базі
export type PoiCategory = 's' | 'a' | 'm' | 'p' | 'l';

// компактний запис закладу чи орієнтира з public/kyiv-pois.json
export interface RawPoi {
  n: string;
  b?: string;
  a?: string;
  c?: PoiCategory;
  la: number;
  lo: number;
  st?: string;
}

// проіндексований орієнтир у пам'яті застосунку
export interface PoiRecord extends RawPoi {
  id: number;
  normName: string;
  normBrand: string;
  normStreet: string;
  searchText: string;
}

// географічна точка з назвою для старту чи фінішу
export interface MapPoint {
  name: string;
  lat: number;
  lon: number;
  street?: string;
  source?: 'poi' | 'nominatim' | 'map' | 'cluster' | 'saved';
}

// збережене або нещодавнє місце призначення
export interface SavedPlace extends MapPoint {
  id: string;
  slot?: 'home' | 'work' | 'favorite';
  createdAt: number;
}

// знайдений кластер перетину орієнтирів
export interface LandmarkCluster {
  id: string;
  lat: number;
  lon: number;
  spreadMeters: number;
  score: number;
  street?: string;
  pois: PoiRecord[];
}

// режим побудови маршруту
export type TravelMode = 'driving' | 'foot';

// один крок навігації по маршруту
export interface RouteStep {
  id: string;
  instruction: string;
  street: string;
  distanceMeters: number;
  durationSeconds: number;
  maneuverType: string;
  modifier?: string;
  location: [number, number];
}

// побудований маршрут або офлайн-пряма
export interface RouteResult {
  id: string;
  mode: TravelMode;
  isOfflineFallback: boolean;
  distanceMeters: number;
  durationSeconds?: number;
  bearingDegrees: number;
  cardinalDirection: string;
  summary: string;
  osrmSummary?: string;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  steps: RouteStep[];
}

// результат пошуку пункту призначення
export interface DestinationCandidate {
  id: string;
  name: string;
  subtitle?: string;
  lat: number;
  lon: number;
  category?: PoiCategory;
  source: 'poi' | 'nominatim';
}
