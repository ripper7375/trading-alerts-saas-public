import { getGuideFacts } from '@/lib/seo/guide-facts';
import { buildLlmsTxt } from '@/lib/seo/llms-txt';

// Prices and switches are read at request time; the CDN keeps the answer.
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const body = buildLlmsTxt(await getGuideFacts('en-US'));

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=600',
    },
  });
}
