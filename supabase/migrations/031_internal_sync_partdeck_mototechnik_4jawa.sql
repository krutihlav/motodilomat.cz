-- 031: Partdeck, Mototechnik a 4JAWA do noční interní synchronizace (2026-12-05).
-- Dry-run 2026-12-05 (vzorek ~300 stránek): partdeck 117 relevantních, mototechnik 206,
-- 4jawa 187 (ceny v EUR převedené kurzem ČNB, názvy polsky).
-- Crawler nově umí gzip sitemapy (Shoptet sitemap0.xml.gz, Upgates *.xml.gz),
-- Upgates (/p/<slug>, cena z meta tagů) a přeskakuje /en/ kopie stránek.
-- Nic se nezveřejní - public_listing zůstává false.
update shops
set internal_sync = true
where id in ('partdeck', 'mototechnik', '4jawa');
