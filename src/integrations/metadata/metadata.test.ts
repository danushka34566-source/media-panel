/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { createAsset, assetReceipt, projectBinding } from '@/integrations/uploads/bindings';
import { metadataSync, syncAssetMetadata } from '@/integrations/metadata/metadata';
import type { ProjectUser } from '@/integrations/authorization/http';
let mockDb:PGlite, mockCodes=true;
let mockTail:Promise<unknown>=Promise.resolve();
const mockQuery=async(text:string,params?:unknown[])=>{const result=!params&&text.trim().includes(';')?(await mockDb.exec(text)).at(-1)!:await mockDb.query(text,params);return {rows:result.rows as Record<string,unknown>[],rowCount:result.rows.length||result.affectedRows||0};};
jest.mock('@/platforms/postgres',()=>({query:(...args:[string,unknown[]?])=>mockQuery(...args),withPostgresTransaction:(callback:(client:unknown)=>Promise<unknown>)=>{
  const task=mockTail.catch(()=>undefined).then(async()=>{await mockDb.exec('BEGIN');try{const result=await callback({query:mockQuery});await mockDb.exec('COMMIT');return result;}catch(error){await mockDb.exec('ROLLBACK');throw error;}});mockTail=task;return task;
}}));
jest.mock('@/media/reference-code-configuration',()=>({mediaReferenceCodesEnabled:async()=>mockCodes}));
jest.mock('@/access/uploads/jobs',()=>{
  const {z}=jest.requireActual('zod');
  class UploadError extends Error{constructor(readonly status:number,readonly code:string,message:string){super(message);}}
  return {UploadError,newUpload:z.object({id:z.uuid(),title:z.string(),originalName:z.string(),type:z.literal('video'),source:z.object({mime:z.string(),size:z.number()}),hidden:z.boolean(),tags:z.array(z.string()),albums:z.array(z.string())}),ensureUploadJobs:async()=>{},
    createJob:async(owner:string,input:{id:string})=>{await mockQuery(`INSERT INTO nileframe_desktop_uploads(id,owner,status,storage,object_key) VALUES($1,$2,'pending','drive',$3) ON CONFLICT DO NOTHING`,[input.id,owner,'desktop/'+input.id+'/file.mp4']);},
    readJob:async(owner:string,id:string)=>{const {rows:[row]}=await mockQuery('SELECT * FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2',[id,owner]);if(!row)throw new UploadError(404,'upload_unknown','Not found');return {id,status:row.status,mediaId:row.media_id,processorStatus:row.media_id?'pending':undefined};},
  };
});
const user:ProjectUser={id:randomUUID(),clientId:'nf_client_'+'a'.repeat(32),installationId:randomUUID(),grantId:randomUUID(),name:'Sample Flow'};
const input=()=>({assetId:randomUUID(),workId:randomUUID(),generation:1,sha256:'a'.repeat(64),upload:{id:randomUUID(),title:'Source title',originalName:'same-name.mp4',type:'video' as const,source:{mime:'video/mp4' as const,size:64},hidden:false,tags:[],albums:[]}});
beforeAll(async()=>{
  mockDb=new(globalThis as unknown as {PGliteTest:typeof PGlite}).PGliteTest();
  await mockDb.exec(`CREATE TABLE nileframe_desktop_uploads(id uuid PRIMARY KEY,owner uuid,multipart jsonb DEFAULT '{}',status text,media_id text,storage text,object_key text,object_url text);
    CREATE TABLE auth_users(id uuid PRIMARY KEY,status text,role text,email_verified boolean,login_verification_nonce text);
    CREATE TABLE nileframe_connector_settings(id boolean PRIMARY KEY,sync_enabled boolean);
    INSERT INTO nileframe_connector_settings VALUES(true,true);
    CREATE TABLE media(id text PRIMARY KEY,title text,reference_code text,caption text,semantic_description text,tags text[],categories text[],studio text,performers text[],content_type text[],hidden boolean,exclude_from_feeds boolean,transcode_status text,updated_at timestamptz DEFAULT now());
    CREATE UNIQUE INDEX media_reference_code_unique ON media(lower(btrim(reference_code))) WHERE nullif(btrim(reference_code),'') IS NOT NULL;`);
  await mockQuery("INSERT INTO auth_users VALUES($1,'active','admin',true,null)",[user.id]);
  await createAsset(user,input());
},30000);
beforeEach(async()=>{mockCodes=true;await mockDb.exec('TRUNCATE nileframe_project_assets,nileframe_project_events,nileframe_project_approvals,nileframe_desktop_uploads,media');
  await mockQuery("INSERT INTO nileframe_project_approvals VALUES($1,$2,'Flow',$3,$4,'{}',now(),null,now()+interval '1 day')",[randomUUID(),user.clientId,user.id,user.grantId]);
});
it('rechecks grant approval inside the metadata transaction before writing',async()=>{
  const {file,id}=await registered();
  await mockQuery('DELETE FROM nileframe_project_approvals WHERE grant_id=$1',[user.grantId]);
  await expect(sync(file,{title:'Rejected'})).rejects.toMatchObject({code:'access_revoked'});
  expect((await mockQuery('SELECT title FROM media WHERE id=$1',[id])).rows[0].title).toBe('Source title');
});
afterAll(async()=>{await mockTail.catch(()=>undefined);await mockDb.close();});
async function registered(){const file=input();await createAsset(user,file);const id=randomUUID().slice(0,12);await mockQuery(`INSERT INTO media(id,title,tags,hidden,transcode_status) VALUES($1,'Source title','{}',false,'pending')`,[id]);await mockQuery("UPDATE nileframe_desktop_uploads SET media_id=$2,status='registered' WHERE id=$1",[file.upload.id,id]);return {file,id};}
const sync=(file:ReturnType<typeof input>,patch:Record<string,unknown>,revision=0,requestId=randomUUID())=>syncAssetMetadata(user,file.upload.id,file.generation,metadataSync.parse({patch,revision,requestId}));
it('isolates outstanding PUT grants on takeover and preserves completed objects',async()=>{
  const file=input(),first=await createAsset(user,file);
  const next=await createAsset(user,{...file,generation:2});
  expect(next.objectKey).not.toEqual(first.objectKey);
  await expect(projectBinding(user,file.upload.id,1)).rejects.toMatchObject({code:'stale_worker'});
  await mockQuery("UPDATE nileframe_desktop_uploads SET status='uploaded' WHERE id=$1",[file.upload.id]);
  expect((await createAsset(user,{...file,generation:3})).objectKey).toBe(next.objectKey);
});
it('binds a file once, keeps same-code/name versions separate, and rejects cross-client or changed-file access',async()=>{
  const file=input();const first=await createAsset(user,file);const repeated=await createAsset(user,file);expect(repeated.assetId).toBe(first.assetId);
  await expect(createAsset(user,{...file,sha256:'b'.repeat(64)})).rejects.toMatchObject({code:'asset_mismatch'});
  await expect(createAsset(user,{...file,workId:randomUUID()})).rejects.toMatchObject({code:'asset_mismatch'});
  await expect(projectBinding({...user,clientId:'nf_client_'+'b'.repeat(32)},file.upload.id)).rejects.toMatchObject({code:'asset_unknown'});
  const other=input();expect((await createAsset(user,other)).assetId).not.toBe(first.assetId);
});
it('fences stale generations and reconciles a registration whose response was lost',async()=>{
  const {file,id}=await registered();await createAsset(user,{...file,generation:2});
  await expect(projectBinding(user,file.upload.id,1)).rejects.toMatchObject({code:'stale_worker'});
  const receipt=await assetReceipt(user,file.upload.id);expect(receipt.mediaId).toBe(id);expect(receipt.generation).toBe(2);
  expect((await mockQuery('SELECT media_id FROM nileframe_project_assets')).rows[0].media_id).toBe(id);
});
it('syncs editorial metadata to the exact registered media and preserves processing state',async()=>{
  const {file,id}=await registered();const result=await sync(file,{referenceCode:'SAMPLE-001',title:'Verified title',performers:['Sample actor'],studio:'Sample studio',tags:['sample'],categories:['Documentary']});
  expect(result.conflicts).toEqual({});expect(result.mediaId).toBe(id);
  expect((await mockQuery('SELECT title,reference_code,performers,transcode_status FROM media WHERE id=$1',[id])).rows[0]).toMatchObject({title:'Verified title',reference_code:'SAMPLE-001',performers:['Sample actor'],transcode_status:'pending'});
});
it('protects independent manual edits with a three-way merge and still applies unrelated fields',async()=>{
  const {file,id}=await registered();await sync(file,{title:'Provider title',studio:'Studio A'});
  await mockQuery("UPDATE media SET title='Manual title' WHERE id=$1",[id]);
  const result=await sync(file,{title:'Provider revision',studio:'Studio B'},1);
  expect(result.conflicts.title).toMatchObject({current:'Manual title',incoming:'Provider revision',previous:'Provider title'});expect(result.applied).toContain('studio');
  expect((await mockQuery('SELECT title,studio FROM media WHERE id=$1',[id])).rows[0]).toEqual({title:'Manual title',studio:'Studio B'});
});
it('makes lost metadata responses idempotent and rejects reused request IDs with changed data',async()=>{
  const {file}=await registered(),requestId=randomUUID();const first=await sync(file,{caption:'Sample caption'},0,requestId);
  expect(await sync(file,{caption:'Sample caption'},0,requestId)).toEqual(first);
  expect(await sync(file,{caption:'Sample caption'},1,requestId)).toEqual(first);
  await expect(sync(file,{caption:'Changed'},0,requestId)).rejects.toMatchObject({code:'request_mismatch'});
  await expect(sync(file,{studio:'Outdated'},0)).rejects.toMatchObject({code:'metadata_changed'});
});
it('rolls back all changes on a duplicate reference code and honors the disabled-code setting',async()=>{
  const first=await registered();await sync(first.file,{referenceCode:'DUPLICATE-001'});
  const second=await registered();await expect(sync(second.file,{referenceCode:'duplicate-001',studio:'Should roll back'})).rejects.toMatchObject({code:'23505'});
  expect((await mockQuery('SELECT studio FROM media WHERE id=$1',[second.id])).rows[0].studio).toBeNull();
  mockCodes=false;const result=await sync(second.file,{referenceCode:'duplicate-001',studio:'Safe studio'});expect(result.ignored).toContain('referenceCode');
});
it('returns a removed-media error instead of redirecting metadata to another record',async()=>{
  const {file,id}=await registered();await mockQuery('DELETE FROM media WHERE id=$1',[id]);await expect(sync(file,{studio:'Sample'})).rejects.toMatchObject({code:'media_removed'});
});
