import { signInErrorContent, signInErrorPath } from '@/auth/sign-in-errors';
import { getAuthCallbackPath } from '@/auth/redirects';
jest.mock('@/app/path', () => ({ PATH_SIGN_IN: '/sign-in', PATH_SIGN_IN_ERROR: '/sign-in/error', PATH_VERIFY_LOGIN: '/verify-login' }));

it('explains closed registrations while preserving existing sign-in access', () => {
  const copy = signInErrorContent('RegistrationDisabled', false, 'My Library');
  expect(copy.description).toContain('My Library');
  expect(copy.description).toContain('already has access');
  expect(signInErrorContent('RegistrationDisabled', true, 'My Library').description).not.toContain('turned off');
});
it('explains approval without suggesting another registration', () => {
  expect(signInErrorContent('ApprovalPending', true, 'My Library').hint).toContain('No need to register again');
});
it('never displays or navigates to an arbitrary error payload', () => {
  expect(signInErrorPath('https://outside.test')).toBe('/sign-in/error?error=Default');
  expect(JSON.stringify(signInErrorContent('<script>private details</script>', true, 'My Library'))).not.toContain('private details');
  expect(getAuthCallbackPath('/sign-in/error?error=AccessDenied')).toBeUndefined();
  expect(getAuthCallbackPath('https://outside.test')).toBeUndefined();
});
