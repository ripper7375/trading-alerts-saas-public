import type { MetadataRoute } from 'next';

import { CRAWL_DISALLOW, SITE_URL } from '@/lib/seo/site';

/**
 * One rule for every crawler, AI search and AI assistants included: the public
 * pages are open, the signed-in areas are not.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: CRAWL_DISALLOW },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
