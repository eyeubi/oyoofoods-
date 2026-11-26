-- Oyoo Food: the four main products on the customer home are Food, Oyoo Mart, Grocery and
-- Health & Beauty; home chefs get their own home section. The customer app opens these by slug.
insert into public.store_categories (name, slug, sort_order) values
  ('Oyoo Mart', 'oyoo-mart', 100),
  ('Grocery', 'grocery', 101),
  ('Health & Beauty', 'health-beauty', 102),
  ('Home Chef', 'home-chef', 103)
on conflict (slug) do nothing;

-- Oyoo Mart is now its own product, so the grocery category is just "Grocery".
update public.store_categories set name = 'Grocery', sort_order = 101
 where slug = 'grocery' and name = 'Grocery & Mart';
