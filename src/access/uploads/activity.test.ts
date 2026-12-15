/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { activityReport, reportUploadActivity, listUploadActivity, dismissUploadActivity } from './activity';
import type { UploadActivityReport } from './activity-types';

let mockDb: PGlite;
let mockTail: Promise<unknown> = Promise.resolve();
const mockQuery = async (sql: string, values?: unknown[]) => {
  const result = !values && sql.includes(';') ? (await mockDb.exec(sql)).at(-1)! : await mockDb.query(sql,values);
  return { rows: result.rows as Record<string,unknown>[], rowCount: result.rows.length || result.affectedRows || 0 };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string,unknown[]?]) => mockQuery(...args),
  withPostgresTransaction: (fn: (client: unknown) => Promise<unknown>) => {
    const task = mockTail.catch(()=>{}).then(async()=>{
      await mockDb.exec('BEGIN');
      try { const result = await fn({query:mockQuery}); await mockDb.exec('COMMIT'); return result; }
      catch(error){ await mockDb.exec('ROLLBACK'); throw error; }
    });
    mockTail = task; return task;
  },
}));
jest.mock('@/app/config',()=>({CURRENT_STORAGE:'drive'}));
jest.mock('@/platforms/storage',()=>({baseUrlForStorage:()=> 'https://storage.test/bucket'}));
jest.mock('./jobs',()=>({ensureUploadJobs: async()=>{ await mockDb.exec(`
  CREATE TABLE IF NOT EXISTS nileframe_desktop_uploads(id uuid PRIMARY KEY,owner uuid,status text,input jsonb,
    updated_at timestamptz DEFAULT now(),object_url text,media_id text);
`); }}));
jest.mock('@/admin/processing/server',()=>({ensureUploadActivitySources: async()=>{ await mockDb.exec(`
  CREATE TABLE IF NOT EXISTS worker_registration_status(url text PRIMARY KEY,source_url text,media_id text,status text,error_message text,updated_at timestamptz DEFAULT now());
  CREATE TABLE IF NOT EXISTS registered_upload_file_map(media_id text PRIMARY KEY,source_url text,stored_url text,updated_at timestamptz DEFAULT now());
`); }}));
const owner = randomUUID();
const other = randomUUID();
const entry = (id = randomUUID(), patch: Partial<UploadActivityReport> = {}): UploadActivityReport => ({
  id,source:'browser',name:'Original.mp4',status:'Transferring',progress:50,bytes:100,
  createdAt:Date.now(),updatedAt:Date.now(),...patch,
});
beforeAll(async()=>{
  mockDb = new (globalThis as unknown as {PGliteTest:typeof PGlite}).PGliteTest();
  await mockDb.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
    ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon,authenticated;
    CREATE TABLE media(id text PRIMARY KEY,url text,transcode_status text);`);
  await reportUploadActivity(owner,[],false);
},30000);
beforeEach(async()=>{await mockDb.exec('TRUNCATE upload_activity,nileframe_desktop_uploads,worker_registration_status,registered_upload_file_map,media');});
afterAll(async()=>{await mockTail;await mockDb.close();});

it('keeps the new journal private even when the database grants public API roles access to new tables',async()=>{
  expect((await mockQuery("SELECT relrowsecurity FROM pg_class WHERE relname='upload_activity'")).rows[0].relrowsecurity).toBe(true);
  for(const role of ['anon','authenticated'])expect((await mockQuery("SELECT has_table_privilege($1,'upload_activity','SELECT,INSERT,UPDATE,DELETE') AS allowed",[role])).rows[0].allowed).toBe(false);
});

it('isolates accounts and rejects fabricated or browser-owned native reports',async()=>{
  const own = entry(); const foreign = entry();
  await reportUploadActivity(owner,[own],false);
  await reportUploadActivity(other,[foreign],false);
  await reportUploadActivity(owner,[entry(randomUUID(),{source:'desktop'})],true);
  await reportUploadActivity(owner,[entry(randomUUID(),{source:'desktop'})],false);
  expect(await listUploadActivity(owner)).toMatchObject([{id:own.id,source:'browser',progress:50}]);
  expect((await listUploadActivity(other)).map(x=>x.id)).toEqual([foreign.id]);
  expect((await mockQuery('SELECT * FROM upload_activity')).rows).toHaveLength(2);
});

it('reconciles copied worker files and follows authoritative video processing',async()=>{
  const item=entry(undefined,{status:'Uploaded',progress:100,url:'https://storage.test/original.mp4'});
  await reportUploadActivity(owner,[item],false);
  expect((await listUploadActivity(owner))[0].status).toBe('Registering');
  await mockQuery("INSERT INTO registered_upload_file_map VALUES ('media1',$1,'https://storage.test/renamed.mp4',now())",[item.url]);
  await mockQuery("INSERT INTO worker_registration_status VALUES($1,null,'retired','error','Earlier attempt failed',now())",[item.url]);
  await mockDb.exec("INSERT INTO media VALUES ('media1','https://storage.test/renamed.mp4','processing')");
  expect((await listUploadActivity(owner))[0]).toMatchObject({mediaId:'media1',status:'Published',processorStatus:'processing'});
  expect((await listUploadActivity(owner))[0].error).toBeUndefined();
  await mockDb.exec("UPDATE media SET transcode_status='ready'");
  expect((await listUploadActivity(owner))[0].processorStatus).toBe('ready');
  await mockDb.exec('DELETE FROM media');
  expect((await listUploadActivity(owner))[0]).toMatchObject({status:'Paused',error:'Registered media was removed'});
});

it('keeps stale network reports from regressing progress and retains hidden history',async()=>{
  const first=entry();
  await reportUploadActivity(owner,[first],false);
  await reportUploadActivity(owner,[{...first,updatedAt:first.updatedAt-1,progress:1}],false);
  expect((await listUploadActivity(owner))[0].progress).toBe(50);
  await dismissUploadActivity(other,[{id:first.id,source:'browser'}]);
  expect(await listUploadActivity(owner)).toHaveLength(1);
  await dismissUploadActivity(owner,[{id:first.id,source:'browser'}]);
  await reportUploadActivity(owner,[{...first,updatedAt:first.updatedAt+1}],false);
  expect(await listUploadActivity(owner)).toHaveLength(0);
});

it('combines native progress with server registration once without adopting other accounts',async()=>{
  const native=entry(undefined,{source:'desktop'});
  await mockQuery("INSERT INTO nileframe_desktop_uploads(id,owner,status,input,media_id) VALUES($1,$2,'pending',$3,null)",
    [native.id,owner,JSON.stringify({originalName:'Original.mp4',source:{size:100}})]);
  await reportUploadActivity(other,[native],true);
  await reportUploadActivity(owner,[native],true);
  expect(await listUploadActivity(owner)).toMatchObject([{id:native.id,source:'desktop',progress:50,status:'Transferring'}]);
  await mockQuery("UPDATE nileframe_desktop_uploads SET status='registered',media_id='native1' WHERE id=$1",[native.id]);
  await mockDb.exec("INSERT INTO media VALUES ('native1','https://storage.test/native.mp4','pending')");
  expect(await listUploadActivity(owner)).toMatchObject([{id:native.id,status:'Published',progress:100,mediaId:'native1',processorStatus:'pending'}]);
  await dismissUploadActivity(owner,[{id:native.id,source:'desktop'}]);
  expect(await listUploadActivity(owner)).toEqual([]);
});

it('shows interrupted transfers separately from worker failures',async()=>{
  const item=entry(undefined,{url:'https://storage.test/worker.mp4',status:'Uploaded'});
  await reportUploadActivity(owner,[item,entry()],false);
  await mockDb.exec("UPDATE upload_activity SET seen_at=now()-interval '3 minutes'");
  await mockQuery("INSERT INTO worker_registration_status VALUES($1,null,null,'error','Retrying registration',now())",[item.url]);
  const list=await listUploadActivity(owner);
  expect(list.find(x=>x.id===item.id)).toMatchObject({status:'Paused',error:'Retrying registration'});
  expect(list.find(x=>x.id!==item.id)?.status).toBe('Waiting for original device');
});

it('bounds payloads and refuses paths, credentials, non-http URLs and invalid progress',()=>{
  expect(activityReport.safeParse({entries:[entry()]}).success).toBe(true);
  for(const patch of [{name:'C:\\secret.mp4'},{url:'file:///secret'},{url:'bad-url'},{url:'//foreign.test/key.mp4'},{url:'/../secret.mp4'},{url:'/folder/secret.mp4'},{url:'https://user:password@storage.test/key.mp4'},{progress:Infinity},{progress:101}]){
    expect(activityReport.safeParse({entries:[entry(undefined,patch)]}).success).toBe(false);
  }
  expect(activityReport.safeParse({entries:Array.from({length:101},()=>entry())}).success).toBe(false);
});

it('accepts existing root storage keys and resolves them on the server without changing transfer ownership',async()=>{
  const item=entry(undefined,{status:'Uploaded',url:'/Website-upload.png'});
  expect(activityReport.safeParse({entries:[item]}).success).toBe(true);
  await reportUploadActivity(owner,[item],false);
  expect((await mockQuery('SELECT url FROM upload_activity')).rows[0].url).toBe('https://storage.test/bucket/Website-upload.png');
  await mockDb.exec("INSERT INTO media VALUES ('rootkey','https://storage.test/bucket/Website-upload.png',null)");
  expect((await listUploadActivity(owner))[0]).toMatchObject({mediaId:'rootkey',status:'Published'});
});
