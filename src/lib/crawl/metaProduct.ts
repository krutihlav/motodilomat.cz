import type { CrawledProduct } from './types';

/**
 * Nejslabší zdroj produktu: meta tagy v <head> (Open Graph / Facebook
 * Commerce: og:title, og:image, product:price:amount, product:price:currency,
 * product:availability). Používají je platformy, které nedávají JSON-LD ani
 * microdata (Upgates - Partdeck). Bez ceny nic nevrací.
 */

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');
}

/** Hodnota content="" u <meta property|name|itemprop="key">, v libovolném pořadí atributů. */
export function metaContent(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagPattern = new RegExp(
    `<meta\\b[^>]*(?:property|name|itemprop)\\s*=\\s*["']${escaped}["'][^>]*>`,
    'i',
  );
  const tag = html.match(tagPattern)?.[0];
  if (!tag) return undefined;
  const content = tag.match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i)?.[2];
  const trimmed = content === undefined ? undefined : decodeEntities(content).trim();
  return trimmed ? trimmed : undefined;
}

/** "1 290,50" / "1290.5" / "1.290,50" -> 1290.5 */
export function parseLoosePrice(value: string | undefined): number | undefined {
  if (!value) return undefined;
  let cleaned = value.replace(/[^\d.,-]/g, '');
  if (!cleaned) return undefined;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma > lastDot) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }
  const amount = Number(cleaned);
  return Number.isFinite(amount) && amount > 0 ? amount : undefined;
}

function firstH1(html: string): string | undefined {
  const inner = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  if (!inner) return undefined;
  const text = decodeEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return text || undefined;
}

export function extractMetaProduct(html: string, pageUrl: string): CrawledProduct | null {
  const price = parseLoosePrice(
    metaContent(html, 'product:price:amount') ??
      metaContent(html, 'og:price:amount') ??
      metaContent(html, 'price'),
  );
  if (price === undefined) return null;

  const name = firstH1(html) ?? metaContent(html, 'og:title');
  if (!name) return null;

  const availability = (
    metaContent(html, 'product:availability') ?? metaContent(html, 'og:availability') ?? ''
  ).toLowerCase();
  let inStock: boolean | undefined;
  if (/out.?of.?stock|oos|sold|vyprod|nedostup/.test(availability)) inStock = false;
  else if (/in.?stock|instock|available|skladem/.test(availability)) inStock = true;

  return {
    url: metaContent(html, 'og:url') ?? pageUrl,
    name,
    priceVat: price,
    priceCurrency:
      metaContent(html, 'product:price:currency') ??
      metaContent(html, 'og:price:currency') ??
      metaContent(html, 'priceCurrency'),
    inStock,
    imageUrl: metaContent(html, 'og:image'),
  };
}
