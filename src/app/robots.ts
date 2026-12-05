import type {MetadataRoute} from 'next';
import {isInternalPreview} from '@/lib/catalog/db';

export default function robots(): MetadataRoute.Robots {
  // Interní náhled (Vercel preview s neveřejnými daty) nesmí do vyhledávačů.
  if (isInternalPreview() || process.env.VERCEL_ENV === 'preview') {
    return {rules: {userAgent: '*', disallow: '/'}};
  }
  return {
    rules: [
      {userAgent: '*', allow: '/', disallow: ['/interni/', '/naseptavac']},
    ],
    sitemap: 'https://motodilomat.cz/sitemap.xml',
  };
}
