import { useEffect, useState } from 'react';
import { PoiIndex } from '../lib/poiIndex';
import type { RawPoi } from '../types';

export interface PoiDatabaseState {
  index: PoiIndex | null;
  count: number;
  loading: boolean;
  error: string | null;
}

// завантаження та індексація локальної бази закладів києва
export function usePoiDatabase(): PoiDatabaseState {
  const [state, setState] = useState<PoiDatabaseState>({
    index: null,
    count: 0,
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch('/kyiv-pois.json');
        if (!response.ok) {
          throw new Error(`http ${response.status}`);
        }
        const raw = (await response.json()) as RawPoi[];
        if (cancelled) return;
        const index = new PoiIndex(raw);
        setState({
          index,
          count: raw.length,
          loading: false,
          error: null,
        });
      } catch (err) {
        if (cancelled) return;
        setState({
          index: null,
          count: 0,
          loading: false,
          error: err instanceof Error ? err.message : 'не вдалося завантажити базу орієнтирів',
        });
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
