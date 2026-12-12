import { getCurrentUserAction } from '@/auth/actions';
import ProfileClient from '@/auth/ProfileClient';
import { redirect } from 'next/navigation';
import { PATH_SIGN_IN } from '@/app/path';
import { isGoogleAuthConfigured } from '@/auth/config';
import { ACCESS_DIRECTORY_PATH, ACCESS_LINK_PATH, getAccessBootstrapConfig } from '@/access/config';

export default async function ProfilePage({ searchParams }: {
  searchParams: Promise<{ googleLink?: string; nileframe?: string }>
}) {
  const user = await getCurrentUserAction();

  if (!user) {
    redirect(PATH_SIGN_IN);
  }

  const config = getAccessBootstrapConfig()
    ? await (await import('@/access/enrollment')).getAccessConfig()
    : null;
  const query = await searchParams;
  return <>
    {config && <section className="mx-auto my-5 flex max-w-xl flex-wrap items-center gap-4 px-4">
      <a href={new URL(ACCESS_DIRECTORY_PATH, config.dashboard).href} className="underline">My Panels</a>
      <a href={ACCESS_LINK_PATH} className="underline">Link Nileframe account</a>
      {query.nileframe === 'linked' && <p role="status">Your Nileframe account is linked.</p>}
    </section>}
    <ProfileClient
      user={user}
      googleSignInEnabled={isGoogleAuthConfigured()}
      googleLinkUnmatched={query.googleLink === 'unmatched'}
    />
  </>;
}
