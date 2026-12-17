import { notFound } from 'next/navigation';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';
import AdminAppConfiguration from '@/admin/config/AdminAppConfiguration';

export default async function ConfigurationSetupPage() {
  const session = await auth();
  if (!isVerifiedSession(session) || !hasCapability(session.user.role, 'manage-configuration')) notFound();
  return <div className="mx-auto max-w-3xl py-4"><AdminAppConfiguration wizard /></div>;
}
