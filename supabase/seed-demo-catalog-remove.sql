-- Removes the demo catalog created by seed-demo-catalog.sql (stores d000…0001-0004 and their menus).
-- Orders placed against demo stores block deletion (on delete restrict); cancel/clean those first.
begin;
delete from public.promo_codes where code = 'WELCOME10' and times_redeemed = 0;
delete from public.stores where id in ('d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002',
  'd0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004');
delete from public.store_categories where id::text like 'c0000000-%';
delete from public.service_areas where id = 'b0000000-0000-4000-8000-000000000001';
commit;
