-- 029: příprava na spuštění (2026-12-05).
--
-- 1) Veřejnost řídí jen shops.public_listing. Dřív musela mít každá nabídka i
--    shop_products.is_public = true, ale nic ho nenastavovalo - nové produkty by
--    po spuštění zůstaly skryté. Nově: anon vidí nabídku, když je shop
--    public_listing a nabídka není ignored. Díl (parts) je veřejný, když má aspoň
--    jednu takovou nabídku. Sloupce is_public zůstávají (nepoužívané), nic se nemaže.
-- 2) Katalog ukazuje jen nabídky viděné za posledních 7 dní - produkt, který
--    shop stáhl, nesmí na webu viset se starou cenou.
--
-- Samotná migrace nic nezveřejní: public_listing je u všech shopů false.

create or replace view catalog_offers
with (security_invoker = true)
as
select
  sp.id,
  sp.shop_id,
  s.name as shop_name,
  sp.name,
  sp.price,
  coalesce(sp.in_stock, false) as in_stock,
  sp.url,
  sp.image_url,
  sp.part_id,
  sp.last_seen_at,
  sp.category,
  s.public_listing,
  s.internal_sync
from shop_products sp
join shops s on s.id = sp.shop_id
where coalesce(sp.match_status, '') <> 'ignored'
  and sp.price > 0
  and sp.last_seen_at > now() - interval '7 days';

drop policy if exists "Public read listed offers" on shop_products;
create policy "Public read listed offers" on shop_products for select
  using (
    coalesce(match_status, '') <> 'ignored'
    and exists (select 1 from shops s where s.id = shop_products.shop_id and s.public_listing)
  );

drop policy if exists "Public read listed offer models" on shop_product_models;
create policy "Public read listed offer models" on shop_product_models for select
  using (
    exists (
      select 1
      from shop_products p
      join shops s on s.id = p.shop_id
      where p.id = shop_product_models.shop_product_id
        and s.public_listing
        and coalesce(p.match_status, '') <> 'ignored'
    )
  );

drop policy if exists "Public read parts" on parts;
create policy "Public read parts" on parts for select
  using (
    exists (
      select 1
      from shop_products sp
      join shops s on s.id = sp.shop_id
      where sp.part_id = parts.id
        and s.public_listing
        and coalesce(sp.match_status, '') <> 'ignored'
    )
  );

drop policy if exists "Public read part_models" on part_models;
create policy "Public read part_models" on part_models for select
  using (
    exists (
      select 1
      from shop_products sp
      join shops s on s.id = sp.shop_id
      where sp.part_id = part_models.part_id
        and s.public_listing
        and coalesce(sp.match_status, '') <> 'ignored'
    )
  );

comment on column shop_products.is_public is
  'Nepoužívá se od migrace 029 - veřejnost řídí shops.public_listing (+ match_status <> ignored).';
comment on column parts.is_public is
  'Nepoužívá se od migrace 029 - díl je veřejný, když má nabídku shopu s public_listing.';
