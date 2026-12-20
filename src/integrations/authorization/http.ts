import { z } from 'zod';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';
import { findUserById } from '@/auth/users';
import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings } from '@/access/settings';
import { readBoundedJson } from '@/access/request';
import { query } from '@/platforms/postgres';
import { UploadError } from '@/access/uploads/jobs';
import { desktopUploadStorage } from '@/access/uploads/storage';
import { ensureProjects } from '@/integrations/schema';

const identity=z.object({active:z.literal(true),installationId:z.uuid(),clientId:z.string().regex(/^nf_client_[a-f0-9]{32}$/),clientName:z.string().max(100),
  subject:z.string(),grantId:z.uuid(),localId:z.uuid(),scopes:z.array(z.string()),expiresAt:z.string(),mfaRequired:z.boolean()});
export type ProjectUser={id:string;clientId:string;installationId:string;grantId:string;name:string};
export async function projectUser(request:Request,scope:'media:upload'|'media:metadata'='media:upload'):Promise<ProjectUser>{
  const token=request.headers.get('authorization')?.match(/^Bearer (nf_at_[A-Za-z0-9_-]{43})$/)?.[1];
  if(!token)throw new UploadError(401,'invalid_token','A Nileframe project access token is required.');
  const config=await getAccessConfig();
  if(!config||!(await getConnectorSettings()).syncEnabled)throw new UploadError(404,'integration_unavailable','Panel connectivity is unavailable.');
  if(request.headers.get('x-nileframe-installation')!==config.installationId)throw new UploadError(409,'destination_mismatch','The selected panel installation does not match.');
  const response=await fetch(config.dashboard+'/api/v1/connector/introspect',{method:'POST',headers:{authorization:'Bearer '+config.credential,'Content-Type':'application/json'},
    body:JSON.stringify({installationId:config.installationId,token,scope}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  const parsed=response.ok?identity.safeParse(await response.json()):null;
  if(!parsed?.success||parsed.data.installationId!==config.installationId||!parsed.data.scopes.includes(scope)||Date.parse(parsed.data.expiresAt)<=Date.now())throw new UploadError(403,'access_revoked','The project connection is expired, revoked, or no longer grants access to this panel.');
  const account=await findUserById(parsed.data.localId);
  if(!account||account.status!=='active'||!account.emailVerified||!hasCapability(account.role,'upload')||account.registrationApproval==='pending'||account.registrationApproval==='rejected')
    throw new UploadError(403,'access_revoked','The local panel account no longer has verified upload access.');
  await ensureProjects();
  const {rows:[approval]}=await query<{id:string;approved_at:Date|null;security_nonce:string|null}>(`INSERT INTO nileframe_project_approvals(id,client_id,client_name,owner,grant_id,scopes,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,now()+interval '30 days') ON CONFLICT(client_id,owner,grant_id) DO UPDATE SET client_name=EXCLUDED.client_name
    RETURNING id,approved_at,security_nonce`,[crypto.randomUUID(),parsed.data.clientId,parsed.data.clientName,account.id,parsed.data.grantId,parsed.data.scopes]);
  if(!approval.approved_at||approval.security_nonce!==(account.loginVerificationNonce??null)){
    const error=new UploadError(428,'panel_approval_required','Approve this project in Media Panel after completing local sign-in.');
    Object.assign(error,{approvalUrl:config.panel+'/integrations/approve?request='+approval.id});throw error;
  }
  const valid=await query('SELECT id FROM nileframe_project_approvals WHERE id=$1 AND expires_at>now()',[approval.id]);
  if(!valid.rowCount)throw new UploadError(403,'approval_expired','Reconnect and approve the project again.');
  if(!await desktopUploadStorage())throw new UploadError(409,'storage_unavailable','Configure a supported upload storage destination in this panel.');
  return {id:account.id,clientId:parsed.data.clientId,installationId:config.installationId,grantId:parsed.data.grantId,name:parsed.data.clientName};
}
export async function localApprover(){
  const session=await auth();
  if(!isVerifiedSession(session)||!hasCapability(session.user.role,'upload'))throw new UploadError(403,'verification_required','Complete local panel sign-in and verification first.');
  const account=await findUserById(session.user.id);
  if(!account||account.status!=='active'||!account.emailVerified||!hasCapability(account.role,'upload'))throw new UploadError(403,'access_revoked','The local account is unavailable.');
  return account;
}
export async function projectJson<T>(request:Request,shape:z.ZodType<T>):Promise<T>{
  if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')throw new UploadError(415,'invalid_request','Send application/json.');
  const input=shape.safeParse(await readBoundedJson(request,128000));if(!input.success)throw new UploadError(400,'invalid_request','Invalid integration request fields.');return input.data;
}
