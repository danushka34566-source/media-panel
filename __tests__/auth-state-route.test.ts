/** @jest-environment node */
import { GET } from '../app/api/auth/state/route';
import { getAuthAction } from '@/auth/actions';
import { getSiteAccessSettings } from '@/auth/site-access';
import { SITE_ACCESS_SETTINGS_DEFAULTS } from '@/auth/site-access-schema';
jest.mock('../src/auth/actions', () => ({ getAuthAction: jest.fn() }));
jest.mock('../src/auth/site-access', () => ({ getSiteAccessSettings: jest.fn() }));
jest.mock('../src/tag', () => ({ TAG_PRIVATE: 'private' }));
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getAuthAction).mockResolvedValue(null);
  jest.mocked(getSiteAccessSettings).mockResolvedValue(SITE_ACCESS_SETTINGS_DEFAULTS);
});
it.each([
  ['public','/grid/shuffle',false], ['private','/grid/shuffle',true],
  ['public','/profile',true], ['public','/admin/media',true],
  ['private','/sign-in',false], ['private','/privacy',false],
  ['private','/terms',false], ['private','/setup',false],
] as const)('applies the server policy for %s %s',async(siteVisibility,path,required)=>{
  jest.mocked(getSiteAccessSettings).mockResolvedValue({ ...SITE_ACCESS_SETTINGS_DEFAULTS, siteVisibility });
  const response=await GET(new Request('https://panel.example/api/auth/state', { headers:{'X-Panel-Path':path} }));
  expect(await response.json()).toBeNull();
  expect(response.headers.get('X-Panel-Session-Required')).toBe(required?'1':'0');
  expect(response.headers.get('cache-control')).toContain('no-store');
});
it('returns a temporary failure without presenting a database outage as signed-out state',async()=>{
  jest.mocked(getSiteAccessSettings).mockRejectedValueOnce(new Error('private database detail'));
  const response=await GET(new Request('https://panel.example/api/auth/state', { headers:{'X-Panel-Path':'/grid'} }));
  expect(response.status).toBe(503); expect(await response.text()).not.toContain('private database detail');
});
