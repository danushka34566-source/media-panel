import { createUploadActivityReporter } from './activity-reporter';
import type { ClientUploadItem } from '@/admin/upload';

const item = (patch: Partial<ClientUploadItem> = {}): ClientUploadItem => ({id:'file1',ownerId:'owner',fileName:'clip.mp4',previewUrl:'blob:private',status:'uploading',progress:0.2,bytes:100,createdAt:Date.now(),...patch});
it('coalesces progress, retries a failed report and never reports blob URLs or another account',async()=>{
  const send=jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const reporter=createUploadActivityReporter('owner',send);
  reporter.observe([item(),item({id:'foreign',ownerId:'other'})]);
  await reporter.flush();
  reporter.observe([item({progress:0.8})]);
  await reporter.flush();
  expect(send).toHaveBeenLastCalledWith([expect.objectContaining({id:'file1',progress:80})]);
  expect(JSON.stringify(send.mock.calls)).not.toContain('blob:');
  expect(JSON.stringify(send.mock.calls)).not.toContain('foreign');
});
it('does not drop a completion that arrives while a previous report is in flight',async()=>{
  let resolve!:()=>void;
  const send=jest.fn().mockImplementationOnce(()=>new Promise<void>(r=>{resolve=r;})).mockResolvedValue(undefined);
  const reporter=createUploadActivityReporter('owner',send);
  reporter.observe([item()]);const pending=reporter.flush();
  reporter.observe([item({status:'finished',progress:1,uploadedUrl:'https://storage.test/file.mp4'})]);
  resolve();await pending;
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.lastCall[0][0]).toMatchObject({status:'Uploaded',progress:100,url:'https://storage.test/file.mp4'});
  reporter.observe([]);await reporter.flush();
  expect(send).toHaveBeenCalledTimes(2);
});
it('records cancellation without cancelling any transfer and stops reporting after account cleanup',async()=>{
  const send=jest.fn().mockResolvedValue(undefined);
  const reporter=createUploadActivityReporter('owner',send);
  reporter.observe([item()]);await reporter.flush();
  reporter.observe([]);await reporter.flush();
  expect(send.mock.lastCall[0][0].status).toBe('Cancelled');
  reporter.stop();reporter.observe([item()]);await reporter.flush(true);
  expect(send).toHaveBeenCalledTimes(2);
});
