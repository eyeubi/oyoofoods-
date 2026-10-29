import type {
  AccountStatus,
  AppRole,
  ApprovalStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StoreMemberRole,
} from './enums';

/** Money is always an integer amount in minor units (e.g. cents). Never use floats for money. */
export type MinorUnits = number;

export interface Profile {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  avatar_url: string | null;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface UserRoleRow {
  user_id: string;
  role: AppRole;
  created_at: string;
}

export interface CustomerAddress {
  id: string;
  user_id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string;
  latitude: number;
  longitude: number;
  instructions: string | null;
  is_default: boolean;
}

export interface Store {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  cover_url: string | null;
  phone: string | null;
  address_line: string;
  city: string;
  latitude: number;
  longitude: number;
  service_area_id: string | null;
  status: ApprovalStatus;
  is_open: boolean;
  temporarily_closed_until: string | null;
  prep_time_minutes: number;
  min_order_amount: MinorUnits;
  rating_avg: number;
  rating_count: number;
  created_at: string;
}

export interface StoreMember {
  store_id: string;
  user_id: string;
  role: StoreMemberRole;
}

export interface Product {
  id: string;
  store_id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  image_url: string | null;
  price: MinorUnits;
  is_available: boolean;
  is_archived: boolean;
  sort_order: number;
}

export interface Order {
  id: string;
  order_number: string;
  customer_id: string;
  store_id: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  currency: string;
  subtotal: MinorUnits;
  discount_total: MinorUnits;
  delivery_fee: MinorUnits;
  service_fee: MinorUnits;
  tax_total: MinorUnits;
  total: MinorUnits;
  created_at: string;
  updated_at: string;
}
