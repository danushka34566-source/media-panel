import { getGroupCatalog } from '@/groups/server';
import AdminAppConfigurationClient from './AdminAppConfigurationClient';
import { APP_CONFIGURATION } from '@/app/config';
import { testConnectionsAction } from '@/admin/actions';
import { getProcessingSettings } from '@/processing/settings';
import {
  getProcessingConnectionSettingsResolution,
} from '@/processing/connection-settings';
import { getSiteAccessSettings } from '@/auth/site-access';
import { getApplicationSettings } from '@/app/application-settings';
import { configurationView } from '@/configuration/server';
import { storageAvailability } from '@/configuration/private-runtime';

export default async function AdminAppConfigurationServer({
  secret = '',
  simplifiedView,
}: {
  secret?: string
  simplifiedView?: boolean
} = {}) {
  const [
    groupCatalog,
    connectionErrors,
    processingSettings,
    processingConnectionSettings,
    siteAccessSettings,
    applicationSettings,
    configuration,
    availableStorage,
  ] = await Promise.all([
    getGroupCatalog().catch(() => undefined),
    testConnectionsAction().catch(() => undefined),
    getProcessingSettings().catch(() => undefined),
    getProcessingConnectionSettingsResolution().catch(() => undefined),
    getSiteAccessSettings().catch(() => undefined),
    getApplicationSettings().catch(() => undefined),
    configurationView().catch(() => undefined),
    storageAvailability().catch(() => undefined),
  ]);

  return (
    <AdminAppConfigurationClient {...{
      ...APP_CONFIGURATION,
      ...(availableStorage && { hasDriveStorage: availableStorage.drive,
        hasCloudflareR2Storage: availableStorage.r2 }),
      configuration,
      isStaticallyOptimized: applicationSettings
        ? Object.values(applicationSettings).some(Boolean)
        : APP_CONFIGURATION.isStaticallyOptimized,
      connectionErrors,
      secret,
      groupCatalog,
      processingSettings,
      processingConnectionSettings: processingConnectionSettings && {
        // Show the saved URL and the effective presence of each masked key.
        orchestratorBaseUrl:
          processingConnectionSettings.stored.orchestratorBaseUrl ?? processingConnectionSettings.effective.orchestratorBaseUrl,
        hasOrchestratorSecret: Boolean(
          processingConnectionSettings.effective.orchestratorSharedSecret,
        ),
        hasProcessorSecret: Boolean(
          processingConnectionSettings.effective.processorSharedSecret,
        ),
        isConfigured: Boolean(
          processingConnectionSettings.effective.orchestratorBaseUrl &&
          processingConnectionSettings.effective.orchestratorSharedSecret,
        ),
        usingEnvironmentFallback:
          processingConnectionSettings.usingEnvironmentFallback,
      },
      siteAccessSettings,
      applicationSettings,
      simplifiedView,
    }} />
  );
}
