// словник популярних київських брендів і синонімів (кирилиця <-> латиниця)
const BRAND_ALIAS_GROUPS: string[][] = [
  ['mcdonalds', 'mcdonald', 'макдональдс', 'макдональдз', 'макдак', 'мак'],
  ['kfc', 'кфс', 'кфсі', 'кейефсі'],
  ['silpo', 'сільпо', 'сілпо', 'сильпо'],
  ['fora', 'фора'],
  ['atb', 'атб', 'атб маркет'],
  ['novus', 'новус'],
  ['varus', 'варус'],
  ['auchan', 'ашан'],
  ['velmart', 'велмарт', 'велика кишеня'],
  ['eko', 'еко маркет', 'екомаркет'],
  ['megamarket', 'мегамаркет', 'ультрамаркет', 'ultramarket'],
  ['epicentr', 'епіцентр', 'эпицентр'],
  ['nova poshta', 'novaposhta', 'нова пошта', 'нова поща', 'новая почта', 'нп'],
  ['ukrposhta', 'укрпошта', 'укрпочта'],
  ['meest', 'міст', 'міст пошта', 'міст експрес'],
  ['eva', 'єва', 'ева'],
  ['watsons', 'ватсонс', 'вотсонс'],
  ['prostor', 'простор'],
  ['avrora', 'аврора'],
  ['rozetka', 'розетка'],
  ['comfy', 'комфі'],
  ['foxtrot', 'фокстрот'],
  ['citrus', 'цитрус'],
  ['allo', 'алло', 'ало'],
  ['okko', 'окко', 'око'],
  ['wog', 'вог'],
  ['socar', 'сокар'],
  ['upg', 'юпіджі', 'упг'],
  ['klo', 'кло'],
  ['shell', 'шелл', 'шел'],
  ['brsm', 'брсм', 'брсм нафта'],
  ['puzata hata', 'пузата хата', 'пузатка'],
  ['aroma kava', 'арома кава', 'аромакава'],
  ['lviv croissants', 'львівські круасани', 'круасани'],
  ['dominos', 'домінос', 'доминос'],
  ['il molino', 'іль моліно'],
  ['mafia', 'мафія'],
  ['sushiya', 'сушія', 'сушия'],
  ['roshen', 'рошен'],
  ['privatbank', 'приватбанк', 'приват'],
  ['oschadbank', 'ощадбанк', 'ощад'],
  ['pumb', 'пумб'],
  ['raiffeisen', 'райффайзен', 'райфайзен', 'аваль'],
  ['sense bank', 'сенс банк', 'сенс'],
  ['ukrsibbank', 'укрсиббанк', 'укрсиб'],
  ['anc', 'анц', 'аптека анц'],
  ['podorozhnyk', 'подорожник', 'аптека подорожник'],
  ['доброго дня', 'аптека доброго дня', 'адд'],
  ['бажаємо здоровя', 'бажаємо здоров я'],
  ['jysk', 'юск'],
  ['sinsay', 'сінсей'],
  ['goodwine', 'гудвайн'],
  ['okwine', 'оквін', 'оквайн'],
  ['masterzoo', 'мастерзоо'],
  ['gulliver', 'гулівер', 'гуллівер'],
  ['ocean plaza', 'оушен плаза', 'океан плаза'],
  ['river mall', 'рівер мол', 'рівер молл'],
  ['lavina', 'лавіна', 'лавіна мол'],
  ['dream', 'dream town', 'дрім таун', 'дрім'],
  ['respublika', 'республіка', 'республіка парк'],
  ['skymall', 'скаймол', 'скай мол'],
  ['cosmopolite', 'космополіт'],
  ['blockbuster', 'блокбастер'],
  ['retroville', 'ретровіль'],
  ['smart plaza', 'смарт плаза'],
  ['tsum', 'цум'],
  ['globus', 'глобус'],
  ['piramida', 'піраміда'],
  ['aladdin', 'аладін'],
  ['mandarin plaza', 'мандарин плаза'],
  ['prospekt', 'проспект'],
];

// префікси категорій, які користувач може додавати чи пропускати
const STRIPPABLE_PREFIXES = /^(трц|тц|тк|азс|азк|ст\.?\s*м\.?|станція\s+метро|метро|м\.|кафе|ресторан|магазин|супермаркет|відділення|банк|аптека)\s+/i;

// базова транслітерація кирилиці в латиницю для крос-алфавітного пошуку
const CYR_TO_LAT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ye',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'yi',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'yu',
  я: 'ya',
  ё: 'e',
  ы: 'y',
  э: 'e',
  ъ: '',
};

// нормалізація рядка для стабільного порівняння та пошуку
export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’`ʼ"«»„“]/g, '')
    .replace(/ё/g, 'е')
    .replace(/э/g, 'е')
    .replace(/ы/g, 'и')
    .replace(/ъ/g, '')
    .replace(/[-–—_/\\.,:;!?()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// прибираємо необов'язковий префікс типу "трц" або "метро"
export function stripCategoryPrefix(normalized: string): string {
  return normalized.replace(STRIPPABLE_PREFIXES, '').trim();
}

// проста транслітерація українського тексту в латиницю
export function transliterateCyrToLat(normalized: string): string {
  let out = '';
  for (const ch of normalized) {
    out += CYR_TO_LAT[ch] ?? ch;
  }
  return out;
}

// швидка мапа від синоніма до канонічного ключа групи
const ALIAS_TO_CANONICAL = new Map<string, string>();
const CANONICAL_TO_ALL = new Map<string, string[]>();

for (const group of BRAND_ALIAS_GROUPS) {
  const normalizedGroup = group.map(normalizeText);
  const canonical = normalizedGroup[0];
  CANONICAL_TO_ALL.set(canonical, normalizedGroup);
  for (const term of normalizedGroup) {
    ALIAS_TO_CANONICAL.set(term, canonical);
  }
}

// знаходимо канонічний бренд, якщо назва містить відому мережу
export function resolveBrandAliases(normalized: string): string[] {
  const cleaned = stripCategoryPrefix(normalized);
  const matched = new Set<string>();

  const direct = ALIAS_TO_CANONICAL.get(normalized) ?? ALIAS_TO_CANONICAL.get(cleaned);
  if (direct) {
    for (const alias of CANONICAL_TO_ALL.get(direct) ?? []) {
      matched.add(alias);
    }
  } else {
    // перевіряємо, чи входить відомий бренд як окреме слово або фраза
    for (const [alias, canonical] of ALIAS_TO_CANONICAL.entries()) {
      if (alias.length < 3) continue;
      if (
        cleaned === alias ||
        cleaned.startsWith(`${alias} `) ||
        cleaned.endsWith(` ${alias}`) ||
        cleaned.includes(` ${alias} `)
      ) {
        for (const item of CANONICAL_TO_ALL.get(canonical) ?? []) {
          matched.add(item);
        }
        break;
      }
    }
  }

  return Array.from(matched);
}

// формуємо варіанти пошукового запиту користувача з урахуванням синонімів
export function expandQueryVariants(rawQuery: string): string[] {
  const norm = normalizeText(rawQuery);
  if (!norm) return [];

  const variants = new Set<string>([norm]);
  const stripped = stripCategoryPrefix(norm);
  if (stripped && stripped !== norm) {
    variants.add(stripped);
  }

  const brandAliases = resolveBrandAliases(norm);
  if (brandAliases.length > 0) {
    // додаємо канонічний англійський та український варіанти
    variants.add(brandAliases[0]);
    if (brandAliases[1]) variants.add(brandAliases[1]);
  }

  if (/[а-яіїєґ]/i.test(stripped || norm)) {
    variants.add(transliterateCyrToLat(stripped || norm));
  }

  return Array.from(variants);
}
