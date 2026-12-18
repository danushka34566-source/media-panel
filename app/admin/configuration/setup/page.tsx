import { notFound, redirect } from 'next/navigation';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';

export default async function ConfigurationSetupPage() {
  const session = await auth();
  if (!isVerifiedSession(session) || !hasCapability(session.user.role, 'manage-configuration')) notFound();
  redirect('/admin/configuration');
}
