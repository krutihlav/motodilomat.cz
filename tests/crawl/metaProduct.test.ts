import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { extractMetaProduct, parseLoosePrice } from '../../src/lib/crawl/metaProduct';
import { extractProductEvidence } from '../../src/lib/crawl/productEvidence';
import { decodeBody } from '../../src/lib/crawl/decodeBody';
import { detectPlatform } from '../../src/lib/crawl/platform';
import { isLikelyProductUrl } from '../../src/lib/crawl/productUrl';

const UPGATES_PAGE = `<!doctype html><html><head>
<meta name="web_author" content="UPgates">
<meta property="og:type" content="product">
<meta property="og:title" content="Spojkový váleček | Partdeck">
<meta property="og:image" content="https://partdeck-1.s28.cdn-upgates.com/_cache/3/3/foto.jpeg">
<meta content="179.00" property="product:price:amount">
<meta property="product:price:currency" content="CZK">
<meta property="product:availability" content="in stock">
</head><body><h1 class="title">Spojkový váleček s mazací drážkou - typ ČZ (355-28-042)</h1></body></html>`;

describe('extractMetaProduct', () => {
  it('čte cenu, měnu, dostupnost a název z h1', () => {
    const product = extractMetaProduct(UPGATES_PAGE, 'https://www.partdeck.cz/p/x');
    expect(product).toMatchObject({
      name: 'Spojkový váleček s mazací drážkou - typ ČZ (355-28-042)',
      priceVat: 179,
      priceCurrency: 'CZK',
      inStock: true,
      imageUrl: 'https://partdeck-1.s28.cdn-upgates.com/_cache/3/3/foto.jpeg',
    });
  });

  it('bez ceny nic', () => {
    expect(extractMetaProduct('<h1>Kategorie</h1>', 'https://x.test/')).toBeNull();
  });

  it('extractProductEvidence vrátí kind meta až po JSON-LD/microdata', () => {
    expect(extractProductEvidence(UPGATES_PAGE, 'https://www.partdeck.cz/p/x')?.kind).toBe('meta');
  });
});

describe('parseLoosePrice', () => {
  it('české i anglické zápisy', () => {
    expect(parseLoosePrice('1 290,50 Kč')).toBe(1290.5);
    expect(parseLoosePrice('1.290,50')).toBe(1290.5);
    expect(parseLoosePrice('1,290.50')).toBe(1290.5);
    expect(parseLoosePrice('0')).toBeUndefined();
  });
});

describe('Upgates a gzip sitemapy', () => {
  it('pozná Upgates podle CDN a web_author', () => {
    expect(detectPlatform(UPGATES_PAGE, new Headers())).toBe('upgates');
  });

  it('produkt je /p/<slug>, kategorie ne', () => {
    expect(isLikelyProductUrl('https://www.partdeck.cz/p/mastek-pro-montaz-dusi', 'upgates')).toBe(true);
    expect(isLikelyProductUrl('https://www.partdeck.cz/dily-jawa', 'upgates')).toBe(false);
  });

  it('rozbalí .xml.gz podle magic bytes', () => {
    const xml = '<?xml version="1.0"?><urlset><url><loc>https://x.test/p/a</loc></url></urlset>';
    expect(decodeBody(new Uint8Array(gzipSync(xml)))).toBe(xml);
    expect(decodeBody(new TextEncoder().encode(xml))).toBe(xml);
  });
});

describe('isForeignLanguageUrl', () => {
  it('vyřadí /en/ kopie, nechá české a bez prefixu', async () => {
    const { isForeignLanguageUrl } = await import('../../src/lib/crawl/productUrl');
    expect(isForeignLanguageUrl('https://www.partdeck.cz/en/p/engine-cover-clutch-cz-501-502')).toBe(true);
    expect(isForeignLanguageUrl('https://www.partdeck.cz/p/bowden-zadni-brzda-babetta-207')).toBe(false);
    expect(isForeignLanguageUrl('https://www.4jawa.com/cz/produkt/1/x')).toBe(false);
    expect(isForeignLanguageUrl('https://www.4jawa.com/1362/tabliczka')).toBe(false);
    expect(isForeignLanguageUrl('https://www.mototechnik.cz/engine-parts/')).toBe(false);
  });
});
