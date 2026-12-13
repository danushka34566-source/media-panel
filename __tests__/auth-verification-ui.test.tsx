import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, useActionState } from 'react';
import { RotateCw } from 'lucide-react';
import AuthSubmitButton from '@/auth/AuthSubmitButton';
import CompleteSignInVerificationForm from '@/auth/CompleteSignInVerificationForm';
import SignInForm from '@/auth/SignInForm';
import { completePendingSignInVerificationAction, signInAction } from '@/auth/actions';
import { buildTwoFactorResponse, KEY_2FA_CODE_AVAILABLE, KEY_2FA_CODE_SENT, KEY_2FA_REQUIRED } from '@/auth';

jest.mock('../src/auth/actions', () => ({ completePendingSignInVerificationAction: jest.fn(), signInAction: jest.fn(), signOutAction: jest.fn() }));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({}) }));
jest.mock('swr', () => ({ useSWRConfig: () => ({ mutate: jest.fn() }) }));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/sign-in', useRouter: () => ({}) }));
jest.mock('../src/app/path', () => ({ PATH_ROOT: '/', PATH_SIGN_IN: '/sign-in', isPathProtected: () => false }));
const methods = ['authenticator', 'email', 'sms'] as const;
const pendingAction = jest.mocked(completePendingSignInVerificationAction);
const loginAction = jest.mocked(signInAction);
const response = (method: typeof methods[number], state: typeof KEY_2FA_CODE_SENT | typeof KEY_2FA_REQUIRED | typeof KEY_2FA_CODE_AVAILABLE = KEY_2FA_CODE_SENT) => buildTwoFactorResponse(state, method, [...methods]);
beforeEach(() => {
  document.elementFromPoint = jest.fn(() => null);
  jest.clearAllMocks();
  pendingAction.mockImplementation(async (_previous, data) => response(data.get('twoFactorMethod') as typeof methods[number]));
});

it('automatically requests email once in StrictMode and sends immediately when SMS is selected', async () => {
  render(<StrictMode><CompleteSignInVerificationForm defaultMethod="email" availableMethods={[...methods]} callbackUrl="/panels" /></StrictMode>);
  await waitFor(() => expect(pendingAction).toHaveBeenCalledTimes(1));
  expect(pendingAction.mock.calls[0][1].get('callbackUrl')).toBe('/panels');
  await waitFor(() => expect(screen.getByRole('button', { name: 'View other verification methods' }).hasAttribute('disabled')).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  fireEvent.click(screen.getByRole('button', { name: 'Text message' }));
  await waitFor(() => expect(pendingAction).toHaveBeenCalledTimes(2));
  expect(pendingAction.mock.calls[1][1].get('twoFactorMethod')).toBe('sms');
  expect(pendingAction.mock.calls[1][1].get('intent')).toBe('resend-2fa');
  expect(screen.queryByRole('button', { name: 'Send SMS code' })).toBeNull();
});

it('keeps the current code after a throttled resend, clearing it only when a replacement is sent', async () => {
  render(<CompleteSignInVerificationForm defaultMethod="authenticator" availableMethods={[...methods]} />);
  expect(pendingAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  fireEvent.click(screen.getByRole('button', { name: 'Email' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Resend Code' }).hasAttribute('disabled')).toBe(false));
  const input = () => screen.getByLabelText<HTMLInputElement>(/^Verification code$/i);
  fireEvent.change(input(), { target: { value: '123456' } });
  pendingAction.mockResolvedValueOnce(response('email', KEY_2FA_CODE_AVAILABLE));
  fireEvent.click(screen.getByRole('button', { name: 'Resend Code' }));
  await waitFor(() => expect(pendingAction).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(input().disabled).toBe(false));
  expect(input().value).toBe('123456');
  fireEvent.click(screen.getByRole('button', { name: 'Resend Code' }));
  await waitFor(() => expect(input().value).toBe(''));
});

it('sends the selected method immediately during password sign-in with the entered credentials', async () => {
  loginAction.mockResolvedValue(response('authenticator', KEY_2FA_REQUIRED));
  render(<SignInForm />);
  fireEvent.change(screen.getByLabelText('Email or Username'), { target: { value: 'sam' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  fireEvent.click(await screen.findByRole('button', { name: 'View other verification methods' }));
  fireEvent.click(screen.getByRole('button', { name: 'Email' }));
  await waitFor(() => expect(loginAction).toHaveBeenCalledTimes(2));
  const data = loginAction.mock.calls[1][1];
  expect([data.get('email'), data.get('password'), data.get('twoFactorMethod'), data.get('intent')]).toEqual(['sam', 'Password123', 'email', 'resend-2fa']);
});

it('shows exactly one aligned spinner on the selected submitter and replaces its icon', async () => {
  let finish!: () => void;
  const action = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  function Form() {
    const [, submit] = useActionState(action, undefined);
    return <form action={submit}>
      <AuthSubmitButton>Verify</AuthSubmitButton>
      <AuthSubmitButton value="resend-2fa"><RotateCw data-icon="inline-start" />Resend</AuthSubmitButton>
    </form>;
  }
  const { container } = render(<Form />);
  fireEvent.click(screen.getByRole('button', { name: 'Resend' }));
  await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
  const resend = screen.getByRole('button', { name: 'Resend' });
  expect(resend.querySelectorAll('svg')).toHaveLength(1);
  expect(resend.querySelector('svg')?.classList.contains('animate-spin')).toBe(true);
  expect(screen.getByRole('button', { name: 'Verify' }).querySelector('svg')).toBeNull();
  expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1);
  await act(async () => finish());
});

it('can select the current authenticator again without a back control or a delivery request', async () => {
  render(<CompleteSignInVerificationForm defaultMethod="authenticator" availableMethods={[...methods]} />);
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  expect(screen.queryByRole('button', { name: 'Back to verification' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  for (const name of ['Authenticator app', 'Email', 'Text message']) expect(screen.getByRole('button', { name }).hasAttribute('disabled')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Authenticator app' }));
  expect(screen.getByLabelText(/^Verification code$/i)).toBeTruthy();
  expect(pendingAction).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
});

it('selecting the current email method sends one code and returns to its input', async () => {
  render(<CompleteSignInVerificationForm defaultMethod="email" availableMethods={[...methods]} />);
  await waitFor(() => expect(pendingAction).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole('button', { name: 'View other verification methods' }).hasAttribute('disabled')).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'View other verification methods' }));
  fireEvent.click(screen.getByRole('button', { name: 'Email' }));
  await waitFor(() => expect(pendingAction).toHaveBeenCalledTimes(2));
  expect(screen.getByLabelText(/^Verification code$/i)).toBeTruthy();
  expect(screen.queryByText('Please wait...')).toBeNull();
});
