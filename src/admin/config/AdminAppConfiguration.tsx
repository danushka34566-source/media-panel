import Link from 'next/link';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { isVerifiedSession } from '@/auth/session';
import { Button } from '@/components/ui/button';
import AdminAppConfigurationServer from './AdminAppConfigurationServer';

export default async function AdminAppConfiguration({ simplifiedView }: { simplifiedView?: boolean }) {
  const session = await auth();
  if (!isVerifiedSession(session) || !hasCapability(session.user.role, 'manage-configuration')) return null;
  if (simplifiedView) return <div className="space-y-3 text-center">
    <h2 className="text-xl font-semibold tracking-tight">Finish configuring your panel</h2>
    <p className="text-sm text-muted-foreground">Connect storage and review the panel settings with your verified owner account.</p>
    <Button render={<Link href="/admin/configuration" />} nativeButton={false}>Continue configuration</Button>
  </div>;
  return <AdminAppConfigurationServer />;
}
