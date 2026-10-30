import type { ActiveDelivery } from '@oyoo/api-client';

export interface Stage {
  title: string;
  hint: string;
  /** Which leg the rider is on, for showing the right address and directions. */
  leg: 'pickup' | 'dropoff';
}

/** What the rider should do next, derived from the order and assignment statuses. */
export function deliveryStage(active: ActiveDelivery): Stage {
  const order = active.order.status;
  if (order === 'on_the_way') {
    return active.status === 'arrived_at_customer'
      ? {
          title: 'Hand over the order',
          hint: 'Ask the customer for the 4-digit code shown in their app.',
          leg: 'dropoff',
        }
      : { title: 'Deliver to the customer', hint: 'Head to the drop-off address.', leg: 'dropoff' };
  }
  if (order === 'picked_up') {
    return {
      title: 'Start the delivery',
      hint: 'Check the bag, then start the trip.',
      leg: 'dropoff',
    };
  }
  if (order === 'ready_for_pickup') {
    return {
      title: 'Pick up the order',
      hint: 'The order is ready. Confirm once it is in your bag.',
      leg: 'pickup',
    };
  }
  if (active.status === 'arrived_at_store') {
    return {
      title: 'Waiting for the order',
      hint: 'The restaurant is still preparing it. This screen updates automatically.',
      leg: 'pickup',
    };
  }
  return { title: 'Head to the restaurant', hint: 'Go to the pickup address.', leg: 'pickup' };
}
