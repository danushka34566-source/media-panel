/** @jest-environment node */
import { GET } from '../app/api/storage/presigned-url/[key]/route';
import { isSessionAuthorized } from '@/auth/api';
import type { NextRequest } from 'next/server';
let mockStorage='drive';
jest.mock('@/app/config',()=>({get CURRENT_STORAGE(){return mockStorage;},HAS_DRIVE_STORAGE:true,HAS_CLOUDFLARE_R2_STORAGE:true}));
jest.mock('@/auth/api',()=>({isSessionAuthorized:jest.fn()}));
jest.mock('@/configuration/private-runtime',()=>({storageAvailability:async()=>({drive:true,r2:true})}));
jest.mock('@/media/storage',()=>({isUploadPathnameValid:(key:string)=>/^[a-z0-9][a-z0-9._@-]*\.[a-z0-9]{1,8}$/i.test(key)}));
jest.mock('@/platforms/storage',()=>({baseUrlForStorage:()=> 'https://runtime-storage.test/bucket'}));
jest.mock('@/platforms/storage/drive-gateway',()=>({driveCreatePresignedUpload:async()=>({url:'https://signed.test/put'})}));
jest.mock('@/platforms/storage/cloudflare-r2',()=>({cloudflareR2Client:()=>({}),cloudflareR2PutObjectCommandForKey:()=>({})}));
jest.mock('@aws-sdk/s3-request-presigner',()=>({getSignedUrl:async()=> 'https://signed.test/put'}));
const request=new Request('https://panel.test/api/storage/presigned-url/Clip.mp4') as NextRequest;
beforeEach(()=>{jest.mocked(isSessionAuthorized).mockResolvedValue(true);});
it.each(['drive','cloudflare-r2'])('returns the canonical URL without changing the signed text response for %s',async storage=>{
  mockStorage=storage;
  const response=await GET(request,{params:Promise.resolve({key:'Clip@01.mp4'})});
  expect(response.status).toBe(200);expect(await response.text()).toBe('https://signed.test/put');
  expect(response.headers.get('x-upload-url')).toBe('https://runtime-storage.test/bucket/'+(storage==='drive'?'Clip%4001.mp4':'Clip@01.mp4'));
  expect(response.headers.get('cache-control')).toBe('no-store');
});
it('does not expose upload URLs without the existing permission check',async()=>{
  jest.mocked(isSessionAuthorized).mockResolvedValue(false);
  const response=await GET(request,{params:Promise.resolve({key:'Clip.mp4'})});expect(response.status).toBe(401);
  expect(response.headers.get('x-upload-url')).toBeNull();
});
