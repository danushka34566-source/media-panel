import 'server-only';

import { randomBytes } from 'node:crypto';
import {
  ACTIVE_POSTGRES_URL, BASE_URL, CURRENT_STORAGE, HAS_CLOUDFLARE_R2_STORAGE_CLIENT,
  HAS_DRIVE_STORAGE_CLIENT, POSTGRES_SSL_DISABLED, UNIQUE_MEDIA_NAMES,
} from '@/app/config';
import { getProcessingConnectionSettings } from './connection-settings';
import { getProcessingSettings } from './settings';
import { revalidateAllKeysAndPaths, revalidateMedia } from '@/media/cache';
import type { Env } from '../../workers/backend-orchestrator/src/index';
import { runtimeConfiguration } from '@/configuration/runtime';
import { storageAvailability } from '@/configuration/private-runtime';
import { notifyProcessingWork } from './github/notify';

const internalSecret = randomBytes(32).toString('base64url');

async function localEnvironment(processorSecret?: string): Promise<Env> {
  const runtime = await runtimeConfiguration();
  const drive = CURRENT_STORAGE === 'drive';
  return {
    ORCHESTRATOR_EXECUTOR: 'panel',
    PANEL_REVALIDATE: async photoId => {
      if (photoId) revalidateMedia(photoId);
      else revalidateAllKeysAndPaths(false);
      notifyProcessingWork();
    },
    POSTGRES_URL: ACTIVE_POSTGRES_URL,
    DISABLE_POSTGRES_SSL: POSTGRES_SSL_DISABLED ? '1' : '0',
    MEDIA_PANEL_BASE_URL: BASE_URL,
    AUTOMATION_API_SECRET: runtime.AUTOMATION_API_SECRET,
    BACKEND_ORCHESTRATOR_SHARED_SECRET: internalSecret,
    BACKEND_PROCESSOR_SHARED_SECRET: processorSecret,
    UNIQUE_MEDIA_NAMES: UNIQUE_MEDIA_NAMES ? '1' : '0',
    R2_PUBLIC_BASE_URL: process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN
      ? `https://${process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN.replace(/^https?:\/\//i,'').replace(/\/+$/,'')}`
      : '',
    R2_ACCOUNT_ID: process.env.NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID ?? '',
    R2_BUCKET: process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET ?? '',
    R2_ACCESS_KEY_ID: runtime.CLOUDFLARE_R2_ACCESS_KEY ?? '',
    R2_SECRET_ACCESS_KEY: runtime.CLOUDFLARE_R2_SECRET_ACCESS_KEY ?? '',
    ...(drive && {
      DRIVE_STORAGE_BASE_URL: process.env.DRIVE_STORAGE_BASE_URL,
      DRIVE_STORAGE_API_KEY: runtime.DRIVE_STORAGE_API_KEY,
      DRIVE_STORAGE_PROJECT_ID: process.env.NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID,
      DRIVE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_DRIVE_STORAGE_BUCKET,
    }),
  };
}

export async function getProcessingTransport() {
  const [settings, connection] = await Promise.all([
    getProcessingSettings(), getProcessingConnectionSettings(),
  ]);
  const mode = settings.separateWorkerEnabled ? 'worker' : 'panel';
  const storage = await storageAvailability();
  const ready = mode === 'worker'
    ? Boolean(connection.orchestratorBaseUrl && connection.orchestratorSharedSecret)
    : Boolean(ACTIVE_POSTGRES_URL && (CURRENT_STORAGE === 'drive' ? storage.drive : storage.r2));
  return { settings, connection, mode, ready } as const;
}

export async function processingRequest(
  transport: Awaited<ReturnType<typeof getProcessingTransport>>,
  path: string,
  init: RequestInit = {},
  processor = false,
) {
  if (!transport.ready || !path.startsWith('/') || path.startsWith('//')) {
    return Response.json({ error: 'Processing backend is unavailable' }, { status: 503 });
  }
  const { connection, mode } = transport;
  const secret = processor ? connection.processorSharedSecret ?? (mode === 'panel' ? internalSecret : undefined)
    : mode === 'panel' ? internalSecret : connection.orchestratorSharedSecret;
  if (!secret) return Response.json({ error: 'Processing credential is unavailable' }, { status: 503 });
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${secret}`);
  if (mode === 'worker') {
    return fetch(`${connection.orchestratorBaseUrl!.replace(/\/+$/,'')}${path}`, {
      ...init, headers, cache: 'no-store', redirect: 'error',
    });
  }
  const { default: orchestrator } = await import('../../workers/backend-orchestrator/src/index');
  const request = new Request(`https://panel-orchestrator.invalid${path}`, { ...init, headers });
  return orchestrator.fetch(request, await localEnvironment(connection.processorSharedSecret ?? internalSecret), {
    waitUntil: promise => { void promise.catch(() => console.warn('Panel processing task will retry.')); },
  });
}

let deviceProtocol: { base: string; expires: number; supported: boolean; managed: boolean } | undefined;

export async function supportsProcessorDevices(transport: Awaited<ReturnType<typeof getProcessingTransport>>, registration = false) {
  if (!transport.ready || !transport.settings.orchestratorEnabled ||
      (!transport.settings.videoProcessingEnabled && !registration)) return false;
  if (transport.mode === 'panel') return true;
  const base = transport.connection.orchestratorBaseUrl;
  if (!base || !transport.connection.processorSharedSecret) return false;
  if (deviceProtocol?.base === base && deviceProtocol.expires > Date.now()) return registration ? deviceProtocol.managed : deviceProtocol.supported;
  const health = await processingRequest(transport, '/health', { signal: AbortSignal.timeout(10_000) })
    .then(async response => response.ok ? await response.json() : null).catch(() => null);
  deviceProtocol = { base, supported: health?.processorDeviceProtocol === 1,
    managed: health?.managedProcessorProtocol === 1, expires: Date.now() + 60_000 };
  return registration ? deviceProtocol.managed : deviceProtocol.supported;
}

const schedules = ['* * * * *', '*/2 * * * *'] as const;

export function schedulePanelProcessing() {
  if (!ACTIVE_POSTGRES_URL || !(HAS_DRIVE_STORAGE_CLIENT || HAS_CLOUDFLARE_R2_STORAGE_CLIENT)) return;
  const runtime = globalThis as typeof globalThis & { panelProcessingScheduled?: boolean };
  if (runtime.panelProcessingScheduled) return;
  runtime.panelProcessingScheduled = true;
  let cycle = 0;
  async function tick() {
    try {
      const transport = await getProcessingTransport();
      if (transport.mode !== 'panel' || !transport.ready || !transport.settings.orchestratorEnabled) return;
      const send = (path: string, body?: unknown) => processingRequest(transport, path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      }).then(response => {
        if (!response.ok) throw new Error(`Processing returned ${response.status}`);
      });
      const registrations = transport.settings.registrationEnabled
        ? [send('/internal/scheduled-registration', { cron: schedules[0] })]
        : [];
      if (registrations.length && cycle++ % 2 === 0) {
        registrations.push(send('/internal/scheduled-registration', { cron: schedules[1] }));
      }
      const outcomes = await Promise.allSettled([send('/deletions/run'), ...registrations]);
      if (outcomes.some(item => item.status === 'rejected')) console.warn('Panel processing pass will retry.');
    } catch {
      console.warn('Panel processing configuration is temporarily unavailable.');
    } finally {
      setTimeout(tick, 60_000).unref();
    }
  }
  setTimeout(tick, 5000).unref();
}
