import { projectEvent } from '@/integrations/tracking/events';
import { z } from 'zod';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { createJob, ensureUploadJobs, newUpload, readJob, UploadError, type UploadMutationGuard } from '@/access/uploads/jobs';
import type { ProjectUser } from '@/integrations/authorization/http';
import { ensureProjects } from '@/integrations/schema';
export const assetInput=z.object({assetId:z.uuid(),workId:z.uuid(),generation:z.number().int().positive(),sha256:z.string().regex(/^[a-f0-9]{64}$/),upload:newUpload});
export type Binding={client_id:string;asset_id:string;work_id:string;upload_id:string;owner:string;installation_id:string;generation:number;declared_sha256:string;input:z.infer<typeof newUpload>;media_id:string|null;metadata_revision:number;last_metadata:Record<string,unknown>};
export async function createAsset(user:ProjectUser,input:z.infer<typeof assetInput>){
  await ensureProjects();await ensureUploadJobs();
  await withPostgresTransaction(async client=>{
    // Serialize takeover with completion and registration in upload-first order.
    const {rows:[pending]}=await client.query<{status:string;object_key:string}>(
      'SELECT status,object_key FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2 FOR UPDATE',[input.upload.id,user.id]);
    await client.query(`INSERT INTO nileframe_project_assets(client_id,asset_id,work_id,upload_id,owner,installation_id,generation,declared_sha256,input,last_metadata)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(client_id,asset_id) DO NOTHING`,[user.clientId,input.assetId,input.workId,input.upload.id,user.id,user.installationId,input.generation,input.sha256,JSON.stringify(input.upload),
      JSON.stringify({title:input.upload.title,tags:input.upload.tags,hidden:input.upload.hidden})]);
    const {rows:[binding]}=await client.query<Binding>('SELECT * FROM nileframe_project_assets WHERE client_id=$1 AND asset_id=$2 FOR UPDATE',[user.clientId,input.assetId]);
    if(!binding||binding.owner!==user.id||binding.work_id!==input.workId||binding.upload_id!==input.upload.id||binding.installation_id!==user.installationId||binding.declared_sha256!==input.sha256||JSON.stringify(newUpload.parse(binding.input))!==JSON.stringify(input.upload))
      throw new UploadError(409,'asset_mismatch','This asset is already bound to a different file, work item, upload, or destination.');
    if(input.generation<binding.generation)throw new UploadError(409,'stale_worker','A newer worker owns this asset.');
    if(pending?.status==='pending' && input.generation>binding.generation){
      // A previously issued signed PUT cannot be revoked. Isolate it on its
      // old key, including its multipart ID. Never rotate a committed object.
      const name=pending.object_key.split('/').at(-1);
      const key='desktop/'+input.upload.id+'/attempt-'+input.generation+'/'+name;
      await client.query("UPDATE nileframe_desktop_uploads SET object_key=$2,multipart='{}' WHERE id=$1 AND status='pending'",[input.upload.id,key]);
      await client.query(`INSERT INTO nileframe_project_events(client_id,asset_id,kind,data,request_id)
        VALUES($1,$2,'upload_replaced',$3,$4)`,[user.clientId,input.assetId,JSON.stringify({generation:input.generation,previousKey:pending.object_key,objectKey:key}),'attempt:'+input.generation]);
    }
    await client.query('UPDATE nileframe_project_assets SET generation=$3 WHERE client_id=$1 AND asset_id=$2',[user.clientId,input.assetId,input.generation]);
  });
  await createJob(user.id,input.upload);
  await projectEvent(user,input.assetId,'bound',{workId:input.workId,uploadId:input.upload.id},'bound');
  return assetReceipt(user,input.upload.id);
}
export async function projectBinding(user:ProjectUser,uploadId:string,generation?:number){
  await ensureProjects();
  const {rows:[binding]}=await query<Binding>('SELECT * FROM nileframe_project_assets WHERE client_id=$1 AND upload_id=$2 AND owner=$3 AND installation_id=$4',[user.clientId,uploadId,user.id,user.installationId]);
  if(!binding)throw new UploadError(404,'asset_unknown','This project does not own that upload.');
  if(generation!==undefined&&generation!==binding.generation)throw new UploadError(409,'stale_worker','The asset belongs to a newer worker claim.');
  return binding;
}
export function bindingGuard(user:ProjectUser,uploadId:string,generation:number):UploadMutationGuard{return async client=>{
  const {rows:[binding]}=await client.query<Binding>('SELECT * FROM nileframe_project_assets WHERE client_id=$1 AND upload_id=$2 AND owner=$3 AND installation_id=$4 FOR UPDATE',[user.clientId,uploadId,user.id,user.installationId]);
  if(!binding||binding.generation!==generation)throw new UploadError(409,'stale_worker','A newer worker owns this asset.');
  const allowed=await client.query(`SELECT u.id FROM auth_users u JOIN nileframe_project_approvals a ON a.owner=u.id
    JOIN nileframe_project_consents c ON c.owner=a.owner AND c.client_id=a.client_id
      AND c.dashboard_origin=a.dashboard_origin AND c.installation_id=a.installation_id
    WHERE u.id=$1 AND u.status='active' AND u.role IN ('admin','superadmin') AND u.email_verified
      AND a.client_id=$2 AND a.grant_id=$3 AND a.approved_at IS NOT NULL AND a.expires_at>now()
      AND a.dashboard_origin=$4 AND a.installation_id=$5 AND a.revoked_at IS NULL
      AND c.approved_at IS NOT NULL AND c.revoked_at IS NULL AND a.scopes <@ c.scopes
      AND coalesce(u.registration_approval,'approved') NOT IN ('pending','rejected')
      AND EXISTS(SELECT 1 FROM nileframe_connector_settings WHERE id AND sync_enabled) FOR SHARE OF u,a,c`,[user.id,user.clientId,user.grantId,user.dashboard,user.installationId]);
  if(!allowed.rowCount)throw new UploadError(403,'access_revoked','The local project authorization changed.');
};}
export async function assetReceipt(user:ProjectUser,id:string){
  const binding=await projectBinding(user,id),job=await readJob(user.id,id);
  const {rows:[object]}=await query<{object_key:string|null;storage:string;object_url:string|null}>('SELECT object_key,storage,object_url FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2',[id,user.id]);
  if(binding.media_id&&job.mediaId!==binding.media_id)throw new UploadError(409,'receipt_mismatch','The registered media binding is inconsistent.');
  // Registration is authoritative in the upload row. This also reconciles a
  // crash between its commit and recording the integration receipt.
  if(job.mediaId&&!binding.media_id)await query('UPDATE nileframe_project_assets SET media_id=$3 WHERE client_id=$1 AND asset_id=$2 AND media_id IS NULL',[user.clientId,binding.asset_id,job.mediaId]);
  const {rows:[cursor]}=await query<{cursor:string}>('SELECT coalesce(max(id),0)::text AS cursor FROM nileframe_project_events WHERE client_id=$1 AND asset_id=$2',[user.clientId,binding.asset_id]);
  return {...job,assetId:binding.asset_id,workId:binding.work_id,uploadId:id,installationId:binding.installation_id,generation:binding.generation,
    declaredSha256:binding.declared_sha256,checksumVerifiedByPanel:false,storage:object.storage,objectKey:object.object_key,
    metadataRevision:binding.metadata_revision,eventCursor:cursor.cursor};
}
