import { handler } from '@/functions/appointments.mjs';
import { invokeApiHandler, makeApiEvent } from '@/lib/next-route.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, context) {
  const { id } = await context.params;
  return invokeApiHandler(handler, await makeApiEvent(request, { id }));
}
