import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { startAuthentication } from 'simplewebauthn-browser';
import SignInForm from '@/auth/SignInForm';
import CompleteSignInVerificationForm from '@/auth/CompleteSignInVerificationForm';
import PasskeySignInButton from '@/auth/PasskeySignInButton';
import { canUsePasskeys, openPasskeyHome, passkeyRequest } from '@/auth/passkey-client';
import { completePendingSignInVerificationAction, signInAction } from '@/auth/actions';
import { buildTwoFactorResponse, KEY_2FA_REQUIRED } from '@/auth';

const mockMutate = jest.fn();
jest.mock('swr', () => ({ useSWRConfig: () => ({ mutate: mockMutate }) }));
jest.mock('simplewebauthn-browser', () => ({ startAuthentication: jest.fn() }));
jest.mock('../src/auth/passkey-client', () => ({ ...jest.requireActual('../src/auth/passkey-client'),
  canUsePasskeys: jest.fn(), openPasskeyHome: jest.fn(), passkeyRequest: jest.fn() }));
jest.mock('../src/auth/actions', () => ({ signInAction: jest.fn(), signInWithGoogleAction: jest.fn(), completePendingSignInVerificationAction: jest.fn(), signOutAction: jest.fn() }));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({}) }));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/sign-in', useRouter: () => ({}) }));
jest.mock('../src/app/path', () => ({ PATH_ROOT: '/', PATH_SIGN_IN: '/sign-in', isPathProtected: () => false }));

const options = { challenge: 'fixture-challenge', rpId: 'panel.example', userVerification: 'required' as const };
const credential = { id: 'fixture-key' } as Awaited<ReturnType<typeof startAuthentication>>;
beforeEach(() => {
  jest.resetAllMocks();document.elementFromPoint = jest.fn(() => null);
  jest.mocked(canUsePasskeys).mockReturnValue(true);
  jest.mocked(startAuthentication).mockResolvedValue(credential);
  jest.mocked(passkeyRequest).mockImplementation(async path => path === 'authentication' ? { options, challengeId: 'challenge-id' } : {} as any);
  mockMutate.mockResolvedValue(undefined);
});

it('keeps the manual passkey button with Google and makes no background authentication requests', async () => {
  render(<SignInForm googleSignInEnabled />);
  const button = screen.getByRole('button', { name: 'Continue with passkey' });
  expect(button.closest('[data-auth-providers]')?.contains(screen.getByRole('button', { name: 'Continue with Google' }))).toBe(true);
  expect(button.closest('form')).toBeNull();
  expect(screen.getByLabelText('Email or Username').getAttribute('autocomplete')).toBe('username');
  await act(async () => { await Promise.resolve(); });
  expect(passkeyRequest).not.toHaveBeenCalled();expect(startAuthentication).not.toHaveBeenCalled();
});

it('starts only on a click and uses a fresh home navigation without competing router/cache operations', async () => {
  render(<PasskeySignInButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with passkey' }));
  await waitFor(() => expect(openPasskeyHome).toHaveBeenCalledTimes(1));
  expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: options });
  expect(passkeyRequest).toHaveBeenNthCalledWith(2,'authentication/verification','POST',{ challengeId: 'challenge-id', response: credential });
  expect(mockMutate).not.toHaveBeenCalled();
});

it('locks competing sign-in buttons and shows only the selected spinner during a manual prompt', async () => {
  let finish!: (value: typeof credential) => void;
  jest.mocked(startAuthentication).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const { container } = render(<SignInForm googleSignInEnabled />);
  const button = screen.getByRole('button', { name: 'Continue with passkey' });
  fireEvent.click(button);fireEvent.click(button);
  await waitFor(() => expect(startAuthentication).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: 'Continue with Google' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true);
  expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1);
  await act(async () => finish(credential));
  await waitFor(() => expect(openPasskeyHome).toHaveBeenCalledTimes(1));
});

it('offers passkey under other verification methods after Google without sending an OTP', async () => {
  jest.mocked(startAuthentication).mockRejectedValueOnce(new DOMException('cancelled','NotAllowedError'));
  render(<CompleteSignInVerificationForm defaultMethod="authenticator" availableMethods={['authenticator','email']} hasPasskeys />);
  await waitFor(() => expect(startAuthentication).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'View other verification methods' }).hasAttribute('disabled')).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  fireEvent.click(screen.getByRole('button', { name: 'Passkey' }));
  await waitFor(() => expect(openPasskeyHome).toHaveBeenCalledTimes(1));
  expect(completePendingSignInVerificationAction).not.toHaveBeenCalled();
});

it('tries a registered verification passkey once in StrictMode and quietly falls back to the authenticator', async () => {
  jest.mocked(startAuthentication).mockRejectedValue(new DOMException('cancelled','NotAllowedError'));
  render(<StrictMode><CompleteSignInVerificationForm defaultMethod="authenticator" availableMethods={['authenticator','email']} hasPasskeys /></StrictMode>);
  await waitFor(() => expect(startAuthentication).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByLabelText(/^Verification code$/i).hasAttribute('disabled')).toBe(false));
  expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
  expect(completePendingSignInVerificationAction).not.toHaveBeenCalled();
  expect(screen.queryByText('No passkey was used. Try again or choose another sign-in method.')).toBeNull();
  expect(screen.getByLabelText(/^Verification code$/i)).toBeTruthy();
});

it('sends email only after the automatic verification passkey is refused when no authenticator exists', async () => {
  let refuse!: (reason: Error) => void;
  jest.mocked(startAuthentication).mockImplementation(() => new Promise((_resolve,reject) => { refuse = reject; }));
  jest.mocked(completePendingSignInVerificationAction).mockResolvedValue(buildTwoFactorResponse(KEY_2FA_REQUIRED,'email',['email']));
  render(<CompleteSignInVerificationForm defaultMethod="email" availableMethods={['email']} hasPasskeys />);
  await waitFor(() => expect(startAuthentication).toHaveBeenCalledTimes(1));
  expect(screen.getByText('Use your passkey to verify it’s you.')).toBeTruthy();
  expect(screen.queryByLabelText(/^Verification code$/i)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
  expect(completePendingSignInVerificationAction).not.toHaveBeenCalled();
  await act(async () => refuse(new DOMException('cancelled','NotAllowedError')));
  await waitFor(() => expect(completePendingSignInVerificationAction).toHaveBeenCalledTimes(1));
  expect(jest.mocked(completePendingSignInVerificationAction).mock.calls[0][1].get('twoFactorMethod')).toBe('email');
  expect(startAuthentication).toHaveBeenCalledTimes(1);
});

it('prioritizes passkey after a verified password challenge, then falls back once without repeating the prompt', async () => {
  jest.mocked(startAuthentication).mockRejectedValueOnce(new DOMException('cancelled','NotAllowedError'));
  jest.mocked(signInAction).mockResolvedValueOnce({ state: KEY_2FA_REQUIRED, preferred: 'email', available: ['email'], hasPasskeys: true })
    .mockResolvedValue(buildTwoFactorResponse(KEY_2FA_REQUIRED,'email',['email']));
  render(<SignInForm />);
  fireEvent.change(screen.getByLabelText('Email or Username'), { target: { value: 'sam' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await waitFor(() => expect(signInAction).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
  expect(startAuthentication).toHaveBeenCalledTimes(1);
  expect(jest.mocked(signInAction).mock.calls[1][1].get('twoFactorMethod')).toBe('email');
  await waitFor(() => expect(screen.getByRole('button', { name: 'View other verification methods' }).hasAttribute('disabled')).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  expect(screen.getByRole('button', { name: 'Passkey' }).hasAttribute('disabled')).toBe(false);
  expect(screen.queryByRole('button', { name: 'Authenticator app' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Mobile (SMS)' })).toBeNull();
});

it('verifies the same entered account when passkey replaces password/email verification', async () => {
  jest.mocked(startAuthentication).mockRejectedValueOnce(new DOMException('cancelled','NotAllowedError'));
  jest.mocked(signInAction).mockResolvedValue({ state: KEY_2FA_REQUIRED, preferred: 'authenticator', available: ['authenticator','email'], hasPasskeys: true });
  render(<SignInForm />);
  fireEvent.change(screen.getByLabelText('Email or Username'), { target: { value: 'sam' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await waitFor(() => expect(startAuthentication).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole('button', { name: 'View other verification methods' }).hasAttribute('disabled')).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  fireEvent.click(screen.getByRole('button', { name: 'Passkey' }));
  await waitFor(() => expect(openPasskeyHome).toHaveBeenCalledTimes(1));
  expect(passkeyRequest).toHaveBeenLastCalledWith('authentication/verification','POST',{ challengeId: 'challenge-id', response: credential, identifier: 'sam' });
  expect(signInAction).toHaveBeenCalledTimes(1);
});

it('shows only configured verification methods', () => {
  render(<CompleteSignInVerificationForm defaultMethod="authenticator" availableMethods={['authenticator','email']} />);
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  expect(screen.getAllByRole('button').filter(button => button.closest('[aria-label="Verification methods"]')).map(button => button.getAttribute('aria-label')))
    .toEqual(['Authenticator app','Email']);
  for (const name of ['Passkey','Mobile (SMS)']) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
  expect(startAuthentication).not.toHaveBeenCalled();
  expect(completePendingSignInVerificationAction).not.toHaveBeenCalled();
});

it('keeps the button visible and explains unsupported devices only after selection', () => {
  jest.mocked(canUsePasskeys).mockReturnValue(false);
  render(<PasskeySignInButton />);
  const button = screen.getByRole('button', { name: 'Continue with passkey' });
  expect(canUsePasskeys).not.toHaveBeenCalled();fireEvent.click(button);
  expect(screen.getByText(/Passkeys need a supported browser/)).toBeTruthy();
  expect(startAuthentication).not.toHaveBeenCalled();expect(openPasskeyHome).not.toHaveBeenCalled();
});

it('leaves other methods usable when a native passkey prompt is cancelled', async () => {
  jest.mocked(startAuthentication).mockRejectedValue(new DOMException('cancelled','NotAllowedError'));
  render(<SignInForm googleSignInEnabled />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with passkey' }));
  await screen.findByText('No passkey was used. Try again or choose another sign-in method.');
  expect(screen.getByRole('button', { name: 'Continue with Google' }).hasAttribute('disabled')).toBe(false);
  expect(openPasskeyHome).not.toHaveBeenCalled();
});

it('keeps an embedded sign-in on its current page and refreshes its account state', async () => {
  render(<PasskeySignInButton shouldRedirect={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with passkey' }));
  await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1));
  expect(openPasskeyHome).not.toHaveBeenCalled();
});
