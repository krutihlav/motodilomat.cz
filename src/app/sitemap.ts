import type {MetadataRoute} from 'next';
import {isLaunched} from '@/lib/config';
import {catalogDb, isInternalPreview} from '@/lib/catalog/db';

const SITE = 'https://motodilomat.cz';

// Přegeneruje se nejvýš jednou za hodinu (nové díly ze shlukování).
export const revalidate = 3600;

/**
 * Před spuštěním jen úvod a zásady. Po spuštění i stránky modelů a dílů -
 * díly čte anon klient přes RLS, takže v sitemapě jsou jen veřejné.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base: MetadataRoute.Sitemap = [
    {url: `${SITE}/`, changeFrequency: 'daily', priority: 1},
    {url: `${SITE}/zasady-ochrany-osobnich-udaju.html`, changeFrequency: 'yearly', priority: 0.1},
  ];
  if (!isLaunched || isInternalPreview()) return base;

  const {sb} = catalogDb();
  const urls: MetadataRoute.Sitemap = [...base, {url: `${SITE}/pro-eshopy`, changeFrequency: 'monthly', priority: 0.2}];

  try {
    const {data: models} = await sb.from('models').select('slug');
    for (const m of models ?? []) {
      urls.push({url: `${SITE}/model/${m.slug}`, changeFrequency: 'daily', priority: 0.8});
    }

    // PostgREST vrací max 1000 řádků na dotaz - stránkujeme.
    for (let from = 0; from < 50_000; from += 1000) {
      const {data: parts, error} = await sb
        .from('parts')
        .select('slug')
        .order('slug')
        .range(from, from + 999);
      if (error || !parts?.length) break;
      for (const p of parts) {
        urls.push({url: `${SITE}/dil/${p.slug}`, changeFrequency: 'daily', priority: 0.6});
      }
      if (parts.length < 1000) break;
    }
  } catch (err) {
    console.error('Sitemap: katalog se nepodařilo načíst', err);
  }

  return urls;
}
