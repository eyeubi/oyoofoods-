import type { ApprovalStatus, MinorUnits, OrderStatus, StoreMemberRole } from '@oyoo/types';
import {
  storeProfileSchema,
  firstError,
  UPLOAD_LIMITS,
  type StoreProfileInput,
} from '@oyoo/validation';
import { toErrorMessage, type OyooClient, type Result } from './core';

type Row = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Stores
// ---------------------------------------------------------------------------

export interface MerchantStore {
  id: string;
  name: string;
  description: string | null;
  phone: string | null;
  email: string | null;
  address_line: string;
  city: string;
  latitude: number;
  longitude: number;
  timezone: string;
  logo_url: string | null;
  cover_url: string | null;
  status: ApprovalStatus;
  approval_note: string | null;
  is_open: boolean;
  temporarily_closed_until: string | null;
  /** Includes busy-mode minutes while busy mode is on. */
  prep_time_minutes: number;
  busy_extra_minutes: number;
  busy_until: string | null;
  min_order_amount: MinorUnits;
  service_area_id: string | null;
  rating_avg: number;
  rating_count: number;
  role: StoreMemberRole;
}

const STORE_COLUMNS =
  'id, name, description, phone, email, address_line, city, latitude, longitude, timezone, logo_url, cover_url, status, approval_note, is_open, temporarily_closed_until, prep_time_minutes, busy_extra_minutes, busy_until, min_order_amount, service_area_id, rating_avg, rating_count';

export async function listMyStores(
  client: OyooClient,
  userId: string,
): Promise<Result<MerchantStore[]>> {
  const { data, error } = await client
    .from('store_members')
    .select(`role, store:stores(${STORE_COLUMNS})`)
    .eq('user_id', userId)
    .order('created_at');
  if (error) return { ok: false, error: toErrorMessage(error) };
  return {
    ok: true,
    data: ((data ?? []) as Row[])
      .filter((m) => m.store)
      .map((m) => {
        const s = m.store as Row;
        return {
          ...(s as unknown as MerchantStore),
          min_order_amount: Number(s.min_order_amount),
          rating_avg: Number(s.rating_avg),
          role: m.role as StoreMemberRole,
        };
      }),
  };
}

export async function registerStore(
  client: OyooClient,
  input: StoreProfileInput & { timezone: string },
): Promise<Result<string>> {
  const parsed = storeProfileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const s = parsed.data;
  const { data, error } = await client.rpc('register_store', {
    p_name: s.name,
    p_address_line: s.addressLine,
    p_city: s.city,
    p_latitude: s.latitude,
    p_longitude: s.longitude,
    p_phone: s.phone ?? null,
    p_description: s.description ?? null,
    p_timezone: input.timezone,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  // New stores start with the merchant's chosen prep time and minimum order.
  await client
    .from('stores')
    .update({ prep_time_minutes: s.prepTimeMinutes, min_order_amount: s.minOrderAmount })
    .eq('id', data as string);
  return { ok: true, data: data as string };
}

export type StorePatch = Partial<
  Pick<
    MerchantStore,
    | 'name'
    | 'description'
    | 'phone'
    | 'address_line'
    | 'city'
    | 'latitude'
    | 'longitude'
    | 'logo_url'
    | 'cover_url'
    | 'is_open'
    | 'temporarily_closed_until'
    | 'prep_time_minutes'
    | 'min_order_amount'
  >
>;

export async function updateStore(
  client: OyooClient,
  storeId: string,
  patch: StorePatch,
): Promise<Result<null>> {
  const { error, count } = await client
    .from('stores')
    .update(patch, { count: 'exact' })
    .eq('id', storeId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  if (count === 0) return { ok: false, error: 'You do not have permission to change this store.' };
  return { ok: true, data: null };
}

export interface HoursSlot {
  day_of_week: number;
  opens_at: string;
  closes_at: string;
}

export async function getStoreHours(
  client: OyooClient,
  storeId: string,
): Promise<Result<HoursSlot[]>> {
  const { data, error } = await client
    .from('store_hours')
    .select('day_of_week, opens_at, closes_at')
    .eq('store_id', storeId)
    .order('day_of_week');
  if (error) return { ok: false, error: toErrorMessage(error) };
  return {
    ok: true,
    data: ((data ?? []) as HoursSlot[]).map((h) => ({
      ...h,
      opens_at: h.opens_at.slice(0, 5),
      closes_at: h.closes_at.slice(0, 5),
    })),
  };
}

export async function setStoreHours(
  client: OyooClient,
  storeId: string,
  hours: HoursSlot[],
): Promise<Result<null>> {
  const { error } = await client.rpc('merchant_set_store_hours', {
    p_store_id: storeId,
    p_hours: hours,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

export interface MenuCategoryRow {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export async function listMenuCategories(
  client: OyooClient,
  storeId: string,
): Promise<Result<MenuCategoryRow[]>> {
  const { data, error } = await client
    .from('product_categories')
    .select('id, name, sort_order, is_active')
    .eq('store_id', storeId)
    .order('sort_order');
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as MenuCategoryRow[] };
}

export async function createMenuCategory(
  client: OyooClient,
  storeId: string,
  name: string,
): Promise<Result<null>> {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: 'Enter a category name.' };
  const existing = await listMenuCategories(client, storeId);
  const sort = existing.ok ? existing.data.reduce((m, c) => Math.max(m, c.sort_order), 0) + 1 : 0;
  const { error } = await client
    .from('product_categories')
    .insert({ store_id: storeId, name: trimmed, sort_order: sort });
  if (error)
    return {
      ok: false,
      error: /duplicate/i.test(error.message)
        ? 'That category already exists.'
        : toErrorMessage(error),
    };
  return { ok: true, data: null };
}

export async function updateMenuCategory(
  client: OyooClient,
  categoryId: string,
  patch: Partial<Pick<MenuCategoryRow, 'name' | 'sort_order' | 'is_active'>>,
): Promise<Result<null>> {
  const { error } = await client.from('product_categories').update(patch).eq('id', categoryId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export async function deleteMenuCategory(
  client: OyooClient,
  categoryId: string,
): Promise<Result<null>> {
  // Products in the category move to "uncategorised" (FK on delete set null).
  const { error } = await client.from('product_categories').delete().eq('id', categoryId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export interface ProductDraft {
  id?: string;
  name: string;
  description: string | null;
  price: MinorUnits;
  category_id: string | null;
  image_url: string | null;
  is_available: boolean;
  stock_quantity: number | null;
  variants: Array<{ id?: string; name: string; price: MinorUnits; is_available: boolean }>;
  addon_groups: Array<{
    id?: string;
    name: string;
    min_select: number;
    max_select: number;
    addons: Array<{ id?: string; name: string; price: MinorUnits; is_available: boolean }>;
  }>;
}

export async function saveProduct(
  client: OyooClient,
  storeId: string,
  draft: ProductDraft,
): Promise<Result<string>> {
  const { data, error } = await client.rpc('merchant_save_product', {
    p_store_id: storeId,
    p_product: draft,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as string };
}

/**
 * Marks a dish sold out or back on sale; any team member may do this. Sold out with
 * `backNextOpening` returns by itself when the restaurant next opens.
 */
export async function setProductAvailability(
  client: OyooClient,
  productId: string,
  available: boolean,
  backNextOpening = true,
): Promise<Result<{ is_available: boolean; available_again_at: string | null }>> {
  const { data, error } = await client.rpc('merchant_set_product_availability', {
    p_product_id: productId,
    p_available: available,
    p_back_next_opening: backNextOpening,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as { is_available: boolean; available_again_at: string | null } };
}

/** Removes a product from the menu while keeping it for order history. */
export async function archiveProduct(client: OyooClient, productId: string): Promise<Result<null>> {
  const { error } = await client
    .from('products')
    .update({ is_archived: true, is_available: false })
    .eq('id', productId);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

function randomName(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function readFile(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  return res.arrayBuffer();
}

/** Uploads an already-resized JPEG to public-media/stores/{storeId}/{folder}/… and returns its public URL. */
export async function uploadStoreImage(
  client: OyooClient,
  storeId: string,
  folder: 'logo' | 'cover' | 'products',
  fileUri: string,
): Promise<Result<string>> {
  const body = await readFile(fileUri);
  if (body.byteLength > UPLOAD_LIMITS.image.maxBytes)
    return { ok: false, error: 'Image is too large (max 5 MB).' };
  const path = `stores/${storeId}/${folder}/${randomName()}.jpg`;
  const { error } = await client.storage
    .from('public-media')
    .upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: client.storage.from('public-media').getPublicUrl(path).data.publicUrl };
}

export type DocumentType =
  | 'national_id'
  | 'driving_license'
  | 'vehicle_registration'
  | 'business_license'
  | 'tax_certificate'
  | 'food_permit'
  | 'other';

export interface VerificationDocument {
  id: string;
  doc_type: DocumentType;
  status: ApprovalStatus;
  review_note: string | null;
  created_at: string;
}

/** Uploads a KYC document to the private bucket and records it for admin review. */
export async function submitDocument(
  client: OyooClient,
  input: {
    userId: string;
    storeId: string | null;
    docType: DocumentType;
    fileUri: string;
    mimeType: string;
  },
): Promise<Result<null>> {
  if (!(UPLOAD_LIMITS.document.mimeTypes as readonly string[]).includes(input.mimeType)) {
    return { ok: false, error: 'Upload a JPEG, PNG or PDF file.' };
  }
  const body = await readFile(input.fileUri);
  if (body.byteLength > UPLOAD_LIMITS.document.maxBytes)
    return { ok: false, error: 'File is too large (max 10 MB).' };
  const ext =
    input.mimeType === 'application/pdf' ? 'pdf' : input.mimeType === 'image/png' ? 'png' : 'jpg';
  const path = `${input.userId}/${input.docType}-${randomName()}.${ext}`;
  const upload = await client.storage
    .from('documents')
    .upload(path, body, { contentType: input.mimeType, upsert: false });
  if (upload.error) return { ok: false, error: toErrorMessage(upload.error) };
  const { error } = await client.from('verification_documents').insert({
    owner_id: input.userId,
    store_id: input.storeId,
    doc_type: input.docType,
    storage_path: path,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export async function listMyDocuments(
  client: OyooClient,
  storeId: string | null,
): Promise<Result<VerificationDocument[]>> {
  let q = client
    .from('verification_documents')
    .select('id, doc_type, status, review_note, created_at')
    .order('created_at', { ascending: false });
  q = storeId ? q.eq('store_id', storeId) : q.is('store_id', null);
  const { data, error } = await q;
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as VerificationDocument[] };
}

// ---------------------------------------------------------------------------
// Orders and sales
// ---------------------------------------------------------------------------

export interface StoreOrderSummary {
  id: string;
  order_number: string;
  status: OrderStatus;
  total: MinorUnits;
  currency: string;
  created_at: string;
  placed_at: string | null;
  estimated_ready_at: string | null;
  /** Set by the database once the order is 10 minutes past its ready time. */
  kitchen_late_notified_at: string | null;
  contact_name: string | null;
  scheduled_for: string | null;
  item_count: number;
}

export async function listStoreOrders(
  client: OyooClient,
  storeId: string,
  statuses: OrderStatus[],
  opts: { limit?: number; before?: string } = {},
): Promise<Result<StoreOrderSummary[]>> {
  let q = client
    .from('orders')
    .select(
      'id, order_number, status, total, currency, created_at, placed_at, estimated_ready_at, kitchen_late_notified_at, scheduled_for, contact_name, order_items(quantity)',
    )
    .eq('store_id', storeId)
    .in('status', statuses)
    .order('created_at', { ascending: false })
    .limit(opts.limit ?? 30);
  if (opts.before) q = q.lt('created_at', opts.before);
  const { data, error } = await q;
  if (error) return { ok: false, error: toErrorMessage(error) };
  return {
    ok: true,
    data: ((data ?? []) as Row[]).map((o) => ({
      ...(o as unknown as StoreOrderSummary),
      total: Number(o.total),
      item_count: ((o.order_items as Array<{ quantity: number }>) ?? []).reduce(
        (n, i) => n + Number(i.quantity),
        0,
      ),
    })),
  };
}

export async function merchantUpdateOrderStatus(
  client: OyooClient,
  input: { orderId: string; to: OrderStatus; reason?: string | null; prepMinutes?: number | null },
): Promise<Result<null>> {
  const { error } = await client.rpc('merchant_update_order_status', {
    p_order_id: input.orderId,
    p_to: input.to,
    p_reason: input.reason ?? null,
    p_prep_minutes: input.prepMinutes ?? null,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export interface SalesSummary {
  currency: string;
  orders_total: number;
  orders_delivered: number;
  orders_cancelled: number;
  orders_in_progress: number;
  gross_sales: MinorUnits;
  commission: MinorUnits;
  net_earnings: MinorUnits;
  refunds: MinorUnits;
  pending_settlement: MinorUnits;
}

export async function getSalesSummary(
  client: OyooClient,
  storeId: string,
  from: Date,
  to: Date,
): Promise<Result<SalesSummary>> {
  const { data, error } = await client.rpc('merchant_sales_summary', {
    p_store_id: storeId,
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  const s = data as Row;
  const n = (k: string) => Number(s[k] ?? 0);
  return {
    ok: true,
    data: {
      currency: s.currency as string,
      orders_total: n('orders_total'),
      orders_delivered: n('orders_delivered'),
      orders_cancelled: n('orders_cancelled'),
      orders_in_progress: n('orders_in_progress'),
      gross_sales: n('gross_sales'),
      commission: n('commission'),
      net_earnings: n('net_earnings'),
      refunds: n('refunds'),
      pending_settlement: n('pending_settlement'),
    },
  };
}

export interface MerchantPayout {
  id: string;
  period_start: string;
  period_end: string;
  net_amount: MinorUnits;
  currency: string;
  status: string;
  paid_at: string | null;
}

export async function listMerchantPayouts(
  client: OyooClient,
  storeId: string,
): Promise<Result<MerchantPayout[]>> {
  const { data, error } = await client
    .from('merchant_payouts')
    .select('id, period_start, period_end, net_amount, currency, status, paid_at')
    .eq('store_id', storeId)
    .order('period_end', { ascending: false })
    .limit(20);
  if (error) return { ok: false, error: toErrorMessage(error) };
  return {
    ok: true,
    data: ((data ?? []) as Row[]).map((p) => ({
      ...(p as unknown as MerchantPayout),
      net_amount: Number(p.net_amount),
    })),
  };
}

// ---------------------------------------------------------------------------
// Reviews and team
// ---------------------------------------------------------------------------

export async function replyToReview(
  client: OyooClient,
  reviewId: string,
  reply: string,
): Promise<Result<null>> {
  const { error } = await client.rpc('merchant_reply_review', {
    p_review_id: reviewId,
    p_reply: reply.trim(),
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export interface TeamMember {
  user_id: string;
  full_name: string | null;
  email: string | null;
  role: StoreMemberRole;
  joined_at: string;
}

export interface StoreInvitation {
  id: string;
  email: string;
  role: StoreMemberRole;
  status: 'pending' | 'accepted' | 'revoked';
  created_at: string;
  expires_at: string;
}

export async function getTeam(
  client: OyooClient,
  storeId: string,
): Promise<Result<{ members: TeamMember[]; invitations: StoreInvitation[] }>> {
  const [members, invitations] = await Promise.all([
    client.rpc('merchant_team', { p_store_id: storeId }),
    client
      .from('store_invitations')
      .select('id, email, role, status, created_at, expires_at')
      .eq('store_id', storeId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }),
  ]);
  if (members.error) return { ok: false, error: toErrorMessage(members.error) };
  if (invitations.error) return { ok: false, error: toErrorMessage(invitations.error) };
  return {
    ok: true,
    data: {
      members: (members.data ?? []) as TeamMember[],
      invitations: (invitations.data ?? []) as StoreInvitation[],
    },
  };
}

export async function inviteTeamMember(
  client: OyooClient,
  input: { storeId: string; email: string; role: 'manager' | 'staff' },
): Promise<Result<null>> {
  const { error } = await client.rpc('merchant_invite_member', {
    p_store_id: input.storeId,
    p_email: input.email.trim(),
    p_role: input.role,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export async function revokeInvitation(
  client: OyooClient,
  invitationId: string,
): Promise<Result<null>> {
  const { error } = await client.rpc('merchant_revoke_invitation', {
    p_invitation_id: invitationId,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

/** Change a member's role, or remove them with role = null. */
export async function updateTeamMember(
  client: OyooClient,
  input: { storeId: string; userId: string; role: 'manager' | 'staff' | null },
): Promise<Result<null>> {
  const { error } = await client.rpc('merchant_update_member', {
    p_store_id: input.storeId,
    p_user_id: input.userId,
    p_role: input.role,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: null };
}

export interface MyInvitation {
  id: string;
  store_id: string;
  store_name: string;
  role: StoreMemberRole;
  expires_at: string;
}

export async function listMyInvitations(client: OyooClient): Promise<Result<MyInvitation[]>> {
  const { data, error } = await client.rpc('my_store_invitations');
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: (data ?? []) as MyInvitation[] };
}

export async function acceptInvitation(
  client: OyooClient,
  invitationId: string,
): Promise<Result<string>> {
  const { data, error } = await client.rpc('accept_store_invitation', {
    p_invitation_id: invitationId,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return { ok: true, data: data as string };
}

/**
 * Kitchen busy mode: adds 10, 20 or 30 minutes to the preparation time for 30, 60 or 120 minutes
 * (0 ends it). Any team member may do this.
 */
export async function setStoreBusy(
  client: OyooClient,
  storeId: string,
  extraMinutes: 0 | 10 | 20 | 30 | number,
  forMinutes = 60,
): Promise<
  Result<{ prep_time_minutes: number; busy_extra_minutes: number; busy_until: string | null }>
> {
  const { data, error } = await client.rpc('merchant_set_busy', {
    p_store_id: storeId,
    p_extra_minutes: extraMinutes,
    p_for_minutes: forMinutes,
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  return {
    ok: true,
    data: data as {
      prep_time_minutes: number;
      busy_extra_minutes: number;
      busy_until: string | null;
    },
  };
}

/** Best-selling dishes, busy hours, kitchen speed, rating and problems for a period (owners and managers). */
export interface SalesInsights {
  top_items: Array<{ name: string; quantity: number; revenue: MinorUnits }>;
  /** Delivered orders by hour of the day placed (0–23, restaurant-local); hours without orders are left out. */
  hours: Array<{ hour: number; orders: number }>;
  avg_ready_minutes: number | null;
  rating: { average: number | null; count: number };
  issues: Array<{ kind: string; count: number }>;
}

export async function getSalesInsights(
  client: OyooClient,
  storeId: string,
  from: Date,
  to: Date,
): Promise<Result<SalesInsights>> {
  const { data, error } = await client.rpc('merchant_sales_insights', {
    p_store_id: storeId,
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  if (error) return { ok: false, error: toErrorMessage(error) };
  const r = data as SalesInsights;
  return {
    ok: true,
    data: {
      ...r,
      top_items: r.top_items.map((i) => ({ ...i, revenue: Number(i.revenue) })),
      rating: {
        average: r.rating.average === null ? null : Number(r.rating.average),
        count: Number(r.rating.count),
      },
    },
  };
}
