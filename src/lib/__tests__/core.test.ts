import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RawPoi } from '../../types';
import { PoiIndex } from '../poiIndex';
import { findLiveLandmarkHighlights, triangulateLandmarks } from '../triangulate';
import { parseLandmarksPhrase } from '../voiceParser';
import { buildOfflineRoute, decodePolyline6, formatOsrmStepInstruction } from '../routing';
import { bearingDegrees, bearingToUkrainian, computeRouteHeading, haversineMeters } from '../geo';
import { getPoiDisplayTier } from '../poiMapLayer';
import { describeRoutes, extractNotablePois, simplifyRoadName } from '../routeSummary';

// завантажуємо реальну базу орієнтирів києва для інтеграційної перевірки
const rawPoisPath = path.resolve(process.cwd(), 'public', 'kyiv-pois.json');
const rawPois = JSON.parse(fs.readFileSync(rawPoisPath, 'utf8')) as RawPoi[];

describe('парсер голосових фраз', () => {
  it('розбиває фразу по словах і, та, ще, поруч, біля та комах', () => {
    expect(parseLandmarksPhrase('Я біля Сільпо і Нова пошта поруч з ОККО')).toEqual([
      'Сільпо',
      'Нова пошта',
      'ОККО',
    ]);
    expect(parseLandmarksPhrase('Макдональдс, ще Єва та АТБ')).toEqual([
      'Макдональдс',
      'Єва',
      'АТБ',
    ]);
    expect(parseLandmarksPhrase('поруч Гулівер біля Палац Спорту')).toEqual([
      'Гулівер',
      'Палац Спорту',
    ]);
  });

  it('обмежує кількість орієнтирів до 3 і прибирає дублікати', () => {
    expect(parseLandmarksPhrase('Сільпо, сільпо, Фора, Єва, АТБ')).toEqual([
      'Сільпо',
      'Фора',
      'Єва',
    ]);
  });
});

describe('геометрія та маршрути', () => {
  it('коректно рахує відстань гаверсинуса та азимут', () => {
    // від майдану до олімпійської ~1.9 км на південь
    const dist = haversineMeters(50.4501, 30.5234, 50.4322, 30.5161);
    expect(dist).toBeGreaterThan(1800);
    expect(dist).toBeLessThan(2200);

    const deg = bearingDegrees(50.4501, 30.5234, 50.4322, 30.5161);
    expect(bearingToUkrainian(deg)).toBe('Пд');
  });

  it('формує офлайн-маршрут і українські підказки osrm', () => {
    const offline = buildOfflineRoute(
      { name: 'Старт', lat: 50.45, lon: 30.52 },
      { name: 'Фініш', lat: 50.46, lon: 30.53 },
      'driving',
    );
    expect(offline.isOfflineFallback).toBe(true);
    expect(offline.geometry.coordinates).toHaveLength(2);
    expect(offline.distanceMeters).toBeGreaterThan(1000);

    const turn = formatOsrmStepInstruction(
      {
        name: 'вулиця Хрещатик',
        distance: 250,
        duration: 30,
        maneuver: { type: 'turn', modifier: 'left', location: [30.52, 50.45] },
      },
      'driving',
    );
    expect(turn).toBe('Поверніть ліворуч на вулиця Хрещатик');
  });

  it('визначає напрямок руху по маршруту та пріоритет відображення точок по зуму', () => {
    // маршрут на північний схід
    const heading = computeRouteHeading(
      [
        [30.52, 50.45],
        [30.522, 50.452],
        [30.525, 50.455],
      ],
      { lat: 50.45, lon: 30.52 },
      { lat: 50.455, lon: 30.525 },
    );
    expect(heading).toBeGreaterThan(20);
    expect(heading).toBeLessThan(60);

    const metroTier = getPoiDisplayTier({
      id: 1,
      n: 'Метро Хрещатик',
      c: 'm',
      la: 50.447,
      lo: 30.522,
      normName: 'метро хрещатик',
      normBrand: '',
      normStreet: '',
      searchText: 'метро хрещатик',
    });
    const silpoTier = getPoiDisplayTier({
      id: 2,
      n: 'Сільпо',
      c: 's',
      la: 50.447,
      lo: 30.522,
      normName: 'сільпо',
      normBrand: 'сільпо',
      normStreet: '',
      searchText: 'сільпо',
    });
    expect(metroTier).toBe(1);
    expect(silpoTier).toBe(2);
  });

  it('створює прості й відмінні описи альтернативних маршрутів з мостів та орієнтирів', () => {
    expect(simplifyRoadName('Дарницький залізнично-автомобільний міст')).toBe('Дарницький міст');
    expect(simplifyRoadName('Подільський мостовий перехід')).toBe('Подільський міст');

    const notable = [
      { label: 'МегаМаркет', lat: 50.489, lon: 30.501, priority: 10, kind: 'landmark' as const },
      { label: 'Ocean Plaza', lat: 50.412, lon: 30.522, priority: 10, kind: 'landmark' as const },
    ];

    const described = describeRoutes(
      [
        {
          id: 'r1',
          mode: 'driving',
          isOfflineFallback: false,
          distanceMeters: 12000,
          durationSeconds: 900,
          bearingDegrees: 220,
          cardinalDirection: 'Пд-Зх',
          summary: '',
          geometry: {
            type: 'LineString',
            coordinates: [
              [30.58, 50.5],
              [30.535, 50.491],
              [30.501, 50.489],
              [30.48, 50.46],
            ],
          },
          steps: [
            {
              id: 's1',
              instruction: 'Їдьте прямо',
              street: 'Північний міст',
              distanceMeters: 1200,
              durationSeconds: 90,
              maneuverType: 'continue',
              location: [30.535, 50.491],
            },
          ],
        },
        {
          id: 'r2',
          mode: 'driving',
          isOfflineFallback: false,
          distanceMeters: 13500,
          durationSeconds: 1050,
          bearingDegrees: 220,
          cardinalDirection: 'Пд-Зх',
          summary: '',
          geometry: {
            type: 'LineString',
            coordinates: [
              [30.58, 50.5],
              [30.583, 50.427],
              [30.522, 50.412],
              [30.48, 50.46],
            ],
          },
          steps: [
            {
              id: 's2',
              instruction: 'Їдьте прямо',
              street: 'Міст імені Є. О. Патона',
              distanceMeters: 1500,
              durationSeconds: 120,
              maneuverType: 'continue',
              location: [30.583, 50.427],
            },
          ],
        },
      ],
      notable,
    );

    expect(described[0].summary).toBe('Північний міст і МегаМаркет');
    expect(described[1].summary).toBe('Міст Патона і Ocean Plaza');
    expect(extractNotablePois(new PoiIndex(rawPois).pois).length).toBeGreaterThan(200);
  });

  it('знаходить київські мости офлайн і будує офлайн-маршрут через проміжні точки', () => {
    const idx = new PoiIndex(rawPois);
    const bridgeResults = idx.searchDestinations('Північний міст', 5);
    expect(bridgeResults.length).toBeGreaterThan(0);
    expect(bridgeResults[0].name).toBe('Північний міст');

    const offlineVia = buildOfflineRoute(
      { name: 'Старт', lat: 50.51, lon: 30.6 },
      { name: 'Фініш', lat: 50.45, lon: 30.52 },
      'driving',
      [{ name: 'Північний міст', lat: 50.49069, lon: 30.53589 }],
    );
    expect(offlineVia.geometry.coordinates).toHaveLength(3);
    expect(offlineVia.summary).toContain('Північний міст');

    // перевірка декодування polyline6 valhalla на двох реальних точках києва
    const encodeVal = (v: number) => {
      let n = Math.round(v * 1e6) << 1;
      if (v < 0) n = ~n;
      let out = '';
      while (n >= 0x20) {
        out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
        n >>= 5;
      }
      return out + String.fromCharCode(n + 63);
    };
    const sampleShape =
      encodeVal(50.4501) +
      encodeVal(30.5234) +
      encodeVal(50.49069 - 50.4501) +
      encodeVal(30.53589 - 30.5234);
    const decoded = decodePolyline6(sampleShape);
    expect(decoded).toHaveLength(2);
    expect(decoded[0][0]).toBeCloseTo(30.5234, 4);
    expect(decoded[0][1]).toBeCloseTo(50.4501, 4);
    expect(decoded[1][0]).toBeCloseTo(30.53589, 4);
    expect(decoded[1][1]).toBeCloseTo(50.49069, 4);
  });
});

describe('пошук та кластеризація по реальній базі києва', () => {
  const startBuild = performance.now();
  const index = new PoiIndex(rawPois);
  const buildMs = performance.now() - startBuild;

  it('індексує повну базу швидко і знаходить популярні місця', () => {
    expect(rawPois.length).toBeGreaterThan(10000);
    expect(buildMs).toBeLessThan(2000);

    const dest = index.searchDestinations('Олімпійська', 5);
    expect(dest.length).toBeGreaterThan(0);
    expect(dest[0].name.toLowerCase()).toContain('олімпійськ');
  });

  it('пробачає одруківки типу "сілпо" і "нова поща" та знаходить перетини в радіусі 250м', () => {
    const t0 = performance.now();
    const res = triangulateLandmarks(['сілпо', 'нова поща'], index, 250);
    const searchMs = performance.now() - t0;

    expect(res.missingQueries).toEqual([]);
    expect(res.clusters.length).toBeGreaterThan(0);
    expect(res.clusters[0].spreadMeters).toBeLessThanOrEqual(250);
    expect(searchMs).toBeLessThan(150);
  });

  it('знаходить нечіткі одруківки поза словником синонімів через fuse.js', () => {
    const t0 = performance.now();
    const dest = index.searchDestinations('олімпіська', 5);
    const searchMs = performance.now() - t0;

    expect(dest.length).toBeGreaterThan(0);
    expect(dest[0].name.toLowerCase()).toContain('олімпійськ');
    expect(searchMs).toBeLessThan(400);
  });

  it('знаходить латинські бренди за кириличним запитом (макдональдс + єва)', () => {
    const res = triangulateLandmarks(['макдональдс', 'єва'], index, 250);
    expect(res.missingQueries).toEqual([]);
    expect(res.clusters.length).toBeGreaterThan(0);
  });

  it('підтримує розширення радіуса з 250м до 500м', () => {
    const r250 = triangulateLandmarks(['сільпо', 'окко'], index, 250);
    const r500 = triangulateLandmarks(['сільпо', 'окко'], index, 500);
    expect(r500.clusters.length).toBeGreaterThanOrEqual(r250.clusters.length);
  });

  it('обмежує живий пошук орієнтирів коридором активного маршруту', () => {
    // умовний маршрут по хрещатику (від європейської площі до бессарабської)
    const corridor = {
      coordinates: [
        [30.5275, 50.4522],
        [30.5234, 50.4501],
        [30.5215, 50.4426],
      ] as [number, number][],
      corridorMeters: 450,
    };

    const allKyiv = findLiveLandmarkHighlights(['сільпо'], index, null, 20);
    const alongRoute = findLiveLandmarkHighlights(['сільпо'], index, corridor, 20);

    expect(allKyiv.items.length).toBeGreaterThan(alongRoute.items.length);
    expect(alongRoute.items.length).toBeGreaterThan(0);
    for (const item of alongRoute.items) {
      expect(item.routeDistanceMeters ?? 9999).toBeLessThanOrEqual(450);
    }
  });
});
