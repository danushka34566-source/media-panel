import { query, withPostgresTransaction } from '@/platforms/postgres';
import { getAccessConfig } from '@/access/enrollment';
import { UploadError } from '@/access/uploads/jobs';
import { ensureProjects } from '@/integrations/schema';

export type ConsentIdentity={dashboard:string;installationId:string;clientId:string;clientName:string;owner:string;grantId:string;scopes:string[];securityNonce:string|null};
export type ProjectApproval={id:string;clientId:string;clientName:string;grantId:string;scopes:string[];status:'connected'|'pending'|'revoked';approvedAt:string|null;revokedAt:string|null;canApprove:boolean;dashboard:string;installationId:string;legacyApproval:boolean;approvalSource:string|null};
type ApprovalRow={id:string;client_id:string;client_name:string;grant_id:string;scopes:string[];dashboard_origin:string;installation_id:string;status:ProjectApproval['status'];approved_at:Date|string|null;revoked_at:Date|string|null;can_approve:boolean;legacy_approval:boolean;approval_source:string|null};
const timestamp=(value:Date|string|null)=>value===null?null:new Date(value).toISOString();
const dto=(row:ApprovalRow):ProjectApproval=>({id:row.id,clientId:row.client_id,clientName:row.client_name,grantId:row.grant_id,scopes:row.scopes,status:row.status,approvedAt:timestamp(row.approved_at),revokedAt:timestamp(row.revoked_at),canApprove:row.can_approve,dashboard:row.dashboard_origin,installationId:row.installation_id,legacyApproval:row.legacy_approval,approvalSource:row.approval_source});
const approvalProjection=`a.id,a.client_id,a.client_name,a.grant_id,a.scopes,a.dashboard_origin,a.installation_id,
  CASE WHEN c.approved_at IS NOT NULL AND c.revoked_at IS NULL AND a.scopes <@ c.scopes THEN 'connected'
       WHEN c.revoked_at IS NOT NULL OR a.revoked_at IS NOT NULL THEN 'revoked' ELSE 'pending' END AS status,
  c.approved_at,c.revoked_at,(a.expires_at>now()) AS can_approve,a.legacy_approval,c.approval_source`;
const consentJoin=`LEFT JOIN nileframe_project_consents c ON c.dashboard_origin=a.dashboard_origin
  AND c.installation_id=a.installation_id AND c.client_id=a.client_id AND c.owner=a.owner`;

// These readers describe local consent, not a cached assertion that a Dashboard
// grant is still active. Every API operation must separately introspect its token.
export async function readProjectApprovals(ownerId:string):Promise<ProjectApproval[]>{
  const config=await getAccessConfig();if(!config)return [];
  await ensureProjects();
  const {rows}=await query<ApprovalRow>(`SELECT DISTINCT ON(a.client_id) ${approvalProjection}
    FROM nileframe_project_approvals a ${consentJoin}
    WHERE a.owner=$1 AND a.dashboard_origin=$2 AND a.installation_id=$3
    ORDER BY a.client_id,a.last_seen_at DESC,a.id`,[ownerId,config.dashboard,config.installationId]);
  return rows.map(dto);
}
export async function readProjectApproval(requestId:string,ownerId:string):Promise<ProjectApproval|null>{
  const config=await getAccessConfig();if(!config)return null;
  await ensureProjects();
  const {rows:[row]}=await query<ApprovalRow>(`SELECT ${approvalProjection}
    FROM nileframe_project_approvals a ${consentJoin}
    WHERE a.id=$1 AND a.owner=$2 AND a.dashboard_origin=$3 AND a.installation_id=$4`,[requestId,ownerId,config.dashboard,config.installationId]);
  return row?dto(row):null;
}

export async function requestProjectConsent(identity:ConsentIdentity):Promise<{id:string;connected:boolean}>{
  await ensureProjects();
  return withPostgresTransaction(async client=>{
    // Serialize approval, revocation and grant renewal for exactly this client.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[identity.dashboard+'|'+identity.installationId,identity.clientId+'|'+identity.owner]);
    const {rows:[legacy]}=await client.query<{approved_at:Date|null;revoked_at:Date|null;security_nonce:string|null;scopes:string[];valid:boolean}>(`SELECT approved_at,revoked_at,security_nonce,scopes,(expires_at>now()) AS valid
      FROM nileframe_project_approvals WHERE client_id=$1 AND owner=$2 AND grant_id=$3
        AND dashboard_origin IS NULL AND installation_id IS NULL FOR UPDATE`,[identity.clientId,identity.owner,identity.grantId]);
    const {rows:[request]}=await client.query<{id:string;dashboard_origin:string;installation_id:string}>(`INSERT INTO nileframe_project_approvals
      (id,client_id,client_name,owner,grant_id,scopes,expires_at,dashboard_origin,installation_id,legacy_approval)
      VALUES($1,$2,$3,$4,$5,$6,now()+interval '30 minutes',$7,$8,$9)
      ON CONFLICT(client_id,owner,grant_id) DO UPDATE SET client_name=EXCLUDED.client_name,
        scopes=EXCLUDED.scopes,expires_at=EXCLUDED.expires_at,last_seen_at=now(),
        dashboard_origin=coalesce(nileframe_project_approvals.dashboard_origin,EXCLUDED.dashboard_origin),
        installation_id=coalesce(nileframe_project_approvals.installation_id,EXCLUDED.installation_id),
        legacy_approval=nileframe_project_approvals.legacy_approval OR EXCLUDED.legacy_approval
      WHERE nileframe_project_approvals.scopes @> EXCLUDED.scopes AND nileframe_project_approvals.scopes <@ EXCLUDED.scopes
      RETURNING id,dashboard_origin,installation_id`,[crypto.randomUUID(),identity.clientId,identity.clientName,identity.owner,identity.grantId,[...new Set(identity.scopes)].sort(),identity.dashboard,identity.installationId,!!legacy]);
    if(!request)throw new UploadError(403,'access_revoked','The grant permission identity changed. Reconnect this project before continuing.');
    if(request.dashboard_origin!==identity.dashboard||request.installation_id!==identity.installationId)
      throw new UploadError(409,'destination_mismatch','This approval belongs to a different Dashboard or panel installation.');
    // Preserve only an approval for this exact live grant which is still valid
    // under the old policy. A reconnect, stale login or revoked consent cannot
    // inherit an unbound legacy record.
    if(legacy?.approved_at&&!legacy.revoked_at&&legacy.valid&&legacy.security_nonce===identity.securityNonce&&identity.scopes.every(scope=>legacy.scopes.includes(scope)))
      await client.query(`INSERT INTO nileframe_project_consents(dashboard_origin,installation_id,client_id,owner,scopes,approved_at,approval_source)
        VALUES($1,$2,$3,$4,$5,$6,'legacy_grant') ON CONFLICT(dashboard_origin,installation_id,client_id,owner) DO NOTHING`,[identity.dashboard,identity.installationId,identity.clientId,identity.owner,legacy.scopes,legacy.approved_at]);
    const consent=await client.query(`SELECT client_id FROM nileframe_project_consents
      WHERE dashboard_origin=$1 AND installation_id=$2 AND client_id=$3 AND owner=$4
        AND approved_at IS NOT NULL AND revoked_at IS NULL AND $5::text[] <@ scopes FOR SHARE`,[identity.dashboard,identity.installationId,identity.clientId,identity.owner,identity.scopes]);
    const connected=!!consent.rowCount;
    await client.query(`UPDATE nileframe_project_approvals SET approved_at=CASE WHEN $2 THEN coalesce(approved_at,now()) ELSE NULL END,
      revoked_at=CASE WHEN $2 THEN NULL ELSE revoked_at END WHERE id=$1`,[request.id,connected]);
    return {id:request.id,connected};
  });
}

export async function setProjectConsent(requestId:string,ownerId:string,approve:boolean){
  const config=await getAccessConfig();
  if(!config)throw new UploadError(404,'integration_unavailable','Panel connectivity is unavailable.');
  await ensureProjects();
  return withPostgresTransaction(async client=>{
    const {rows:[identity]}=await client.query<{client_id:string}>('SELECT client_id FROM nileframe_project_approvals WHERE id=$1 AND owner=$2 AND dashboard_origin=$3 AND installation_id=$4',[requestId,ownerId,config.dashboard,config.installationId]);
    if(!identity)throw new UploadError(404,'approval_unknown','This approval belongs to another account or installation.');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[config.dashboard+'|'+config.installationId,identity.client_id+'|'+ownerId]);
    const {rows:[request]}=await client.query<{scopes:string[];valid:boolean}>('SELECT scopes,(expires_at>now()) AS valid FROM nileframe_project_approvals WHERE id=$1 AND owner=$2 FOR UPDATE',[requestId,ownerId]);
    if(approve&&!request.valid)throw new UploadError(409,'approval_expired','Start a fresh project access check before approving.');
    // A fresh local permission check remains inside the same transaction that
    // changes consent; a concurrent disable/demotion cannot grant authority.
    const account=await client.query(`SELECT id FROM auth_users WHERE id=$1 AND status='active' AND email_verified
      AND role IN ('admin','superadmin') AND coalesce(registration_approval,'approved') NOT IN ('pending','rejected') FOR SHARE`,[ownerId]);
    if(!account.rowCount)throw new UploadError(403,'access_revoked','The local panel account no longer has verified upload access.');
    await client.query(`INSERT INTO nileframe_project_consents(dashboard_origin,installation_id,client_id,owner,scopes,approved_at,revoked_at)
      VALUES($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() ELSE NULL END,CASE WHEN $6 THEN NULL ELSE now() END)
      ON CONFLICT(dashboard_origin,installation_id,client_id,owner) DO UPDATE SET scopes=CASE WHEN $6 THEN EXCLUDED.scopes ELSE nileframe_project_consents.scopes END,
        approved_at=EXCLUDED.approved_at,revoked_at=EXCLUDED.revoked_at,approval_source=CASE WHEN $6 THEN 'local' ELSE nileframe_project_consents.approval_source END`,[config.dashboard,config.installationId,identity.client_id,ownerId,request.scopes,approve]);
    await client.query(`UPDATE nileframe_project_approvals SET approved_at=CASE WHEN $5 AND scopes <@ $6::text[] THEN now() ELSE NULL END,
      revoked_at=CASE WHEN $5 THEN NULL ELSE now() END WHERE dashboard_origin=$1 AND installation_id=$2 AND client_id=$3 AND owner=$4`,[config.dashboard,config.installationId,identity.client_id,ownerId,approve,request.scopes]);
  });
}
