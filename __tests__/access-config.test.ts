/** @jest-environment node */

jest.mock('../src/access/dashboard-config', () => ({
  NILEFRAME_DASHBOARD_ORIGIN: 'https://directory.example.test',
}));

const directory = 'https://directory.example.test';
const originKeys = [
  'AUTH_URL',
  'NEXT_PUBLIC_DOMAIN',
  'NEXT_PUBLIC_SITE_DOMAIN',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'NEXT_PUBLIC_VERCEL_ENV',
  'NEXT_PUBLIC_VERCEL_URL',
  'NEXT_PUBLIC_VERCEL_BRANCH_URL',
  'NEXT_PUBLIC_VERCEL_GIT_COMMIT_REF',
  'NILEFRAME_ACCESS_ORIGIN',
];

function bootstrap(settings: Record<string, string> = {}) {
  const environment: NodeJS.ProcessEnv = {
    ...process.env, NODE_ENV: 'production',
  };
  for (const key of originKeys) delete environment[key];
  Object.assign(environment, settings);
  jest.replaceProperty(process, 'env', environment);
  let result: { dashboard: string; panel: string } | null = null;
  jest.isolateModules(() => {
    result = require('../src/access/config').getAccessBootstrapConfig();
  });
  return result;
}

afterEach(() => jest.restoreAllMocks());

it.each([
  ['configured app URL', {
    NEXT_PUBLIC_DOMAIN: 'https://photos.example.test',
  }],
  ['configured app domain without a scheme', {
    NEXT_PUBLIC_DOMAIN: 'photos.example.test',
  }],
  ['legacy app domain', {
    NEXT_PUBLIC_SITE_DOMAIN: 'photos.example.test',
  }],
  ['Vercel production URL', {
    VERCEL_PROJECT_PRODUCTION_URL: 'photos.example.test',
  }],
])('connects using the existing %s without an extra panel setting', (
  _name, settings,
) => {
  expect(bootstrap(settings)).toEqual({
    dashboard: directory, panel: 'https://photos.example.test',
  });
});

it('uses the app preview URL instead of its production domain', () => {
  expect(bootstrap({
    NEXT_PUBLIC_VERCEL_ENV: 'preview',
    NEXT_PUBLIC_DOMAIN: 'photos.example.test',
    NEXT_PUBLIC_VERCEL_BRANCH_URL: 'preview.example.test',
  })).toEqual({ dashboard: directory, panel: 'https://preview.example.test' });
});

it('preserves an existing pinned auth URL and custom development port', () => {
  expect(bootstrap({
    NODE_ENV: 'development', AUTH_URL: 'http://127.0.0.1:3118',
  })).toEqual({ dashboard: directory, panel: 'http://127.0.0.1:3118' });
});

it('reuses a production auth URL without a public domain variable', () => {
  expect(bootstrap({ AUTH_URL: 'https://photos.example.test' })).toEqual({
    dashboard: directory, panel: 'https://photos.example.test',
  });
});

it('uses the dashboard config when its optional env override is empty', () => {
  expect(bootstrap({
    NEXT_PUBLIC_DOMAIN: 'photos.example.test', NILEFRAME_ACCESS_ORIGIN: ' ',
  })).toEqual({ dashboard: directory, panel: 'https://photos.example.test' });
});

it.each([
  'http://photos.example.test',
  'https://user:password@photos.example.test',
  'https://photos.example.test/path',
  'https://photos.example.test?redirect=elsewhere',
])('rejects an unsafe pinned production URL: %s', AUTH_URL => {
  expect(bootstrap({ AUTH_URL })).toBeNull();
});

it('does not invent an origin when the app has no production URL', () => {
  expect(bootstrap()).toBeNull();
});
