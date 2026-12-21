export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { bootstrap } = await import('./configuration/bootstrap.cjs');
  await bootstrap(process.env.NEXT_PHASE ?? 'phase-production-server');
  const { runtimeConfiguration } = await import('./src/configuration/runtime');
  (globalThis as typeof globalThis & {
    __mediaPanelConfigurationReader?: () => Promise<Record<string, string>>;
  }).__mediaPanelConfigurationReader = runtimeConfiguration;

  if (process.env.NILEFRAME_IS_BUILD === '1' || process.env.NEXT_PHASE === 'phase-production-build') return;

  if (process.env.POSTGRES_URL) {
    const { schedulePanelProcessing } = await import('./src/processing/transport');
    schedulePanelProcessing();
    const { scheduleManagedWorkers } = await import('./src/processing/github/pool');
    scheduleManagedWorkers();
  }

  const { getAccessBootstrapConfig } = await import('./src/access/config');
  if (getAccessBootstrapConfig()) {
    const { scheduleAccessSync } = await import('./src/access/sync');
    scheduleAccessSync();
    const { scheduleUploadCleanup } = await import('./src/access/uploads/jobs');
    await scheduleUploadCleanup();
  }
}
