import { getCurrentUserAction } from '@/auth/actions';
import ProfileClient from '@/auth/ProfileClient';
import { redirect } from 'next/navigation';
import { PATH_SIGN_IN, PATH_VERIFY_LOGIN } from '@/app/path';
import { isGoogleAuthConfigured } from '@/auth/config';
import { getAccessBootstrapConfig } from '@/access/config';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { pathForAuthCallback } from '@/auth/redirects';

export default async function ProfilePage({ searchParams }: {
  searchParams: Promise<{ googleLink?: string; nileframe?: string }>
}) {
  const session=await auth();
  if(!isVerifiedSession(session))redirect(pathForAuthCallback(session?.user?.twoFactorPending?PATH_VERIFY_LOGIN:PATH_SIGN_IN,'/profile'));
  const user = await getCurrentUserAction();

  if (!user) {
    redirect(PATH_SIGN_IN);
  }

  const config = getAccessBootstrapConfig()
    ? await (await import('@/access/enrollment')).getAccessConfig()
    : null;
  const query = await searchParams;
  return <ProfileClient
      user={user}
      googleSignInEnabled={await isGoogleAuthConfigured()}
      googleLinkUnmatched={query.googleLink === 'unmatched'}
      connectedPanels={Boolean(config)}
      accountLinked={query.nileframe === 'linked'}
    />;
}
