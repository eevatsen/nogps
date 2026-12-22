import type { RawPoi } from '../types';

// точні координати проїзної частини основних мостів києва з openstreetmap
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
    lat: 50.49069,
    lon: 30.53589,
    street: 'через Дніпро (Оболонь — Троєщина)',
  },
  {
    name: 'Подільський міст',
    aliases: 'Подільсько-Воскресенський міст | Podilskyi Bridge',
    lat: 50.47275,
    lon: 30.53515,
    street: 'через Дніпро (Поділ — Воскресенка)',
  },
  {
    name: 'Гаванський міст',
    aliases: 'Havanskyi Bridge',
    lat: 50.46928,
    lon: 30.52731,
    street: 'Набережно-Рибальська дорога',
  },
  {
    name: 'Міст Метро',
    aliases: 'Metro Bridge',
    lat: 50.44265,
    lon: 30.56443,
    street: 'через Дніпро (Броварський проспект)',
  },
  {
    name: 'Міст Патона',
    aliases: 'Міст імені Патона | Paton Bridge',
    lat: 50.42727,
    lon: 30.58204,
    street: 'через Дніпро (просп. Соборності)',
  },
  {
    name: 'Дарницький міст',
    aliases: 'Міст Кірпи | Дарницький залізнично-автомобільний міст',
    lat: 50.41522,
    lon: 30.58406,
    street: 'через Дніпро (Дарницьке шосе)',
  },
  {
    name: 'Південний міст',
    aliases: 'Pivdennyi Bridge',
    lat: 50.39751,
    lon: 30.57242,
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
