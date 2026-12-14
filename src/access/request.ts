import type { AccessConfig } from './config';

export async function readBoundedJson(request: Request, maxBytes: number): Promise<unknown> {
  if (!request.body || !request.headers.get('content-type')?.startsWith('application/json') ||
      Number(request.headers.get('content-length') ?? 0) > maxBytes) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function readConnectorEnrollment(config: AccessConfig) {
  const response = await fetch(new URL('/api/v1/connector/sync', config.dashboard), {
    headers: { Authorization: `Bearer ${config.credential}` },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Nileframe connector could not verify enrollment (${response.status}).`);
  const result = await response.json() as { installationId?: string; origin?: string; enabled?: boolean; authMethods?: string[] };
  if (result.installationId !== config.installationId || result.origin !== config.panel ||
      typeof result.enabled !== 'boolean') throw new Error('Nileframe connector installation does not match.');
  return result;
}

export async function accessRequest(
  config: AccessConfig,
  endpoint: 'sync' | 'handoffs' | 'panels',
  payload: object,
  timeout = 12_000,
) {
  return fetch(new URL(`/api/v1/connector/${endpoint}`, config.dashboard), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.credential}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...payload, installationId: config.installationId }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeout),
  });
}
