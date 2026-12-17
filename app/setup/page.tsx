import { redirect } from 'next/navigation';
import SetupForm from '@/auth/SetupForm';
import { hasSuperAdmin } from '@/auth/users';
import { announcePanelSetupCode } from '@/auth/panel-setup-code';
import { PATH_SIGN_IN } from '@/app/path';
import { isGoogleAuthConfigured } from '@/auth/config';

export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  if (await hasSuperAdmin()) { redirect(PATH_SIGN_IN); }
  await announcePanelSetupCode();
  return <SetupForm googleSignInEnabled={await isGoogleAuthConfigured()} />;
}
