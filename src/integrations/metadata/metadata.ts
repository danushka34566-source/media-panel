import { createHash } from 'node:crypto';
import { z } from 'zod';
import { withPostgresTransaction } from '@/platforms/postgres';
import { UploadError } from '@/access/uploads/jobs';
import { mediaReferenceCodesEnabled } from '@/media/reference-code-configuration';
import { referenceCodeValidationMessage } from '@/media/reference-code';
import { bindingGuard, projectBinding, type Binding } from '@/integrations/uploads/bindings';
import type { ProjectUser } from '@/integrations/authorization/http';
import type { GroupAssignments } from '@/groups';
import { customGroupPatch, ensureIntegrationGroups, lockIntegrationGroups, mergeCustomGroups } from '@/integrations/groups/groups';

const text=z.string().max(1000),list=z.array(z.string().trim().min(1).max(80)).max(24);
export const metadataLimits={performers:{maxItems:128,maxLength:80},requestBodyBytes:1_000_000};
const performers=z.array(z.string().trim().min(1).max(metadataLimits.performers.maxLength)).max(metadataLimits.performers.maxItems);
export const metadataPatch=z.object({title:z.string().trim().min(1).max(255).optional(),referenceCode:z.string().refine(v=>!referenceCodeValidationMessage(v)).transform(v=>v.trim()).optional(),
  caption:text.optional(),semanticDescription:text.optional(),tags:list.optional(),categories:list.optional(),studio:z.string().max(255).optional(),performers:performers.optional(),contentType:list.optional(),
  hidden:z.boolean().optional(),excludeFromFeeds:z.boolean().optional(),customGroups:customGroupPatch.optional()}).strict();
export const metadataSync=z.object({requestId:z.uuid(),revision:z.number().int().nonnegative(),patch:metadataPatch,
  groupCatalogRevision:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  projectData:z.record(z.string().max(100),z.unknown()).optional(),
  provenance:z.record(z.string(),z.object({provider:z.string().max(100),referenceCode:z.string().max(255),sourceUrl:z.string().url().max(2048).optional(),fetchedAt:z.string().datetime()})).default({})})
  .superRefine((input,context)=>{
    if(input.patch.customGroups!==undefined&&input.groupCatalogRevision===undefined)
      context.addIssue({code:'custom',path:['groupCatalogRevision'],message:'Read the group catalog and include its revision.'});
  });
type SyncReceipt={
  revision:number; mediaId:string; assetId:string; uploadId:string;
  applied:string[]; ignored:string[];
  conflicts:Record<string,{current:unknown;incoming:unknown;previous:unknown}>;
  provenance:z.infer<typeof metadataSync>['provenance'];
};
const columns:Record<string,string>={title:'title',referenceCode:'reference_code',caption:'caption',semanticDescription:'semantic_description',tags:'tags',categories:'categories',studio:'studio',performers:'performers',contentType:'content_type',hidden:'hidden',excludeFromFeeds:'exclude_from_feeds'};
const arrays=new Set(['tags','categories','performers','contentType']), booleans=new Set(['hidden','excludeFromFeeds']);
const canonical=(field:string,value:unknown)=>arrays.has(field)?[...new Set((value as string[]|null)??[])].sort():booleans.has(field)?!!value:value??'';
const equal=(field:string,a:unknown,b:unknown)=>JSON.stringify(canonical(field,a))===JSON.stringify(canonical(field,b));

// A job revision is insufficient: ordinary panel edits do not increment it.
// Compare the current media row with the last values this project authored,
// while holding the media row lock shared by normal SQL updates.
export async function syncAssetMetadata(user:ProjectUser,uploadId:string,generation:number,input:z.infer<typeof metadataSync>){
  const binding=await projectBinding(user,uploadId,generation),codesEnabled=await mediaReferenceCodesEnabled();
  const customGroups=input.patch.customGroups;
  if(customGroups!==undefined)await ensureIntegrationGroups();
  // A lost reply can be retried after rereading the new panel revision.
  // Bind the request ID to the authored payload, independent of the precondition.
  const inputHash=createHash('sha256').update(JSON.stringify({...input,revision:undefined})).digest('hex');
  return withPostgresTransaction(async client=>{
    // Follow the same lock order as registration and completion.
    await client.query('SELECT id FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2 FOR UPDATE',[uploadId,user.id]);
    await bindingGuard(user,uploadId,generation)(client);
    const {rows:[current]}=await client.query<Binding>('SELECT * FROM nileframe_project_assets WHERE client_id=$1 AND asset_id=$2 FOR UPDATE',[user.clientId,binding.asset_id]);
    if(current.generation!==generation)throw new UploadError(409,'stale_worker','A newer worker owns this asset.');
    const {rows:[previous]}=await client.query<{input_hash:string;data:SyncReceipt}>('SELECT input_hash,data FROM nileframe_project_events WHERE client_id=$1 AND asset_id=$2 AND request_id=$3',[user.clientId,binding.asset_id,input.requestId]);
    if(previous){if(previous.input_hash!==inputHash)throw new UploadError(409,'request_mismatch','This request ID was already used for different metadata.');return previous.data;}
    if(current.metadata_revision!==input.revision)throw new UploadError(409,'metadata_changed','Read the latest metadata revision before syncing.');
    if(customGroups!==undefined)await lockIntegrationGroups(client,input.groupCatalogRevision!,customGroups);
    const upload=await client.query<{media_id:string|null}>('SELECT media_id FROM nileframe_desktop_uploads WHERE id=$1 AND owner=$2',[uploadId,user.id]);
    const mediaId=upload.rows[0]?.media_id;
    if(!mediaId)throw new UploadError(409,'not_registered','Register this upload before synchronizing metadata.');
    if(current.media_id&&current.media_id!==mediaId)throw new UploadError(409,'receipt_mismatch','The media binding does not match the upload.');
    const {rows:[media]}=await client.query<Record<string,unknown>>(`SELECT ${Object.values(columns).join(',')}${customGroups!==undefined?',custom_groups,media_type':''} FROM media WHERE id=$1 FOR UPDATE`,[mediaId]);
    if(!media)throw new UploadError(410,'media_removed','This media was removed from the panel.');
    const applied:string[]=[],ignored:string[]=[],conflicts:Record<string,{current:unknown;incoming:unknown;previous:unknown}>={},baseline={...current.last_metadata};
    const assignments:string[]=[],values:unknown[]=[mediaId];
    for(const [field,incoming] of Object.entries(input.patch)){
      if(field==='customGroups')continue;
      if(field==='referenceCode'&&!codesEnabled){ignored.push(field);continue;}
      const existing=media[columns[field]],old=baseline[field];
      if(equal(field,existing,incoming)||equal(field,existing,old)){
        values.push(incoming);assignments.push(`${columns[field]}=$${values.length}`);baseline[field]=incoming;applied.push(field);
      }else conflicts[field]={current:canonical(field,existing),incoming,previous:canonical(field,old)};
    }
    if(customGroups!==undefined){
      if(media.media_type!=='video')throw new UploadError(400,'invalid_group_media_type','Custom group assignments require registered video media.');
      const merged=mergeCustomGroups(media.custom_groups as GroupAssignments|null,baseline.customGroups as GroupAssignments|undefined,customGroups);
      if(merged.applied.length){values.push(JSON.stringify(merged.value));assignments.push(`custom_groups=$${values.length}::jsonb`);}
      baseline.customGroups=merged.baseline;applied.push(...merged.applied);Object.assign(conflicts,merged.conflicts);
    }
    if(assignments.length)await client.query(`UPDATE media SET ${assignments.join(',')},updated_at=now() WHERE id=$1`,values);
    const result:SyncReceipt={revision:current.metadata_revision+1,mediaId,assetId:current.asset_id,uploadId,applied,ignored,conflicts,provenance:input.provenance};
    await client.query('UPDATE nileframe_project_assets SET last_metadata=$3,metadata_revision=metadata_revision+1,media_id=$4,project_data=coalesce($5::jsonb,project_data) WHERE client_id=$1 AND asset_id=$2',[user.clientId,current.asset_id,JSON.stringify(baseline),mediaId,input.projectData?JSON.stringify(input.projectData):null]);
    await client.query(`INSERT INTO nileframe_project_events(client_id,asset_id,kind,data,request_id,input_hash) VALUES($1,$2,'metadata_sync',$3,$4,$5)`,[user.clientId,current.asset_id,JSON.stringify(result),input.requestId,inputHash]);
    return result;
  });
}
