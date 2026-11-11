import type {
  ApprovalStatus,
  DeliveryAssignmentStatus,
  MinorUnits,
  OrderStatus,
  PaymentMethod,
  VehicleType,
} from '@oyoo/types';
import { firstError, riderVehicleSchema, type RiderVehicleInput } from '@oyoo/validation';
import { toErrorMessage, type OyooClient, type Result } from './core';

// ---------------------------------------------------------------------------
// Profile and vehicle
// ---------------------------------------------------------------------------

export interface RiderProfile {
  approval_status: ApprovalStatus;
  approval_note: string | null;
  vehicle_type: VehicleType | null;
  vehicle_plate: string | null;
  is_online: boolean;
  rating_avg: number;
  rating_count: number;
}

export async function getRiderProfile(
  client: OyooClient,
  userId: string,
): Promise<Result<RiderProfile>> {
  const { data, error } = await client
    .from('rider_profiles')
    .select(
      'approval_status, approval_note, vehicle_type, vehicle_plate, is_online, rating_avg, rating_count',
    )
    .eq('user_id', userId)
    .single();
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as RiderProfile };
}

export async function updateRiderVehicle(
  client: OyooClient,
  userId: string,
  input: RiderVehicleInput,
): Promise<Result<null>> {
  const parsed = riderVehicleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const { error } = await client
    .from('rider_profiles')
    .update({
      vehicle_type: parsed.data.vehicleType,
      vehicle_plate: parsed.data.vehiclePlate || null,
    })
    .eq('user_id', userId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

// ---------------------------------------------------------------------------
// Work: offers and the active delivery
// ---------------------------------------------------------------------------

interface Place {
  name: string;
  address_line: string;
  city: string;
  latitude: number;
  longitude: number;
}

/** An offer shows a summary only; customer details appear once the rider accepts. */
export interface DeliveryOffer {
  id: string;
  order_id: string;
  order_number: string;
  expires_at: string;
  rider_fee: MinorUnits;
  /** Added by the customer at checkout; paid to the rider in full on delivery. */
  tip: MinorUnits;
  currency: string;
  payment_method: PaymentMethod;
  cash_to_collect: MinorUnits;
  distance_meters: number;
  pickup_distance_meters: number | null;
  dropoff_city: string;
  item_count: number;
  store: Place;
}

export interface ActiveDelivery {
  id: string;
  status: DeliveryAssignmentStatus;
  rider_fee: MinorUnits;
  tip: MinorUnits;
  accepted_at: string | null;
  order: {
    id: string;
    order_number: string;
    status: OrderStatus;
    currency: string;
    payment_method: PaymentMethod;
    total: MinorUnits;
    cash_to_collect: MinorUnits;
    delivery_address_line: string;
    delivery_city: string;
    delivery_latitude: number;
    delivery_longitude: number;
    delivery_instructions: string | null;
    distance_meters: number;
    contact_name: string | null;
    contact_phone: string | null;
    estimated_ready_at: string | null;
    items: Array<{ name: string; variant: string | null; quantity: number; addons: string[] }>;
  };
  store: Place & { phone: string | null };
}

export interface RiderWork {
  is_online: boolean;
  vehicle_type: VehicleType | null;
  location_update_interval_seconds: number;
  offer: DeliveryOffer | null;
  active: ActiveDelivery | null;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
}

export type DeliveryStep =
  'arrived_at_store' | 'picked_up' | 'on_the_way' | 'arrived_at_customer' | 'release' | 'failed';

async function workRpc(
  client: OyooClient,
  fn: string,
  args?: Record<string, unknown>,
): Promise<Result<RiderWork>> {
  const { data, error } = await client.rpc(fn, args);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as RiderWork };
}

export function getRiderWork(client: OyooClient): Promise<Result<RiderWork>> {
  return workRpc(client, 'rider_get_work');
}

export function setRiderOnline(
  client: OyooClient,
  online: boolean,
  at?: Coordinates | null,
): Promise<Result<RiderWork>> {
  return workRpc(client, 'rider_set_online', {
    p_online: online,
    p_latitude: at?.latitude ?? null,
    p_longitude: at?.longitude ?? null,
  });
}

export async function updateRiderLocation(
  client: OyooClient,
  at: Coordinates,
): Promise<Result<null>> {
  const { error } = await client.rpc('rider_update_location', {
    p_latitude: at.latitude,
    p_longitude: at.longitude,
    p_heading: at.heading ?? null,
    p_speed: at.speed ?? null,
    p_accuracy: at.accuracy ?? null,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export function respondToOffer(
  client: OyooClient,
  assignmentId: string,
  accept: boolean,
  reason?: string | null,
): Promise<Result<RiderWork>> {
  return workRpc(client, 'rider_respond_to_offer', {
    p_assignment_id: assignmentId,
    p_accept: accept,
    p_reason: reason ?? null,
  });
}

export function advanceDelivery(
  client: OyooClient,
  assignmentId: string,
  step: DeliveryStep,
  reason?: string | null,
): Promise<Result<RiderWork>> {
  return workRpc(client, 'rider_delivery_step', {
    p_assignment_id: assignmentId,
    p_step: step,
    p_reason: reason ?? null,
  });
}

export interface CompleteDeliveryResult {
  ok: boolean;
  attempts_left: number;
  error?: string;
}

/** Wrong codes are not errors: the result says how many attempts remain. */
export async function completeDelivery(
  client: OyooClient,
  assignmentId: string,
  code: string,
): Promise<Result<CompleteDeliveryResult>> {
  const { data, error } = await client.rpc('rider_complete_delivery', {
    p_assignment_id: assignmentId,
    p_code: code,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as CompleteDeliveryResult };
}

// ---------------------------------------------------------------------------
// Earnings and history
// ---------------------------------------------------------------------------

export interface RiderEarnings {
  currency: string;
  deliveries: number;
  /** All rider ledger lines in the period, tips included. */
  earnings: MinorUnits;
  /** Tips in the period (part of `earnings`). */
  tips: MinorUnits;
  cash_collected: MinorUnits;
  cash_in_hand: MinorUnits;
  unpaid_earnings: MinorUnits;
}

export async function getRiderEarnings(
  client: OyooClient,
  from: Date,
  to: Date,
): Promise<Result<RiderEarnings>> {
  const { data, error } = await client.rpc('rider_earnings_summary', {
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as RiderEarnings };
}

export interface DeliveryHistoryItem {
  id: string;
  status: DeliveryAssignmentStatus;
  rider_fee: MinorUnits;
  delivered_at: string | null;
  failure_reason: string | null;
  created_at: string;
  order: {
    order_number: string;
    delivery_city: string;
    payment_method: PaymentMethod;
    total: MinorUnits;
    currency: string;
  } | null;
}

export async function listDeliveryHistory(
  client: OyooClient,
  opts: { limit?: number; before?: string } = {},
): Promise<Result<DeliveryHistoryItem[]>> {
  let q = client
    .from('delivery_assignments')
    .select(
      'id, status, rider_fee, delivered_at, failure_reason, created_at, order:orders(order_number, delivery_city, payment_method, total, currency)',
    )
    .in('status', ['delivered', 'failed'])
    .order('created_at', { ascending: false })
    .limit(opts.limit ?? 30);
  if (opts.before) q = q.lt('created_at', opts.before);
  const { data, error } = await q;
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as unknown as DeliveryHistoryItem[] };
}
