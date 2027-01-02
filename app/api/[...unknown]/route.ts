/**
 * Every `/api` address that no other route answers: a short 404, the same for every method
 * (order UB-7c1). A real route always wins over this one.
 */

import { reportUnknownPath } from '@/lib/security/user-ban/unknown-path';

async function notFound(
  request: Request,
  { params }: { params: Promise<{ unknown: string[] }> }
): Promise<Response> {
  const { unknown } = await params;
  reportUnknownPath(request, `/api/${unknown.join('/')}`);
  return Response.json({ error: 'Not found' }, { status: 404 });
}

export const GET = notFound;
export const HEAD = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = notFound;
