/** @jest-environment node */
import { GET, POST, PATCH } from '../app/api/v1/account/session/route';
import { auth } from '@/auth/server';
import { getWebIdleTimeout, recordWebSessionActivity, setWebIdleTimeout } from '@/auth/web-sessions';
jest.mock('../src/auth/server',()=>({auth:jest.fn()}));
jest.mock('../src/auth/web-sessions',()=>({getWebIdleTimeout:jest.fn(),recordWebSessionActivity:jest.fn(),setWebIdleTimeout:jest.fn()}));
const state={id:'00000000-0000-4000-8000-000000000001',createdAt:1,lastActivityAt:2,expiresAt:9999999,idleTimeoutMinutes:15,serverNow:3};
const session={user:{id:'alice',status:'active',role:'user'},sessionKind:'web' as const,webSession:state};
const request=(method:string,body:unknown,headers:HeadersInit={})=>new Request('https://panel.example/api/v1/account/session',{
  method,headers:{origin:'https://panel.example','content-type':'application/json','sec-fetch-site':'same-origin',...headers},body:JSON.stringify(body),
});
beforeEach(()=>{
  jest.mocked(auth).mockReset().mockResolvedValue(session as never);
  jest.mocked(getWebIdleTimeout).mockReset().mockResolvedValue(15);
  jest.mocked(recordWebSessionActivity).mockReset().mockResolvedValue(state);
  jest.mocked(setWebIdleTimeout).mockReset().mockResolvedValue(undefined);
});
it('returns uncached policy metadata without recording activity on a read',async()=>{
  const response=await GET();expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toMatchObject({kind:'web',session:state,idleTimeoutMinutes:15});
  expect(recordWebSessionActivity).not.toHaveBeenCalled();
});
it.each([POST,PATCH])('rejects cross-origin writes before authenticating',async handler=>{
  const response=await handler(request(handler===POST?'POST':'PATCH',{elapsedMs:0,idleTimeoutMinutes:5},
    {origin:'https://attacker.example','sec-fetch-site':'cross-site'}));
  expect(response.status).toBe(403);expect(auth).not.toHaveBeenCalled();
});
it('supports the deployment reverse proxy origin',async()=>{
  const response=await POST(new Request('http://internal:3100/api/v1/account/session',{method:'POST',
    headers:{origin:'https://panel.example','x-forwarded-host':'panel.example','x-forwarded-proto':'https','content-type':'application/json'},
    body:JSON.stringify({elapsedMs:1000})}));
  expect(response.status).toBe(200);
});
it.each([-1,60001,'1',null])('rejects invalid input age %s',async elapsedMs=>{
  expect((await POST(request('POST',{elapsedMs}))).status).toBe(400);
  expect(recordWebSessionActivity).not.toHaveBeenCalled();
});
it('records only the signed-in session and cannot revive an expired record',async()=>{
  jest.mocked(recordWebSessionActivity).mockResolvedValueOnce(undefined);
  expect((await POST(request('POST',{elapsedMs:500,id:'other-session',userId:'bob'}))).status).toBe(401);
  expect(recordWebSessionActivity).toHaveBeenCalledWith(state.id,'alice',500);
});
it.each([-1,2,4,20,29,31,5.5,'15',null])('rejects invalid timeout %s',async idleTimeoutMinutes=>{
  expect((await PATCH(request('PATCH',{idleTimeoutMinutes}))).status).toBe(400);
  expect(setWebIdleTimeout).not.toHaveBeenCalled();
});
it.each([0,3,5,10,15,30])('accepts the supported timeout %s',async idleTimeoutMinutes=>{
  expect((await PATCH(request('PATCH',{idleTimeoutMinutes}))).status).toBe(200);
  expect(setWebIdleTimeout).toHaveBeenCalledWith('alice',idleTimeoutMinutes);
});
it('saves only the authenticated user preference after checking current activity',async()=>{
  expect((await PATCH(request('PATCH',{idleTimeoutMinutes:5,userId:'bob'}))).status).toBe(200);
  expect(setWebIdleTimeout).toHaveBeenCalledWith('alice',5);
  expect(jest.mocked(recordWebSessionActivity).mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(setWebIdleTimeout).mock.invocationCallOrder[0]);
});
it('requires completed verification for preference changes',async()=>{
  jest.mocked(auth).mockResolvedValueOnce({...session,user:{...session.user,twoFactorPending:true}} as never);
  expect((await PATCH(request('PATCH',{idleTimeoutMinutes:30}))).status).toBe(401);
});
it('does not apply the web activity policy to a native session',async()=>{
  jest.mocked(auth).mockResolvedValueOnce({...session,sessionKind:'desktop',webSession:undefined} as never);
  expect(await (await POST(request('POST',{}))).json()).toEqual({kind:'desktop'});
  expect(recordWebSessionActivity).not.toHaveBeenCalled();
});
it('does not expose backend failures or treat them as authenticated sessions',async()=>{
  jest.mocked(auth).mockImplementationOnce((() => Promise.reject(new Error('private connection details'))) as never);
  const response=await GET();expect(response.status).toBe(503);
  expect(await response.text()).not.toContain('private connection details');
});
