/** @jest-environment node */
import { cloudflareR2Client } from '@/platforms/storage/cloudflare-r2';
import { privateRuntimeSettings } from './private-runtime';
import { getGoogleConfiguration } from '@/auth/config';
jest.mock('@/platforms/storage', () => ({ generateStorageId: () => 'fixture-id' }));
type Runtime = typeof globalThis & { __mediaPanelConfigurationReader?: () => Promise<Record<string,string>> };
afterEach(() => { delete (globalThis as Runtime).__mediaPanelConfigurationReader; });
it('resolves private storage credentials again after rotation without a process restart', async () => {
  let values = { CLOUDFLARE_R2_ACCESS_KEY: 'first', CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'first-secret' };
  (globalThis as Runtime).__mediaPanelConfigurationReader = async () => values;
  expect((await cloudflareR2Client().config.credentials()).accessKeyId).toBe('first');
  values = { CLOUDFLARE_R2_ACCESS_KEY: 'second', CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'second-secret' };
  expect((await cloudflareR2Client().config.credentials()).accessKeyId).toBe('second');
  expect((await privateRuntimeSettings()).CLOUDFLARE_R2_SECRET_ACCESS_KEY).toBe('second-secret');
});
it('honors the saved Google switch independently of configured credentials', async () => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, AUTH_GOOGLE_ID: 'fixture-id',
    AUTH_GOOGLE_SECRET: 'fixture-secret', PANEL_GOOGLE_ENABLED: '0' });
  try {
    expect(await getGoogleConfiguration()).toBeNull();
    process.env.PANEL_GOOGLE_ENABLED = '1';
    expect(await getGoogleConfiguration()).toEqual({ clientId: 'fixture-id', clientSecret: 'fixture-secret' });
  } finally { env.restore(); }
});
