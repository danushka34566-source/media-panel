import { timingSafeEqual } from 'node:crypto';
import {
  authenticateProcessorDevice, processorCanUpdate,
} from '@/access/processor-devices';
import { getProcessingTransport, processingRequest, supportsProcessorDevices } from '@/processing/transport';
import { authenticateManagedRun, touchManagedRun } from '@/processing/github/identity';
import { after } from 'next/server';

const operations = new Set([
  'GET jobs/config', 'GET jobs/claim', 'GET jobs/storage/status',
  'POST jobs/complete', 'POST jobs/fail', 'POST jobs/heartbeat', 'POST jobs/release',
  'POST jobs/storage/multipart', 'POST jobs/storage/upload',
  'POST jobs/canonical/commit', 'POST processors/heartbeat', 'POST registration/jobs/run',
]);
const deviceGeneralOperations = new Set(['jobs/config', 'jobs/claim', 'processors/heartbeat']);
const limit = 256 * 1024 * 1024;

const respond = (status: number, code: string, error: string) =>
  Response.json({ code, error }, { status, headers: { 'Cache-Control': 'no-store' } });

export const runtime = 'nodejs';
export const maxDuration = 120;

function bodyWithinLimit(body: ReadableStream<Uint8Array>) {
  let size = 0;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) controller.error(new Error('Processor request is too large'));
      else controller.enqueue(chunk);
    },
  }));
}

async function handler(request: Request, context: { params: Promise<{ operation: string[] }> }) {
  const operation = (await context.params).operation.join('/');
  if (!operations.has(`${request.method} ${operation}`)) {
    return respond(404, 'processor_operation_unknown', 'Processor operation not found.');
  }
  const received = request.headers.get('authorization')?.match(/^Bearer ([^ ]{1,512})$/)?.[1];
  if (!received) return respond(401, 'processor_unauthorized', 'Processor credentials required.');

  try {
    const transport = await getProcessingTransport();
    const key = transport.connection.processorSharedSecret;
    const actual = Buffer.from(received);
    const expected = Buffer.from(key ?? '');
    const shared = key && actual.length === expected.length && timingSafeEqual(actual, expected);
    const managed = shared ? null : await authenticateManagedRun(received);
    const device = shared ? null : managed ?? await authenticateProcessorDevice(received);
    if (!shared && !device) return respond(401, 'processor_unauthorized', 'Processor credentials required.');
    if (device && !await supportsProcessorDevices(transport, Boolean(managed))) {
      return respond(503, 'processor_unavailable', 'The backend cannot run a device-scoped processor.');
    }

    const incoming = new URL(request.url);
    const init: RequestInit & { duplex?: 'half' } = { method: request.method, cache: 'no-store' };
    const headers = new Headers();
    const processorJob = request.headers.get('x-processor-job');
    if (managed && !managed.mayClaim && (operation === 'jobs/claim' || operation === 'registration/jobs/run')) {
      return Response.json({ jobs: [], claimed: 0, registered: 0, draining: true }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (device) {
      if (!managed && operation === 'registration/jobs/run') {
        return respond(403, 'processor_scope', 'This device processes assigned video jobs.');
      }
      if (!deviceGeneralOperations.has(operation) && !(managed && operation === 'registration/jobs/run')) {
        const allowed = processorJob && await processorCanUpdate(device.id, processorJob);
        if (!allowed) return respond(403, 'processor_scope', 'This video is outside the device assignment.');
        if (operation === 'jobs/storage/status') {
          const name = decodeURIComponent(new URL(allowed.url).pathname.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
          if (!name || !incoming.searchParams.get('key')?.startsWith(name + '-')) {
            return respond(403, 'processor_scope', 'This artifact is outside the device assignment.');
          }
        }
        headers.set('x-processor-job', processorJob);
      }
      headers.set('x-panel-processor-device', device.id);
      if (managed) {
        headers.set('x-panel-managed-processor', '1');
        if (operation === 'jobs/claim') incoming.searchParams.set('limit', '1');
      }
    }
    if (device && operation === 'processors/heartbeat') {
      headers.set('Content-Type', 'application/json');
      if (managed) await touchManagedRun(managed.id, Boolean(processorJob));
      init.body = JSON.stringify({ processorId: device.id, platform: managed ? 'linux/github-actions' : 'windows/desktop',
        state: processorJob ? 'processing' : 'idle' });
    } else if (request.method === 'POST' && request.body) {
      const length = request.headers.get('content-length');
      if (length !== null && Number(length) > limit) {
        return respond(413, 'processor_payload_size', 'Processor request is too large.');
      }
      const type = request.headers.get('content-type');
      if (type) headers.set('Content-Type', type);
      init.body = bodyWithinLimit(request.body);
      init.duplex = 'half';
    }
    init.headers = headers;
    const response = await processingRequest(transport, `/${operation}${incoming.search}`, init, true);
    if (managed && operation === 'processors/heartbeat') after(async () => {
      const { wakeManagedWorkers } = await import('@/processing/github/pool');
      await wakeManagedWorkers().catch(() => undefined);
    });
    if (device && operation === 'jobs/config' && response.ok) {
      const data = await response.json();
      return Response.json({ ...data,
        ...(managed ? { claimLimit: 1, managedStop: !managed.mayClaim } :
          { processorRegistrationEnabled: false, processorOnlyRegistration: false }) }, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    return new Response(response.body, {
      status: response.status,
      headers: { 'Cache-Control': 'no-store', 'Content-Type': response.headers.get('content-type') ?? 'application/json' },
    });
  } catch {
    return respond(503, 'processor_unavailable', 'The processing backend is temporarily unavailable.');
  }
}

export const GET = handler;
export const POST = handler;
