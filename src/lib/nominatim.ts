import type { DestinationCandidate } from '../types';
import { KYIV_BOUNDS } from './geo';

interface NominatimItem {
  place_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  address?: {
    road?: string;
    house_number?: string;
    suburb?: string;
    borough?: string;
  };
}

// фолбек-пошук конкретних адрес у межах києва через nominatim api
export async function searchNominatimKyiv(
  query: string,
  signal?: AbortSignal,
): Promise<DestinationCandidate[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3 || !navigator.onLine) return [];

  // viewbox у форматі nominatim: left,top,right,bottom
  const viewbox = `${KYIV_BOUNDS.west},${KYIV_BOUNDS.north},${KYIV_BOUNDS.east},${KYIV_BOUNDS.south}`;
  const params = new URLSearchParams({
    format: 'jsonv2',
    'accept-language': 'uk',
    viewbox,
    bounded: '1',
    addressdetails: '1',
    limit: '6',
    q: trimmed,
  });

  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    signal,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) return [];
  const data = (await response.json()) as NominatimItem[];

  return data.map((item) => {
    const road = item.address?.road;
    const house = item.address?.house_number;
    const streetLine = road ? (house ? `${road}, ${house}` : road) : undefined;
    const district = item.address?.suburb || item.address?.borough;

    const primary = item.name || streetLine || item.display_name.split(',')[0];
    const subtitleParts = [
      streetLine && streetLine !== primary ? streetLine : undefined,
      district,
    ].filter(Boolean);

    return {
      id: `nom-${item.place_id}`,
      name: primary,
      subtitle: subtitleParts.join(' • ') || item.display_name.split(',').slice(1, 3).join(', ').trim(),
      lat: Number(item.lat),
      lon: Number(item.lon),
      source: 'nominatim' as const,
    };
  });
}
