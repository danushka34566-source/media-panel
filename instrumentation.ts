export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  if (process.env.POSTGRES_URL) {
    const { schedulePanelProcessing } = await import('./src/processing/transport');
    schedulePanelProcessing();
  }

  const { getAccessBootstrapConfig } = await import('./src/access/config');
  if (getAccessBootstrapConfig()) {
    const { scheduleAccessSync } = await import('./src/access/sync');
    scheduleAccessSync();
    const { scheduleUploadCleanup } = await import('./src/access/uploads/jobs');
    scheduleUploadCleanup();
  }
}
