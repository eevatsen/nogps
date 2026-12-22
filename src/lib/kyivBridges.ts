import type { RawPoi } from '../types';

// основні автомобільні мости києва для альтернатив і офлайн-пошуку проміжних точок
export const KYIV_BRIDGES: Array<{
  name: string;
  aliases: string;
  lat: number;
  lon: number;
  street: string;
}> = [
  {
    name: 'Північний міст',
    aliases: 'Московський міст | Pivnichnyi Bridge',
    lat: 50.4907,
    lon: 30.5356,
    street: 'через Дніпро (Оболонь — Троєщина)',
  },
  {
    name: 'Подільський міст',
    aliases: 'Подільсько-Воскресенський міст | Podilskyi Bridge',
    lat: 50.4728,
    lon: 30.5396,
    street: 'через Дніпро (Поділ — Воскресенка)',
  },
  {
    name: 'Гаванський міст',
    aliases: 'Havanskyi Bridge',
    lat: 50.4737,
    lon: 30.5204,
    street: 'Набережно-Рибальська дорога',
  },
  {
    name: 'Міст Метро',
    aliases: 'Metro Bridge',
    lat: 50.443,
    lon: 30.5642,
    street: 'через Дніпро (Броварський проспект)',
  },
  {
    name: 'Міст Патона',
    aliases: 'Міст імені Патона | Paton Bridge',
    lat: 50.4272,
    lon: 30.5829,
    street: 'через Дніпро (просп. Соборності)',
  },
  {
    name: 'Дарницький міст',
    aliases: 'Міст Кірпи | Дарницький залізнично-автомобільний міст',
    lat: 50.415,
    lon: 30.5914,
    street: 'через Дніпро (Дарницьке шосе)',
  },
  {
    name: 'Південний міст',
    aliases: 'Pivdennyi Bridge',
    lat: 50.3949,
    lon: 30.5891,
    street: 'через Дніпро (просп. Бажана)',
  },
];

// перетворюємо мости у формат локальної бази орієнтирів
export const KYIV_BRIDGE_POIS: RawPoi[] = KYIV_BRIDGES.map((b) => ({
  n: b.name,
  a: b.aliases,
  c: 'l',
  la: b.lat,
  lo: b.lon,
  st: b.street,
}));
