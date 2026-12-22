import type { LandmarkCluster, PoiRecord } from '../types';
import { haversineMeters } from './geo';
import type { LandmarkMatch, PoiIndex } from './poiIndex';

export interface TriangulationOutput {
  clusters: LandmarkCluster[];
  missingQueries: string[];
  radiusMeters: number;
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
function dedupeClusters(raw: LandmarkCluster[], mergeRadiusMeters = 120, maxResults = 20): LandmarkCluster[] {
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

// алгоритм пошуку перетинів 1-3 орієнтирів у заданому радіусі
export function triangulateLandmarks(
  queries: string[],
  index: PoiIndex,
  radiusMeters = 250,
): TriangulationOutput {
  const cleanQueries = queries.map((q) => q.trim()).filter((q) => q.length >= 2).slice(0, 3);
  if (cleanQueries.length === 0) {
    return { clusters: [], missingQueries: [], radiusMeters };
  }

  const candidateLists: LandmarkMatch[][] = [];
  const missingQueries: string[] = [];

  for (const query of cleanQueries) {
    const list = index.findLandmarkCandidates(query);
    if (list.length === 0) {
      missingQueries.push(query);
    }
    candidateLists.push(list);
  }

  if (missingQueries.length > 0) {
    return { clusters: [], missingQueries, radiusMeters };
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
  };
}
