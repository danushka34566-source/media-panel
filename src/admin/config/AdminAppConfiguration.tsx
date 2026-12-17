import Link from 'next/link';
import { headers } from 'next/headers';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { isVerifiedSession } from '@/auth/session';
import { configurationView } from '@/configuration/server';
import ConfigurationEditor from '@/configuration/ConfigurationEditor';
import { getGroupCatalog } from '@/groups/server';
import GroupSettings from '@/groups/GroupSettings';
import { getProcessingSettings } from '@/processing/settings';
import { getProcessingConnectionSettingsResolution } from '@/processing/connection-settings';
import { getSiteAccessSettings } from '@/auth/site-access';
import { getApplicationSettings } from '@/app/application-settings';
import ProcessingConfigurationForm from './ProcessingConfigurationForm';
import SiteAccessConfigurationForm from './SiteAccessConfigurationForm';
import StaticOptimizationForm from './StaticOptimizationForm';
import { Button } from '@/components/ui/button';

export default async function AdminAppConfiguration({ simplifiedView, wizard = false }: { simplifiedView?: boolean; wizard?: boolean }) {
  const session = await auth();
  if (!isVerifiedSession(session) || !hasCapability(session.user.role, 'manage-configuration')) return null;
  if (simplifiedView) return <div className="space-y-3 text-center">
    <h2 className="text-xl font-semibold tracking-tight">Finish configuring your panel</h2>
    <p className="text-sm text-muted-foreground">Connect storage and review the panel settings with your verified owner account.</p>
    <Button render={<Link href="/admin/configuration/setup" />} nativeButton={false}>Continue configuration</Button>
  </div>;
  const [initial, catalog, settings, connection, access, application, requestHeaders] = await Promise.all([
    configurationView(), getGroupCatalog(), getProcessingSettings(), getProcessingConnectionSettingsResolution(),
    getSiteAccessSettings(), getApplicationSettings(), headers(),
  ]);
  const host = requestHeaders.get('host');
  const suggestedOrigin = host && /^[a-zA-Z0-9.[\]:-]+$/.test(host)
    ? `${host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https'}://${host}` : undefined;
  return <div className="space-y-12 min-w-0 max-w-3xl">
    <ConfigurationEditor initial={initial} wizard={wizard} suggestedOrigin={suggestedOrigin} />
    <section id="authentication" className="space-y-4 scroll-mt-20"><h2 className="text-lg font-medium">Access & registration</h2>
      <SiteAccessConfigurationForm settings={access} /></section>
    <section id="processing" className="space-y-4 scroll-mt-20"><h2 className="text-lg font-medium">Processing</h2>
      <ProcessingConfigurationForm settings={settings} connectionSettings={{
        orchestratorBaseUrl: connection.effective.orchestratorBaseUrl,
        hasOrchestratorSecret: Boolean(connection.effective.orchestratorSharedSecret),
        hasProcessorSecret: Boolean(connection.effective.processorSharedSecret),
        usingEnvironmentFallback: false,
      }} /></section>
    <section id="performance" className="space-y-4 scroll-mt-20"><h2 className="text-lg font-medium">Static optimization</h2>
      <StaticOptimizationForm settings={application} /></section>
    <section id="groups" className="scroll-mt-20"><GroupSettings initialCatalog={catalog} /></section>
    <section id="integrations" className="space-y-3 scroll-mt-20"><h2 className="text-lg font-medium">Dashboard connection</h2>
      <p className="text-sm text-muted-foreground">Connect and manage automatic user and panel synchronization.</p>
      <Button variant="outline" render={<Link href="/admin/configuration/access" />} nativeButton={false}>Manage connection</Button>
    </section>
  </div>;
}
