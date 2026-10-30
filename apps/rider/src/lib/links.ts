import { Linking } from 'react-native';

/**
 * Opens turn-by-turn directions in the phone's maps app. Uses the public Google Maps URL scheme,
 * which needs no API key and falls back to the browser when no maps app is installed.
 */
export function openDirections(latitude: number, longitude: number): void {
  void Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`,
  );
}

export function callPhone(phone: string): void {
  void Linking.openURL(`tel:${phone.replace(/[^+\d]/g, '')}`);
}

/** Distance for display: metres below 1 km, otherwise kilometres with one decimal. */
export function formatDistance(meters: number): string {
  return meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`;
}
