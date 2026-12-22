import type { PoiRecord, RouteResult } from '../types';
import { haversineMeters } from './geo';

// ключові впізнавані заклади, трц і великі мережі для простого опису маршруту
const MAJOR_LANDMARK_PATTERNS: Array<{ pattern: RegExp; label?: string; priority: number }> = [
  { pattern: /мегамаркет|megamarket/i, label: 'МегаМаркет', priority: 10 },
  { pattern: /ультрамаркет|ultramarket/i, label: 'УльтраМаркет', priority: 10 },
  { pattern: /оушен плаза|ocean plaza/i, label: 'Ocean Plaza', priority: 10 },
  { pattern: /гулівер|gulliver/i, label: 'Гулівер', priority: 10 },
  { pattern: /рівер мол|river mall/i, label: 'River Mall', priority: 10 },
  { pattern: /блокбастер|blockbuster/i, label: 'Блокбастер', priority: 10 },
  { pattern: /скаймол|skymall|sky mall/i, label: 'SkyMall', priority: 10 },
  { pattern: /лавіна|lavina/i, label: 'Lavina Mall', priority: 10 },
  { pattern: /республіка|respublika/i, label: 'Respublika', priority: 10 },
  { pattern: /дрім таун|dream town|dream berry|dream yellow/i, label: 'Dream', priority: 10 },
  { pattern: /космополіт|cosmopolite/i, label: 'Космополіт', priority: 9 },
  { pattern: /ретровіль|retroville/i, label: 'Retroville', priority: 9 },
  { pattern: /проспект|prospekt/i, priority: 9 },
  { pattern: /цум|tsum/i, label: 'ЦУМ', priority: 9 },
  { pattern: /глобус|globus/i, label: 'Глобус', priority: 9 },
  { pattern: /піраміда|piramida/i, label: 'Піраміда', priority: 9 },
  { pattern: /аладін|aladdin/i, label: 'Аладін', priority: 9 },
  { pattern: /смарт плаза|smart plaza/i, label: 'Smart Plaza', priority: 9 },
  { pattern: /епіцентр|epicentr/i, label: 'Епіцентр', priority: 9 },
  { pattern: /ашан|auchan/i, label: 'Ашан', priority: 9 },
  { pattern: /новус|novus/i, label: 'Novus', priority: 8 },
  { pattern: /сільпо|silpo/i, label: 'Сільпо', priority: 7 },
  { pattern: /велмарт|velmart/i, label: 'Велмарт', priority: 8 },
  { pattern: /mcdonald|макдональд/i, label: "McDonald's", priority: 7 },
  { pattern: /окко|okko/i, label: 'ОККО', priority: 6 },
  { pattern: /wog|вог/i, label: 'WOG', priority: 6 },
  { pattern: /socar|сокар/i, label: 'SOCAR', priority: 6 },
];

export interface NotablePoi {
  label: string;
  lat: number;
  lon: number;
  priority: number;
  kind: 'landmark' | 'metro' | 'park';
}

interface AnchorCandidate {
  label: string;
  key: string;
  priority: number;
  kind: 'bridge' | 'street' | 'landmark' | 'metro' | 'park';
}

// скорочуємо офіційні назви мостів і вулиць до простих побутових
export function simplifyRoadName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // пропускаємо технічні індекси міжнародних/державних трас типу e 40 або м-01
  if (/^(?:[EMHРНТМP]\s*-?\s*\d{1,3})$/i.test(trimmed)) return '';

  if (/північний\s+міст|московський\s+міст/i.test(trimmed)) return 'Північний міст';
  if (/подільськ.*мост/i.test(trimmed)) return 'Подільський міст';
  if (/дарницьк.*міст/i.test(trimmed)) return 'Дарницький міст';
  if (/міст\s+метро/i.test(trimmed)) return 'Міст Метро';
  if (/міст\s+(?:імені\s+)?(?:є\.\s*о\.\s*)?патона/i.test(trimmed)) return 'Міст Патона';
  if (/південний\s+міст/i.test(trimmed)) return 'Південний міст';
  if (/гаванський\s+міст/i.test(trimmed)) return 'Гаванський міст';
  if (/русан.*міст/i.test(trimmed)) return 'Русанівський міст';

  return trimmed
    .replace(/^набережно-рибальська\s+дорога/i, 'Набережно-Рибальська')
    .replace(/^вулиця\s+/i, 'вул. ')
    .replace(/\s+вулиця$/i, '')
    .replace(/^проспект\s+/i, 'просп. ')
    .replace(/\s+проспект$/i, '')
    .replace(/^бульвар\s+/i, 'бул. ')
    .replace(/\s+бульвар$/i, '')
    .replace(/^провулок\s+/i, 'пров. ')
    .replace(/^площа\s+/i, 'пл. ')
    .replace(/^набережне\s+шосе/i, 'Набережне шосе')
    .trim();
}

// відбираємо з бази компактний набір помітних орієнтирів для опису маршрутів
export function extractNotablePois(pois: PoiRecord[]): NotablePoi[] {
  const result: NotablePoi[] = [];

  for (const poi of pois) {
    if (poi.c === 'm') {
      // станції метро — чудові впізнавані орієнтири
      const cleanName = poi.n.replace(/^метро\s+/i, 'м. ');
      result.push({
        label: cleanName,
        lat: poi.la,
        lon: poi.lo,
        priority: 9,
        kind: 'metro',
      });
      continue;
    }

    if (poi.c === 'p' && poi.n.length <= 28) {
      result.push({
        label: poi.n,
        lat: poi.la,
        lon: poi.lo,
        priority: 8,
        kind: 'park',
      });
      continue;
    }

    const full = `${poi.n} ${poi.b || ''}`;
    for (const rule of MAJOR_LANDMARK_PATTERNS) {
      if (rule.pattern.test(full)) {
        // для великих трц і супермаркетів беремо коротку зрозумілу назву
        const label = rule.label || poi.n;
        result.push({
          label,
          lat: poi.la,
          lon: poi.lo,
          priority: rule.priority,
          kind: 'landmark',
        });
        break;
      }
    }
  }

  return result;
}

// рівномірно відбираємо точки вздовж маршруту, пропускаючи самий старт і фініш
function sampleRouteMiddle(coords: [number, number][], stepMeters = 280): [number, number][] {
  if (coords.length < 2) return [];

  let totalLength = 0;
  for (let i = 1; i < coords.length; i += 1) {
    totalLength += haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
  }

  const edgeSkip = Math.min(220, totalLength * 0.14);
  const samples: [number, number][] = [];
  let acc = 0;
  let lastSampleDist = -stepMeters;

  for (let i = 1; i < coords.length; i += 1) {
    const seg = haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    acc += seg;
    if (acc < edgeSkip || acc > totalLength - edgeSkip) continue;

    if (acc - lastSampleDist >= stepMeters) {
      samples.push(coords[i]);
      lastSampleDist = acc;
    }
  }

  if (samples.length === 0 && coords.length >= 2) {
    samples.push(coords[Math.floor(coords.length / 2)]);
  }

  return samples;
}

// наближена відстань у метрах від точки до відрізка лінії маршруту
function pointToSegmentMeters(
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

// збираємо кандидатів-якорів (мости, головні дороги та помітні заклади) для одного маршруту
function collectAnchorsForRoute(route: RouteResult, notablePois: NotablePoi[]): AnchorCandidate[] {
  const anchors = new Map<string, AnchorCandidate>();

  const put = (candidate: AnchorCandidate) => {
    const existing = anchors.get(candidate.key);
    if (!existing || candidate.priority > existing.priority) {
      anchors.set(candidate.key, candidate);
    }
  };

  // визначаємо київські мости за точною відстанню до кожного відрізка маршруту
  const coords = route.geometry.coordinates;
  if (coords.length >= 2) {
    const bridgeChecks: Array<{ name: string; lat: number; lon: number }> = [
      { name: 'Північний міст', lat: 50.49069, lon: 30.53589 },
      { name: 'Подільський міст', lat: 50.47275, lon: 30.53515 },
      { name: 'Гаванський міст', lat: 50.46928, lon: 30.52731 },
      { name: 'Міст Метро', lat: 50.44265, lon: 30.56443 },
      { name: 'Міст Патона', lat: 50.42727, lon: 30.58204 },
      { name: 'Дарницький міст', lat: 50.41522, lon: 30.58406 },
      { name: 'Південний міст', lat: 50.39751, lon: 30.57242 },
    ];
    for (const b of bridgeChecks) {
      for (let i = 1; i < coords.length; i += 1) {
        const d = pointToSegmentMeters(
          b.lat,
          b.lon,
          coords[i - 1][1],
          coords[i - 1][0],
          coords[i][1],
          coords[i][0],
        );
        if (d <= 120) {
          put({
            label: b.name,
            key: b.name.toLowerCase(),
            priority: 18,
            kind: 'bridge',
          });
          break;
        }
      }
    }
  }

  // аналізуємо дороги та мости з кроків маршруту
  const roadDistances = new Map<string, number>();
  for (const step of route.steps) {
    if (!step.street) continue;
    const simple = simplifyRoadName(step.street);
    if (!simple) continue;
    roadDistances.set(simple, (roadDistances.get(simple) ?? 0) + step.distanceMeters);
  }

  const sortedRoads = Array.from(roadDistances.entries()).sort((a, b) => b[1] - a[1]);

  for (const [name, dist] of sortedRoads) {
    const isBridge = /міст/i.test(name);
    if (!isBridge && dist < 240) continue;

    put({
      label: name,
      key: name.toLowerCase(),
      priority: isBridge ? 18 : Math.min(11, 5 + dist / 450),
      kind: isBridge ? 'bridge' : 'street',
    });
  }

  // додаємо помітні орієнтири (трц, супермаркети, метро, парки) вздовж лінії маршруту
  const samples = sampleRouteMiddle(route.geometry.coordinates, 260);
  if (samples.length > 0 && notablePois.length > 0) {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const [lon, lat] of samples) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }

    const padLat = 0.0022;
    const padLon = 0.0032;
    const startPt = coords[0];
    const endPt = coords[coords.length - 1];

    for (const poi of notablePois) {
      if (
        poi.lat < minLat - padLat ||
        poi.lat > maxLat + padLat ||
        poi.lon < minLon - padLon ||
        poi.lon > maxLon + padLon
      ) {
        continue;
      }

      // пропускаємо заклади біля самого старту чи фінішу, щоб не дублювати кінцеві точки
      if (
        (startPt && haversineMeters(startPt[1], startPt[0], poi.lat, poi.lon) < 350) ||
        (endPt && haversineMeters(endPt[1], endPt[0], poi.lat, poi.lon) < 350)
      ) {
        continue;
      }

      let bestDist = Infinity;
      for (const [lon, lat] of samples) {
        const d = haversineMeters(lat, lon, poi.lat, poi.lon);
        if (d < bestDist) bestDist = d;
        if (bestDist < 80) break;
      }

      if (bestDist <= 190) {
        const key = poi.label.toLowerCase();
        // ближчі до дороги великі об'єкти отримують вищий пріоритет
        const proximityBonus = bestDist <= 90 ? 1.5 : 0;
        put({
          label: poi.label,
          key,
          priority: poi.priority + proximityBonus,
          kind: poi.kind,
        });
      }
    }
  }

  return Array.from(anchors.values());
}

// формуємо прості й відмінні українські описи для списку альтернативних маршрутів
export function describeRoutes(routes: RouteResult[], notablePois: NotablePoi[]): RouteResult[] {
  if (routes.length === 0) return routes;

  const anchorLists = routes.map((r) =>
    r.isOfflineFallback ? [] : collectAnchorsForRoute(r, notablePois),
  );

  // рахуємо, на скількох маршрутах трапляється кожен якір, щоб підсвічувати відмінності
  const freq = new Map<string, number>();
  for (const list of anchorLists) {
    for (const a of list) {
      freq.set(a.key, (freq.get(a.key) ?? 0) + 1);
    }
  }

  const usedSummaries = new Set<string>();

  return routes.map((route, idx) => {
    if (route.isOfflineFallback) {
      return {
        ...route,
        summary: `Пряма лінія (${route.cardinalDirection})`,
      };
    }

    const candidates = anchorLists[idx].map((a) => {
      const isUnique = routes.length > 1 && (freq.get(a.key) ?? 1) === 1;
      return {
        ...a,
        effectiveScore: a.priority + (isUnique ? 6 : 0),
      };
    });

    candidates.sort((a, b) => b.effectiveScore - a.effectiveScore);

    // обираємо першим найкращий міст/дорогу або орієнтир, а другим — контрастний тип (наприклад, міст + заклад)
    const first = candidates[0];
    let second: (typeof candidates)[number] | undefined;

    if (first) {
      const firstIsRoad = first.kind === 'bridge' || first.kind === 'street';
      // надаємо перевагу парі "міст/вулиця + відомий заклад/метро"
      second = candidates.find(
        (c) =>
          c.key !== first.key &&
          (firstIsRoad
            ? c.kind === 'landmark' || c.kind === 'metro' || c.kind === 'park'
            : c.kind === 'bridge' || c.kind === 'street' || c.kind === 'landmark'),
      );
      if (!second) {
        second = candidates.find((c) => c.key !== first.key);
      }
    }

    let summary = '';
    if (first && second) {
      summary = `${first.label} і ${second.label}`;
    } else if (first) {
      summary = first.label;
    } else if (route.osrmSummary) {
      const parts = route.osrmSummary
        .split(',')
        .map((s) => simplifyRoadName(s))
        .filter(Boolean)
        .slice(0, 2);
      summary = parts.join(' і ');
    }

    if (!summary) {
      summary = route.mode === 'foot' ? `Піший маршрут ${idx + 1}` : `Маршрут ${idx + 1}`;
    }

    // якщо два маршрути випадково отримали однакову назву, додаємо третій унікальний якір
    if (usedSummaries.has(summary.toLowerCase())) {
      const extra = candidates.find(
        (c) =>
          c.key !== first?.key &&
          c.key !== second?.key &&
          (freq.get(c.key) ?? 1) === 1,
      );
      if (extra) {
        summary = `${first?.label || summary} і ${extra.label}`;
      }
    }

    usedSummaries.add(summary.toLowerCase());
    return {
      ...route,
      summary,
    };
  });
}
