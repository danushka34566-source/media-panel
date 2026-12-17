import SignInErrorPage from '../app/sign-in/error/page';
import { getPageAccessForAuthorization } from '@/auth/site-access';
import { SITE_ACCESS_SETTINGS_DEFAULTS } from '@/auth/site-access-schema';
import type { ReactElement } from 'react';

jest.mock('@/auth/site-access', () => ({ getPageAccessForAuthorization: jest.fn() }));
jest.mock('@/app/config', () => ({ META_TITLE: 'Fixture Library' }));
jest.mock('@/app/path', () => ({ PATH_SIGN_IN: '/sign-in', PATH_SETUP: '/setup', PATH_VERIFY_LOGIN: '/verify-login' }));
jest.mock('@/i18n/state/server', () => ({ getAppText: async () => ({ nav: { home: 'Home' } }) }));
const heading = (page: ReactElement<any>) => page.props.children[0].props.children[0];

it('renders a private, useful recovery page if the auth backend cannot be read', async () => {
  jest.mocked(getPageAccessForAuthorization).mockRejectedValueOnce(new Error('Private database connection details'));
  const page = await SignInErrorPage({ searchParams: Promise.resolve({ error: 'Configuration' }) });
  expect(heading(page).props.title).toBe('Sign-in is temporarily unavailable');
  expect(heading(page).props.description).toContain('Fixture Library');
  expect(page.props.children[1].props.siteVisibility).toBe('private');
  expect(JSON.stringify(heading(page).props)).not.toContain('Private database');
});
it('keeps first-run setup in control when the backend confirms no owner exists', async () => {
  jest.mocked(getPageAccessForAuthorization).mockResolvedValueOnce({ hasSuperAdmin: false, siteAccess: SITE_ACCESS_SETTINGS_DEFAULTS });
  await expect(SignInErrorPage({ searchParams: Promise.resolve({}) })).rejects.toMatchObject({ digest: expect.stringContaining('/setup') });
});
