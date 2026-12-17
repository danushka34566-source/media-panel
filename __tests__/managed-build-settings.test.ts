/** @jest-environment node */
it('keeps case-sensitive analytics script paths and query values intact', () => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, PAGE_SCRIPT_URLS: 'https://cdn.example/CaseSensitive.js?ID=UPPER, javascript:alert(1)' });
  try {
    jest.isolateModules(() => {
      expect(require('@/app/config').PAGE_SCRIPT_URLS).toEqual(['https://cdn.example/CaseSensitive.js?ID=UPPER']);
    });
  } finally { env.restore(); }
});
it('uses the configured storage protocol and port for Next image domains', async () => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, DRIVE_STORAGE_BASE_URL: 'http://storage.example:8443/path',
    NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN: 'r2.example', ANALYZE: '' });
  try {
    const factory = require('../next.config');
    const config = await factory('phase-production-build');
    expect(config.images.remotePatterns).toEqual(expect.arrayContaining([
      { protocol: 'http', hostname: 'storage.example', port: '8443', pathname: '/**' },
      { protocol: 'https', hostname: 'r2.example', port: '', pathname: '/**' },
    ]));
  } finally { env.restore(); }
});
