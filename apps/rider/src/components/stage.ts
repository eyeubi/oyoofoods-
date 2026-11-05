import type { ActiveDelivery } from '@oyoo/api-client';
import type { RiderKey } from '@/i18n/en';

export interface Stage {
  /** Translation keys; render with t(). */
  title: RiderKey;
  hint: RiderKey;
  /** Which leg the rider is on, for showing the right address and directions. */
  leg: 'pickup' | 'dropoff';
}

/** What the rider should do next, derived from the order and assignment statuses. */
export function deliveryStage(active: ActiveDelivery): Stage {
  const order = active.order.status;
  if (order === 'on_the_way') {
    return active.status === 'arrived_at_customer'
      ? {
          title: 'stage.handOver',
          hint: 'stage.handOverHint',
          leg: 'dropoff',
        }
      : { title: 'stage.deliver', hint: 'stage.deliverHint', leg: 'dropoff' };
  }
  if (order === 'picked_up') {
    return {
      title: 'stage.start',
      hint: 'stage.startHint',
      leg: 'dropoff',
    };
  }
  if (order === 'ready_for_pickup') {
    return {
      title: 'stage.pickUp',
      hint: 'stage.pickUpHint',
      leg: 'pickup',
    };
  }
  if (active.status === 'arrived_at_store') {
    return {
      title: 'stage.waiting',
      hint: 'stage.waitingHint',
      leg: 'pickup',
    };
  }
  return { title: 'stage.toRestaurant', hint: 'stage.toRestaurantHint', leg: 'pickup' };
}
