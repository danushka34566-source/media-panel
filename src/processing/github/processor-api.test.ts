/** @jest-environment node */
import { GET, POST } from '../../../app/api/v1/processor/[...operation]/route';
const id = '11111111-1111-4111-8111-111111111111';
let mockManaged: { id: string; owner: string; managed: true; mayClaim: boolean } | null;
let mockDesktop: { id: string; owner: string } | null;
const mockForward = jest.fn(async (_transport: unknown, path: string, _init: RequestInit) => Response.json(
  path.startsWith('/jobs/config') ? { claimLimit: 3, processorRegistrationEnabled: true } : { ok: true }));
const mockTouch = jest.fn();
jest.mock('@/processing/transport', () => ({ getProcessingTransport: async () => ({ connection: { processorSharedSecret: 'master-fixture' } }),
  supportsProcessorDevices: async () => true, processingRequest: (...args: [unknown, string, RequestInit]) => mockForward(...args) }));
jest.mock('@/processing/github/identity', () => ({ authenticateManagedRun: async () => mockManaged, touchManagedRun: (...args: unknown[]) => mockTouch(...args) }));
jest.mock('@/access/processor-devices', () => ({ authenticateProcessorDevice: async () => mockDesktop,
  processorCanUpdate: async (_id: string, media: string) => media === 'assigned-media' ? { url: 'https://storage.example.test/assigned.mp4' } : null }));
jest.mock('next/server', () => ({ after: jest.fn() }));
beforeEach(() => {
  mockManaged = { id, owner: 'fixture-owner', managed: true, mayClaim: true }; mockDesktop = null;
  mockForward.mockClear(); mockTouch.mockClear();
});
const request = (path: string, method = 'GET', job?: string) => new Request('https://panel.example.test/api/v1/processor/' + path, {
  method, headers: { authorization: 'Bearer ' + 'x'.repeat(43), ...(job ? { 'x-processor-job': job } : {}),
    'x-panel-processor-device': 'attacker-chosen-identity' },
});
const context = (path: string) => ({ params: Promise.resolve({ operation: path.split('?')[0].split('/') }) });
it('managed claims are one job at a time and use the verified run identity', async () => {
  const response = await GET(request('jobs/claim?limit=99'), context('jobs/claim'));
  expect(response.status).toBe(200);
  expect(mockForward.mock.calls[0][1]).toBe('/jobs/claim?limit=1');
  const headers = new Headers(mockForward.mock.calls[0][2].headers);
  expect(headers.get('x-panel-processor-device')).toBe(id);
  expect(headers.get('x-panel-managed-processor')).toBe('1');
});
it('draining blocks new processing and registration claims but permits exact assigned completion', async () => {
  mockManaged!.mayClaim = false;
  expect(await (await GET(request('jobs/claim'), context('jobs/claim'))).json()).toMatchObject({ jobs: [], draining: true });
  expect((await POST(request('registration/jobs/run', 'POST'), context('registration/jobs/run'))).status).toBe(200);
  expect(mockForward).not.toHaveBeenCalled();
  expect((await POST(request('jobs/complete', 'POST', 'assigned-media'), context('jobs/complete'))).status).toBe(200);
  expect(mockForward).toHaveBeenCalledTimes(1);
});
it('rejects job substitution and unknown operations', async () => {
  expect((await POST(request('jobs/complete', 'POST', 'someone-elses-media'), context('jobs/complete'))).status).toBe(403);
  expect((await POST(request('anything', 'POST'), context('anything'))).status).toBe(404);
  expect(mockForward).not.toHaveBeenCalled();
});
it('returns managed runtime controls without exposing the processor master secret', async () => {
  const body = await (await GET(request('jobs/config'), context('jobs/config'))).json();
  expect(body).toMatchObject({ claimLimit: 1, managedStop: false, processorRegistrationEnabled: true });
  expect(JSON.stringify(body)).not.toContain('master-fixture');
});
it('keeps desktop registration blocked while managed runners may register', async () => {
  mockManaged = null; mockDesktop = { id, owner: 'fixture-owner' };
  expect((await POST(request('registration/jobs/run', 'POST'), context('registration/jobs/run'))).status).toBe(403);
  const data = await (await GET(request('jobs/config'), context('jobs/config'))).json();
  expect(data.processorRegistrationEnabled).toBe(false);
});
it('uses server-bound presence identity and records busy state', async () => {
  await POST(request('processors/heartbeat', 'POST', 'assigned-media'), context('processors/heartbeat'));
  expect(JSON.parse(mockForward.mock.calls[0][2].body as string)).toEqual({ processorId: id, platform: 'linux/github-actions', state: 'processing' });
  expect(mockTouch).toHaveBeenCalledWith(id, true);
});
it('rejects revoked or unrecognized credentials', async () => {
  mockManaged = null; mockDesktop = null;
  expect((await GET(request('jobs/claim'), context('jobs/claim'))).status).toBe(401);
  expect(mockForward).not.toHaveBeenCalled();
});
