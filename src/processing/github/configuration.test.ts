/** @jest-environment node */
import { githubOAuthSettings } from './configuration';
let mockSettings: Record<string, string> = {};
jest.mock('@/configuration/runtime', () => ({ runtimeConfiguration: async () => mockSettings }));
it('reads changed database credentials and the saved Panel URL without a restart', async () => {
  mockSettings = { GITHUB_CLIENT_ID: 'first', GITHUB_CLIENT_SECRET: 'first-private', NEXT_PUBLIC_DOMAIN: 'https://panel.example.test' };
  expect(await githubOAuthSettings()).toMatchObject({ clientId: 'first', clientSecret: 'first-private', panelUrl: 'https://panel.example.test' });
  mockSettings = { GITHUB_CLIENT_ID: 'second', GITHUB_CLIENT_SECRET: 'rotated-private', NEXT_PUBLIC_DOMAIN: 'https://new-panel.example.test' };
  expect(await githubOAuthSettings()).toMatchObject({ clientId: 'second', clientSecret: 'rotated-private', panelUrl: 'https://new-panel.example.test' });
  mockSettings.GITHUB_CLIENT_SECRET = '';
  expect((await githubOAuthSettings()).clientSecret).toBe('');
});
