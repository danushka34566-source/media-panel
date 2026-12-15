/** @jest-environment node */
import { GET, POST, DELETE } from '../app/api/v1/uploads/activity/route';
import { auth } from '@/auth/server';
import { desktopUser } from '@/access/uploads/http';
import { listUploadActivity, reportUploadActivity, dismissUploadActivity } from '@/access/uploads/activity';

jest.mock('@/auth/server',()=>({auth:jest.fn()}));
jest.mock('@/access/config',()=>({getPanelOrigin:()=> 'https://panel.test'}));
jest.mock('@/access/uploads/jobs',()=>({UploadError:class UploadError extends Error {
  constructor(readonly status:number,readonly code:string,message:string){super(message);}
}}));
jest.mock('@/access/uploads/http',()=>{
  const actual=jest.requireActual('@/access/uploads/http');
  return {...actual,desktopUser:jest.fn()};
});
jest.mock('@/access/uploads/storage',()=>({desktopUploadStorage:()=> 'cloudflare-r2'}));
jest.mock('@/access/enrollment',()=>({getAccessConfig:jest.fn()}));
jest.mock('@/access/settings',()=>({getConnectorSettings:jest.fn()}));
jest.mock('@/access/uploads/activity',()=>{
  const {z}=jest.requireActual('zod');
  const shape=z.object({entries:z.array(z.any())});
  return {activityReport:shape,activityDismissal:shape,listUploadActivity:jest.fn(),reportUploadActivity:jest.fn(),dismissUploadActivity:jest.fn()};
});
const id='dc14b6f4-1e59-473c-b3dc-2d21dc9d63fb';
const session=(role='admin',extra={})=>({user:{id,status:'active',role,...extra}});
const request=(method='GET',headers:Record<string,string>={})=>new Request('https://panel.test/api/v1/uploads/activity',{
  method,headers:{'content-type':'application/json',origin:'https://panel.test','x-panel-account':id,...headers},
  ...(method==='GET'?{}:{body:JSON.stringify({entries:[]})}),
});
beforeEach(()=>{jest.clearAllMocks();jest.mocked(auth).mockResolvedValue(session() as never);jest.mocked(listUploadActivity).mockResolvedValue([]);});
it('requires an active verified upload-capable account for the list',async()=>{
  for(const value of [null,session('user'),session('admin',{twoFactorPending:true}),session('admin',{status:'disabled'})]){
    jest.mocked(auth).mockResolvedValue(value as never);
    expect([401,403]).toContain((await GET(request())).status);
  }
  expect(listUploadActivity).not.toHaveBeenCalled();
});
it('uses the signed-in local owner and private no-store responses without dashboard configuration',async()=>{
  const response=await GET(request());expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({accountId:id,entries:[]});
  expect(listUploadActivity).toHaveBeenCalledWith(id);
  expect(desktopUser).not.toHaveBeenCalled();
});
it('rejects cross-origin, cross-site and stale-account browser reports or clears',async()=>{
  const invalidHeaders: Record<string,string>[]=[{origin:'https://attacker.test'},{'sec-fetch-site':'cross-site'},{'x-panel-account':'other'}];
  for(const handler of [POST,DELETE])for(const headers of invalidHeaders){
    const response=await handler(request(handler===POST?'POST':'DELETE',headers));expect([403,409]).toContain(response.status);
  }
  expect(reportUploadActivity).not.toHaveBeenCalled();expect(dismissUploadActivity).not.toHaveBeenCalled();
});
it('retains existing native connection authentication and never assigns a body-supplied owner',async()=>{
  jest.mocked(desktopUser).mockResolvedValue({id} as never);
  expect((await POST(request('POST',{'x-nileframe-desktop':'1'}))).status).toBe(200);
  expect(desktopUser).toHaveBeenCalled();expect(reportUploadActivity).toHaveBeenCalledWith(id,[],true);
  expect((await POST(request('POST'))).status).toBe(200);
  expect(reportUploadActivity).toHaveBeenLastCalledWith(id,[],false);
});
