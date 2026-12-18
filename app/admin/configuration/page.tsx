import AdminAppConfiguration from '@/admin/config/AdminAppConfiguration';
import AdminInfoPage from '@/admin/AdminInfoPage';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { notFound } from 'next/navigation';
import AdminAppConfigurationSidebar from '@/admin/config/AdminAppConfigurationSidebar';
import { APP_CONFIGURATION } from '@/app/config';
import Link from 'next/link';

export default async function AdminAppConfigurationPage() {
  const session = await auth();
  if (!hasCapability(session?.user?.role, 'manage-configuration')) {
    notFound();
  }
  return (
    <AdminInfoPage contentSide={<AdminAppConfigurationSidebar
      areInternalToolsEnabled={APP_CONFIGURATION.areInternalToolsEnabled}
    />}>
      <Link href="/admin/configuration/access" className="underline">
        Nileframe Access settings
      </Link>
      <AdminAppConfiguration />
    </AdminInfoPage>
  );
}
