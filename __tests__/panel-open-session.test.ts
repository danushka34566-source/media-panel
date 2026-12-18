/** @jest-environment node */
import { GET as open } from '../app/api/v1/web/start/route';
import { GET as directory } from '../app/api/v1/web/panels/route';
import { auth } from '@/auth/server';
import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings } from '@/access/settings';
import { accessiblePanels } from '@/access/panels';
import { accessRequest } from '@/access/request';

jest.mock('../src/auth/server', () => ({ auth: jest.fn() }));
jest.mock('../src/auth/redirects', () => ({
  pathForAuthCallback: (path: string, callback: string) => `${path}?${new URLSearchParams({ callbackUrl: callback })}`,
}));
jest.mock('../src/access/enrollment', () => ({ getAccessConfig: jest.fn() }));
jest.mock('../src/access/settings', () => ({ getConnectorSettings: jest.fn() }));
jest.mock('../src/access/panels', () => ({ accessiblePanels: jest.fn() }));
jest.mock('../src/access/request', () => ({ accessRequest: jest.fn() }));
jest.mock('../src/access/config', () => ({
  getPanelOrigin: () => 'https://panel.example', ACCESS_LINK_PATH: '/api/v1/web/start?action=link',
  accessStateCookie: () => '__Host-nileframe-access-state',
  getPanelHandoffDestination: (section: string) => section === 'users' ? '/admin/users' : section === 'integrations' ? '/admin/configuration/access' : '/',
}));

const config = { panel: 'https://panel.example', dashboard: 'https://dashboard.example', installationId: 'fixture', credential: 'fixture-secret' };
const request = (query = '') => new Request('https://internal-proxy.invalid/api/v1/web/start'+query);
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(auth).mockResolvedValue({ user: { id: 'local-user', status: 'active', twoFactorPending: false } } as never);
  jest.mocked(getAccessConfig).mockResolvedValue(config);
  jest.mocked(getConnectorSettings).mockResolvedValue({ syncEnabled: true, desktopUploads: true });
});

it('opens a verified local session without reading dashboard credentials or creating handoff state', async () => {
  const response = await open(request());
  expect(response.headers.get('location')).toBe('https://panel.example/');
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.getSetCookie()).toHaveLength(0);
  expect(getAccessConfig).not.toHaveBeenCalled();expect(accessRequest).not.toHaveBeenCalled();
});
it.each([null,{ user: { id: 'disabled', status: 'disabled' } },{ user: { status: 'active' } }])('uses panel sign-in for an expired or inactive session %j', async session => {
  jest.mocked(auth).mockResolvedValue(session as never);
  const response = await open(request());
  const destination = new URL(response.headers.get('location')!);
  expect(destination.origin).toBe(config.panel);expect(destination.pathname).toBe('/sign-in');
  expect(destination.searchParams.get('callbackUrl')).toBe('/');expect(getAccessConfig).not.toHaveBeenCalled();
});
it('preserves a pending local verification without asking for dashboard login', async () => {
  jest.mocked(auth).mockResolvedValue({ user: { id: 'local-user', status: 'active', twoFactorPending: true } } as never);
  const response = await open(request());
  expect(new URL(response.headers.get('location')!).pathname).toBe('/verify-login');expect(accessRequest).not.toHaveBeenCalled();
});
it('keeps transient session failures separate from an expired login', async () => {
  jest.mocked(auth).mockImplementation((async () => { throw new Error('fixture database outage'); }) as never);
  const response = await open(request());expect(response.status).toBe(503);expect(response.headers.get('location')).toBeNull();
});
it('allows dashboard handoffs only when explicitly requested', async () => {
  const response = await open(request('?mode=dashboard'));
  const destination = new URL(response.headers.get('location')!);
  expect(destination.origin).toBe(config.dashboard);expect(destination.pathname).toBe('/handoff');
  expect(destination.searchParams.get('action')).toBe('open');expect(response.headers.getSetCookie()).toHaveLength(1);
});
it('retains the explicit account-link flow and ignores arbitrary local destinations', async () => {
  expect(new URL((await open(request('?action=link'))).headers.get('location')!).origin).toBe(config.dashboard);
  expect((await open(request('?section=https://untrusted.example'))).headers.get('location')).toBe(config.panel+'/');
});
it('returns the panel-scoped directory using only the verified local session', async () => {
  jest.mocked(accessiblePanels).mockResolvedValue({ status: 'ready', panels: [] });
  const response = await directory(new Request(config.panel+'/api/v1/web/panels?includePanels=1'));
  expect(response.status).toBe(200);expect(accessiblePanels).toHaveBeenCalledWith('local-user');expect(accessRequest).not.toHaveBeenCalled();
});
it.each([null,{ user: { id: 'local-user', status: 'active', twoFactorPending: true } }])('does not expose the directory before local verification %j', async session => {
  jest.mocked(auth).mockResolvedValue(session as never);
  expect((await directory(new Request(config.panel+'/api/v1/web/panels?includePanels=1'))).status).toBe(401);
  expect(accessiblePanels).not.toHaveBeenCalled();
});

const currentPanel={id:'current',name:'Current',origin:'https://panel.example',role:'user',current:true};
const otherPanel={id:'other',name:'Other',origin:'https://other.example',role:'user',current:false};
it.each([
  ['disabled',[],false],['unavailable',[],false],['ready',[],false],
  ['ready',[currentPanel],false],['ready',[otherPanel],false],
  ['ready',[currentPanel,currentPanel],false],['ready',[currentPanel,otherPanel],true],
] as const)('shows panel switching only for a connected directory with more than one distinct accessible panel (%s,%j)',async(status,panels,switchable)=>{
  jest.mocked(accessiblePanels).mockResolvedValue({status,panels:[...panels]});
  const response=await directory(new Request(config.panel+'/api/v1/web/panels'));
  expect(await response.json()).toEqual({switchable});
  expect(accessiblePanels).toHaveBeenCalledWith('local-user');
});
