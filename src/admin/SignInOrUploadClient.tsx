'use client';

import { useAppState } from '@/app/AppState';
import LinkWithStatus from '@/components/LinkWithStatus';
import { PATH_SIGN_IN, PATH_VERIFY_LOGIN } from '@/app/path';
import clsx from 'clsx/lite';
import MediaUploadWithStatus from '@/media/MediaUploadWithStatus';
import { useAppText } from '@/i18n/state/client';

export default function SignInOrUploadClient({
  shouldResize,
  onLastUpload,
}: {
  shouldResize: boolean
  onLastUpload: () => Promise<void>
}) {
  const { isUserSignedIn, canUpload, isCheckingAuth, isAccountIdentityPending, hasAuthCheckError, retryAuthCheck, needsLoginVerification } = useAppState();
  const checking = isCheckingAuth || isAccountIdentityPending;

  const appText = useAppText();

  return (
    <div className={clsx(
      'flex justify-center items-center flex-col gap-4',
      'min-h-[4.5rem]',
    )}>
      <div>
        {hasAuthCheckError
          ? 'Could not check your sign-in status.'
          : checking
          ? appText.utility.loading
          : needsLoginVerification
            ? 'Complete verification to access uploads.'
          : canUpload
            ? appText.onboarding.setupFirstMedia
            : isUserSignedIn
              ? 'Your account does not have upload access.'
              : appText.onboarding.setupSignIn}
      </div>
      {hasAuthCheckError && <button type="button" className="button" onClick={retryAuthCheck}>Try again</button>}
      {!checking && !hasAuthCheckError && needsLoginVerification &&
        <LinkWithStatus href={PATH_VERIFY_LOGIN} className="button">Verify and continue</LinkWithStatus>}
      {!checking && !hasAuthCheckError && !needsLoginVerification && isUserSignedIn === false &&
        <LinkWithStatus href={PATH_SIGN_IN} className="button">{appText.auth.signIn}</LinkWithStatus>}
      {canUpload &&
        <MediaUploadWithStatus
          inputId="admin-cta"
          shouldResize={shouldResize}
          onLastUpload={onLastUpload}
          showStatusText={false}
        />}
    </div>
  );
}
