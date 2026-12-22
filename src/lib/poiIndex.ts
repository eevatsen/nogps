import Fuse from 'fuse.js';
import type { DestinationCandidate, PoiCategory, PoiRecord, RawPoi } from '../types';
import { KYIV_BRIDGE_POIS } from './kyivBridges';
import {
  expandQueryVariants,
  normalizeText,
  resolveBrandAliases,
  stripCategoryPrefix,
  transliterateCyrToLat,
} from './textNormalize';

// група однотипних точок однієї мережі або закладу для швидкого пошуку
interface PoiGroup {
  key: string;
  displayName: string;
  category?: PoiCategory;
  alt: string;
  latKey: string;
  pois: PoiRecord[];
}

export interface LandmarkMatch {
  poi: PoiRecord;
  score: number;
}

// прибираємо номер відділення чи поштомата для групування мережевих закладів
function makeGroupKey(normName: string, normBrand: string): string {
  if (normBrand && normBrand.length >= 2) {
    return stripCategoryPrefix(normBrand) || normBrand;
  }
  const stripped = stripCategoryPrefix(normName)
    .replace(/\s*(?:№|#|відділення|поштомат)\s*\d+.*$/i, '')
    .replace(/\s+\d+$/, '')
    .trim();
  return stripped || normName;
}

// клієнтський офлайн-індекс орієнтирів києва на базі fuse.js
export class PoiIndex {
  readonly pois: PoiRecord[];
  private readonly groups: PoiGroup[];
  private readonly exactIndex: Map<string, PoiGroup[]>;
  private readonly groupFuse: Fuse<PoiGroup>;

  constructor(rawPois: RawPoi[]) {
    const combinedRaw = [...KYIV_BRIDGE_POIS, ...rawPois];
    this.pois = combinedRaw.map((raw, id) => {
      const normName = normalizeText(raw.n);
      const normBrand = raw.b ? normalizeText(raw.b) : '';
      const normStreet = raw.st ? normalizeText(raw.st) : '';
      return {
        ...raw,
        id,
        normName,
        normBrand,
        normStreet,
        searchText: normName,
      };
    });

    // об'єднуємо філії мереж у групи, щоб fuse не обрізав результати по ліміту
    const groupMap = new Map<
      string,
      {
        displayName: string;
        category?: PoiCategory;
        alts: Set<string>;
        pois: PoiRecord[];
      }
    >();

    for (const poi of this.pois) {
      const key = makeGroupKey(poi.normName, poi.normBrand);
      let entry = groupMap.get(key);
      if (!entry) {
        entry = {
          displayName: poi.b || poi.n,
          category: poi.c,
          alts: new Set<string>(),
          pois: [],
        };
        groupMap.set(key, entry);
      }
      entry.pois.push(poi);

      if (poi.normName !== key) {
        entry.alts.add(poi.normName);
      }
      if (poi.a) {
        for (const piece of poi.a.split('|')) {
          const normAlt = normalizeText(piece);
          if (normAlt && normAlt !== key) {
            entry.alts.add(normAlt);
          }
        }
      }
    }

    this.exactIndex = new Map<string, PoiGroup[]>();
    const addExact = (term: string, group: PoiGroup) => {
      if (!term || term.length < 2) return;
      let bucket = this.exactIndex.get(term);
      if (!bucket) {
        bucket = [];
        this.exactIndex.set(term, bucket);
      }
      if (!bucket.includes(group)) {
        bucket.push(group);
      }
    };

    this.groups = Array.from(groupMap.entries()).map(([key, entry]) => {
      const altList = Array.from(entry.alts).slice(0, 6);
      const group: PoiGroup = {
        key,
        displayName: entry.displayName,
        category: entry.category,
        alt: altList.join(' | '),
        latKey: /[а-яіїєґ]/i.test(key) ? transliterateCyrToLat(key) : key,
        pois: entry.pois,
      };

      // індексуємо точні ключі, альтернативні назви та відомі брендові синоніми
      addExact(key, group);
      for (const alias of resolveBrandAliases(key)) {
        addExact(alias, group);
      }
      for (const alt of altList) {
        addExact(alt, group);
        const strippedAlt = stripCategoryPrefix(alt);
        if (strippedAlt) addExact(strippedAlt, group);
        for (const alias of resolveBrandAliases(alt)) {
          addExact(alias, group);
        }
      }

      return group;
    });

    this.groupFuse = new Fuse(this.groups, {
      keys: [
        { name: 'key', weight: 0.5 },
        { name: 'alt', weight: 0.35 },
        { name: 'latKey', weight: 0.15 },
      ],
      includeScore: true,
      ignoreLocation: true,
      threshold: 0.34,
      minMatchCharLength: 2,
    });
  }

  // пошук усіх локацій-кандидатів для одного орієнтира (з пробаченням одруківок)
  findLandmarkCandidates(rawQuery: string): LandmarkMatch[] {
    const norm = normalizeText(rawQuery);
    if (norm.length < 2) return [];

    const variants = expandQueryVariants(rawQuery);
    const bestByGroup = new Map<PoiGroup, number>();

    // миттєвий пошук по точному та синонімічному хеш-індексу
    for (const variant of variants) {
      const exactGroups = this.exactIndex.get(variant);
      if (exactGroups) {
        for (const group of exactGroups) {
          bestByGroup.set(group, 0);
        }
      }
    }

    // швидкий префіксний/підрядковий пошук для багатослівних назв і станцій метро
    const stripped = stripCategoryPrefix(norm) || norm;
    if (bestByGroup.size === 0 && stripped.length >= 3) {
      for (const group of this.groups) {
        if (group.key.startsWith(stripped) || group.key.includes(` ${stripped}`)) {
          const prev = bestByGroup.get(group) ?? 1;
          if (0.05 < prev) bestByGroup.set(group, 0.05);
        } else if (group.alt && group.alt.includes(stripped)) {
          const prev = bestByGroup.get(group) ?? 1;
          if (0.08 < prev) bestByGroup.set(group, 0.08);
        }
      }
    }

    // якщо точного збігу немає, запускаємо нечіткий пошук через fuse.js
    if (bestByGroup.size === 0) {
      const fuseResults = this.groupFuse.search(stripped, { limit: 25 });
      for (const res of fuseResults) {
        const score = res.score ?? 1;
        const prev = bestByGroup.get(res.item) ?? 1;
        if (score < prev) bestByGroup.set(res.item, score);
      }

      // додаткова спроба транслітерацією, якщо кириличний запит не дав хорошого результату
      if (
        (bestByGroup.size === 0 || Math.min(...bestByGroup.values()) > 0.24) &&
        /[а-яіїєґ]/i.test(stripped)
      ) {
        const latQuery = transliterateCyrToLat(stripped);
        const latResults = this.groupFuse.search(latQuery, { limit: 20 });
        for (const res of latResults) {
          const score = (res.score ?? 1) + 0.03;
          const prev = bestByGroup.get(res.item) ?? 1;
          if (score < prev) bestByGroup.set(res.item, score);
        }
      }
    }

    const sortedGroups = Array.from(bestByGroup.entries()).sort((a, b) => a[1] - b[1]);
    if (sortedGroups.length === 0) return [];

    const topScore = sortedGroups[0][1];
    const cutoff = Math.min(0.36, topScore + 0.14);

    // перевіряємо, чи запит містить номер або вулицю для звуження мережі
    const queryTokens = norm.split(' ').filter((t) => t.length >= 2);
    const numberTokens = queryTokens.filter((t) => /^\d+$/.test(t));

    const matchedById = new Map<number, LandmarkMatch>();
    let selectedGroupCount = 0;

    for (const [group, score] of sortedGroups) {
      if (score > cutoff && selectedGroupCount >= 1) break;
      if (selectedGroupCount >= 18) break;
      selectedGroupCount += 1;

      for (const poi of group.pois) {
        let adjustedScore = score;
        if (numberTokens.length > 0) {
          const hasNum = numberTokens.some(
            (num) => poi.normName.includes(num) || poi.normStreet.includes(num),
          );
          if (hasNum) adjustedScore = Math.max(0, adjustedScore - 0.1);
        }

        const existing = matchedById.get(poi.id);
        if (!existing || adjustedScore < existing.score) {
          matchedById.set(poi.id, { poi, score: adjustedScore });
        }
      }
    }

    let matches = Array.from(matchedById.values());

    // якщо користувач уточнив вулицю чи номер у назві, віддаємо пріоритет таким точкам
    if (queryTokens.length >= 2 && matches.length > 10) {
      const refined = matches.filter((m) => {
        const extraHits = queryTokens.filter(
          (tok) => m.poi.normStreet.includes(tok) || m.poi.normName.includes(tok),
        );
        return extraHits.length >= 2;
      });
      if (refined.length > 0) {
        matches = refined;
      }
    }

    matches.sort((a, b) => a.score - b.score);
    return matches;
  }

  // локальний пошук пункту призначення ("куди їдемо")
  searchDestinations(rawQuery: string, limit = 12): DestinationCandidate[] {
    const norm = normalizeText(rawQuery);
    if (norm.length < 2) return [];

    const tokens = norm.split(' ').filter((t) => t.length >= 2);
    const matches = this.findLandmarkCandidates(rawQuery);

    // добираємо також збіги за назвою вулиці, якщо інтернет відсутній
    const streetMatches: LandmarkMatch[] = [];
    if (matches.length < limit) {
      for (const poi of this.pois) {
        if (!poi.normStreet) continue;
        if (tokens.every((t) => poi.normStreet.includes(t) || poi.normName.includes(t))) {
          streetMatches.push({ poi, score: 0.22 });
          if (streetMatches.length >= limit * 2) break;
        }
      }
    }

    const merged = new Map<number, LandmarkMatch>();
    for (const item of [...matches, ...streetMatches]) {
      const existing = merged.get(item.poi.id);
      if (!existing || item.score < existing.score) {
        merged.set(item.poi.id, item);
      }
    }

    // віддаємо легкий пріоритет метро, паркам і пам'яткам при рівному збігу
    const categoryBonus = (c?: PoiCategory) => {
      if (c === 'm') return -0.05;
      if (c === 'l' || c === 'p') return -0.03;
      return 0;
    };

    const ranked = Array.from(merged.values()).sort((a, b) => {
      const aStreetBoost = a.poi.st ? -0.01 : 0;
      const bStreetBoost = b.poi.st ? -0.01 : 0;
      const aTotal = a.score + categoryBonus(a.poi.c) + aStreetBoost;
      const bTotal = b.score + categoryBonus(b.poi.c) + bStreetBoost;
      return aTotal - bTotal;
    });

    const result: DestinationCandidate[] = [];
    const seenLabel = new Set<string>();

    for (const { poi } of ranked) {
      const dedupeKey = `${poi.normName}|${poi.normStreet}|${poi.la.toFixed(3)},${poi.lo.toFixed(3)}`;
      if (seenLabel.has(dedupeKey)) continue;
      seenLabel.add(dedupeKey);

      result.push({
        id: `poi-${poi.id}`,
        name: poi.n,
        subtitle: poi.st || (poi.b && poi.b !== poi.n ? poi.b : undefined),
        lat: poi.la,
        lon: poi.lo,
        category: poi.c,
        source: 'poi',
      });
      if (result.length >= limit) break;
    }

    return result;
  }
}
