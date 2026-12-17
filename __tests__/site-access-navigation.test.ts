import { revalidatePath } from 'next/cache';
import { saveSiteAccessSettingsAction } from '../src/auth/site-access-actions';
import { saveSiteAccessSettings } from '../src/auth/site-access';

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('../src/auth/server', () => ({
  runAuthenticatedAdminServerAction: (run: () => unknown) => run(),
}));
jest.mock('../src/auth/site-access', () => ({
  getSiteAccessSettings: jest.fn(),
  saveSiteAccessSettings: jest.fn(async () => {}),
}));
jest.mock('../src/auth/email-delivery', () => ({ getLoginVerificationEmailError: jest.fn() }));
jest.mock('../src/app/path', () => ({ PATH_ROOT: '/' }));

it('refreshes the home page and cached auth screens after changing visibility', async () => {
  const form = new FormData();
  form.set('siteVisibility', 'private');
  form.set('newRegistrationsEnabled', 'on');
  await expect(saveSiteAccessSettingsAction({}, form)).resolves.toEqual({ saved: true });
  expect(saveSiteAccessSettings).toHaveBeenCalledWith({
    siteVisibility: 'private', newRegistrationsEnabled: true, loginVerificationRequired: false, registrationApprovalRequired: false,
  });
  expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
});
