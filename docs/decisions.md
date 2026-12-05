# Architektonická rozhodnutí

## 2026-09-22 – Crawl jako druhý typ zdroje dat (Fáze 3)

**Rozhodnutí:** Vedle XML feedů (`shops.source_type = 'feed'`) přidán `crawl` jako
alternativní zdroj nabídek. Gate `feed_permission` zůstává beze změny pro feedy;
pro crawl přibyl samostatný gate `crawl_enabled` (default `false`) a `base_url`.
`import-feed.ts` větví podle `source_type` a pro `crawl` volá
`src/lib/crawl/crawlShop.ts` místo `parseHeurekaFeed`.

**Proč:** Ne všechny e-shopy mají veřejný/svolený XML feed. Crawl (sitemapa +
JSON-LD `Product` na stránce produktu) umožňuje získat nabídky i bez feedu,
za cenu nižší frekvence a nutnosti respektovat robots.txt.

**Rate limiting a identifikace:** 1 request / 3 s / doména (`src/lib/crawl/httpClient.ts`),
User-Agent `MotodilomatBot/0.1 (+mailto:adas.kment@gmail.com)`, timeout 10 s,
max. 2 opakování při chybě/5xx. Než se cokoliv stáhne, ověří se `robots.txt`
(`src/lib/crawl/robots.ts`) - shop, který crawl zakazuje, se přeskočí.

**Seed shopů (migrace `008_seed_crawl_shops.sql`):** `base_url` u osmi shopů
(Fichtl krámek, Motokrámek, MOTOMAX, Partdeck, JAWA-KORDA, Jávárna, MVdily,
Motojelínek) doplněn na základě veřejného vyhledávání (název firmy + Heureka
recenze/Firmy.cz apod.) - přímé ověření přes fetch nebylo z tohoto prostředí
možné (odchozí síť je omezena na proxy pro vyhledávání). `crawl_enabled = false`
a `active = false` u všech: `scripts/probe-shops.ts` (workflow `probe-shops.yml`,
jen `workflow_dispatch`) musí nejdřív potvrdit robots.txt, sitemapu, platformu
a JSON-LD dřív, než se crawl pro konkrétní shop skutečně zapne. Nic z toho
zatím není veřejné (`shop_products.is_public` default `false`, žádná nová
anon select policy).

**Nepokryté zatím záměrně:** `is_public` na `shop_products` se nikde
automaticky nenastavuje - to bude ruční/admin krok pozdější fáze. `crawlShop()`
prochází celou sitemapu bez omezení počtu stránek; v produkci to reálně
poběží jen pro shopy s `crawl_enabled = true`, což zatím není žádný.

## 2026-09-22 – `feed_permission`/`crawl_enabled` = souhlas e-shopu, ne technické povolení zápisu

**Rozhodnutí:** `feed_permission` (a `crawl_enabled`) odteď znamenají výhradně
"e-shop souhlasil se zalistováním/feedem", ne "smíme si zdroj technicky
stáhnout a zapsat". `scripts/import-feed.ts` dostal `--internal` (viz
`RunImportOptions.enforceGate`), který skutečný import spustí i bez tohoto
gate - pro jednorázové interní ověření zdroje na produkčních datech předtím,
než e-shop osloví a získá se souhlas. Na rozdíl od `--dry-run` `--internal`
zapisuje do `shop_products`.

**Proč je to bezpečné:** zapsaná data zůstávají neveřejná stejně jako
u crawlu - `shop_products.is_public` default `false`, žádná anon select
policy (viz výše). `--internal` teda nic nepublikuje, jen umožní si na
reálných datech ověřit kvalitu feedu/crawlu dřív, než se s e-shopem řeší
spolupráce.

**MOTOMAX (migrace `010_motomax_google_feed.sql`):** první shop, na kterém se
`--internal` použil (`feed_permission` zůstává `false`).

**Dosažitelnost v probe-shops v2:** `src/lib/crawl/httpClient.ts` teď má
`fetchWithDiagnostics`, který na rozdíl od `fetchText` nezahazuje důvod
selhání - `probe-shops.ts` z něj staví explicitní sloupec dosažitelnosti
(`ok` / `http_error` 4xx-5xx / `timeout` / `dns`), oddělené od `robots.txt`
stavu (`found`/`not_found`/`unknown`). Shop `javarna` (base_url
`jawarna.cz`) má v probe-shops.ts speciální fallback: při `timeout`/`dns` se
navíc zkusí doména bez 'w' (`javarna.cz`) a obě varianty jdou do výstupu -
ukáže se tak, jde-li o překlep v seedu nebo o výpadek/blokaci.

## 2026-09-30 – javarna: crawl vypnut (ETIMEDOUT z GH Actions), crawl cron oddělen od feedů

**javarna:** `shops.crawl_enabled = false` (v DB už bylo, ověřeno 2026-09-30).
Důvod: ETIMEDOUT z GH Actions, pravděpodobná blokace – řešit oslovením.
Run #5 (2026-09-24) selhal na homepage, robots.txt i sitemap.xml
(`https://www.jawarna.cz`), přitom 22.-23. 9. se z Actions stáhlo 87 produktů
ze stejné domény - nejde tedy o překlep v `base_url`. Žádné proxy ani změna
User-Agent, blokaci neobcházíme. Pozor: `--internal` (interní workflow)
`crawl_enabled` ignoruje, takže `internal-import-verified-shops.yml` javarnu
dál zkusí, pokud je v seznamu shopů.

**Cron:** feed zdroje zůstávají v `import-feeds.yml` (3x denně), crawl zdroje
mají `import-crawl.yml` (1x denně, 03:00 UTC) a berou jen shopy s
`crawl_enabled = true` (= souhlas e-shopu, viz rozhodnutí z 2026-09-22) -
dokud žádný takový shop není, běh nic nedělá.

## 2026-09-30 – Pravidla kvality položek, název z Upgates, pojistka proti prázdnému crawlu

**Název u motojelinku (Upgates):** `extractMicrodataProduct` bral první
`itemprop="name"` v Product scope, což je vnořený
`<span itemprop="brand" itemscope><meta itemprop="name" content="CZ">`
(ověřeno na skutečném HTML 3 stránek, `name` byl "CZ", "CZ / HUN", "JAWA Moto
spol s r. o."). Název se teď čte jen z vlastní úrovně Product scope (bez
vnořených brand/manufacturer/offers), fallback `<h1>`, pak `og:title`
(bez přípony " :: SHOP"). Cena/dostupnost se dál čtou z vnořeného `offers`.
Už uložené řádky motojelinku mají starý (špatný) název, dokud je crawl
znovu nepřepíše.

**Pravidla (`src/lib/feed/itemQuality.ts`, po relevanci, před upsertem):**
vyřazeno (neukládá se) = cena po zaokrouhlení <= 0 / NaN, cena > 30 000 Kč,
top kategorie "Modely motocyklů, automobilů", název `^motocykl\b` nebo
`^motor (bez|kompletní)\b`. Flag v `shop_products.review_flags`
(migrace `011`) = `price_review` (15 000-30 000 Kč) a `modern_jawa` (název s
CL 42 / forty two / RVM / adventure / 300 CL). Ceny 1-9 Kč jsou legitimní
(šrouby, matice), žádný spodní práh neexistuje.

**Pojistka:** `runImport` při 0 položkách ze zdroje nevolá
`markStaleOutOfStock` (jen varování). `javarna` už není ve výchozím seznamu
`internal-import-verified-shops.yml`. Plánovaný `--internal` crawl se
nenasazuje, internal import zůstává jen ruční (`workflow_dispatch`).

## 2026-09-30 – Refresh known URLs, ignored řádky, MPN motojelinku = kódy MVdily

**Režim `--refresh-known-urls`** (`scripts/import-feed.ts`, workflow input
`refresh_known_urls`): jednorázově projde URL existujících řádků shopu ze
`shop_products` (ne sitemapu), se stejným rate limitem 1 req/3 s, robots.txt
a stropem requestů `max(--max-requests, počet URL + 10)`. Opravené položky
přepíšou stávající řádek (`itemId`/`url` se berou z uloženého řádku, takže
nevznikne duplicita). Po běhu se pending řádky bez `part_id`, které vrátily
404/410 nebo u kterých se stránka úspěšně stáhla a název zůstal tvořený jen
značkou (CZ, JAWA, "JAWA Moto spol s r. o." ...), označí
`match_status='ignored'`. Řádky, u kterých stažení selhalo (timeout, 5xx, DNS,
robots) nebo na které nedošlo (strop requestů), zůstávají pending pro další
refresh; lidská rozhodnutí (manual/auto/rejected) se nemění. `markStaleOutOfStock` se v tomto režimu
nevolá. Název tvořený jen značkou je navíc obecné pravidlo kvality
(`brand_name` v `itemQuality.ts`).

**Ignored:** 13 existujících řádků vyřazených pravidly (11 motomax "Modely
motocyklů, automobilů", 1 jawa-korda 99 900 Kč, 1 motojelinek 52 995 Kč) a 2
řádky s cenou 0 jsou `ignored`.

**MPN u motojelinku obsahuje kódy MVdily** (např. `mvdily0344`) - potenciální
párovací klíč, až bude MVdily zdroj dat (Tier B' / MPN ↔ kód MVdily).

## 2026-09-30 – Fáze 3: kanonické modely a parser (dry-run)

**Proč ručně:** vazby odvozené z toho, co se v názvech potkává, vedou k chybám
(sdílené díly ≠ stejný model, analýza zmínek run #7). Modely se seedují ručně
(`src/lib/models/seed.ts`, zdroj pravdy → migrace `013_seed_models.sql` se
generuje `npx tsx scripts/generate-models-seed.ts`, test hlídá shodu) a parser
(`src/lib/models/parseModels.ts`) na ně jen mapuje.

**Schéma (migrace `012`, `014`):** `models` = `id`(=slug), `slug`, `brand`, `name`,
`family` (řada, uvnitř které se rozvíjejí rozsahy), `displacement`,
`type_numbers`, `aliases`, `needs_verification`, `note` (+ `years`);
`type_code`/`popular_name` zrušeny. `part_models` + `match_level`
(`type|nickname|displacement|brand`), `source` (`name|description`),
`matched_text`. Obě tabulky byly při návrhu prázdné, migrace to hlídá.
Migrace 012/013 zatím **nejsou aplikované** na DB (ověřeno v transakci s
rollbackem).

**Seed (finální, 57 modelů):** ověřená typová čísla (Wikipedie, veteranportal,
jawa-50.cz, cezetmania), `needs_verification=false` u všech. Typ může sdílet víc
modelů (551 = obě Jawetty, 552 = tři Stadiony), ČZ 125/150 A/B/T/C mají typ
označený písmenem (`typeNumbers=['B']`), Jawa 90 je Trail (30, 36) a Roadster
(31, 37), Panelka má tři modely (559, 592, 360) a „354/06“ vede na
`kyvacka-350` i `panelka-350-360`. Bez seedu zůstávají Simson, předválečné ČZ,
ČZ 500, motokros 968/980 a „350 OHC“ (moderní Jawa, přidáno do flagu
`modern_jawa` v `itemQuality.ts`; už uložené řádky se nepřeflagují).
Čezeta + objem bez typu 501/502 = jen brand ČZ, ne skútr.

**Parser:** čísla typů/objemů se berou jen hned za značkou/přezdívkou (včetně
slepených `jawa350`, `babetta134`); rozsahy (`550-555`, `20-23`, `634 - 640`)
se rozvíjejí jen přes typy existující v seedu ve stejné řadě; dvouciferné typy
mimo Jawa 50 (Pérák 11/12) jen s „typ“; desetinná čísla (`58,25`) nejsou typy;
holé „551/552/90/11“ bez značky se ignorují; objem těsně před přezdívkou
je závazný („350 OHC“ není ohc-500); priorita `type > nickname > displacement > brand`, `displacement`/`brand` **nemají
vazbu na konkrétní model** (parser vrací jen `generic` zásahy). Motojelinek čte
modely za posledním `" - "`.

**Dry-run:** `docs/reports/models-dry-run-2026-09-30.md` (nic se nezapsalo do
`part_models`). Zjištění: `part_models` je klíčované na `parts`, pending
`shop_products` nemají `part_id`, a `displacement`/`brand` zásahy nemají
`model_id` – před zápisem je potřeba rozhodnout, co a kam se uloží.

**2026-10-01 – kvalita položek:** nová pravidla `merch` (trička, mikiny, čokolády,
plakáty, hrnky, klíčenky, přívěsky) a `simson_only` (Simson v názvu bez naší
značky/přezdívky) v `itemQuality.ts`; literatura (katalog, příručka) a nálepky
zůstávají. Pending → ignored se dělá až po schválení seznamu
(`scripts/preview-quality-ignored.ts`, `--apply`), seznam je v
`docs/reports/quality-ignored-preview-2026-10-01.md`.

**2026-10-07 – zpřesnění shlukování dílů:** (1) `part_models` dílu se berou jen
z nabídek s `model_match_level='type'` (celé nabídky, ne jen řádky type), jsou-li
ve shluku; jinak sjednocení všech. (2) Kód (`variant.code`) jen na jedné straně
párování neblokuje (rozdílný kód na obou stranách ano); do `variant` dílu se
kód dává jen když ho mají všechny nabídky. (3) Nejednoznačnost: partneři z jednoho
shopu, kteří jsou mezi sebou stejný díl (partType, varianta, modely a shodná `note`,
nebo ji nemá žádný), se spojí do jednoho shluku; rozdílná `note` = jiný díl, shluk
zůstává nejednoznačný (B). (4) `parseOfferName`: nový atribut
`variant.material` (guma, kůže, ocel, hliník, plast, bronz, …) jen z konce názvu
nebo ze závorky; nové barvy (béžová, rudá, tyrkysová, černo-…; víc barev se
spojí `+`). Dry-run nad DB: `docs/reports/parts-write-dry-run-2026-10-07.md`.

## 2026-10-21 – Noční interní import (`internal_sync`) pro PureBikes Dílna

**Rozhodnutí (Adam):** Dokud Motodílomat není veřejný, stahují se ceny ze všech
dosažitelných e-shopů **každou noc interně** – bez souhlasu e-shopu, protože se
nic nezveřejňuje. Mění se tím rozhodnutí z 2026-09-30 („plánovaný `--internal`
import se nenasazuje“).

- Nový sloupec `shops.internal_sync` (migrace `017_internal_sync.sql`) = shop jde
  do noční interní synchronizace. **Není to souhlas e-shopu** – na veřejném webu
  dál platí jen `feed_permission` / `crawl_enabled`.
- Workflow `import-internal-nightly.yml` (0:15 UTC): feed shopy celý feed,
  crawl shopy `--refresh-known-urls` (aktuální ceny a sklad známých produktů),
  v neděli navíc průchod sitemapou kvůli novým produktům. Na konci
  `write-product-models.ts --write`, aby nové položky měly vazby na modely.
  Sdílí `concurrency: import-crawl` s denním crawlem. Rate limit 1 req/3 s a
  robots.txt platí dál.
- Zapnuto pro `motomax` (Google feed), `motokramek`, `jawa-korda`, `motojelinek`
  a po probe 2026-10-21 (migrace `020`) i `birdgarage` (veřejný Shoptet
  `/google.xml`), `veteranmoto`, `jawasvet`, `motopisty`. Nezapnuto: `javarna`
  (ETIMEDOUT z GH Actions), `jawashop` (ceny v EUR – importér počítá s CZK),
  `retrotechna` (bez strukturovaných dat), `fichtlkramek`/`mvdily`/`partdeck`
  (sitemapa bez produktů).
- Kolo 2 (migrace `021`/`022`): zapnut `motoveterandily` (MVDILY, Shoptet,
  ~5 000 produktů). `motoren` (motoren.sk) zakazuje crawl v robots.txt –
  respektujeme. `4jawa` – 4jawa.cz neexistuje (DNS), čeká na správnou adresu.
  `extremebike` bez strukturovaných dat, `motospicka`/`mototechnik` bez produktů
  v sitemapě. Pozor: starý řádek `mvdily` (mvdily.cz) je slepý, e-shop MVDILY
  je na motoveterandily.cz.
- Každý shop běží ve vlastním jobu (matrix) souběžně – crawl velkých shopů
  (tisíce URL × 3 s) by jinak noc nestihl. Výsledky `probe-shops.ts` se nově
  ukládají i do tabulky `shop_probes` (migrace `019`).
- Data zůstávají `is_public = false`. Čte je interně aplikace **PureBikes Dílna**
  (dilna.purebikes.cz) přes funkci `dilna_part_prices` (migrace 016, jen čtení,
  token z Vaultu `dilna_token`) – návrh ceny dílu ve vyúčtování.
- **Před spuštěním veřejného webu** je potřeba souhlas e-shopů (feed_permission /
  crawl_enabled) – internal_sync na to nemá vliv.

**Nový e-shop:** vložit řádek do `shops` (`feed_url` + `feed_format`, nebo
`base_url` se `source_type='crawl'`), ověřit `probe-shops.yml` a jednorázově
`internal-import-verified-shops.yml` (s `shop_id`), pak `internal_sync = true`.

## 2026-10-25 – Veřejný web bez předchozího souhlasu e-shopů

**Rozhodnutí (Adam):** Ruší se pravidlo „před spuštěním veřejného webu je potřeba
souhlas e-shopů“. Zobrazujeme veřejné údaje (název, cena, dostupnost, odkaz) a
respektujeme opt-out.

- Nový sloupec `shops.public_listing` (migrace `024`) = shop jde na veřejný web.
  Rozhoduje Adam; `crawl_enabled` / `feed_permission` už na veřejnost vliv nemají.
  RLS: anon čte `shop_products` jen při `is_public` + `public_listing`.
- **Fotky** se nekopírují: `<img src={image_url}>` se načítá přímo ze serveru e-shopu
  (bez Next image optimizeru), s popiskem „foto: {shop}“; při chybě ikona.
  Popisy produktů nepřebíráme.
- **Opt-out:** stránka `/pro-eshopy` (robots.txt pravidlo pro MotodilomatBot,
  formulář → tabulka `contact_messages`, jen service role). Žádost o odstranění =
  `public_listing = false` + `internal_sync` podle domluvy.
- Jávárna (blokuje, data z 23. 9.) se nezobrazuje – nemá `internal_sync`.

**Katalog na webu (PR katalog):** čtecí SQL funkce `catalog_*` (migrace `025`,
`025b`, SECURITY INVOKER, platí RLS). Interní náhled: `SHOW_INTERNAL_PRODUCTS=true`
a zároveň `VERCEL_ENV != production` → service role a shopy s `internal_sync`.
Stránky: `/`, `/hledat`, `/model/[slug]`, `/dil/[slug]`, `/pro-eshopy`; bez
`NEXT_PUBLIC_LAUNCHED` vrací katalog 404 a `/` ukazuje coming soon.

**Dočasné:** kategorie na stránce modelu podle klíčových slov v názvu
(`catalog_category`, migrace 025b). Nahradí je kategorie kanonických dílů.

## 2026-12-05 – Příprava spuštění a nové e-shopy

- **Veřejnost řídí jen `shops.public_listing`** (migrace `029`). Per-řádkové
  `is_public` u `shop_products` i `parts` nic nenastavovalo, nové produkty by po
  spuštění zůstaly skryté. Anon vidí nabídku shopu s `public_listing`, která není
  `ignored`; díl je veřejný, když má aspoň jednu takovou nabídku. Sloupce
  `is_public` zůstávají, nepoužívají se.
- **Katalog ukazuje jen nabídky viděné za 7 dní** (`catalog_offers`, migrace `029`) –
  stažený produkt nesmí viset se starou cenou.
- **Birdgarage na crawl** (migrace `030`): `/google.xml` vrací GitHub Actions 403.
  Import páruje crawlované položky na existující řádky podle URL
  (`normalizeProductUrl`), takže se zachová `shop_item_id` i `part_id`.
- **Nové shopy** Partdeck (Upgates), Mototechnik (Shoptet), 4JAWA (polsky, EUR) –
  migrace `031` (`internal_sync`). Crawler: gzip sitemapy, detekce Upgates
  (`/p/<slug>`), cena z meta tagů (`product:price:amount`) jako poslední zdroj,
  přeskakuje `/en/` kopie. Ceny v cizí měně se při importu převádějí na Kč denním
  kurzem ČNB (`src/lib/feed/currency.ts`), původní cena zůstává v `raw`; bez kurzu
  se položka nezapíše.
- **Shlukování** běží v neděli v nočním workflow (`write-parts.ts --write`, jen
  shluky A). Dry-run 2026-12-05: 2 599 dílů (201 nových), 7 385 nabídek – zbylé
  nabídky jsou hlavně kusy bez protějšku v jiném shopu; další růst srovnání jde
  přes ruční frontu `/interni/parovani`.
- Sitemap a robots generuje Next (`src/app/sitemap.ts`, `robots.ts`); preview
  má `Disallow: /`. Denní `import-crawl.yml` cron vypnut (žádný shop nemá
  `crawl_enabled`).
