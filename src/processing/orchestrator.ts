import { getProcessingTransport, processingRequest } from './transport';

export const hasProcessingOrchestrator = async () =>
  getProcessingTransport().then(transport => transport.ready).catch(() => false);

export type ProcessingOrchestratorRunResult = {
  triggered: boolean
  registeringUrls?: string[]
};

export type ProcessingOrchestratorRecoveryResult =
  ProcessingOrchestratorRunResult & {
    scanStarted?: boolean
    requeued?: number
    statusMessage?: string
  };

type Transport = Awaited<ReturnType<typeof getProcessingTransport>>;

async function command<T>(transport: Transport, path: string, body?: unknown): Promise<T> {
  const response = await processingRequest(transport, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(110_000),
  });
  if (!response.ok) {
    const info = await response.text().catch(() => '');
    throw new Error(info || `Processing request failed (${response.status})`);
  }
  return response.json().catch(() => ({})) as Promise<T>;
}

const runPass = (transport: Transport) =>
  command(transport, '/internal/scheduled-registration', { cron: '* * * * *' });

export const runProcessingOrchestrator = async (): Promise<ProcessingOrchestratorRunResult> => {
  const transport = await getProcessingTransport();
  if (!transport.ready || !transport.settings.orchestratorEnabled ||
      !transport.settings.registrationEnabled) return { triggered: false };
  const state = await command<Omit<ProcessingOrchestratorRunResult, 'triggered'>>(transport, '/run');
  return { ...state, triggered: true };
};

export const runProcessingOrchestratorRecovery = async (): Promise<ProcessingOrchestratorRecoveryResult> => {
  const transport = await getProcessingTransport();
  if (!transport.ready || !transport.settings.orchestratorEnabled ||
      !transport.settings.registrationEnabled) return { triggered: false };
  const state = await command<ProcessingOrchestratorRecoveryResult>(transport, '/recovery');
  await runPass(transport);
  return {
    ...state, triggered: true, scanStarted: true,
    statusMessage: state.requeued
      ? `${state.requeued} incomplete registrations requeued; recovery pass completed`
      : 'Recovery pass completed',
  };
};

export const retryWorkerRegistration = async (
  input: { url: string; sourceUrl?: string },
): Promise<ProcessingOrchestratorRecoveryResult> => {
  const transport = await getProcessingTransport();
  if (!transport.ready) return { triggered: false };
  const state = await command<ProcessingOrchestratorRecoveryResult>(transport, '/registration/retry', input);
  await runPass(transport);
  return { ...state, triggered: true, scanStarted: true };
};

async function retryAll(path: string) {
  const transport = await getProcessingTransport();
  if (!transport.ready) return { triggered: false, requeued: 0 };
  const state = await command<{ requeued?: number }>(transport, path);
  return { ...state, triggered: true };
}

export const retryAllFailedProcessing = () => retryAll('/processing/retry-failed');
export const retryAllFailedRegistrations = () => retryAll('/registration/retry-all');
export const triggerProcessingOrchestrator = async () => (await runProcessingOrchestrator()).triggered;

export const triggerDeletionOrchestrator = async () => {
  const transport = await getProcessingTransport();
  if (!transport.ready) return false;
  await command(transport, '/deletions/run');
  return true;
};
