import type { ActorType, OrderStatus } from '@oyoo/types';

export interface OrderTransition {
  from: OrderStatus;
  to: OrderStatus;
  actors: readonly ActorType[];
}

/**
 * Allowed order status transitions and who may perform them.
 *
 * The database table `order_status_transitions` is the enforced source of truth;
 * this copy exists so UIs can decide which actions to show. A test asserts both match.
 */
export const ORDER_TRANSITIONS: readonly OrderTransition[] = [
  { from: 'pending_payment', to: 'placed', actors: ['system'] },
  { from: 'pending_payment', to: 'payment_failed', actors: ['system'] },
  { from: 'pending_payment', to: 'cancelled', actors: ['customer', 'admin', 'system'] },

  { from: 'placed', to: 'accepted', actors: ['merchant', 'admin'] },
  { from: 'placed', to: 'rejected', actors: ['merchant', 'admin'] },
  { from: 'placed', to: 'cancelled', actors: ['customer', 'admin', 'system'] },

  { from: 'accepted', to: 'preparing', actors: ['merchant', 'admin'] },
  { from: 'accepted', to: 'cancelled', actors: ['merchant', 'admin'] },

  { from: 'preparing', to: 'ready_for_pickup', actors: ['merchant', 'admin'] },
  { from: 'preparing', to: 'cancelled', actors: ['merchant', 'admin'] },

  { from: 'ready_for_pickup', to: 'picked_up', actors: ['rider', 'admin'] },
  { from: 'ready_for_pickup', to: 'cancelled', actors: ['admin'] },

  { from: 'picked_up', to: 'on_the_way', actors: ['rider', 'admin'] },
  { from: 'picked_up', to: 'delivery_failed', actors: ['rider', 'admin'] },

  { from: 'on_the_way', to: 'delivered', actors: ['rider', 'admin'] },
  { from: 'on_the_way', to: 'delivery_failed', actors: ['rider', 'admin'] },
];

export const TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  'delivered',
  'payment_failed',
  'rejected',
  'cancelled',
  'delivery_failed',
];

export function isTerminalStatus(status: OrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.includes(status);
}

export function canTransition(from: OrderStatus, to: OrderStatus, actor: ActorType): boolean {
  return ORDER_TRANSITIONS.some((t) => t.from === from && t.to === to && t.actors.includes(actor));
}

export function nextStatusesFor(from: OrderStatus, actor: ActorType): OrderStatus[] {
  return ORDER_TRANSITIONS.filter((t) => t.from === from && t.actors.includes(actor)).map(
    (t) => t.to,
  );
}

/** Human-readable labels for customer-facing UIs. */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment',
  placed: 'Order placed',
  accepted: 'Accepted by restaurant',
  preparing: 'Preparing',
  ready_for_pickup: 'Ready for pickup',
  picked_up: 'Picked up',
  on_the_way: 'On the way',
  delivered: 'Delivered',
  payment_failed: 'Payment failed',
  rejected: 'Rejected by restaurant',
  cancelled: 'Cancelled',
  delivery_failed: 'Delivery failed',
};
