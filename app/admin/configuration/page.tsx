import AdminAppConfiguration from '@/admin/config/AdminAppConfiguration';
import AdminInfoPage from '@/admin/AdminInfoPage';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { notFound } from 'next/navigation';

export default async function AdminAppConfigurationPage() {
  const session = await auth();
  if (!hasCapability(session?.user?.role, 'manage-configuration')) {
    notFound();
  }
  return (
    <AdminInfoPage>
      <AdminAppConfiguration />
    </AdminInfoPage>
  );
}
