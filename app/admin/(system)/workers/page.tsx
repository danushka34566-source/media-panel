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
import { configurationView } from '@/configuration/server';
import GithubConfiguration from '@/admin/workers/GithubConfiguration';

export default async function WorkersPage({ searchParams }: { searchParams: Promise<{ github?: string }> }) {
  const session = await auth();
  if (!isVerifiedSession(session) || !hasCapability(session.user.role, 'manage-integrations')) redirect('/access-denied');
  const canConfigure = hasCapability(session.user.role, 'manage-configuration');
  const [initialStatus, settings, connection, configuration] = await Promise.all([
    getLatestBackendStatusSnapshot().catch(() => undefined), canConfigure ? getProcessingSettings().catch(() => undefined) : undefined,
    canConfigure ? getProcessingConnectionSettingsResolution().catch(() => undefined) : undefined,
    canConfigure ? configurationView().catch(() => undefined) : undefined,
  ]);
  return <AdminInfoPage><WorkersConsole initialStatus={initialStatus} authorizationResult={(await searchParams).github}
    configurationRevision={configuration?.revision}
    configuration={canConfigure ? <div className="flex flex-col gap-6">
      {configuration && <GithubConfiguration key={configuration.revision} initial={configuration} />}
      {settings && connection ? <ProcessingConfigurationForm settings={settings} connectionSettings={{
      orchestratorBaseUrl: connection.stored.orchestratorBaseUrl ?? connection.effective.orchestratorBaseUrl,
      hasOrchestratorSecret: Boolean(connection.effective.orchestratorSharedSecret),
      hasProcessorSecret: Boolean(connection.effective.processorSharedSecret), usingEnvironmentFallback: connection.usingEnvironmentFallback,
    }} /> : <Alert><AlertDescription>Worker configuration could not be loaded. Reload this page to try again.</AlertDescription></Alert>}
      {!configuration && <Alert><AlertDescription>GitHub configuration could not be loaded. Reload this page to try again.</AlertDescription></Alert>}
    </div> : undefined} /></AdminInfoPage>;
}
