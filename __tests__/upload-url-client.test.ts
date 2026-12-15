import { uploadFromClientViaPresignedUrl } from '@/platforms/storage';
import { driveUploadFromClient } from '@/platforms/storage/drive-gateway';

jest.mock('@/app/config',()=>({CURRENT_STORAGE:'cloudflare-r2',HAS_CLOUDFLARE_R2_STORAGE:true}));
jest.mock('@/platforms/storage/cloudflare-r2',()=>({CLOUDFLARE_R2_BASE_URL_PUBLIC:'https://fallback.test'}));
jest.mock('@/utility/nanoid',()=>({generateNanoid:()=> 'fixed',generateMediaNanoid:()=> 'fixed'}));
jest.mock('@/app/path',()=>({PATH_API_PRESIGNED_URL:'/api/storage/presigned-url',PATH_API_STORAGE_MULTIPART:'/api/storage/multipart'}));
const originalFetch=global.fetch;
const originalXHR=global.XMLHttpRequest;
const sent:unknown[]=[];
class UploadRequest {
  upload:{onprogress?:(event:unknown)=>void}={};
  status=200;statusText='OK';responseText='';timeout=0;responseType='';
  onload?:()=>void;onabort?:()=>void;
  open(){}setRequestHeader(){}
  send(body:Blob){sent.push(body);queueMicrotask(()=>this.onload?.());}
  abort(){this.onabort?.();}
}
beforeEach(()=>{sent.length=0;global.XMLHttpRequest=UploadRequest as unknown as typeof XMLHttpRequest;});
afterEach(()=>{global.fetch=originalFetch;global.XMLHttpRequest=originalXHR;});

it.each(['generic','drive'] as const)('uses the server URL after the existing %s transfer, without browser storage configuration',async kind=>{
  const canonical='https://runtime-storage.test/bucket/Clip.mp4';
  const fetcher=jest.fn().mockResolvedValueOnce(new Response('https://signed.test/put',{headers:{'x-upload-url':canonical}}))
    .mockResolvedValue(new Response('{}'));
  global.fetch=fetcher;
  const file=new Blob(['abcdef'],{type:'video/mp4'});
  const result=kind==='generic'?await uploadFromClientViaPresignedUrl(file,'Clip','mp4',false):await driveUploadFromClient(file,'Clip.mp4');
  expect(result).toBe(canonical);expect(sent).toEqual([file]);
  expect(fetcher.mock.calls[0][0]).toBe('/api/storage/presigned-url/Clip.mp4');
  if(kind==='drive')expect(fetcher).toHaveBeenLastCalledWith('/api/storage/presigned-url/Clip.mp4',expect.objectContaining({method:'POST',keepalive:true}));
});

it('keeps compatibility with older signing endpoints that do not return the new header',async()=>{
  global.fetch=jest.fn().mockResolvedValue(new Response('https://signed.test/put'));
  const file=new Blob(['abcdef']);
  expect(await uploadFromClientViaPresignedUrl(file,'Clip','mp4',false)).toBe('https://fallback.test/Clip.mp4');
  expect(sent).toEqual([file]);
});
