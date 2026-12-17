import Container from '@/components/Container';
import AppGrid from '@/components/AppGrid';
import {
  HAS_DATABASE,
} from '@/app/config';
import AuthHeading from '@/auth/AuthHeading';
import { revalidatePath } from 'next/cache';
import SignInOrUploadClient from '@/admin/SignInOrUploadClient';
import Link from 'next/link';
import { PATH_ADMIN_CONFIGURATION } from '@/app/path';
import { getAppText } from '@/i18n/state/server';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';
import { storageAvailability } from '@/configuration/private-runtime';

export default async function MediaEmptyState() {
  const [appText, session] = await Promise.all([getAppText(), auth()]);
  const storage = await storageAvailability();
  const isAppReady = HAS_DATABASE && (storage.drive || storage.r2);
  const canManageConfiguration = isVerifiedSession(session) && hasCapability(
    session?.user?.role,
    'manage-configuration',
  );
  // Only an administrator opening an incomplete installation needs the
  // configuration diagnostics and their processing/storage dependencies.
  const AdminAppConfiguration = !isAppReady && canManageConfiguration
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
          <AuthHeading brand title={!isAppReady
              ? appText.onboarding.setupIncomplete
              : appText.onboarding.setupComplete} />
          {AdminAppConfiguration
            ? <AdminAppConfiguration simplifiedView />
            : <div className="max-w-md text-center space-y-6">
              <SignInOrUploadClient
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
