import { timingSafeEqual } from 'node:crypto';
import { getProcessingTransport, processingRequest } from '@/processing/transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const allowedCrons = new Set(['* * * * *', '*/2 * * * *']);

export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([^ ]{1,512})$/)?.[1];
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const transport = await getProcessingTransport();
  const key = transport.connection.orchestratorSharedSecret;
  const provided = Buffer.from(token);
  const expected = Buffer.from(key ?? '');
  if (!key || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (transport.mode !== 'worker') {
    return Response.json({ skipped: true, mode: 'panel' });
  }
  const body = await request.json().catch(() => ({})) as { cron?: unknown };
  const cron = typeof body.cron === 'string' ? body.cron : '';
  if (!allowedCrons.has(cron)) return Response.json({ error: 'Unsupported schedule' }, { status: 400 });

  try {
    const deletion = await processingRequest(transport, '/deletions/run', {
      method: 'POST', signal: AbortSignal.timeout(10_000),
    });
    if (!deletion.ok) console.warn('Scheduled deletion pass will retry.');
  } catch { console.warn('Scheduled deletion pass will retry.'); }
  const response = await processingRequest(transport, '/internal/scheduled-registration', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cron }), signal: AbortSignal.timeout(110_000),
  });
  const data = await response.json().catch(() => ({}));
  return Response.json(data, { status: response.status });
}
