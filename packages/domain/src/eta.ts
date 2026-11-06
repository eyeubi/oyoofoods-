/**
 * Delivery time estimates. Travel is 4 minutes per km (whole minutes, rounded down), the same as
 * `private.travel_minutes` and `quote_order` in the database; an unknown distance counts as 10 minutes.
 */
export function travelMinutes(distanceMeters: number | null | undefined): number {
  if (distanceMeters === null || distanceMeters === undefined) return 10;
  return Math.floor((Math.max(0, distanceMeters) * 4) / 1000);
}

/** An order counts as late this long after its estimate (also when alerts are sent). */
export const LATE_AFTER_MS = 10 * 60_000;

/** A rider position older than this is not used to refine the estimate. */
const FRESH_LOCATION_MS = 3 * 60_000;

export interface ArrivalInput {
  /** `orders.estimated_delivery_at`. */
  estimatedDeliveryAt: string | null;
  /** True once the rider has the food (picked up / on the way). */
  pickedUp: boolean;
  /** Rider's straight-line distance to the customer, if known. */
  riderMetersAway?: number | null;
  riderLocationAt?: string | null;
  now?: number;
}

export interface Arrival {
  at: Date;
  late: boolean;
}

/**
 * When the order should arrive. After pickup a fresh rider position gives a live estimate;
 * otherwise the stored estimate is used. `late` once the stored estimate is 10 minutes past.
 */
export function estimateArrival(input: ArrivalInput): Arrival | null {
  const now = input.now ?? Date.now();
  const stored = input.estimatedDeliveryAt ? new Date(input.estimatedDeliveryAt).getTime() : null;
  const late = stored !== null && now > stored + LATE_AFTER_MS;
  const fresh =
    input.riderLocationAt !== null &&
    input.riderLocationAt !== undefined &&
    now - new Date(input.riderLocationAt).getTime() <= FRESH_LOCATION_MS;
  if (
    input.pickedUp &&
    fresh &&
    input.riderMetersAway !== null &&
    input.riderMetersAway !== undefined
  ) {
    // At least a minute away until the rider marks the delivery done.
    const minutes = Math.max(1, travelMinutes(input.riderMetersAway));
    return { at: new Date(now + minutes * 60_000), late };
  }
  if (stored === null) return null;
  return { at: new Date(Math.max(stored, now)), late };
}
