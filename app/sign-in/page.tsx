import { auth } from '@/auth/server';
import SignInForm from '@/auth/SignInForm';
import { PATH_ADMIN, PATH_ROOT, PATH_SETUP, PATH_VERIFY_LOGIN } from '@/app/path';
import { redirect } from 'next/navigation';
import AuthHomeLink from '@/auth/AuthHomeLink';
import AuthPageShell from '@/auth/AuthPageShell';
import { isGoogleAuthConfigured } from '@/auth/config';
import { getPageAccessForAuthorization } from '@/auth/site-access';
import { KEY_CALLBACK_URL } from '@/auth';
import { getAuthCallbackPath, pathForAuthCallback } from '@/auth/redirects';
import { isLocalAuthBypassRequested } from '@/auth/local-audit-bypass';
import { getAccessBootstrapConfig } from '@/access/config';

export const dynamic = 'force-dynamic';

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (isLocalAuthBypassRequested()) { redirect(PATH_ROOT); }
  const pageAccessRequest = getPageAccessForAuthorization();
  // Start session validation during the independent site-access read. Keep
  // setup redirects ahead of any error from the speculative session read.
  const sessionRequest = Promise.resolve().then(() => auth()).then(
    session => ({ session }),
    (error: unknown) => ({ error }),
  );
  const pageAccess = await pageAccessRequest;
  if (!pageAccess.hasSuperAdmin) { redirect(PATH_SETUP); }
  const sessionResult = await sessionRequest;
  if ('error' in sessionResult) { throw sessionResult.error; }
  const { session } = sessionResult;
  const query = await searchParams;
  const access = getAccessBootstrapConfig()
    ? await (await import('@/access/enrollment')).getAccessConfig()
    : null;
  const accessNotices: Record<string, string | undefined> = {
    access: 'Nileframe could not verify access to this panel. Sign in here to link an existing account.',
    expired: 'This Nileframe sign-in expired. Start again from My Panels.',
    link: 'The account could not be linked. Check your account and try again from your profile.',
    unavailable: 'Nileframe Access is temporarily unavailable. You can still sign in here.',
  };
  const accessNotice = typeof query.nileframe === 'string' &&
    Object.hasOwn(accessNotices, query.nileframe) ? accessNotices[query.nileframe] : undefined;

  const activeUser = session?.user?.status === 'active' ? session.user : undefined;

  if (activeUser) {
    const callback = getAuthCallbackPath(query[KEY_CALLBACK_URL]);
    if (activeUser.twoFactorPending) {
      redirect(pathForAuthCallback(PATH_VERIFY_LOGIN, callback));
    }
    const fallback = activeUser.role === 'admin' || activeUser.role === 'superadmin'
      ? PATH_ADMIN
      : PATH_ROOT;
    redirect(callback ?? fallback);
  }

  const siteAccessSettings = pageAccess.siteAccess;
  
  return (
    <AuthPageShell className="auth-entry-page">
      {access && accessNotice && <p role="status" className="text-sm">{accessNotice}</p>}
      <SignInForm
        googleSignInEnabled={isGoogleAuthConfigured()}
        newRegistrationsEnabled={
          siteAccessSettings.newRegistrationsEnabled
        }
      />
      {access && (
        // The API handoff needs a document navigation to set its state cookies.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/api/v1/web/start" className="text-sm underline">
        Continue with Nileframe
        </a>
      )}
      <AuthHomeLink siteVisibility={siteAccessSettings.siteVisibility} />
    </AuthPageShell>
  );
}
