-- 030: Birdgarage z feedu na crawl (2026-12-05).
-- /google.xml vrací GitHub Actions od 4. 12. HTTP 403 a noční import padá.
-- Web je Shoptet s microdata, probe 2026-12-05 ověřil 3/3 produkty.
-- Noční import pak u crawl shopu dělá --refresh-known-urls na URL stávajících
-- řádků (shop_item_id i part_id zůstávají) a v neděli projde sitemapu; nové
-- položky se stejnou URL jako řádek z feedu se na něj napárují (import-feed.ts).
update shops
set source_type = 'crawl',
    base_url = coalesce(base_url, 'https://www.birdgarage.cz')
where id = 'birdgarage';
