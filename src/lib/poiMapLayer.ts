import type { PoiCategory, PoiRecord } from '../types';

// ключові мережі та впізнавані заклади києва, які мають з'являтись раніше при наближенні
const TIER2_PATTERNS = [
  'сільпо',
  'silpo',
  'нова пошта',
  'nova poshta',
  'атб',
  'atb',
  'фора',
  'fora',
  'новус',
  'novus',
  'варус',
  'varus',
  'ашан',
  'auchan',
  'епіцентр',
  'mcdonald',
  'макдональд',
  'kfc',
  'кфс',
  'окко',
  'okko',
  'wog',
  'вог',
  'socar',
  'сокар',
  'klo',
  'кло',
  'upg',
  'shell',
  'єва',
  'eva',
  'аврора',
  'розетка',
  'rozetka',
  'пузата хата',
  'арома кава',
  'приватбанк',
  'ощадбанк',
  'comfy',
  'foxtrot',
  'укрпошта',
  'аптека анц',
  'подорожник',
  'доброго дня',
  'рошен',
  'roshen',
  'домінос',
  'dominos',
  'велмарт',
  'мегамаркет',
  'ультрамаркет',
  'jysk',
];

// головні трц та ключові орієнтири міста (рівень 1 разом із метро і парками)
const TIER1_LANDMARKS = [
  'гулівер',
  'gulliver',
  'цум',
  'ocean plaza',
  'оушен плаза',
  'river mall',
  'рівер мол',
  'lavina',
  'лавіна',
  'dream',
  'дрім',
  'respublika',
  'республіка',
  'skymall',
  'скаймол',
  'blockbuster',
  'блокбастер',
  'cosmopolite',
  'космополіт',
  'retroville',
  'ретровіль',
  'globus',
  'глобус',
  'mandarin',
  'мандарин',
  'майдан незалежності',
  'софійськ',
  'лавра',
  'золоті ворота',
  'вокзал',
];

// визначаємо пріоритет відображення точки на карті (1 — найважливіший, 4 — дрібні заклади)
export function getPoiDisplayTier(poi: PoiRecord): 1 | 2 | 3 | 4 {
  if (poi.c === 'm' || poi.c === 'p') return 1;

  const text = `${poi.normName} ${poi.normBrand}`;
  if (TIER1_LANDMARKS.some((kw) => text.includes(kw))) return 1;
  if (TIER2_PATTERNS.some((kw) => text.includes(kw))) return 2;
  if (poi.c === 'l' || Boolean(poi.b) || Boolean(poi.st)) return 3;
  return 4;
}

// конвертуємо базу орієнтирів у geojson для швидкого webgl-рендерингу по зуму
export function buildPoisGeoJson(
  pois: PoiRecord[],
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: pois.map((poi) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [poi.lo, poi.la],
      },
      properties: {
        name: poi.n,
        street: poi.st || '',
        cat: (poi.c || 'a') as PoiCategory,
        tier: getPoiDisplayTier(poi),
      },
    })),
  };
}

// генеруємо акуратну круглу іконку-точку у стилі google maps для кожної категорії
export function createPoiDotImageData(fillHex: string, size = 18): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = size / 2;

  ctx.clearRect(0, 0, size, size);

  // м'яка біла обводка навколо кольорової точки
  ctx.beginPath();
  ctx.arc(r, r, r - 2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(r, r, r - 4, 0, Math.PI * 2);
  ctx.fillStyle = fillHex;
  ctx.fill();

  return ctx.getImageData(0, 0, size, size);
}
