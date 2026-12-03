import type { CustomerAddress, MinorUnits, OrderStatus, PaymentMethod } from '@oyoo/types';
import { addressSchema, firstError, type AddressInput, type CartItemInput } from '@oyoo/validation';
import { toErrorMessage, type OyooClient, type Result } from './core';
import { comboParts, isItemDealLive, itemDealPrice, type QuoteDeal } from './deals';

// ---------------------------------------------------------------------------
// Platform settings
// ---------------------------------------------------------------------------

export interface PublicSettings {
  currency: string;
  tax_bps: number;
  service_fee: MinorUnits;
  cod_enabled: boolean;
  online_payments_enabled: boolean;
  customer_cancel_window_seconds: number;
  /** Minutes a restaurant has to answer a new order before it is cancelled automatically. */
  merchant_accept_minutes: number;
  privacy_policy_url: string | null;
  terms_url: string | null;
  support_email: string | null;
}

export async function getPublicSettings(client: OyooClient): Promise<Result<PublicSettings>> {
  const { data, error } = await client
    .from('platform_settings')
    .select(
      'currency, tax_bps, service_fee, cod_enabled, online_payments_enabled, customer_cancel_window_seconds, merchant_accept_minutes, privacy_policy_url, terms_url, support_email',
    )
    .single();
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: normalizeMoney(data, ['service_fee']) as PublicSettings };
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

export interface StoreCategory {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
}

export async function listCategories(client: OyooClient): Promise<Result<StoreCategory[]>> {
  const { data, error } = await client
    .from('store_categories')
    .select('id, name, slug, icon')
    .order('sort_order');
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data ?? [] };
}

export interface StoreSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  cover_url: string | null;
  city: string;
  rating_avg: number;
  rating_count: number;
  prep_time_minutes: number;
  min_order_amount: MinorUnits;
  is_open: boolean;
  distance_meters: number | null;
  delivery_fee: MinorUnits | null;
  eta_minutes: number;
  categories: string[];
}

export type StoreSort = 'recommended' | 'distance' | 'rating' | 'delivery_time';

export interface ListStoresParams {
  lat?: number | null;
  lng?: number | null;
  category?: string | null;
  query?: string | null;
  sort?: StoreSort;
  limit?: number;
  offset?: number;
}

export async function listStores(
  client: OyooClient,
  params: ListStoresParams = {},
): Promise<Result<StoreSummary[]>> {
  const { data, error } = await client.rpc('list_stores', {
    p_lat: params.lat ?? null,
    p_lng: params.lng ?? null,
    p_category: params.category ?? null,
    p_query: params.query?.trim() || null,
    p_sort: params.sort ?? 'recommended',
    p_limit: params.limit ?? 30,
    p_offset: params.offset ?? 0,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return {
    ok: true,
    data: ((data ?? []) as StoreSummary[]).map((s) => ({
      ...s,
      rating_avg: Number(s.rating_avg),
      min_order_amount: Number(s.min_order_amount),
      delivery_fee: s.delivery_fee === null ? null : Number(s.delivery_fee),
    })),
  };
}

export interface MenuAddon {
  id: string;
  name: string;
  price: MinorUnits;
  is_available: boolean;
}
export interface MenuAddonGroup {
  id: string;
  name: string;
  min_select: number;
  max_select: number;
  addons: MenuAddon[];
}
export interface MenuVariant {
  id: string;
  name: string;
  /** Price to pay: after the item's discount, if it has one. */
  price: MinorUnits;
  /** Menu price before the item's discount (equal to price without one). */
  list_price: MinorUnits;
  is_available: boolean;
}
export interface MenuProduct {
  id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  image_url: string | null;
  /** Price to pay: after the item's discount, if it has one. */
  price: MinorUnits;
  /** Menu price before the item's discount (equal to price without one). */
  list_price: MinorUnits;
  /** Whole percent off this item while its discount is on, else null. */
  deal_percent: number | null;
  /** When the item's discount ends (null: no end, or no discount). */
  deal_ends_at: string | null;
  /** True for a combo deal: several items at one price (see combo_items). */
  is_combo: boolean;
  /** What a combo deal contains; empty for ordinary items. */
  combo_items: Array<{ product_id: string; name: string; quantity: number }>;
  is_available: boolean;
  /** When a dish sold out "for today" comes back on sale by itself. */
  available_again_at: string | null;
  stock_quantity: number | null;
  variants: MenuVariant[];
  addon_groups: MenuAddonGroup[];
}
export interface MenuSection {
  id: string | null;
  /** 'combos' for the restaurant's combo deals, shown first; apps show their own title for it. */
  kind?: 'combos';
  name: string;
  products: MenuProduct[];
}
export interface StoreDetail {
  id: string;
  name: string;
  description: string | null;
  logo_url: string | null;
  cover_url: string | null;
  address_line: string;
  city: string;
  phone: string | null;
  rating_avg: number;
  rating_count: number;
  prep_time_minutes: number;
  /** Extra minutes while the kitchen is in busy mode (already part of prep_time_minutes). */
  busy_extra_minutes: number;
  min_order_amount: MinorUnits;
  is_open: boolean;
  hours: Array<{ day_of_week: number; opens_at: string; closes_at: string }>;
  sections: MenuSection[];
}

type Row = Record<string, unknown>;

export async function getStoreMenu(
  client: OyooClient,
  storeId: string,
): Promise<Result<StoreDetail>> {
  const [storeRes, openRes, categoriesRes, productsRes] = await Promise.all([
    client
      .from('stores')
      .select(
        'id, name, description, logo_url, cover_url, address_line, city, phone, rating_avg, rating_count, prep_time_minutes, busy_extra_minutes, min_order_amount, store_hours(day_of_week, opens_at, closes_at)',
      )
      .eq('id', storeId)
      .maybeSingle(),
    client.rpc('is_store_open', { p_store_id: storeId }),
    client
      .from('product_categories')
      .select('id, name')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .order('sort_order'),
    client
      .from('products')
      .select(
        'id, category_id, name, description, image_url, price, deal_percent_bps, deal_ends_at, is_combo, is_available, available_again_at, product_combo_items!product_combo_items_combo_id_fkey(quantity, sort_order, item:products!product_combo_items_product_id_fkey(id, name, price)), stock_quantity, sort_order, product_variants(id, name, price, is_available, sort_order), product_addon_groups(id, name, min_select, max_select, sort_order, product_addons(id, name, price, is_available, sort_order))',
      )
      .eq('store_id', storeId)
      .eq('is_archived', false)
      .order('sort_order'),
  ]);
  const error = storeRes.error ?? openRes.error ?? categoriesRes.error ?? productsRes.error;
  if (error) return { ok: false, error: toErrorMessage(error) };
  if (!storeRes.data) return { ok: false, error: 'This restaurant is not available.' };

  const bySort = (a: Row, b: Row) => Number(a.sort_order) - Number(b.sort_order);
  const now = new Date();
  const products: MenuProduct[] = ((productsRes.data ?? []) as Row[]).map((p) => {
    const dealBps = isItemDealLive(p.deal_percent_bps as number | null, p.deal_ends_at as string | null, now)
      ? Number(p.deal_percent_bps)
      : null;
    const combo = p.is_combo ? comboParts(p) : null;
    return {
    id: p.id as string,
    category_id: (p.category_id as string | null) ?? null,
    name: p.name as string,
    description: (p.description as string | null) ?? null,
    image_url: (p.image_url as string | null) ?? null,
    price: itemDealPrice(Number(p.price), dealBps),
    // A combo's "was" price is its items bought separately.
    list_price: combo ? combo.list_price : Number(p.price),
    deal_percent: combo ? combo.percent : dealBps === null ? null : Math.round(dealBps / 100),
    deal_ends_at: dealBps === null ? null : ((p.deal_ends_at as string | null) ?? null),
    is_combo: Boolean(combo),
    combo_items: combo ? combo.items : [],
    is_available: Boolean(p.is_available),
    available_again_at: (p.available_again_at as string | null) ?? null,
    stock_quantity: p.stock_quantity === null ? null : Number(p.stock_quantity),
    variants: ((p.product_variants as Row[]) ?? []).sort(bySort).map((v) => ({
      id: v.id as string,
      name: v.name as string,
      price: itemDealPrice(Number(v.price), dealBps),
      list_price: Number(v.price),
      is_available: Boolean(v.is_available),
    })),
    addon_groups: ((p.product_addon_groups as Row[]) ?? []).sort(bySort).map((g) => ({
      id: g.id as string,
      name: g.name as string,
      min_select: Number(g.min_select),
      max_select: Number(g.max_select),
      addons: ((g.product_addons as Row[]) ?? []).sort(bySort).map((a) => ({
        id: a.id as string,
        name: a.name as string,
        price: Number(a.price),
        is_available: Boolean(a.is_available),
      })),
    })),
    };
  });

  const categories = (categoriesRes.data ?? []) as Array<{ id: string; name: string }>;
  const combos = products.filter((p) => p.is_combo);
  const items = products.filter((p) => !p.is_combo);
  const sections: MenuSection[] = categories
    .map((c) => ({
      id: c.id,
      name: c.name,
      products: items.filter((p) => p.category_id === c.id),
    }))
    .filter((s) => s.products.length > 0);
  // Combo deals come first, in a section of their own.
  if (combos.length) sections.unshift({ id: null, kind: 'combos', name: 'Deals', products: combos });
  const known = new Set(categories.map((c) => c.id));
  const other = items.filter((p) => !p.category_id || !known.has(p.category_id));
  if (other.length)
    sections.push({ id: null, name: sections.length ? 'More' : 'Menu', products: other });

  const s = storeRes.data as Row;
  return {
    ok: true,
    data: {
      id: s.id as string,
      name: s.name as string,
      description: (s.description as string | null) ?? null,
      logo_url: (s.logo_url as string | null) ?? null,
      cover_url: (s.cover_url as string | null) ?? null,
      address_line: s.address_line as string,
      city: s.city as string,
      phone: (s.phone as string | null) ?? null,
      rating_avg: Number(s.rating_avg),
      rating_count: Number(s.rating_count),
      prep_time_minutes: Number(s.prep_time_minutes),
      busy_extra_minutes: Number(s.busy_extra_minutes ?? 0),
      min_order_amount: Number(s.min_order_amount),
      is_open: Boolean(openRes.data),
      hours: (s.store_hours as StoreDetail['hours']) ?? [],
      sections,
    },
  };
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

const ADDRESS_COLUMNS =
  'id, user_id, label, line1, line2, city, latitude, longitude, instructions, is_default';

export async function listAddresses(client: OyooClient): Promise<Result<CustomerAddress[]>> {
  const { data, error } = await client
    .from('customer_addresses')
    .select(ADDRESS_COLUMNS)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as CustomerAddress[] };
}

export async function addAddress(
  client: OyooClient,
  userId: string,
  input: AddressInput,
): Promise<Result<CustomerAddress>> {
  const parsed = addressSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const a = parsed.data;
  if (a.isDefault) {
    const cleared = await client
      .from('customer_addresses')
      .update({ is_default: false })
      .eq('user_id', userId)
      .eq('is_default', true);
    if (cleared.error) return { ok: false, error: toErrorMessage(cleared.error) };
  }
  const { data, error } = await client
    .from('customer_addresses')
    .insert({
      user_id: userId,
      label: a.label,
      line1: a.line1,
      line2: a.line2 ?? null,
      city: a.city,
      latitude: a.latitude,
      longitude: a.longitude,
      instructions: a.instructions ?? null,
      is_default: a.isDefault,
    })
    .select(ADDRESS_COLUMNS)
    .single();
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as CustomerAddress };
}

export async function setDefaultAddress(
  client: OyooClient,
  userId: string,
  addressId: string,
): Promise<Result<null>> {
  const cleared = await client
    .from('customer_addresses')
    .update({ is_default: false })
    .eq('user_id', userId)
    .eq('is_default', true);
  if (cleared.error) return { ok: false, error: toErrorMessage(cleared.error) };
  const { error } = await client
    .from('customer_addresses')
    .update({ is_default: true })
    .eq('id', addressId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export async function deleteAddress(client: OyooClient, addressId: string): Promise<Result<null>> {
  const { error } = await client.from('customer_addresses').delete().eq('id', addressId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

export interface QuoteError {
  code: string;
  message: string;
  item?: number;
  minimum?: MinorUnits;
}
export interface QuoteLine {
  product_id: string;
  variant_id: string | null;
  product_name: string;
  variant_name: string | null;
  unit_price: MinorUnits;
  addons: Array<{ addon_id: string; name: string; price: MinorUnits }>;
  addons_unit_total: MinorUnits;
  quantity: number;
  line_total: MinorUnits;
  notes: string | null;
}
export interface Quote {
  ok: boolean;
  errors: QuoteError[];
  currency: string;
  store_name: string;
  items: QuoteLine[];
  subtotal: MinorUnits;
  discount: MinorUnits;
  delivery_fee: MinorUnits;
  service_fee: MinorUnits;
  tax: MinorUnits;
  /** Tip for the rider, part of the total. */
  tip: MinorUnits;
  total: MinorUnits;
  /** The restaurant's deal, when it has a live one (applied or not). */
  deal?: QuoteDeal;
  distance_meters: number | null;
  estimated_minutes: number;
}

function toRpcItems(items: CartItemInput[]) {
  return items.map((i) => ({
    product_id: i.productId,
    variant_id: i.variantId ?? null,
    addon_ids: i.addonIds ?? [],
    quantity: i.quantity,
    notes: i.notes ?? null,
  }));
}

export async function quoteOrder(
  client: OyooClient,
  input: {
    storeId: string;
    addressId: string;
    items: CartItemInput[];
    promoCode?: string | null;
    /** ISO time for a scheduled order; null/undefined = as soon as possible. */
    scheduledFor?: string | null;
    /** Tip for the rider in minor units (whole rupees). */
    tip?: number;
  },
): Promise<Result<Quote>> {
  const { data, error } = await client.rpc('quote_order', {
    p_store_id: input.storeId,
    p_address_id: input.addressId,
    p_items: toRpcItems(input.items),
    p_promo_code: input.promoCode?.trim() || null,
    p_scheduled_for: input.scheduledFor ?? null,
    p_tip: input.tip ?? 0,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as Quote };
}

export interface PlacedOrder {
  order_id: string;
  order_number: string;
  status: OrderStatus;
  total: MinorUnits;
  currency: string;
  payment_method: PaymentMethod;
  scheduled_for: string | null;
  replayed: boolean;
}

export async function placeOrder(
  client: OyooClient,
  input: {
    storeId: string;
    addressId: string;
    items: CartItemInput[];
    paymentMethod: 'cash' | 'online';
    idempotencyKey: string;
    promoCode?: string | null;
    deliveryInstructions?: string | null;
    scheduledFor?: string | null;
    tip?: number;
  },
): Promise<Result<PlacedOrder>> {
  const { data, error } = await client.rpc('place_order', {
    p_store_id: input.storeId,
    p_address_id: input.addressId,
    p_items: toRpcItems(input.items),
    p_payment_method: input.paymentMethod,
    p_idempotency_key: input.idempotencyKey,
    p_promo_code: input.promoCode?.trim() || null,
    p_delivery_instructions: input.deliveryInstructions?.trim() || null,
    p_scheduled_for: input.scheduledFor ?? null,
    p_tip: input.tip ?? 0,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as PlacedOrder };
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export interface OrderSummary {
  id: string;
  order_number: string;
  status: OrderStatus;
  total: MinorUnits;
  currency: string;
  created_at: string;
  store: { id: string; name: string; logo_url: string | null } | null;
  item_count: number;
}

export async function listMyOrders(
  client: OyooClient,
  opts: { limit?: number; before?: string } = {},
): Promise<Result<OrderSummary[]>> {
  let q = client
    .from('orders')
    .select(
      'id, order_number, status, total, currency, created_at, store:stores(id, name, logo_url), order_items(quantity)',
    )
    .order('created_at', { ascending: false })
    .limit(opts.limit ?? 20);
  if (opts.before) q = q.lt('created_at', opts.before);
  const { data, error } = await q;
  if (error) return { ok: false, error: toErrorMessage(error) };
  return {
    ok: true,
    data: ((data ?? []) as Row[]).map((o) => ({
      id: o.id as string,
      order_number: o.order_number as string,
      status: o.status as OrderStatus,
      total: Number(o.total),
      currency: o.currency as string,
      created_at: o.created_at as string,
      store: (o.store as OrderSummary['store']) ?? null,
      item_count: ((o.order_items as Array<{ quantity: number }>) ?? []).reduce(
        (n, i) => n + Number(i.quantity),
        0,
      ),
    })),
  };
}

export interface OrderDetail {
  id: string;
  order_number: string;
  scheduled_for: string | null;
  status: OrderStatus;
  payment_method: 'cash' | 'online';
  payment_status: string;
  currency: string;
  subtotal: MinorUnits;
  discount_total: MinorUnits;
  delivery_fee: MinorUnits;
  service_fee: MinorUnits;
  tax_total: MinorUnits;
  tip_amount: MinorUnits;
  /** Part of discount_total that came from the restaurant's deal. */
  deal_discount: MinorUnits;
  total: MinorUnits;
  delivery_address_line: string;
  delivery_latitude: number;
  delivery_longitude: number;
  delivery_city: string;
  delivery_instructions: string | null;
  cancellation_reason: string | null;
  estimated_ready_at: string | null;
  /** Delivery estimate kept up to date by the database (placed, accepted, picked up). */
  estimated_delivery_at: string | null;
  placed_at: string | null;
  delivered_at: string | null;
  created_at: string;
  store: { id: string; name: string; phone: string | null; logo_url: string | null } | null;
  items: Array<{
    id: string;
    product_id: string | null;
    variant_id: string | null;
    product_name: string;
    variant_name: string | null;
    unit_price: MinorUnits;
    addons_unit_total: MinorUnits;
    quantity: number;
    line_total: MinorUnits;
    notes: string | null;
    addons: Array<{ addon_id: string | null; addon_name: string; price: MinorUnits }>;
  }>;
  history: Array<{
    to_status: OrderStatus;
    actor: string;
    reason: string | null;
    created_at: string;
  }>;
  delivery_code: string | null;
  /** The problem the customer reported after delivery, if any. */
  issue: OrderIssue | null;
  review: {
    rating: number;
    rider_rating: number | null;
    comment: string | null;
    merchant_reply: string | null;
    created_at: string;
  } | null;
}

export async function getOrder(client: OyooClient, orderId: string): Promise<Result<OrderDetail>> {
  const { data, error } = await client
    .from('orders')
    .select(
      `id, order_number, scheduled_for, status, payment_method, payment_status, currency, subtotal, discount_total, delivery_fee,
       service_fee, tax_total, tip_amount, deal_discount, total, delivery_address_line, delivery_latitude, delivery_longitude, delivery_city, delivery_instructions, cancellation_reason,
       estimated_ready_at, estimated_delivery_at, placed_at, delivered_at, created_at,
       store:stores(id, name, phone, logo_url),
       order_items(id, product_id, variant_id, product_name, variant_name, unit_price, addons_unit_total, quantity, line_total, notes,
                   order_item_addons(addon_id, addon_name, price)),
       order_status_history(to_status, actor, reason, created_at),
       order_delivery_codes(code),
       reviews(rating, rider_rating, comment, merchant_reply, created_at),
       order_issues(id, kind, status, resolution_note, suggested_refund, created_at)`,
    )
    .eq('id', orderId)
    .maybeSingle();
  if (error) return { ok: false, error: toErrorMessage(error) };
  if (!data) return { ok: false, error: 'Order not found.' };
  const o = data as Row;
  const money = (v: unknown) => Number(v);
  const codes = o.order_delivery_codes as { code: string } | Array<{ code: string }> | null;
  return {
    ok: true,
    data: {
      ...(o as unknown as OrderDetail),
      subtotal: money(o.subtotal),
      discount_total: money(o.discount_total),
      delivery_fee: money(o.delivery_fee),
      service_fee: money(o.service_fee),
      tax_total: money(o.tax_total),
      tip_amount: money(o.tip_amount),
      deal_discount: money(o.deal_discount),
      total: money(o.total),
      items: ((o.order_items as Row[]) ?? []).map((i) => ({
        id: i.id as string,
        product_id: (i.product_id as string | null) ?? null,
        variant_id: (i.variant_id as string | null) ?? null,
        product_name: i.product_name as string,
        variant_name: (i.variant_name as string | null) ?? null,
        unit_price: money(i.unit_price),
        addons_unit_total: money(i.addons_unit_total),
        quantity: Number(i.quantity),
        line_total: money(i.line_total),
        notes: (i.notes as string | null) ?? null,
        addons: ((i.order_item_addons as Row[]) ?? []).map((a) => ({
          addon_id: (a.addon_id as string | null) ?? null,
          addon_name: a.addon_name as string,
          price: money(a.price),
        })),
      })),
      history: ((o.order_status_history as OrderDetail['history']) ?? []).sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      ),
      delivery_code: Array.isArray(codes) ? (codes[0]?.code ?? null) : (codes?.code ?? null),
      // One review per order; PostgREST may return it as an object or a one-item array.
      issue: toIssue(Array.isArray(o.order_issues) ? o.order_issues[0] : o.order_issues),
      review: (Array.isArray(o.reviews) ? o.reviews[0] : o.reviews) ?? null,
    },
  };
}

export async function cancelMyOrder(
  client: OyooClient,
  orderId: string,
  reason?: string,
): Promise<Result<null>> {
  const { error } = await client.rpc('customer_cancel_order', {
    p_order_id: orderId,
    p_reason: reason ?? null,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

function normalizeMoney<T extends Record<string, unknown>>(row: T, keys: string[]): T {
  const out: Record<string, unknown> = { ...row };
  for (const k of keys) if (out[k] !== null && out[k] !== undefined) out[k] = Number(out[k]);
  return out as T;
}

// ---------------------------------------------------------------------------
// Online payment and delivery tracking
// ---------------------------------------------------------------------------

/**
 * Starts the provider's hosted checkout for an unpaid online order. The server (Edge Function)
 * reads the amount from the database; `returnUrl` must be one of the app's own deep links.
 */
export async function startOnlinePayment(
  client: OyooClient,
  orderId: string,
  returnUrl: string,
): Promise<Result<{ checkout_url: string; expires_at: string }>> {
  const { data, error } = await client.functions.invoke('payments-start', {
    body: { order_id: orderId, return_url: returnUrl },
  });
  if (error) {
    // Function errors carry the JSON body ({ error }) in error.context.
    const context = (error as { context?: Response }).context;
    const body = context ? await context.json().catch(() => null) : null;
    return {
      ok: false,
      error: (body as { error?: string } | null)?.error ?? toErrorMessage(error),
    };
  }
  return { ok: true, data: data as { checkout_url: string; expires_at: string } };
}

export interface DeliveryStatus {
  assignment_status: string;
  rider_name: string;
  vehicle_type: string | null;
  latitude: number | null;
  longitude: number | null;
  location_updated_at: string | null;
}

/** The assigned rider's first name and latest position, or null before a rider accepts. */
export async function getDeliveryStatus(
  client: OyooClient,
  orderId: string,
): Promise<Result<DeliveryStatus | null>> {
  const { data, error } = await client.rpc('customer_delivery_status', { p_order_id: orderId });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data as DeliveryStatus | null) ?? null };
}

// ---------------------------------------------------------------------------
// Help and support
// ---------------------------------------------------------------------------

export type TicketCategory =
  'order_issue' | 'payment' | 'delivery' | 'account' | 'merchant' | 'rider' | 'other';

export interface TicketSummary {
  id: string;
  category: TicketCategory;
  subject: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  created_at: string;
  updated_at: string;
  order: { order_number: string } | null;
}

export interface TicketMessage {
  id: string;
  author_id: string | null;
  body: string;
  created_at: string;
}

export async function listMyTickets(client: OyooClient): Promise<Result<TicketSummary[]>> {
  const { data, error } = await client
    .from('support_tickets')
    .select('id, category, subject, status, created_at, updated_at, order:orders(order_number)')
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as unknown as TicketSummary[] };
}

export async function createSupportTicket(
  client: OyooClient,
  input: {
    category: TicketCategory;
    subject: string;
    body: string;
    orderId?: string | null;
    app?: 'customer' | 'rider' | 'merchant';
  },
): Promise<Result<string>> {
  const { data, error } = await client.rpc('create_support_ticket', {
    p_category: input.category,
    p_subject: input.subject.trim(),
    p_body: input.body.trim(),
    p_order_id: input.orderId ?? null,
    p_app: input.app ?? 'customer',
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as string };
}

export async function getTicket(
  client: OyooClient,
  ticketId: string,
): Promise<Result<TicketSummary & { user_id: string; messages: TicketMessage[] }>> {
  const { data, error } = await client
    .from('support_tickets')
    .select(
      'id, user_id, category, subject, status, created_at, updated_at, order:orders(order_number), messages:support_ticket_messages(id, author_id, body, created_at)',
    )
    .eq('id', ticketId)
    .single();
  if (error) return { ok: false, error: toErrorMessage(error) };
  const t = data as unknown as TicketSummary & { user_id: string; messages: TicketMessage[] };
  t.messages.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { ok: true, data: t };
}

export async function replyToTicket(
  client: OyooClient,
  input: { ticketId: string; userId: string; body: string },
): Promise<Result<null>> {
  const body = input.body.trim();
  if (!body) return { ok: false, error: 'Write a message.' };
  const { error } = await client
    .from('support_ticket_messages')
    .insert({ ticket_id: input.ticketId, author_id: input.userId, body });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

// ---------------------------------------------------------------------------
// Ratings and reviews
// ---------------------------------------------------------------------------

export interface StoreReview {
  id: string;
  rating: number;
  comment: string | null;
  author: string;
  created_at: string;
  merchant_reply: string | null;
  merchant_replied_at: string | null;
}

export async function submitReview(
  client: OyooClient,
  input: { orderId: string; rating: number; riderRating?: number | null; comment?: string | null },
): Promise<Result<null>> {
  const { error } = await client.rpc('submit_review', {
    p_order_id: input.orderId,
    p_rating: input.rating,
    p_rider_rating: input.riderRating ?? null,
    p_comment: input.comment?.trim() || null,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

/** Public reviews for a store, newest first (first names only). */
export async function listStoreReviews(
  client: OyooClient,
  storeId: string,
  opts: { limit?: number; before?: string } = {},
): Promise<Result<StoreReview[]>> {
  const { data, error } = await client.rpc('store_reviews', {
    p_store_id: storeId,
    p_limit: opts.limit ?? 20,
    p_before: opts.before ?? null,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as StoreReview[] };
}

// ---------------------------------------------------------------------------
// Favourite restaurants
// ---------------------------------------------------------------------------

export async function listFavoriteStoreIds(client: OyooClient): Promise<Result<string[]>> {
  const { data, error } = await client
    .from('favorite_stores')
    .select('store_id')
    .order('created_at', { ascending: false });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []).map((r) => r.store_id as string) };
}

export async function setFavoriteStore(
  client: OyooClient,
  userId: string,
  storeId: string,
  favorite: boolean,
): Promise<Result<null>> {
  const { error } = favorite
    ? await client.from('favorite_stores').upsert({ user_id: userId, store_id: storeId })
    : await client.from('favorite_stores').delete().eq('store_id', storeId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

// ---------------------------------------------------------------------------
// Home banners
// ---------------------------------------------------------------------------

export interface HomeBanner {
  id: string;
  title: string;
  subtitle: string | null;
  image_url: string | null;
  action: 'none' | 'store' | 'promo';
  store_id: string | null;
  promo_code: string | null;
}

/** Active banners in their date window (RLS hides the rest), in display order. */
export async function listHomeBanners(client: OyooClient): Promise<Result<HomeBanner[]>> {
  const { data, error } = await client
    .from('home_banners')
    .select('id, title, subtitle, image_url, action, store_id, promo_code')
    .order('sort_order')
    .limit(10);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as HomeBanner[] };
}

// ---------------------------------------------------------------------------
// Problems reported after delivery
// ---------------------------------------------------------------------------

export const ORDER_ISSUE_KINDS = [
  'missing_items',
  'wrong_items',
  'quality',
  'damaged',
  'late',
  'rider',
  'other',
] as const;
export type OrderIssueKind = (typeof ORDER_ISSUE_KINDS)[number];
/** Kinds that must name the items concerned. */
export const ITEM_ISSUE_KINDS: OrderIssueKind[] = ['missing_items', 'wrong_items'];
/** How long after delivery a problem can be reported (mirrors report_order_issue). */
export const ISSUE_WINDOW_MS = 48 * 3600_000;

export interface OrderIssue {
  id: string;
  kind: OrderIssueKind;
  status: 'open' | 'resolved' | 'rejected';
  resolution_note: string | null;
  suggested_refund: MinorUnits;
  created_at: string;
}

function toIssue(row: unknown): OrderIssue | null {
  if (!row) return null;
  const r = row as Record<string, unknown>;
  return { ...(r as unknown as OrderIssue), suggested_refund: Number(r.suggested_refund) };
}

/** Reports one problem with a delivered order (up to 48 hours after delivery). */
export async function reportOrderIssue(
  client: OyooClient,
  input: {
    orderId: string;
    kind: OrderIssueKind;
    items: Array<{ orderItemId: string; quantity: number }>;
    note: string | null;
  },
): Promise<Result<OrderIssue>> {
  const { data, error } = await client.rpc('report_order_issue', {
    p_order_id: input.orderId,
    p_kind: input.kind,
    p_items: input.items.map((i) => ({ order_item_id: i.orderItemId, quantity: i.quantity })),
    p_note: input.note?.trim() || null,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: toIssue(data)! };
}
