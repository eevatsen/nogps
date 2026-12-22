// типові вступні фрази при диктуванні місцезнаходження
const LEADING_FILLER = /^(я\s+знаходжус[ья]|знаходжус[ья]|я\s+зараз|зараз\s+я|я\s+стою|я\s+біля|я\s+поруч(\s+з|\s+із)?|тут\s+є|бачу|поруч(\s+зі|\s+із|\s+з)?|поряд(\s+зі|\s+із|\s+з)?|біля(\s+мене)?|коло|навпроти)\s+/i;

// роздільники орієнтирів у голосовій фразі (з урахуванням кирилиці)
const SEPARATOR_REGEX =
  /(?:,|;|\+|\s+(?:а\s+ще|і\s+ще|та\s+ще|поруч\s+зі|поруч\s+із|поруч\s+з|поруч|поряд\s+зі|поряд\s+із|поряд\s+з|поряд|біля|коло|навпроти|також|ще|та|і|й|плюс)\s+)/gi;

// службові прийменники, які можуть лишитись на краях фрагмента
const EDGE_PREPOSITIONS = /^(?:з|із|зі|у|в|на|до|від|біля|поруч|ще|та|і|й)\s+|\s+(?:з|із|зі|у|в|на|до|від|біля|поруч|ще|та|і|й)$/gi;

// парсимо надиктований або введений через кому рядок у 1-3 назви орієнтирів
export function parseLandmarksPhrase(input: string, maxItems = 3): string[] {
  const cleaned = input.trim().replace(/\s+/g, ' ');
  if (!cleaned) return [];

  const withoutLead = cleaned.replace(LEADING_FILLER, '').trim();
  const rawParts = withoutLead.split(SEPARATOR_REGEX);

  const result: string[] = [];
  const seen = new Set<string>();

  for (const part of rawParts) {
    let token = part.trim();
    // знімаємо зайві крайові прийменники за кілька проходів
    for (let i = 0; i < 2; i += 1) {
      token = token.replace(EDGE_PREPOSITIONS, '').trim();
    }
    token = token.replace(/^[.,!?:;—-]+|[.,!?:;—-]+$/g, '').trim();
    if (token.length < 2) continue;

    const dedupeKey = token.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    result.push(token);
    if (result.length >= maxItems) break;
  }

  return result;
}
