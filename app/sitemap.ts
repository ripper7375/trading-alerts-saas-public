import type { MetadataRoute } from 'next';

import { absoluteUrl, publicPages } from '@/lib/seo/site';

export default function sitemap(): MetadataRoute.Sitemap {
  return publicPages().map(({ path, priority }) => ({
    url: absoluteUrl(path),
    priority,
  }));
}
