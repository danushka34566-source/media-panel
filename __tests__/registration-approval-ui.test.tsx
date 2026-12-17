import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import RegistrationApprovalDialog from '@/admin/users/RegistrationApprovalDialog';
import SiteAccessConfigurationForm from '@/admin/config/SiteAccessConfigurationForm';
import { SITE_ACCESS_SETTINGS_DEFAULTS } from '@/auth/site-access-schema';
import { getPendingRegistrationsAction, reviewRegistrationsAction } from '@/auth/registration-approval-actions';

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('@/auth/registration-approval-actions', () => ({ getPendingRegistrationsAction: jest.fn(), reviewRegistrationsAction: jest.fn() }));
jest.mock('@/auth/site-access-actions', () => ({ saveSiteAccessSettingsAction: jest.fn() }));
const request = { id: 'c157baf9-e5f6-448a-a816-ec57c975cf74', name: 'Alex Morgan', email: 'alex@example.test', googleLinked: false, emailVerified: true, createdAt: new Date() };
const reviewBefore = '2026-12-17T00:00:00.000000Z';
beforeAll(() => { Object.defineProperty(window, 'PointerEvent', { configurable: true, value: MouseEvent }); });
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getPendingRegistrationsAction).mockResolvedValue({ users: [request], total: 1, reviewBefore });
  jest.mocked(reviewRegistrationsAction).mockResolvedValue({ users: [], total: 0, changed: 1, reviewBefore });
});

it('shows approval only under enabled registrations and preserves it when sign-ups are paused', () => {
  const view = render(<SiteAccessConfigurationForm settings={{ ...SITE_ACCESS_SETTINGS_DEFAULTS, registrationApprovalRequired: true }} />);
  expect(screen.getByRole('switch', { name: 'Admin approval required' })).toBeTruthy();
  fireEvent.click(screen.getByRole('switch', { name: 'New registrations' }));
  expect(screen.queryByRole('switch', { name: 'Admin approval required' })).toBeNull();
  expect(view.container.querySelector<HTMLInputElement>('input[name="registrationApprovalRequired"]')?.value).toBe('true');
});

it('reviews pending accounts before letting the approval setting turn off', async () => {
  render(<SiteAccessConfigurationForm settings={{ ...SITE_ACCESS_SETTINGS_DEFAULTS, registrationApprovalRequired: true }} />);
  const toggle = screen.getByRole('switch', { name: 'Admin approval required' });
  fireEvent.click(toggle);
  await screen.findByRole('dialog', { name: 'Pending approvals' });
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(await screen.findByRole('button', { name: `Approve ${request.email}` }));
  const next = await screen.findByRole('button', { name: 'Continue to settings' });
  await waitFor(() => expect(next.hasAttribute('disabled')).toBe(false));
  fireEvent.click(next);
  await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
});

it('confirms bulk rejection and submits the explicit bulk decision', async () => {
  render(<RegistrationApprovalDialog open onOpenChange={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Reject all' }));
  expect(reviewRegistrationsAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm reject all' }));
  await screen.findByText('You are all caught up');
  expect(reviewRegistrationsAction).toHaveBeenCalledWith({ decision: 'reject', all: true, before: reviewBefore });
});

it('shows a spinner only on the individual action that was selected', async () => {
  let finish!: (result: { users: [], total: number, changed: number, reviewBefore: string }) => void;
  jest.mocked(reviewRegistrationsAction).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  render(<RegistrationApprovalDialog open onOpenChange={() => {}} />);
  const reject = await screen.findByRole('button', { name: `Reject ${request.email}` });
  const approve = screen.getByRole('button', { name: `Approve ${request.email}` });
  fireEvent.click(reject);
  await waitFor(() => expect(reject.querySelector('.animate-spin')).toBeTruthy());
  expect(approve.querySelector('.animate-spin')).toBeNull();
  await act(async () => finish({ users: [], total: 0, changed: 1, reviewBefore }));
});
