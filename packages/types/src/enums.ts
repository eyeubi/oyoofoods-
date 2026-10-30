// These string unions mirror PostgreSQL enums in supabase/migrations. Keep them in sync;
// supabase/tests/enums.test.ts fails if they drift.

export const APP_ROLES = ['customer', 'rider', 'merchant', 'admin'] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended', 'deleted'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'suspended'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** Customer-visible order lifecycle. Payment and delivery progress are tracked separately. */
export const ORDER_STATUSES = [
  'pending_payment',
  'placed',
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
  'on_the_way',
  'delivered',
  'payment_failed',
  'rejected',
  'cancelled',
  'delivery_failed',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ['cash', 'online'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'refund_pending',
  'partially_refunded',
  'refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DELIVERY_ASSIGNMENT_STATUSES = [
  'offered',
  'accepted',
  'rejected',
  'expired',
  'cancelled',
  'arrived_at_store',
  'picked_up',
  'arrived_at_customer',
  'delivered',
  'failed',
] as const;
export type DeliveryAssignmentStatus = (typeof DELIVERY_ASSIGNMENT_STATUSES)[number];

export const PAYOUT_STATUSES = ['pending', 'processing', 'paid', 'failed', 'cancelled'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const STORE_MEMBER_ROLES = ['owner', 'manager', 'staff'] as const;
export type StoreMemberRole = (typeof STORE_MEMBER_ROLES)[number];

export const PROMO_DISCOUNT_TYPES = ['percent', 'fixed'] as const;
export type PromoDiscountType = (typeof PROMO_DISCOUNT_TYPES)[number];

export const SUPPORT_TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

/** Who performed a status change. 'system' covers webhooks, timeouts and scheduled jobs. */
export const ACTOR_TYPES = ['customer', 'merchant', 'rider', 'admin', 'system'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const VEHICLE_TYPES = ['motorbike', 'scooter', 'bicycle', 'car', 'on_foot'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];
