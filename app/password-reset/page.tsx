import { PasswordResetForm } from '@/auth/AuthFlowForms';
import AuthPageShell from '@/auth/AuthPageShell';
import { hasSuperAdmin } from '@/auth/users';
import { PATH_SETUP } from '@/app/path';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function PasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string, sent?: string }>
}) {
  if (!(await hasSuperAdmin())) { redirect(PATH_SETUP); }
  const { email, sent } = await searchParams;
  return (
    <AuthPageShell className="auth-entry-page">
      <PasswordResetForm initialEmail={email} codeSent={sent === '1'} />
    </AuthPageShell>
  );
}
