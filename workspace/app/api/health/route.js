import { handler } from '@/functions/health.mjs';
import { invokeApiHandler, makeApiEvent } from '@/lib/next-route.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  return invokeApiHandler(handler, await makeApiEvent(request));
}
