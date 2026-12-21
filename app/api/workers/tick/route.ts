import { timingSafeEqual } from 'node:crypto';
import { reconcileManagedWorkers } from '@/processing/github/pool';
export const runtime = 'nodejs';
export const maxDuration = 300;
export async function POST(request: Request) {
  const expected = process.env.NILEFRAME_WORKER_CRON_SECRET || process.env.CRON_SECRET;
  const actual = request.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!expected || !actual || Buffer.byteLength(actual) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) return new Response(null, { status: 401 });
  try { await reconcileManagedWorkers(); return Response.json({ ok: true }); }
  catch { return Response.json({ error: 'Worker reconciliation will retry on the next tick.' }, { status: 503 }); }
}
export const GET = POST;
