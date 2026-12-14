import { auth } from '@/auth/server';
import CompleteSignInVerificationForm from '@/auth/CompleteSignInVerificationForm';
import { PATH_ROOT, PATH_SIGN_IN } from '@/app/path';
import { redirect } from 'next/navigation';
import AuthPageShell from '@/auth/AuthPageShell';
import { getUserLoginVerificationOptions } from '@/auth/users';
import { KEY_CALLBACK_URL, type TwoFactorMethod } from '@/auth';
import { getAuthCallbackPath, pathForAuthCallback } from '@/auth/redirects';

export default async function VerifyLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const callbackUrl = getAuthCallbackPath((await searchParams)[KEY_CALLBACK_URL]);
  const session = await auth();

  if (!session?.user?.id || session.user.status !== 'active') {
    redirect(pathForAuthCallback(PATH_SIGN_IN, callbackUrl));
  }

  if (!session.user.twoFactorPending) {
    redirect(callbackUrl ?? PATH_ROOT);
  }

  const { authenticator, sms } = await getUserLoginVerificationOptions(session.user.id);
  const availableMethods: TwoFactorMethod[] = [
    ...(authenticator ? ['authenticator' as const] : []),
    'email',
    ...(sms ? ['sms' as const] : []),
  ];
  const defaultMethod: TwoFactorMethod = authenticator
    ? 'authenticator'
    : 'email';
  const userId = session.user.id;
  const hasPasskeys = await Promise.all([import('@/auth/passkeys'),import('@/auth/passkey-http')])
    .then(async ([{ getUserPasskeys },{ passkeyConfiguration }]) => {
      const rpId = passkeyConfiguration().rpId;
      return (await getUserPasskeys(userId)).some(key => key.rpId === rpId);
    }).catch(() => false);

  return (
    <AuthPageShell className="auth-entry-page">
      <CompleteSignInVerificationForm
        defaultMethod={defaultMethod}
        availableMethods={availableMethods}
        callbackUrl={callbackUrl}
        hasPasskeys={hasPasskeys}
      />
    </AuthPageShell>
  );
}
