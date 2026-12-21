import { redirect } from 'next/navigation';
import AdminInfoPage from '@/admin/AdminInfoPage';
import WorkersConsole from '@/admin/workers/WorkersConsole';
import ProcessingConfigurationForm from '@/admin/config/ProcessingConfigurationForm';
import { getLatestBackendStatusSnapshot } from '@/admin/stats/backend-status-store';
import { getProcessingSettings } from '@/processing/settings';
import { getProcessingConnectionSettingsResolution } from '@/processing/connection-settings';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';
import { Alert, AlertDescription } from '@/components/ui/alert';

export default async function WorkersPage({ searchParams }: { searchParams: Promise<{ github?: string }> }) {
  const session = await auth();
  if (!isVerifiedSession(session) || !hasCapability(session.user.role, 'manage-integrations')) redirect('/access-denied');
  const canConfigure = hasCapability(session.user.role, 'manage-configuration');
  const [initialStatus, settings, connection] = await Promise.all([
    getLatestBackendStatusSnapshot().catch(() => undefined), canConfigure ? getProcessingSettings().catch(() => undefined) : undefined,
    canConfigure ? getProcessingConnectionSettingsResolution().catch(() => undefined) : undefined,
  ]);
  return <AdminInfoPage><WorkersConsole initialStatus={initialStatus} authorizationResult={(await searchParams).github}
    configuration={canConfigure ? settings && connection ? <ProcessingConfigurationForm settings={settings} connectionSettings={{
      orchestratorBaseUrl: connection.stored.orchestratorBaseUrl ?? connection.effective.orchestratorBaseUrl,
      hasOrchestratorSecret: Boolean(connection.effective.orchestratorSharedSecret),
      hasProcessorSecret: Boolean(connection.effective.processorSharedSecret), usingEnvironmentFallback: connection.usingEnvironmentFallback,
    }} /> : <Alert><AlertDescription>Worker configuration could not be loaded. Reload this page to try again.</AlertDescription></Alert> : undefined} /></AdminInfoPage>;
}
