import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { redirect } from 'next/navigation';
import { META_TITLE } from '@/app/config';
import { PATH_SETUP, PATH_SIGN_IN } from '@/app/path';
import AuthHeading from '@/auth/AuthHeading';
import AuthHomeLink from '@/auth/AuthHomeLink';
import AuthPageShell from '@/auth/AuthPageShell';
import { getPageAccessForAuthorization } from '@/auth/site-access';
import { SITE_ACCESS_SETTINGS_SECURE_FALLBACK } from '@/auth/site-access-schema';
import { getAuthCallbackPath, pathForAuthCallback } from '@/auth/redirects';
import { signInErrorContent } from '@/auth/sign-in-errors';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Sign-in help', robots: { index: false, follow: false } };

export default async function SignInErrorPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [params, access] = await Promise.all([searchParams, getPageAccessForAuthorization().catch(() => undefined)]);
  if (access && !access.hasSuperAdmin) redirect(PATH_SETUP);
  const siteAccess = access?.siteAccess ?? SITE_ACCESS_SETTINGS_SECURE_FALLBACK;
  const content = signInErrorContent(access ? params.error : 'Configuration', siteAccess.newRegistrationsEnabled, META_TITLE);
  const href = pathForAuthCallback(PATH_SIGN_IN, getAuthCallbackPath(params.callbackUrl));
  return <AuthPageShell className="auth-entry-page">
    <div className="auth-entry-form">
      <AuthHeading brand title={content.title} description={content.description} />
      <div className="flex flex-col gap-4">
        <Button nativeButton={false} render={<Link href={href} prefetch={false} />} className="w-full">
          {content.action}<ArrowRight data-icon="inline-end" />
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted-foreground">{content.hint}</p>
      </div>
    </div>
    <AuthHomeLink siteVisibility={siteAccess.siteVisibility} />
  </AuthPageShell>;
}
