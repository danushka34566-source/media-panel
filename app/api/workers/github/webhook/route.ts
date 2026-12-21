import { createHmac, timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import { query } from '@/platforms/postgres';
import { ensureManagedWorkers } from '@/processing/github/store';
import { reconcileManagedWorkers } from '@/processing/github/pool';
import { githubOAuthSettings } from '@/processing/github/configuration';
export const runtime = 'nodejs';
export const maxDuration = 300;
export async function POST(request: Request) {
  const secret = (await githubOAuthSettings()).webhookSecret;
  const signature = request.headers.get('x-hub-signature-256');
  if (!secret || !/^sha256=[0-9a-f]{64}$/.test(signature ?? '')) return new Response(null, { status: 401 });
  if (!request.body) return new Response(null, { status: 400 });
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    length += next.value.byteLength;
    if (length > 2 * 1024 * 1024) { await reader.cancel(); return new Response(null, { status: 413 }); }
    chunks.push(next.value);
  }
  const body = Buffer.concat(chunks);
  const expected = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  if (!timingSafeEqual(Buffer.from(signature!), Buffer.from(expected))) return new Response(null, { status: 401 });
  if (request.headers.get('x-github-event') !== 'workflow_run') return new Response(null, { status: 204 });
  try {
    const payload = JSON.parse(body.toString());
    const delivery = request.headers.get('x-github-delivery');
    if (!delivery || delivery.length > 128 || payload.action !== 'completed' ||
        !/(?:^|\/)(managed-processor|backend-processor)\.yml(?:@.*)?$/.test(payload.workflow_run?.path ?? '')) return new Response(null, { status: 204 });
    await ensureManagedWorkers();
    const known = await query('SELECT id FROM nileframe_github_repositories WHERE id=$1', [String(payload.repository?.id)]);
    if (!known.rowCount) return new Response(null, { status: 204 });
    const inserted = await query('INSERT INTO nileframe_github_deliveries(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id', [delivery]);
    await query('DELETE FROM nileframe_github_deliveries WHERE received_at<now()-interval \'7 days\'');
    if (inserted.rowCount) after(() => reconcileManagedWorkers().catch(() => undefined));
    return new Response(null, { status: 202 });
  } catch { return new Response(null, { status: 503 }); }
}
