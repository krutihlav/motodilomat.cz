import { gunzipSync } from 'node:zlib';

/**
 * Tělo odpovědi jako text (UTF-8, stejně jako Response.text()). Gzip soubory
 * (sitemap-products.xml.gz u Upgates, sitemaps/sitemap0.xml.gz u Shoptetu)
 * server posílá jako application/x-gzip bez Content-Encoding, takže je fetch
 * sám nerozbalí - pozná se podle magic bytes 1f 8b.
 */
export function decodeBody(bytes: Uint8Array): string {
  let data = bytes;
  if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      data = new Uint8Array(gunzipSync(bytes));
    } catch {
      // poškozený gzip - vrať aspoň surová data
    }
  }
  return new TextDecoder('utf-8').decode(data);
}
