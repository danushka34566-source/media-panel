import AdminAppConfiguration from '@/admin/config/AdminAppConfiguration';
import AdminAppConfigurationSidebar from
  '@/admin/config/AdminAppConfigurationSidebar';
import AdminInfoPage from '@/admin/AdminInfoPage';
import { APP_CONFIGURATION } from '@/app/config';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { notFound } from 'next/navigation';

export default async function AdminAppConfigurationPage() {
  const session = await auth();
  if (!hasCapability(session?.user?.role, 'manage-configuration')) {
    notFound();
  }
  const { areInternalToolsEnabled } = APP_CONFIGURATION;
  return (
    <AdminInfoPage
      contentSide={
        <AdminAppConfigurationSidebar
          {...{ areInternalToolsEnabled }}
        />
      }
    >
      <a href="/admin/configuration/access" className="underline">
        Nileframe Access settings
      </a>
      <AdminAppConfiguration />
    </AdminInfoPage>
  );
}
