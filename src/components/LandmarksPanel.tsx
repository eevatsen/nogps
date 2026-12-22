import {
  AlertCircle,
  Globe,
  LocateFixed,
  MapPin,
  Mic,
  MicOff,
  Plus,
  Radar,
  Route,
  X,
} from 'lucide-react';
import type { LandmarkCluster } from '../types';
import type { LiveLandmarkHighlight } from '../lib/triangulate';
import { formatCoords } from '../lib/geo';
import { parseLandmarksPhrase } from '../lib/voiceParser';
import { useVoiceInput } from '../hooks/useVoiceInput';

interface LandmarksPanelProps {
  draft: string;
  tags: string[];
  clusters: LandmarkCluster[];
  liveHighlights: LiveLandmarkHighlight[];
  missingQueries: string[];
  filteredOutByRoute: boolean;
  hasRouteCorridor: boolean;
  restrictToRoute: boolean;
  radiusMeters: number;
  hasSearched: boolean;
  poiLoading: boolean;
  onDraftChange: (value: string) => void;
  onTagsChange: (nextTags: string[]) => void;
  onToggleRestrictToRoute: (next: boolean) => void;
  onRunSearch: (nextTags?: string[], nextRadius?: number, nextRestrict?: boolean) => void;
  onExpandRadius: () => void;
  onSelectCluster: (cluster: LandmarkCluster) => void;
  onSelectHighlight: (item: LiveLandmarkHighlight) => void;
  onStartPickOnMap: () => void;
}

export function LandmarksPanel({
  draft,
  tags,
  clusters,
  liveHighlights,
  missingQueries,
  filteredOutByRoute,
  hasRouteCorridor,
  restrictToRoute,
  radiusMeters,
  hasSearched,
  poiLoading,
  onDraftChange,
  onTagsChange,
  onToggleRestrictToRoute,
  onRunSearch,
  onExpandRadius,
  onSelectCluster,
  onSelectHighlight,
  onStartPickOnMap,
}: LandmarksPanelProps) {
  // голосовий ввід одразу парсить фразу і запускає пошук кластерів
  const voice = useVoiceInput({
    onTranscriptFinal: (transcript) => {
      const parsed = parseLandmarksPhrase(transcript, 3);
      if (parsed.length === 0) return;

      const merged =
        parsed.length === 1 && tags.length > 0 && tags.length < 3
          ? [...tags, parsed[0]].slice(0, 3)
          : parsed;

      onDraftChange('');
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

    onDraftChange('');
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
  const showLiveList = clusters.length <= 1 && liveHighlights.length > 0;

  return (
    <div className="flex flex-col gap-2.5">
      {/* компактний перемикач пошуку вздовж активного маршруту */}
      {hasRouteCorridor && (
        <div className="flex items-center justify-between gap-2 rounded-full bg-[#e8f0fe]/70 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-[#1967d2]">
            <Route className="h-3.5 w-3.5 shrink-0" />
            <span>
              {restrictToRoute ? 'Пошук уздовж маршруту' : 'Пошук по всьому Києву'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !restrictToRoute;
              onToggleRestrictToRoute(next);
              if (tags.length > 0) {
                onRunSearch(tags, 250, next);
              }
            }}
            className="shrink-0 rounded-full bg-white px-2.5 py-0.5 font-semibold text-[#1a73e8] shadow-xs active:scale-95"
          >
            {restrictToRoute ? 'Весь Київ' : 'По маршруту'}
          </button>
        </div>
      )}

      {/* активні теги орієнтирів (1-3) */}
      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map((tag, index) => (
            <span
              key={`${tag}-${index}`}
              className="inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-3 py-1 text-sm font-medium text-[#1967d2]"
            >
              <span>{tag}</span>
              <button
                type="button"
                onClick={() => handleRemoveTag(index)}
                aria-label={`Прибрати ${tag}`}
                className="rounded-full p-0.5 text-[#1967d2] hover:bg-[#d2e3fc]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* поле вводу орієнтирів + кругла кнопка мікрофона */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            value={draft}
            disabled={tags.length >= 3}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              tags.length === 0
                ? hasRouteCorridor && restrictToRoute
                  ? 'Що бачите на маршруті? Напр: Сільпо, ОККО'
                  : '1–3 заклади поруч (Сільпо, Нова пошта)'
                : tags.length < 3
                  ? 'Додайте ще заклад поруч...'
                  : 'Вже 3 орієнтири'
            }
            className="min-h-[48px] w-full rounded-full bg-[#f1f3f4] pl-4 pr-11 text-base text-[#202124] placeholder:text-[#5f6368] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1a73e8] disabled:opacity-50"
          />
          {draft.trim().length >= 2 && tags.length < 3 && (
            <button
              type="button"
              onClick={() => commitDraft(false)}
              aria-label="Додати орієнтир"
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#1a73e8] shadow-sm active:scale-95"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={voice.toggle}
          disabled={!voice.isSupported}
          aria-label={voice.isListening ? 'Зупинити запис' : 'Надиктувати орієнтири'}
          className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
            voice.isListening
              ? 'bg-[#ea4335] text-white shadow-md'
              : voice.isSupported
                ? 'bg-[#e8f0fe] text-[#1a73e8] hover:bg-[#d2e3fc]'
                : 'bg-slate-100 text-slate-400'
          }`}
        >
          {voice.isListening && (
            <span className="you-here-pulse absolute inset-0 rounded-full bg-[#ea4335]/40" />
          )}
          {voice.isListening ? (
            <MicOff className="relative h-5 w-5" />
          ) : (
            <Mic className="relative h-5 w-5" />
          )}
        </button>
      </div>

      {/* активне розпізнавання голосу */}
      {voice.isListening && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-red-50 px-3.5 py-2 text-sm text-red-700">
          <span className="truncate">
            {voice.interimText ? `«${voice.interimText}»` : 'Слухаю... назвіть заклади поруч'}
          </span>
          <button
            type="button"
            onClick={voice.stop}
            className="shrink-0 rounded-full bg-[#ea4335] px-2.5 py-0.5 text-xs font-semibold text-white"
          >
            Стоп
          </button>
        </div>
      )}

      {voice.error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <span>{voice.error}</span>
          <button type="button" onClick={voice.clearError}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* дві прості дії: знайти за орієнтирами або вказати на карті */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canSearch}
          onClick={() => commitDraft(true)}
          className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-[#1a73e8] px-4 text-sm font-semibold text-white shadow-sm active:scale-[0.99] transition disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
        >
          <LocateFixed className="h-4 w-4" />
          <span>{poiLoading ? 'Завантаження...' : 'Визначити де я'}</span>
        </button>

        <button
          type="button"
          onClick={onStartPickOnMap}
          className="flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-full bg-[#f1f3f4] px-4 text-sm font-medium text-[#202124] hover:bg-[#e8eaed] active:scale-95 transition"
        >
          <MapPin className="h-4 w-4 text-[#1a73e8]" />
          <span>На карті</span>
        </button>
      </div>

      {/* живий список підсвічених на карті точок під час вводу */}
      {showLiveList && (
        <div className="flex flex-col gap-1">
          <div className="px-1 text-xs font-medium text-[#188038]">
            {hasRouteCorridor && restrictToRoute
              ? `Знайдено на маршруті (${liveHighlights.length}) — тапніть на карті або тут:`
              : `Підсвічено на карті (${liveHighlights.length}) — тапніть, щоб обрати:`}
          </div>
          <div className="thin-scroll flex max-h-[26dvh] flex-col divide-y divide-slate-100 overflow-y-auto">
            {liveHighlights.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectHighlight(item)}
                className="flex min-h-[50px] items-center gap-2.5 px-1 py-2 text-left active:bg-slate-50"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[#188038]">
                  <MapPin className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-[#202124]">{item.name}</div>
                  <div className="truncate text-xs text-[#5f6368]">
                    {item.street || formatCoords(item.lat, item.lon)}
                    {typeof item.routeDistanceMeters === 'number'
                      ? ` • ~${item.routeDistanceMeters} м від маршруту`
                      : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* немає збігів уздовж маршруту -> швидкий перехід на весь київ */}
      {filteredOutByRoute && hasRouteCorridor && restrictToRoute && !showLiveList && (
        <div className="flex flex-col gap-2 rounded-2xl bg-[#f8f9fa] px-3.5 py-3">
          <div className="text-sm text-[#3c4043]">
            Поруч із поточним маршрутом таких закладів не знайдено.
          </div>
          <button
            type="button"
            onClick={() => {
              onToggleRestrictToRoute(false);
              if (tags.length > 0) {
                onRunSearch(tags, 250, false);
              }
            }}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[#e8f0fe] px-3 text-sm font-semibold text-[#1a73e8] active:scale-95 transition"
          >
            <Globe className="h-4 w-4" />
            <span>Шукати по всьому Києву</span>
          </button>
        </div>
      )}

      {/* не знайдено назви в базі */}
      {hasSearched && missingQueries.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Не знайдено в базі: <strong>{missingQueries.join(', ')}</strong>. Спробуйте інший заклад поруч.
          </span>
        </div>
      )}

      {/* немає перетинів -> кнопка розширення радіуса до 500м */}
      {hasSearched &&
        !filteredOutByRoute &&
        missingQueries.length === 0 &&
        clusters.length === 0 && (
          <div className="flex flex-col gap-2 rounded-2xl bg-[#f8f9fa] px-3.5 py-3">
            <div className="text-sm text-[#3c4043]">
              Збігів у радіусі {radiusMeters} м не знайдено.
            </div>
            {radiusMeters < 500 && (
              <button
                type="button"
                onClick={onExpandRadius}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[#e8f0fe] px-3 text-sm font-semibold text-[#1a73e8] active:scale-95 transition"
              >
                <Radar className="h-4 w-4" />
                <span>Розширити радіус до 500 м</span>
              </button>
            )}
          </div>
        )}

      {/* список знайдених варіантів, коли кластерів кілька */}
      {clusters.length > 1 && (
        <div className="flex flex-col gap-1">
          <div className="px-1 text-xs font-medium text-[#5f6368]">
            Оберіть своє місце ({clusters.length}):
          </div>
          <div className="thin-scroll flex max-h-[28dvh] flex-col divide-y divide-slate-100 overflow-y-auto">
            {clusters.map((cluster, idx) => (
              <button
                key={cluster.id}
                type="button"
                onClick={() => onSelectCluster(cluster)}
                className="flex min-h-[54px] items-center gap-3 px-1 py-2 text-left active:bg-slate-50"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1a73e8] text-xs font-bold text-white">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-[#202124]">
                    {cluster.street || formatCoords(cluster.lat, cluster.lon)}
                  </div>
                  <div className="truncate text-xs text-[#5f6368]">
                    {cluster.pois.map((p) => p.n).join(' • ')}
                    {cluster.spreadMeters > 0 ? ` (~${cluster.spreadMeters} м)` : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
