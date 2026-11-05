-- Oyoo Foods development seed. LOCAL / DEVELOPMENT ONLY — never run against production.
-- Demo accounts (password for all: OyooDev123!):
--   admin@oyoo.test      admin
--   customer@oyoo.test   customer
--   merchant@oyoo.test   merchant, owner of Ember Grill and Spice Route Kitchen
--   merchant2@oyoo.test  merchant, owner of Slice & Co.
--   rider@oyoo.test      rider (approved)
--   rider2@oyoo.test     rider (pending approval)
-- "Demo City" coordinates are arbitrary development data, not a launch market.

do $$
declare
  v_users jsonb := '[
    {"id": "a0000000-0000-4000-8000-000000000001", "email": "admin@oyoo.test",     "name": "Oyoo Admin",     "role": "customer"},
    {"id": "a0000000-0000-4000-8000-000000000002", "email": "customer@oyoo.test",  "name": "Demo Customer",  "role": "customer"},
    {"id": "a0000000-0000-4000-8000-000000000003", "email": "merchant@oyoo.test",  "name": "Demo Merchant",  "role": "merchant"},
    {"id": "a0000000-0000-4000-8000-000000000004", "email": "merchant2@oyoo.test", "name": "Second Merchant","role": "merchant"},
    {"id": "a0000000-0000-4000-8000-000000000005", "email": "rider@oyoo.test",     "name": "Demo Rider",     "role": "rider"},
    {"id": "a0000000-0000-4000-8000-000000000006", "email": "rider2@oyoo.test",    "name": "Pending Rider",  "role": "rider"}
  ]';
  u jsonb;
begin
  for u in select * from jsonb_array_elements(v_users) loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', (u ->> 'id')::uuid, 'authenticated', 'authenticated',
            u ->> 'email', extensions.crypt('OyooDev123!', extensions.gen_salt('bf')), now(),
            '{"provider": "email", "providers": ["email"]}',
            jsonb_build_object('full_name', u ->> 'name', 'requested_role', u ->> 'role'),
            now(), now(), '', '', '', '')
    on conflict (id) do nothing;

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), (u ->> 'id')::uuid, u ->> 'id',
            jsonb_build_object('sub', u ->> 'id', 'email', u ->> 'email', 'email_verified', true),
            'email', now(), now(), now())
    on conflict do nothing;
  end loop;
end;
$$;

insert into public.user_roles (user_id, role) values ('a0000000-0000-4000-8000-000000000001', 'admin')
on conflict do nothing;
update public.rider_profiles set approval_status = 'approved', vehicle_type = 'motorbike', vehicle_plate = 'DEV-001'
where user_id = 'a0000000-0000-4000-8000-000000000005';

insert into public.service_areas (id, name, city, center_lat, center_lng, radius_meters, base_fee, per_km_fee,
                                  included_meters, max_distance_meters, free_delivery_threshold)
values ('b0000000-0000-4000-8000-000000000001', 'Demo City Central', 'Demo City', 24.8607, 67.0011,
        20000, 19900, 4900, 2000, 12000, 500000)
on conflict (id) do nothing;

update public.platform_settings set currency = 'PKR', tax_bps = 800, service_fee = 4900,
       default_commission_bps = 1500, rider_base_fee = 25000;

insert into public.store_categories (id, name, slug, icon, sort_order) values
  ('c0000000-0000-4000-8000-000000000001', 'Burgers', 'burgers', 'hamburger', 1),
  ('c0000000-0000-4000-8000-000000000002', 'Pizza', 'pizza', 'pizza', 2),
  ('c0000000-0000-4000-8000-000000000003', 'Desi', 'desi', 'bowl', 3),
  ('c0000000-0000-4000-8000-000000000004', 'Chinese', 'chinese', 'noodles', 4),
  ('c0000000-0000-4000-8000-000000000005', 'Desserts', 'desserts', 'cake', 5),
  ('c0000000-0000-4000-8000-000000000006', 'Drinks', 'drinks', 'cup', 6)
on conflict (id) do nothing;

insert into public.stores (id, name, slug, description, phone, address_line, city, latitude, longitude,
                           status, prep_time_minutes, min_order_amount, created_by) values
  ('d0000000-0000-4000-8000-000000000001', 'Ember Grill', 'ember-grill',
   'Flame-grilled burgers and loaded fries.', '+15550000001', '12 Market Street', 'Demo City',
   24.8650, 67.0050, 'approved', 20, 800, 'a0000000-0000-4000-8000-000000000003'),
  ('d0000000-0000-4000-8000-000000000002', 'Spice Route Kitchen', 'spice-route-kitchen',
   'Slow-cooked curries, biryani and fresh naan.', '+15550000002', '48 Garden Road', 'Demo City',
   24.8550, 66.9950, 'approved', 30, 1000, 'a0000000-0000-4000-8000-000000000003'),
  ('d0000000-0000-4000-8000-000000000003', 'Slice & Co.', 'slice-and-co',
   'Stone-baked pizza by the slice or whole.', '+15550000003', '7 Harbour Lane', 'Demo City',
   24.8700, 67.0150, 'approved', 25, 0, 'a0000000-0000-4000-8000-000000000004'),
  ('d0000000-0000-4000-8000-000000000004', 'Sweet Corner (pending)', 'sweet-corner',
   'Awaiting admin approval — not visible to customers.', null, '3 Baker Street', 'Demo City',
   24.8600, 67.0100, 'pending', 15, 0, 'a0000000-0000-4000-8000-000000000004')
on conflict (id) do nothing;

insert into public.store_members (store_id, user_id, role) values
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'owner'),
  ('d0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'owner'),
  ('d0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004', 'owner'),
  ('d0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', 'owner')
on conflict do nothing;

insert into public.store_category_links (store_id, category_id) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003'),
  ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002'),
  ('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000005')
on conflict do nothing;

insert into public.product_categories (id, store_id, name, sort_order) values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Burgers', 1),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'Sides', 2),
  ('e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'Drinks', 3),
  ('e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002', 'Mains', 1),
  ('e0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000002', 'Breads', 2),
  ('e0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000003', 'Pizzas', 1)
on conflict do nothing;

insert into public.products (id, store_id, category_id, name, description, price, sort_order, is_available) values
  ('f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001',
   'Classic Smash Burger', 'Two smashed beef patties, cheddar, pickles, house sauce.', 89900, 1, true),
  ('f0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001',
   'Crispy Chicken Burger', 'Buttermilk fried chicken, slaw, chilli mayo.', 84900, 2, true),
  ('f0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002',
   'Loaded Fries', 'Fries with cheese sauce and jalapeños.', 49900, 1, true),
  ('f0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000003',
   'Fresh Lemonade', 'Made to order.', 29900, 1, true),
  ('f0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000004',
   'Chicken Biryani', 'Fragrant basmati rice layered with spiced chicken.', 119900, 1, true),
  ('f0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000004',
   'Daal Makhani', 'Black lentils simmered overnight with butter and cream.', 79900, 2, true),
  ('f0000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000005',
   'Garlic Naan', 'Tandoor-baked with garlic butter.', 19900, 1, true),
  ('f0000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000004',
   'Lamb Karahi (sold out)', 'Seasonal — currently unavailable.', 159900, 3, false),
  ('f0000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000006',
   'Margherita', 'Tomato, fior di latte, basil.', 109900, 1, true),
  ('f0000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000006',
   'Pepperoni', 'Tomato, mozzarella, pepperoni.', 129900, 2, true)
on conflict (id) do nothing;

insert into public.product_variants (product_id, name, price, sort_order) values
  ('f0000000-0000-4000-8000-000000000009', 'Medium (10")', 109900, 1),
  ('f0000000-0000-4000-8000-000000000009', 'Large (14")', 149900, 2),
  ('f0000000-0000-4000-8000-000000000010', 'Medium (10")', 129900, 1),
  ('f0000000-0000-4000-8000-000000000010', 'Large (14")', 174900, 2)
on conflict do nothing;

insert into public.product_addon_groups (id, product_id, name, min_select, max_select, sort_order) values
  ('aa000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'Extras', 0, 3, 1),
  ('aa000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000005', 'Spice level', 1, 1, 1)
on conflict do nothing;

insert into public.product_addons (group_id, name, price, sort_order) values
  ('aa000000-0000-4000-8000-000000000001', 'Extra cheese', 9900, 1),
  ('aa000000-0000-4000-8000-000000000001', 'Bacon', 14900, 2),
  ('aa000000-0000-4000-8000-000000000001', 'Fried egg', 9900, 3),
  ('aa000000-0000-4000-8000-000000000002', 'Mild', 0, 1),
  ('aa000000-0000-4000-8000-000000000002', 'Medium', 0, 2),
  ('aa000000-0000-4000-8000-000000000002', 'Hot', 0, 3)
on conflict do nothing;

insert into public.promo_codes (code, description, discount_type, value, max_discount, min_subtotal, per_user_limit)
values ('WELCOME10', '10% off your first order (max Rs 300)', 'percent', 1000, 30000, 100000, 1)
on conflict (code) do nothing;
