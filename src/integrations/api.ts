import { projectEvent } from '@/integrations/tracking/events';
import { z } from 'zod';
import { after } from 'next/server';
import { query } from '@/platforms/postgres';
import { revalidateAllKeysAndPaths } from '@/media/cache';
import { referenceCodeActionError, MEDIA_REFERENCE_CODE_CONFLICT } from '@/media/reference-code';
import { completeJob, partRequest, processorChoice, registerJob, registration, signPart, UploadError, cancelJob } from '@/access/uploads/jobs';
import { triggerProcessingOrchestrator } from '@/processing/orchestrator';
import { assetInput, assetReceipt, bindingGuard, createAsset, projectBinding } from '@/integrations/uploads/bindings';
import { projectJson, projectUser } from '@/integrations/authorization/http';
import { metadataSync, syncAssetMetadata, metadataLimits } from '@/integrations/metadata/metadata';
import { integrationGroups } from '@/integrations/groups/groups';
const response=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function integrationRequest(request:Request,path:string[]){
  try{
    const method=request.method,route=path.join('/');
    if(route==='capabilities'&&method==='GET')return response({version:1,authorization:'Nileframe OAuth Bearer',installationHeader:'X-Nileframe-Installation',
      endpoints:{session:'/api/v1/integrations/session',uploads:'/api/v1/integrations/uploads',groups:'/api/v1/integrations/groups'},registrationOwner:'media-panel',processingOwner:'media-panel',
      metadataFields:['title','referenceCode','caption','semanticDescription','tags','categories','studio','performers','contentType','hidden','excludeFromFeeds','customGroups'],metadataSync:'three-way',localApproval:true,
      customGroups:{catalogRevisionField:'groupCatalogRevision',assignments:'existing-video-compatible-custom-groups',conflictKeyPrefix:'customGroups.'},metadataLimits});
    const scope=path.at(-1)==='metadata'||route==='groups'?'media:metadata':'media:upload',user=await projectUser(request,scope);
    if(route==='groups'&&method==='GET')return response(await integrationGroups());
    if(route==='session'&&method==='GET')return response({authorized:true,installationId:user.installationId,clientId:user.clientId});
    if(route==='uploads'&&method==='POST')return response(await createAsset(user,await projectJson(request,assetInput)),201);
    if(path[0]!=='uploads'||!z.uuid().safeParse(path[1]).success)throw new UploadError(404,'endpoint_unknown','Integration endpoint not found.');
    const id=path[1];
    if(path.length===2&&method==='GET')return response(await assetReceipt(user,id));
    const generation=z.coerce.number().int().positive().safeParse(request.headers.get('x-nileframe-generation'));
    if(!generation.success)throw new UploadError(400,'invalid_generation','A positive worker generation is required.');
    const binding=await projectBinding(user,id,generation.data);
    const guard=bindingGuard(user,id,generation.data);
    if(path.length===2&&method==='DELETE'){await cancelJob(user.id,id,guard);await projectEvent(user,binding.asset_id,'cancelled',{},'cancelled');return response({ok:true});}
    if(path[2]==='parts'&&method==='POST')return response(await signPart(user.id,id,await projectJson(request,partRequest),guard));
    if(path[2]==='completion'&&method==='POST'){
      const result=await completeJob(user.id,id,await projectJson(request,registration),guard);await projectEvent(user,binding.asset_id,'uploaded',{uploadId:id},'uploaded');return response({...result,...await assetReceipt(user,id)});
    }
    if(path[2]==='registration'&&method==='POST'){
      const choice=request.headers.has('content-type')?await projectJson(request,processorChoice):{};
      const result=await registerJob(user.id,id,choice.deviceId,guard);
      await query('UPDATE nileframe_project_assets SET media_id=$3 WHERE client_id=$1 AND asset_id=$2 AND (media_id IS NULL OR media_id=$3)',[user.clientId,binding.asset_id,result.mediaId]);
      await projectEvent(user,binding.asset_id,'registered',{uploadId:id,mediaId:result.mediaId},'registered');
      revalidateAllKeysAndPaths();if(result.processing)after(()=>triggerProcessingOrchestrator().catch(()=>{console.warn('Project video remains queued for a dedicated processor.');}));
      return response({...result,...await assetReceipt(user,id)});
    }
    if(path[2]==='metadata'&&method==='PATCH'){
      const result=await syncAssetMetadata(user,id,generation.data,await projectJson(request,metadataSync,metadataLimits.requestBodyBytes));revalidateAllKeysAndPaths();return response(result);
    }
    if(path[2]==='events'&&method==='GET'){
      const cursor=z.coerce.number().int().nonnegative().safeParse(new URL(request.url).searchParams.get('after')??0);
      if(!cursor.success)throw new UploadError(400,'invalid_cursor','Invalid event cursor.');
      return response({events:(await query('SELECT id,kind,data,at FROM nileframe_project_events WHERE client_id=$1 AND asset_id=$2 AND id>$3 ORDER BY id LIMIT 200',[user.clientId,binding.asset_id,cursor.data])).rows});
    }
    throw new UploadError(405,'method_not_allowed','This operation is not available.');
  }catch(error){
    const referenceError=referenceCodeActionError(error);if(referenceError)return response({code:referenceError===MEDIA_REFERENCE_CODE_CONFLICT?'reference_code_conflict':'invalid_reference_code',error:referenceError},referenceError===MEDIA_REFERENCE_CODE_CONFLICT?409:400);
    if(error instanceof UploadError)return response({code:error.code,error:error.message,...('approvalUrl'in error?{approvalUrl:error.approvalUrl}:{})},error.status);
    console.warn('Nileframe integration request failed',error instanceof Error?error.name:'Unknown error');return response({code:'request_failed',error:'The panel could not complete this request.'},503);
  }
}
