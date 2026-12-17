import { PATH_SIGN_IN_ERROR } from '@/app/path';
import { getAuthCallbackPath } from './redirects';

const errorNames = new Set([
  'AccessDenied', 'RegistrationDisabled', 'ApprovalPending', 'Configuration',
  'Verification', 'OAuthAccountNotLinked', 'OAuthSignin', 'OAuthCallback', 'Default',
]);

export const signInErrorPath = (error: string, callback?: unknown) => {
  const params = new URLSearchParams({ error: errorNames.has(error) ? error : 'Default' });
  const destination = getAuthCallbackPath(callback);
  if (destination) params.set('callbackUrl', destination);
  return `${PATH_SIGN_IN_ERROR}?${params}`;
};

export function signInErrorContent(error: unknown, registrationsEnabled: boolean, siteTitle: string) {
  const reason = Array.isArray(error) ? error[0] : error;
  if (reason === 'ApprovalPending') return {
    title: 'Your account is awaiting approval',
    description: `Your account has been created. An administrator needs to approve your access to ${siteTitle} before you can sign in.`,
    action: 'Back to sign in',
    hint: 'No need to register again. You can sign in once your account is approved.',
  };
  if (!registrationsEnabled && (reason === 'RegistrationDisabled' || reason === 'AccessDenied')) return {
    title: 'Use an account with access',
    description: `New sign-ups are turned off for ${siteTitle}. You can still sign in with an account that already has access.`,
    action: 'Use another account',
    hint: 'Need access? Ask the panel administrator to add your account.',
  };
  if (reason === 'AccessDenied') return {
    title: 'This account cannot sign in',
    description: `Use an account with access to ${siteTitle}, or ask the panel administrator for help.`,
    action: 'Use another account',
    hint: 'Choose the email address and sign-in method you normally use.',
  };
  if (reason === 'Verification') return {
    title: 'This sign-in link has expired',
    description: 'The link may have expired or already been used. Return to sign in and request a fresh link.',
    action: 'Back to sign in', hint: 'Use the most recent link you receive.',
  };
  if (reason === 'OAuthAccountNotLinked') return {
    title: 'Use your usual sign-in method',
    description: `Sign in the way you normally access ${siteTitle}, then connect your other account from your profile.`,
    action: 'Back to sign in', hint: 'Your existing account and settings are unchanged.',
  };
  return {
    title: reason === 'Configuration' ? 'Sign-in is temporarily unavailable' : "Let's try that again",
    description: `We could not finish signing you in to ${siteTitle}. Return to sign in and try again in a moment.`,
    action: 'Back to sign in', hint: 'If this keeps happening, contact the panel administrator.',
  };
}
