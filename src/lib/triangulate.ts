import type { LandmarkCluster, PoiRecord } from '../types';
import {
  computePolylineBounds,
  distanceToPolylineMeters,
  haversineMeters,
} from './geo';
import type { LandmarkMatch, PoiIndex } from './poiIndex';

export interface RouteCorridorFilter {
  coordinates: [number, number][];
  corridorMeters?: number;
}

export interface TriangulationOutput {
  clusters: LandmarkCluster[];
  missingQueries: string[];
  radiusMeters: number;
  filteredOutByRoute: boolean;
}

// опційний результат підсвітки точок на карті під час набору тексту
export interface LiveLandmarkHighlight {
  id: string;
  name: string;
  street?: string;
  lat: number;
  lon: number;
  routeDistanceMeters?: number;
  pois: PoiRecord[];
}

// грубі пороги по широті/довготі для відсікання далеких пар до виклику гаверсинуса
function degreeThresholds(radiusMeters: number) {
  return {
    dLat: radiusMeters / 110500 + 0.0002,
    dLon: radiusMeters / 69500 + 0.0003,
  };
}

// збираємо зрозумілу назву вулиці або перехрестя з точок кластера
function summarizeClusterStreet(pois: PoiRecord[]): string | undefined {
  const streets: string[] = [];
  const seenBase = new Set<string>();

  for (const poi of pois) {
    if (!poi.st) continue;
    const base = poi.st.split(',')[0].trim().toLowerCase();
    if (!seenBase.has(base)) {
      seenBase.add(base);
      streets.push(poi.st);
    }
    if (streets.length >= 2) break;
  }

  return streets.length > 0 ? streets.join(' / ') : undefined;
}

// об'єднуємо майже ідентичні кластери в межах одного кварталу
function dedupeClusters(
  raw: LandmarkCluster[],
  mergeRadiusMeters = 120,
  maxResults = 20,
): LandmarkCluster[] {
  raw.sort((a, b) => a.score - b.score || a.spreadMeters - b.spreadMeters);
  const kept: LandmarkCluster[] = [];

  for (const candidate of raw) {
    const duplicate = kept.some(
      (item) => haversineMeters(item.lat, item.lon, candidate.lat, candidate.lon) < mergeRadiusMeters,
    );
    if (!duplicate) {
      kept.push(candidate);
      if (kept.length >= maxResults) break;
    }
  }

  return kept;
}

// фільтруємо список кандидатів у межах коридору активного маршруту
function filterMatchesByCorridor(
  matches: LandmarkMatch[],
  corridor: RouteCorridorFilter,
): { kept: LandmarkMatch[]; hadMatchesOutside: boolean } {
  const maxDist = corridor.corridorMeters ?? 450;
  const bounds = computePolylineBounds(corridor.coordinates);
  const kept: LandmarkMatch[] = [];

  for (const match of matches) {
    const d = distanceToPolylineMeters(
      match.poi.la,
      match.poi.lo,
      corridor.coordinates,
      bounds,
      maxDist,
    );
    if (d <= maxDist) {
      // ближчі до лінії маршруту точки отримують вищий пріоритет
      kept.push({
        poi: match.poi,
        score: match.score + (d / maxDist) * 0.12,
      });
    }
  }

  kept.sort((a, b) => a.score - b.score);
  return {
    kept,
    hadMatchesOutside: kept.length === 0 && matches.length > 0,
  };
}

// алгоритм пошуку перетинів 1-3 орієнтирів (із опційним обмеженням уздовж маршруту)
export function triangulateLandmarks(
  queries: string[],
  index: PoiIndex,
  radiusMeters = 250,
  routeCorridor?: RouteCorridorFilter | null,
): TriangulationOutput {
  const cleanQueries = queries
    .map((q) => q.trim())
    .filter((q) => q.length >= 2)
    .slice(0, 3);
  if (cleanQueries.length === 0) {
    return { clusters: [], missingQueries: [], radiusMeters, filteredOutByRoute: false };
  }

  const hasCorridor = Boolean(routeCorridor && routeCorridor.coordinates.length >= 2);
  const candidateLists: LandmarkMatch[][] = [];
  const missingQueries: string[] = [];
  let filteredOutByRoute = false;

  for (const query of cleanQueries) {
    const rawList = index.findLandmarkCandidates(query);
    if (rawList.length === 0) {
      missingQueries.push(query);
      candidateLists.push([]);
      continue;
    }

    if (hasCorridor && routeCorridor) {
      const { kept, hadMatchesOutside } = filterMatchesByCorridor(rawList, routeCorridor);
      if (hadMatchesOutside) {
        filteredOutByRoute = true;
      }
      candidateLists.push(kept);
    } else {
      candidateLists.push(rawList);
    }
  }

  if (missingQueries.length > 0 || filteredOutByRoute) {
    return { clusters: [], missingQueries, radiusMeters, filteredOutByRoute };
  }

  // випадок одного орієнтира — повертаємо найкращі унікальні точки
  if (candidateLists.length === 1) {
    const singles: LandmarkCluster[] = candidateLists[0].slice(0, 120).map((match) => ({
      id: `c-${match.poi.id}`,
      lat: match.poi.la,
      lon: match.poi.lo,
      spreadMeters: 0,
      score: match.score,
      street: match.poi.st,
      pois: [match.poi],
    }));
    return {
      clusters: dedupeClusters(singles, 85, 20),
      missingQueries: [],
      radiusMeters,
      filteredOutByRoute: false,
    };
  }

  const { dLat, dLon } = degreeThresholds(radiusMeters);

  // перетин 2 орієнтирів
  if (candidateLists.length === 2) {
    const [listA, listB] = candidateLists;
    const raw: LandmarkCluster[] = [];

    for (const a of listA) {
      for (const b of listB) {
        if (a.poi.id === b.poi.id) continue;
        if (Math.abs(a.poi.la - b.poi.la) > dLat || Math.abs(a.poi.lo - b.poi.lo) > dLon) {
          continue;
        }
        const dist = haversineMeters(a.poi.la, a.poi.lo, b.poi.la, b.poi.lo);
        if (dist <= radiusMeters) {
          const pois = [a.poi, b.poi];
          raw.push({
            id: `c-${a.poi.id}-${b.poi.id}`,
            lat: (a.poi.la + b.poi.la) / 2,
            lon: (a.poi.lo + b.poi.lo) / 2,
            spreadMeters: Math.round(dist),
            score: (a.score + b.score) / 2 + (dist / radiusMeters) * 0.14,
            street: summarizeClusterStreet(pois),
            pois,
          });
        }
      }
    }

    return {
      clusters: dedupeClusters(raw, 120, 20),
      missingQueries: [],
      radiusMeters,
      filteredOutByRoute: false,
    };
  }

  // перетин 3 орієнтирів: усі попарні відстані мають бути <= radiusMeters
  const [listA, listB, listC] = candidateLists;
  const raw: LandmarkCluster[] = [];

  for (const a of listA) {
    for (const b of listB) {
      if (a.poi.id === b.poi.id) continue;
      if (Math.abs(a.poi.la - b.poi.la) > dLat || Math.abs(a.poi.lo - b.poi.lo) > dLon) {
        continue;
      }
      const dAB = haversineMeters(a.poi.la, a.poi.lo, b.poi.la, b.poi.lo);
      if (dAB > radiusMeters) continue;

      for (const c of listC) {
        if (c.poi.id === a.poi.id || c.poi.id === b.poi.id) continue;
        if (
          Math.abs(a.poi.la - c.poi.la) > dLat ||
          Math.abs(a.poi.lo - c.poi.lo) > dLon ||
          Math.abs(b.poi.la - c.poi.la) > dLat ||
          Math.abs(b.poi.lo - c.poi.lo) > dLon
        ) {
          continue;
        }
        const dAC = haversineMeters(a.poi.la, a.poi.lo, c.poi.la, c.poi.lo);
        if (dAC > radiusMeters) continue;
        const dBC = haversineMeters(b.poi.la, b.poi.lo, c.poi.la, c.poi.lo);
        if (dBC > radiusMeters) continue;

        const spread = Math.max(dAB, dAC, dBC);
        const pois = [a.poi, b.poi, c.poi];
        raw.push({
          id: `c-${a.poi.id}-${b.poi.id}-${c.poi.id}`,
          lat: (a.poi.la + b.poi.la + c.poi.la) / 3,
          lon: (a.poi.lo + b.poi.lo + c.poi.lo) / 3,
          spreadMeters: Math.round(spread),
          score: (a.score + b.score + c.score) / 3 + (spread / radiusMeters) * 0.14,
          street: summarizeClusterStreet(pois),
          pois,
        });
      }
    }
  }

  return {
    clusters: dedupeClusters(raw, 130, 20),
    missingQueries: [],
    radiusMeters,
    filteredOutByRoute: false,
  };
}

// живий підбір точок для підсвічування на карті під час набору назв у полі "де я"
export function findLiveLandmarkHighlights(
  queries: string[],
  index: PoiIndex,
  routeCorridor?: RouteCorridorFilter | null,
  limit = 14,
): { items: LiveLandmarkHighlight[]; filteredOutByRoute: boolean } {
  const clean = queries.map((q) => q.trim()).filter((q) => q.length >= 2).slice(0, 3);
  if (clean.length === 0) {
    return { items: [], filteredOutByRoute: false };
  }

  const out = triangulateLandmarks(clean, index, 300, routeCorridor);
  const bounds =
    routeCorridor && routeCorridor.coordinates.length >= 2
      ? computePolylineBounds(routeCorridor.coordinates)
      : undefined;

  const items: LiveLandmarkHighlight[] = out.clusters.slice(0, limit).map((cluster) => {
    const routeDist =
      routeCorridor && routeCorridor.coordinates.length >= 2
        ? Math.round(
            distanceToPolylineMeters(
              cluster.lat,
              cluster.lon,
              routeCorridor.coordinates,
              bounds,
            ),
          )
        : undefined;

    return {
      id: `hl-${cluster.id}`,
      name: cluster.pois.map((p) => p.n).join(' + '),
      street: cluster.street,
      lat: cluster.lat,
      lon: cluster.lon,
      routeDistanceMeters: routeDist,
      pois: cluster.pois,
    };
  });

  return {
    items,
    filteredOutByRoute: out.filteredOutByRoute,
  };
}
