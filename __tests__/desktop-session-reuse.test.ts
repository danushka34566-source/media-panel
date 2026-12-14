import { POST } from '../app/api/v1/desktop/session/route';
import { auth, signInWithAccessIdentity } from '@/auth/server';
import { accessRequest } from '@/access/request';
const nonce = 'n'.repeat(43);
const cookieJar = { get: () => ({ value: nonce }), set: jest.fn() };
jest.mock('next/headers', () => ({ cookies: async () => cookieJar }));
jest.mock('../src/access/config', () => ({ ACCESS_STATE_PATTERN: /^[a-zA-Z0-9_-]{43}$/ }));
jest.mock('../src/access/enrollment', () => ({ getAccessConfig: async () => ({panel:'https://panel.test'}) }));
jest.mock('../src/access/settings', () => ({ getConnectorSettings: async () => ({syncEnabled:true}) }));
jest.mock('../src/auth/server', () => ({ auth: jest.fn(), signInWithAccessIdentity: jest.fn() }));
jest.mock('../src/access/request', () => ({ accessRequest: jest.fn(), readBoundedJson: async (request: Request) => request.json() }));
const json = (data: unknown, init?: ResponseInit) => new Response(JSON.stringify(data),init);
const request = (reuseSession: boolean) => new Request('https://panel.test/api/v1/desktop/session', {
 method:'POST', headers:{'x-nileframe-desktop':'1','Content-Type':'application/json'},body:JSON.stringify({code:'c'.repeat(43),verifier:'v'.repeat(43),reuseSession}),
});
beforeAll(() => { Object.defineProperty(Response,'json',{configurable:true,value:json}); });
beforeEach(() => {
 jest.clearAllMocks();
 jest.mocked(auth).mockResolvedValue({ user:{id:'member',status:'active',role:'admin',twoFactorPending:false} } as never);
 jest.mocked(accessRequest).mockResolvedValue(json({localId:'member',googleSubject:null,verifiedEmail:'member@example.test'}));
 jest.mocked(signInWithAccessIdentity).mockResolvedValue('verification');
});
it('reuses only the matching verified session after consuming a fresh authorized directory grant', async () => {
 expect(await (await POST(request(true))).json()).toEqual({nextPath:'/',reusedSession:true,accountId:'member'});
 expect(accessRequest).toHaveBeenCalledTimes(1);expect(signInWithAccessIdentity).not.toHaveBeenCalled();
});
it('creates a fresh sign-in when session retention is disabled', async () => {
 expect(await (await POST(request(false))).json()).toEqual({nextPath:'/verify-login',reusedSession:false});
 expect(signInWithAccessIdentity).toHaveBeenCalledWith('member',undefined,'member@example.test');
});
it.each([true,false])('does not reuse an unverified or different local account: pending=%s', async pending => {
 jest.mocked(auth).mockResolvedValue({ user:{id:pending?'member':'someone-else',status:'active',role:'admin',twoFactorPending:pending} } as never);
 expect(await (await POST(request(true))).json()).toEqual({nextPath:'/verify-login',reusedSession:false});expect(signInWithAccessIdentity).toHaveBeenCalledTimes(1);
});
it('rejects revoked directory access even when a valid panel cookie exists', async () => {
 jest.mocked(accessRequest).mockResolvedValue(json({error:'Revoked'},{status:403}));
 expect((await POST(request(true))).status).toBe(403);expect(auth).not.toHaveBeenCalled();expect(signInWithAccessIdentity).not.toHaveBeenCalled();
});
