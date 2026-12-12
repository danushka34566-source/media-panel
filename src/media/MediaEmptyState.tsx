import Container from '@/components/Container';
import AppGrid from '@/components/AppGrid';
import {
  IS_APP_READY,
} from '@/app/config';
import AuthHeading from '@/auth/AuthHeading';
import { revalidatePath } from 'next/cache';
import SignInOrUploadClient from '@/admin/SignInOrUploadClient';
import Link from 'next/link';
import { PATH_ADMIN_CONFIGURATION } from '@/app/path';
import { getAppText } from '@/i18n/state/server';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { isGoogleAuthConfigured } from '@/auth/config';

export default async function MediaEmptyState() {
  const [appText, session] = await Promise.all([getAppText(), auth()]);
  const canManageConfiguration = hasCapability(
    session?.user?.role,
    'manage-configuration',
  );
  // Only an administrator opening an incomplete installation needs the
  // configuration diagnostics and their processing/storage dependencies.
  const AdminAppConfiguration = !IS_APP_READY && canManageConfiguration
    ? (await import('@/admin/config/AdminAppConfiguration')).default
    : undefined;

  return (
    <AppGrid
      contentMain={
        <Container
          key="MediaEmptyState"
          className="min-h-[20rem] sm:min-h-[30rem] px-8"
          padding="loose"
        >
          <AuthHeading brand title={!IS_APP_READY
              ? appText.onboarding.setupIncomplete
              : appText.onboarding.setupComplete} />
          {AdminAppConfiguration
            ? <AdminAppConfiguration simplifiedView />
            : <div className="max-w-md text-center space-y-6">
              <SignInOrUploadClient
                googleSignInEnabled={isGoogleAuthConfigured()}
                shouldResize={false}
                onLastUpload={async () => {
                  'use server';
                  // Update upload count in admin nav
                  revalidatePath('/admin', 'layout');
                }}
              />
              {canManageConfiguration && <div>
                {appText.onboarding.setupConfig}
                {' '}
                <Link
                  href={PATH_ADMIN_CONFIGURATION}
                  className="text-main hover:underline"
                >
                  /admin/configuration
                </Link>
              </div>}
            </div>}
        </Container>
      }
    />
  );
};
