import type { useT } from '@oyoo/ui';

type T = ReturnType<typeof useT>;

const BUILT_IN_LABELS = ['Home', 'Work', 'Other'];

/** Address labels are stored in English; the three built-in ones are shown translated. */
export function addressLabel(t: T, label: string): string {
  return BUILT_IN_LABELS.includes(label) ? t(`addresses.label.${label}`) : label;
}

/** The GPS point has no saved address, so its label is translated at display time. */
export function placeLabel(t: T, point: { label: string; addressId: string | null }): string {
  return point.addressId ? addressLabel(t, point.label) : t('home.currentLocation');
}
