import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { publicEnv } from '@/lib/env';

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface PlaceParts {
  line1: string;
  area: string | null;
  city: string | null;
}

/**
 * Address lookup behind one interface so the provider can change without touching screens.
 * - Google Geocoding API when EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is set (restrict the key to the
 *   app's bundle IDs and the Geocoding API).
 * - Otherwise the phone's built-in geocoder (Android/iOS, no key, lower coverage in some areas).
 * - On web without a key there is no geocoder; people pin their location or type the address.
 */
export interface Geocoder {
  name: 'google' | 'device';
  search(query: string): Promise<GeoPoint | null>;
  reverse(point: GeoPoint): Promise<PlaceParts | null>;
}

function googleGeocoder(key: string): Geocoder {
  const call = async (params: Record<string, string>) => {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?${new URLSearchParams({ ...params, key })}`;
    const res = await fetch(url);
    const body = (await res.json()) as {
      status: string;
      results: Array<{
        geometry: { location: { lat: number; lng: number } };
        address_components: Array<{ long_name: string; types: string[] }>;
      }>;
    };
    return body.status === 'OK' ? body.results : [];
  };
  return {
    name: 'google',
    async search(query) {
      const [first] = await call({ address: query });
      return first
        ? { latitude: first.geometry.location.lat, longitude: first.geometry.location.lng }
        : null;
    },
    async reverse(point) {
      const [first] = await call({ latlng: `${point.latitude},${point.longitude}` });
      if (!first) return null;
      const part = (type: string) =>
        first.address_components.find((c) => c.types.includes(type))?.long_name ?? null;
      return {
        line1: [part('street_number'), part('route')].filter(Boolean).join(' '),
        area: part('sublocality') ?? part('neighborhood'),
        city: part('locality') ?? part('administrative_area_level_2'),
      };
    },
  };
}

const deviceGeocoder: Geocoder = {
  name: 'device',
  async search(query) {
    const [first] = await Location.geocodeAsync(query);
    return first ? { latitude: first.latitude, longitude: first.longitude } : null;
  },
  async reverse(point) {
    const [place] = await Location.reverseGeocodeAsync(point);
    if (!place) return null;
    return {
      line1: [place.streetNumber, place.street ?? place.name].filter(Boolean).join(' '),
      area: place.district ?? null,
      city: place.city ?? place.subregion ?? null,
    };
  },
};

const key = publicEnv.ok ? publicEnv.env.googleMapsApiKey : undefined;

export const geocoder: Geocoder | null = key
  ? googleGeocoder(key)
  : Platform.OS !== 'web'
    ? deviceGeocoder
    : null;
