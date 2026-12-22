import { useRef, useState } from 'react';
import {
  AlertCircle,
  LocateFixed,
  Mic,
  MicOff,
  Plus,
  Radar,
  Search,
  X,
} from 'lucide-react';
import type { LandmarkCluster } from '../types';
import { formatCoords } from '../lib/geo';
import { parseLandmarksPhrase } from '../lib/voiceParser';
import { useVoiceInput } from '../hooks/useVoiceInput';

interface LandmarksPanelProps {
  tags: string[];
  clusters: LandmarkCluster[];
  missingQueries: string[];
  radiusMeters: number;
  hasSearched: boolean;
  poiLoading: boolean;
  onTagsChange: (nextTags: string[]) => void;
  onRunSearch: (nextTags?: string[], nextRadius?: number) => void;
  onExpandRadius: () => void;
  onSelectCluster: (cluster: LandmarkCluster) => void;
}

export function LandmarksPanel({
  tags,
  clusters,
  missingQueries,
  radiusMeters,
  hasSearched,
  poiLoading,
  onTagsChange,
  onRunSearch,
  onExpandRadius,
  onSelectCluster,
}: LandmarksPanelProps) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  // голосовий ввід одразу парсить фразу і запускає пошук кластерів
  const voice = useVoiceInput({
    onTranscriptFinal: (transcript) => {
      const parsed = parseLandmarksPhrase(transcript, 3);
      if (parsed.length === 0) return;

      // якщо користувач уже додав 1 орієнтир, доповнюємо, інакше замінюємо
      const merged =
        parsed.length === 1 && tags.length > 0 && tags.length < 3
          ? [...tags, parsed[0]].slice(0, 3)
          : parsed;

      setDraft('');
      onTagsChange(merged);
      onRunSearch(merged, 250);
    },
  });

  // додаємо теги з поля вводу (підтримує кому або природну фразу)
  const commitDraft = (autoSearch = false) => {
    const text = draft.trim();
    if (!text) {
      if (autoSearch && tags.length > 0) {
        onRunSearch(tags, 250);
      }
      return;
    }

    const parts = parseLandmarksPhrase(text, 3);
    const merged = [...tags];
    for (const part of parts) {
      if (merged.length >= 3) break;
      if (!merged.some((t) => t.toLowerCase() === part.toLowerCase())) {
        merged.push(part);
      }
    }

    setDraft('');
    onTagsChange(merged);
    if (autoSearch || merged.length >= 2) {
      onRunSearch(merged, 250);
    }
  };

  const handleRemoveTag = (index: number) => {
    const next = tags.filter((_, i) => i !== index);
    onTagsChange(next);
    if (next.length > 0) {
      onRunSearch(next, 250);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft(true);
    } else if (e.key === ',' && draft.trim().length >= 2) {
      e.preventDefault();
      commitDraft(false);
    } else if (e.key === 'Backspace' && !draft && tags.length > 0) {
      handleRemoveTag(tags.length - 1);
    }
  };

  const canSearch = (tags.length > 0 || draft.trim().length >= 2) && !poiLoading;

  return (
    <div className="flex flex-col gap-3">
      {/* активні теги орієнтирів (1-3) */}
      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map((tag, index) => (
            <span
              key={`${tag}-${index}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-sm font-semibold text-emerald-100"
            >
              <span>{tag}</span>
              <button
                type="button"
                onClick={() => handleRemoveTag(index)}
                aria-label={`Прибрати ${tag}`}
                className="rounded-full p-0.5 text-emerald-300 hover:bg-emerald-400/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {tags.length < 3 && (
            <span className="text-xs text-slate-400">
              можна додати ще {3 - tags.length}
            </span>
          )}
        </div>
      )}

      {/* поле вводу орієнтирів + велика кнопка мікрофона */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            ref={inputRef}
            type="text"
            value={draft}
            disabled={tags.length >= 3}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              tags.length === 0
                ? 'Що бачите поруч? Напр: Сільпо, Нова пошта'
                : tags.length < 3
                  ? 'Додайте ще орієнтир поруч...'
                  : 'Максимум 3 орієнтири'
            }
            className="min-h-[52px] w-full rounded-2xl border border-slate-700 bg-slate-900/95 pl-3.5 pr-11 text-base text-slate-100 placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none disabled:opacity-50"
          />
          {draft.trim().length >= 2 && tags.length < 3 && (
            <button
              type="button"
              onClick={() => commitDraft(false)}
              aria-label="Додати орієнтир"
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl bg-slate-800 text-emerald-300 active:scale-95"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* велика кнопка голосового вводу */}
        <button
          type="button"
          onClick={voice.toggle}
          disabled={!voice.isSupported}
          aria-label={voice.isListening ? 'Зупинити запис голосу' : 'Надиктувати орієнтири'}
          className={`relative flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl border font-bold shadow-lg transition active:scale-95 ${
            voice.isListening
              ? 'border-rose-400 bg-rose-500 text-white shadow-rose-500/35'
              : voice.isSupported
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30'
                : 'border-slate-800 bg-slate-900 text-slate-600'
          }`}
        >
          {voice.isListening && (
            <span className="you-here-pulse absolute inset-0 rounded-2xl bg-rose-400/50" />
          )}
          {voice.isListening ? (
            <MicOff className="relative h-5 w-5" />
          ) : (
            <Mic className="relative h-5 w-5" />
          )}
        </button>
      </div>

      {/* індикатор активного розпізнавання голосу */}
      {voice.isListening && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-sm text-rose-100">
          <span className="truncate">
            {voice.interimText
              ? `Слухаю: «${voice.interimText}»`
              : 'Говоріть: напр. «Сільпо і Нова пошта поруч з ОККО»'}
          </span>
          <button
            type="button"
            onClick={voice.stop}
            className="shrink-0 rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-bold text-white"
          >
            Стоп
          </button>
        </div>
      )}

      {voice.error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <span>{voice.error}</span>
          <button type="button" onClick={voice.clearError}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* головна кнопка пошуку позиції */}
      <button
        type="button"
        disabled={!canSearch}
        onClick={() => commitDraft(true)}
        className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-400 px-4 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition active:scale-[0.99] disabled:bg-slate-800 disabled:text-slate-500 disabled:shadow-none"
      >
        <Search className="h-4 w-4" />
        <span>
          {poiLoading ? 'Завантаження бази Києва...' : 'Визначити де я'}
        </span>
      </button>

      {/* підказка, коли пошук ще не запускався */}
      {!hasSearched && tags.length === 0 && (
        <p className="px-1 text-xs leading-relaxed text-slate-400">
          Введіть або продиктуйте 2–3 заклади поруч (наприклад, «Сільпо і Нова пошта» або «Макдональдс, Єва»). Пошук працює повністю офлайн і пробачає одруківки.
        </p>
      )}

      {/* повідомлення про нерозпізнані в базі назви */}
      {hasSearched && missingQueries.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-100">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            Не знайдено в локальній базі:{' '}
            <strong className="font-bold">
              {missingQueries.map((q) => `«${q}»`).join(', ')}
            </strong>
            . Спробуйте іншу назву поруч або більш відомий заклад.
          </div>
        </div>
      )}

      {/* немає перетинів у поточному радіусі -> кнопка розширення до 500м */}
      {hasSearched && missingQueries.length === 0 && clusters.length === 0 && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-700/90 bg-slate-900/80 px-3.5 py-3.5">
          <div className="text-sm text-slate-200">
            Збігів у радіусі <strong>{radiusMeters} м</strong> не знайдено.
          </div>
          {radiusMeters < 500 ? (
            <button
              type="button"
              onClick={onExpandRadius}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/20 px-3 text-sm font-bold text-sky-100 active:scale-95 transition"
            >
              <Radar className="h-4 w-4" />
              <span>Розширити радіус до 500 м</span>
            </button>
          ) : (
            <div className="text-xs text-slate-400">
              Спробуйте прибрати один із орієнтирів або замінити його на найближчий супермаркет, АЗС чи метро.
            </div>
          )}
        </div>
      )}

      {/* список знайдених варіантів, коли кластерів кілька */}
      {clusters.length > 1 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-sky-300">
              Знайдено {clusters.length} варіантів (радіус {radiusMeters} м) — оберіть свій:
            </span>
            {tags.length === 1 && (
              <span className="text-[11px] text-slate-400">+ ще 1 заклад звузить</span>
            )}
          </div>

          <div className="thin-scroll flex max-h-[30dvh] flex-col gap-1.5 overflow-y-auto pr-0.5">
            {clusters.map((cluster, idx) => (
              <button
                key={cluster.id}
                type="button"
                onClick={() => onSelectCluster(cluster)}
                className="flex min-h-[58px] items-center gap-3 rounded-2xl border border-slate-700/80 bg-slate-900/95 px-3 py-2.5 text-left hover:border-sky-400/60 active:scale-[0.99] transition"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-500 text-sm font-extrabold text-slate-950">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-slate-100">
                    {cluster.street || formatCoords(cluster.lat, cluster.lon)}
                  </div>
                  <div className="truncate text-xs text-slate-400">
                    {cluster.pois.map((p) => p.n).join(' • ')}
                    {cluster.spreadMeters > 0 ? ` (~${cluster.spreadMeters} м)` : ''}
                  </div>
                </div>
                <LocateFixed className="h-4 w-4 shrink-0 text-emerald-400" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
