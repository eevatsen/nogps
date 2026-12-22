import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// межі києва для вибірки з overpass
const KYIV_BBOX = '50.21,30.23,50.59,30.82';

// дзеркала overpass api на випадок перевантаження
const OVERPASS_ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
];

// технічні об'єкти, які не підходять як орієнтири
const IGNORED_AMENITIES = new Set([
  'bench',
  'waste_basket',
  'waste_disposal',
  'recycling',
  'parking_space',
  'bicycle_parking',
  'drinking_water',
  'grit_bin',
  'post_box',
  'toilets',
  'vending_machine',
  'atm',
  'loading_dock',
  'hunting_stand',
  'shelter',
]);

// розбиваємо вибірку на легкі батчі, щоб уникати таймаутів overpass
const QUERY_BATCHES = [
  {
    label: 'магазини та супермаркети',
    query: `[out:json][timeout:90];
(
  node["shop"]["name"](${KYIV_BBOX});
  way["shop"]["name"](${KYIV_BBOX});
  node["shop"]["brand"](${KYIV_BBOX});
  way["shop"]["brand"](${KYIV_BBOX});
);
out center tags;`,
  },
  {
    label: 'заклади, аптеки, азс, банки, пошта',
    query: `[out:json][timeout:90];
(
  node["amenity"]["name"](${KYIV_BBOX});
  way["amenity"]["name"](${KYIV_BBOX});
  node["amenity"]["brand"](${KYIV_BBOX});
  way["amenity"]["brand"](${KYIV_BBOX});
);
out center tags;`,
  },
  {
    label: 'метро, парки, трц і памʼятки',
    query: `[out:json][timeout:90];
(
  node["railway"="station"]["name"](${KYIV_BBOX});
  way["railway"="station"]["name"](${KYIV_BBOX});
  node["station"="subway"]["name"](${KYIV_BBOX});
  way["station"="subway"]["name"](${KYIV_BBOX});
  way["leisure"="park"]["name"](${KYIV_BBOX});
  relation["leisure"="park"]["name"](${KYIV_BBOX});
  node["place"="square"]["name"](${KYIV_BBOX});
  way["place"="square"]["name"](${KYIV_BBOX});
  node["tourism"~"^(attraction|museum|hotel|gallery|viewpoint|artwork)$"]["name"](${KYIV_BBOX});
  way["tourism"~"^(attraction|museum|hotel|gallery|viewpoint|artwork)$"]["name"](${KYIV_BBOX});
  node["historic"~"^(monument|memorial|castle|fort)$"]["name"](${KYIV_BBOX});
  way["historic"~"^(monument|memorial|castle|fort)$"]["name"](${KYIV_BBOX});
  way["building"="retail"]["name"](${KYIV_BBOX});
);
out center tags;`,
  },
];

// пауза між запитами, щоб не перевищувати ліміт overpass
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// нормалізуємо текст для порівняння дублікатів
function cleanKey(value) {
  return value
    .toLowerCase()
    .replace(/['’`ʼ"«»]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// визначаємо короткий код категорії орієнтира
function detectCategory(tags) {
  if (tags.station === 'subway' || tags.railway === 'station') return 'm';
  if (tags.leisure === 'park' || tags.place === 'square') return 'p';
  if (tags.tourism || tags.historic || tags.shop === 'mall' || tags.building === 'retail') return 'l';
  if (tags.shop) return 's';
  return 'a';
}

// збираємо коротку адресу з вулиці та номера будинку
function buildStreet(tags) {
  const street = (tags['addr:street:uk'] || tags['addr:street'] || '').trim();
  const house = (tags['addr:housenumber'] || '').trim();
  if (!street) return undefined;
  const compactStreet = street
    .replace(/^вулиця\s+/i, 'вул. ')
    .replace(/^проспект\s+/i, 'просп. ')
    .replace(/^бульвар\s+/i, 'бул. ')
    .replace(/^провулок\s+/i, 'пров. ')
    .replace(/^площа\s+/i, 'пл. ');
  return house ? `${compactStreet}, ${house}` : compactStreet;
}

// витягуємо альтернативні назви з тегів osm
function buildAliases(tags, primaryName, brand) {
  const seen = new Set([cleanKey(primaryName)]);
  if (brand) seen.add(cleanKey(brand));

  const candidates = [
    tags.name,
    tags['name:uk'],
    tags['name:en'],
    tags['name:ru'],
    tags.brand,
    tags['brand:uk'],
    tags['brand:en'],
    tags['brand:ru'],
    tags.alt_name,
    tags['alt_name:uk'],
    tags.short_name,
    tags.official_name,
  ];

  const extras = [];
  for (const raw of candidates) {
    if (!raw) continue;
    for (const part of String(raw).split(';')) {
      const trimmed = part.trim();
      if (!trimmed || trimmed.length > 64) continue;
      const key = cleanKey(trimmed);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      extras.push(trimmed);
    }
  }

  return extras.length > 0 ? extras.slice(0, 4).join(' | ') : undefined;
}

// наближена відстань у метрах для швидкої дедуплікації
function approxDistanceMeters(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * 111320;
  const dLon = (lon2 - lon1) * 111320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(dLat, dLon);
}

// запит одного батчу до overpass із перебором дзеркал і повторами
async function fetchBatch(batch, preferredIndex) {
  let lastError;
  const total = OVERPASS_ENDPOINTS.length;

  for (let attempt = 0; attempt < total * 2; attempt += 1) {
    const idx = (preferredIndex + attempt) % total;
    const endpoint = OVERPASS_ENDPOINTS[idx];
    try {
      console.log(`[${batch.label}] запит до ${endpoint}...`);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 75000);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Accept: 'application/json',
          'User-Agent': 'kyiv-nogps-pwa/1.0',
        },
        body: `data=${encodeURIComponent(batch.query)}`,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const text = await response.text();
      if (!response.ok) {
        throw new Error(`http ${response.status} ${response.statusText}`);
      }
      if (!text.trim().startsWith('{')) {
        throw new Error(`некоректна відповідь (не json): ${text.slice(0, 80)}`);
      }
      const parsed = JSON.parse(text);
      const elements = Array.isArray(parsed.elements) ? parsed.elements : [];
      console.log(`[${batch.label}] отримано ${elements.length} елементів`);
      return { elements, endpointIndex: idx };
    } catch (error) {
      lastError = error;
      console.warn(`[${batch.label}] дзеркало недоступне (${endpoint}): ${error.message}`);
      await sleep(1800);
    }
  }

  throw lastError || new Error(`не вдалося завантажити батч "${batch.label}"`);
}

// формуємо компактний масив орієнтирів без дублікатів
function transformElements(elements) {
  const buckets = new Map();

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;

    // пропускаємо нерелевантні комунальні об'єкти
    if (tags.amenity && !tags.shop && IGNORED_AMENITIES.has(tags.amenity)) {
      continue;
    }

    // відсіюємо приватні парковки без зрозумілої назви
    if (tags.amenity === 'parking' && !tags.brand && !tags.shop) {
      continue;
    }

    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;

    let primaryName = (tags['name:uk'] || tags.name || tags['brand:uk'] || tags.brand || '').trim();
    if (!primaryName) continue;

    const category = detectCategory(tags);

    // для станцій метро додаємо префікс, якщо його ще немає
    if (category === 'm' && tags.station === 'subway' && !/^м\.|метро/i.test(primaryName)) {
      primaryName = `Метро ${primaryName}`;
    }

    const rawBrand = (tags['brand:uk'] || tags.brand || '').trim();
    const brand =
      rawBrand && cleanKey(rawBrand) !== cleanKey(primaryName) ? rawBrand : undefined;
    const aliases = buildAliases(tags, primaryName, brand);
    const street = buildStreet(tags);

    const record = {
      n: primaryName,
      ...(brand ? { b: brand } : {}),
      ...(aliases ? { a: aliases } : {}),
      c: category,
      la: Number(lat.toFixed(5)),
      lo: Number(lon.toFixed(5)),
      ...(street ? { st: street } : {}),
    };

    // об'єднуємо однакові об'єкти в радіусі 65 м
    const key = cleanKey(primaryName);
    const list = buckets.get(key) || [];
    const existingIndex = list.findIndex(
      (item) => approxDistanceMeters(item.la, item.lo, record.la, record.lo) < 65,
    );

    if (existingIndex === -1) {
      list.push(record);
      buckets.set(key, list);
    } else {
      const existing = list[existingIndex];
      const existingScore = (existing.st ? 2 : 0) + (existing.a ? 1 : 0) + (existing.b ? 1 : 0);
      const nextScore = (record.st ? 2 : 0) + (record.a ? 1 : 0) + (record.b ? 1 : 0);
      if (nextScore > existingScore) {
        list[existingIndex] = record;
      }
    }
  }

  const result = [];
  for (const list of buckets.values()) {
    result.push(...list);
  }

  result.sort((a, b) => a.n.localeCompare(b.n, 'uk'));
  return result;
}

async function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outPath = path.resolve(__dirname, '..', 'public', 'kyiv-pois.json');

  const allElements = [];
  let endpointIndex = 0;

  for (let i = 0; i < QUERY_BATCHES.length; i += 1) {
    const { elements, endpointIndex: workingIdx } = await fetchBatch(QUERY_BATCHES[i], endpointIndex);
    endpointIndex = workingIdx;
    allElements.push(...elements);
    if (i < QUERY_BATCHES.length - 1) {
      await sleep(1500);
    }
  }

  console.log(`усього сирих елементів: ${allElements.length}`);

  const pois = transformElements(allElements);
  const stats = pois.reduce((acc, item) => {
    acc[item.c || 'a'] = (acc[item.c || 'a'] || 0) + 1;
    return acc;
  }, {});

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const json = JSON.stringify(pois);
  await fs.writeFile(outPath, json, 'utf8');

  const sizeMb = (Buffer.byteLength(json, 'utf8') / (1024 * 1024)).toFixed(2);
  console.log(`збережено ${pois.length} орієнтирів у public/kyiv-pois.json (${sizeMb} мб)`);
  console.log('розподіл за категоріями:', stats);
}

main().catch((error) => {
  console.error('помилка завантаження бази:', error);
  process.exit(1);
});
