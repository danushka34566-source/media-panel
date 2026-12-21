/** @jest-environment ./test/pglite-environment.cjs */
import type {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';
import {projectUser,localApprover} from './http';
import {approveProject,revokeProject} from './actions';
import {readProjectApproval,readProjectApprovals,setProjectConsent} from './consent';
import {bindingGuard} from '@/integrations/uploads/bindings';
import {ensureProjects} from '@/integrations/schema';
import {withPostgresTransaction} from '@/platforms/postgres';
import type {AppUser} from '@/auth/users';

let mockDb:PGlite,mockTail:Promise<unknown>=Promise.resolve();
const mockQuery=async(text:string,params?:unknown[])=>{const result=!params&&text.trim().includes(';')?(await mockDb.exec(text)).at(-1)!:await mockDb.query(text,params);return {rows:result.rows as Record<string,unknown>[],rowCount:result.rows.length||result.affectedRows||0};};
jest.mock('@/platforms/postgres',()=>({query:(...args:[string,unknown[]?])=>mockQuery(...args),withPostgresTransaction:(callback:(client:unknown)=>Promise<unknown>)=>{
  const task=mockTail.catch(()=>undefined).then(async()=>{await mockDb.exec('BEGIN');try{const result=await callback({query:mockQuery});await mockDb.exec('COMMIT');return result;}catch(error){await mockDb.exec('ROLLBACK');throw error;}});mockTail=task;return task;
}}));
const owner=randomUUID(),installation=randomUUID(),clientId='nf_client_'+'b'.repeat(32);
let mockConfig={dashboard:'https://hub.example.test',panel:'https://panel.example.test',installationId:installation,credential:'fixture-connector'};
const mockAccount:AppUser={id:owner,name:'Sample administrator',email:'admin@example.test',nameManuallySet:false,role:'admin',status:'active',emailVerified:true,googleLinked:false,hasPassword:true,mobileVerified:false,twoFactorEnabled:false,totpEnabled:false,createdAt:new Date(),updatedAt:new Date()};
let mockSession:unknown,mockSync=true,mockStorage=true;
let mockIdentity:{active:boolean;installationId:string;clientId:string;clientName:string;subject:string;grantId:string;localId:string;scopes:string[];expiresAt:string;mfaRequired:boolean};
jest.mock('@/auth/server',()=>({auth:async()=>mockSession}));
jest.mock('@/auth/users',()=>({findUserById:async(id:string)=>{
  const {rows:[row]}=await mockQuery('SELECT * FROM auth_users WHERE id=$1',[id]);
  return row?{...mockAccount,id:row.id,status:row.status,role:row.role,emailVerified:row.email_verified,registrationApproval:row.registration_approval??undefined,loginVerificationNonce:row.login_verification_nonce??undefined}:null;
}}));
jest.mock('@/access/enrollment',()=>({getAccessConfig:async()=>mockConfig}));
jest.mock('@/access/settings',()=>({getConnectorSettings:async()=>({syncEnabled:mockSync})}));
jest.mock('@/access/uploads/storage',()=>({desktopUploadStorage:async()=>mockStorage?{}:null}));
jest.mock('@/access/uploads/jobs',()=>{
  const {z}=jest.requireActual('zod');
  return {UploadError:class extends Error{constructor(readonly status:number,readonly code:string,message:string){super(message);}},newUpload:z.object({}),ensureUploadJobs:async()=>{},createJob:async()=>{},readJob:async()=>({})};
});
jest.mock('next/navigation',()=>({redirect:(url:string)=>{throw new Error('REDIRECT:'+url);}}));
const realFetch=global.fetch;
const request=(character='a')=>new Request('https://panel.example.test/api/v1/integrations/capabilities',{headers:{authorization:'Bearer nf_at_'+character.repeat(43),'x-nileframe-installation':mockConfig.installationId}});
const form=(id:string)=>{const value=new FormData();value.set('request',id);return value;};
async function pending(){await expect(projectUser(request())).rejects.toMatchObject({status:428,code:'panel_approval_required'});return String((await mockQuery('SELECT id FROM nileframe_project_approvals WHERE grant_id=$1',[mockIdentity.grantId])).rows[0].id);}
async function approved(){const id=await pending();await expect(approveProject(form(id))).rejects.toThrow('REDIRECT:');return id;}
beforeAll(async()=>{
  mockDb=new(globalThis as unknown as {PGliteTest:typeof PGlite}).PGliteTest();
  await mockDb.exec(`CREATE TABLE auth_users(id uuid PRIMARY KEY,status text,role text,email_verified boolean,registration_approval text,login_verification_nonce text);
    CREATE TABLE nileframe_connector_settings(id boolean PRIMARY KEY,sync_enabled boolean);
    INSERT INTO nileframe_connector_settings VALUES(true,true);`);
  await ensureProjects();
  global.fetch=jest.fn(async()=>new Response(JSON.stringify(mockIdentity),{status:200,headers:{'content-type':'application/json'}}));
},30000);
beforeEach(async()=>{
  await mockDb.exec('TRUNCATE auth_users,nileframe_project_approvals,nileframe_project_consents,nileframe_project_assets,nileframe_project_events');
  await mockQuery("INSERT INTO auth_users VALUES($1,'active','admin',true,null,'verified:login-one')",[owner]);
  await mockQuery('UPDATE nileframe_connector_settings SET sync_enabled=true');
  mockConfig={dashboard:'https://hub.example.test',panel:'https://panel.example.test',installationId:installation,credential:'fixture-connector'};
  mockIdentity={active:true,installationId:installation,clientId,clientName:'Sample application',subject:'fixture-subject',grantId:randomUUID(),localId:owner,scopes:['media:upload'],expiresAt:new Date(Date.now()+3600000).toISOString(),mfaRequired:true};
  mockSession={user:{...mockAccount,twoFactorPending:false},expires:new Date(Date.now()+3600000).toISOString()};mockSync=true;mockStorage=true;
  jest.mocked(global.fetch).mockClear();
});
afterAll(async()=>{global.fetch=realFetch;await mockTail.catch(()=>undefined);await mockDb.close();});

it('keeps explicit consent through sign-out, a new verified login nonce and token refresh',async()=>{
  const id=await approved();
  mockSession=null;
  await expect(localApprover()).rejects.toMatchObject({code:'verification_required'});
  await expect(projectUser(request())).resolves.toMatchObject({id:owner,grantId:mockIdentity.grantId});
  await mockQuery("UPDATE auth_users SET login_verification_nonce='verified:login-two' WHERE id=$1",[owner]);
  mockSession={user:{...mockAccount,twoFactorPending:false}};
  await expect(projectUser(request('b'))).resolves.toMatchObject({clientId,dashboard:mockConfig.dashboard});
  expect(await readProjectApproval(id,owner)).toMatchObject({status:'connected'});
  expect(global.fetch).toHaveBeenCalledTimes(3);
});

it('has no consent expiry while still requiring an unexpired live access token',async()=>{
  const id=await approved();
  await mockQuery("UPDATE nileframe_project_consents SET approved_at=now()-interval '2 years'");
  await mockQuery("UPDATE nileframe_project_approvals SET expires_at=now()-interval '1 day'");
  await expect(projectUser(request())).resolves.toMatchObject({id:owner});
  expect(await readProjectApproval(id,owner)).toMatchObject({status:'connected',canApprove:true});
  mockIdentity.expiresAt=new Date(Date.now()-1000).toISOString();
  await expect(projectUser(request())).rejects.toMatchObject({code:'access_revoked'});
  mockIdentity.expiresAt='not-a-date';
  await expect(projectUser(request())).rejects.toMatchObject({code:'access_revoked'});
});

it('renews a grant only for the same client, owner, issuer, installation and approved scope subset',async()=>{
  await approved();
  const oldGrant=mockIdentity.grantId;mockIdentity.grantId=randomUUID();
  await expect(projectUser(request('c'))).resolves.toMatchObject({grantId:mockIdentity.grantId});
  expect(mockIdentity.grantId).not.toBe(oldGrant);
  expect(await readProjectApprovals(owner)).toHaveLength(1);
  mockIdentity.clientId='nf_client_'+'c'.repeat(32);
  await expect(projectUser(request())).rejects.toMatchObject({code:'panel_approval_required'});
});

it('requires a fresh local consent for scope escalation and does not expand approved scopes implicitly',async()=>{
  await approved();mockIdentity.grantId=randomUUID();mockIdentity.scopes=['media:upload','media:metadata'];
  await expect(projectUser(request(),'media:metadata')).rejects.toMatchObject({code:'panel_approval_required'});
  expect((await mockQuery('SELECT scopes FROM nileframe_project_consents')).rows[0].scopes).toEqual(['media:upload']);
  const id=String((await mockQuery('SELECT id FROM nileframe_project_approvals WHERE grant_id=$1',[mockIdentity.grantId])).rows[0].id);
  await expect(approveProject(form(id))).rejects.toThrow('REDIRECT:');
  await expect(projectUser(request(),'media:metadata')).resolves.toMatchObject({id:owner});
});

it('revokes every current grant and keeps a reconnect blocked until explicit verified reapproval',async()=>{
  const id=await approved();mockIdentity.grantId=randomUUID();await projectUser(request());
  await expect(revokeProject(form(id))).rejects.toThrow('REDIRECT:');
  expect((await mockQuery('SELECT count(*)::int AS count FROM nileframe_project_approvals WHERE approved_at IS NOT NULL')).rows[0].count).toBe(0);
  mockIdentity.grantId=randomUUID();const latest=await pending();
  expect(await readProjectApproval(latest,owner)).toMatchObject({status:'revoked'});
  mockSession=null;await expect(approveProject(form(latest))).rejects.toMatchObject({code:'verification_required'});
  mockSession={user:{...mockAccount,twoFactorPending:false}};await expect(approveProject(form(latest))).rejects.toThrow('REDIRECT:');
  await expect(projectUser(request())).resolves.toMatchObject({id:owner});
});

it.each([['status','disabled'],['role','user'],['email_verified',false],['registration_approval','rejected'],['registration_approval','pending']])('rejects an account whose %s becomes %s despite stored consent',async(column,value)=>{
  await approved();await mockQuery('UPDATE auth_users SET '+column+'=$1 WHERE id=$2',[value,owner]);
  await expect(projectUser(request())).rejects.toMatchObject({code:'access_revoked'});
});

it('never substitutes local consent for Dashboard revocation, scope checks or connector availability',async()=>{
  await approved();mockIdentity.active=false;
  await expect(projectUser(request())).rejects.toMatchObject({code:'access_revoked'});
  mockIdentity.active=true;mockIdentity.scopes=[];
  await expect(projectUser(request())).rejects.toMatchObject({code:'access_revoked'});
  mockIdentity.scopes=['media:upload'];mockSync=false;
  await expect(projectUser(request())).rejects.toMatchObject({code:'integration_unavailable'});
  mockSync=true;mockStorage=false;
  await expect(projectUser(request())).rejects.toMatchObject({code:'storage_unavailable'});
});

it('does not carry consent to another issuer, installation or local owner',async()=>{
  const id=await approved();
  expect(await readProjectApproval(id,randomUUID())).toBeNull();
  mockConfig={...mockConfig,dashboard:'https://another-hub.example.test'};
  await expect(projectUser(request())).rejects.toMatchObject({code:'destination_mismatch'});
  expect(await readProjectApprovals(owner)).toEqual([]);
  mockConfig={...mockConfig,dashboard:'https://hub.example.test',installationId:randomUUID()};mockIdentity.installationId=mockConfig.installationId;mockIdentity.grantId=randomUUID();
  await expect(projectUser(request())).rejects.toMatchObject({code:'panel_approval_required'});
});

it('bounds pending request lifetime and prevents approval by the wrong owner or pending local session',async()=>{
  const id=await pending();
  await expect(setProjectConsent(id,randomUUID(),true)).rejects.toMatchObject({code:'approval_unknown'});
  mockSession={user:{...mockAccount,twoFactorPending:true}};
  await expect(approveProject(form(id))).rejects.toMatchObject({code:'verification_required'});
  await mockQuery("UPDATE nileframe_project_approvals SET expires_at=now()-interval '1 second' WHERE id=$1",[id]);
  expect(await readProjectApproval(id,owner)).toMatchObject({status:'pending',canApprove:false});
  await expect(setProjectConsent(id,owner,true)).rejects.toMatchObject({code:'approval_expired'});
});

it('rechecks the exact grant and durable revocation inside a mutation transaction',async()=>{
  const id=await approved(),user=await projectUser(request()),uploadId=randomUUID();
  await mockQuery(`INSERT INTO nileframe_project_assets(client_id,asset_id,work_id,upload_id,owner,installation_id,generation,declared_sha256,input)
    VALUES($1,$2,$3,$4,$5,$6,1,$7,'{}')`,[clientId,randomUUID(),randomUUID(),uploadId,owner,installation,'a'.repeat(64)]);
  await expect(withPostgresTransaction(client=>bindingGuard(user,uploadId,1)(client))).resolves.toBeUndefined();
  await expect(withPostgresTransaction(client=>bindingGuard({...user,grantId:randomUUID()},uploadId,1)(client))).rejects.toMatchObject({code:'access_revoked'});
  await setProjectConsent(id,owner,false);
  await expect(withPostgresTransaction(client=>bindingGuard(user,uploadId,1)(client))).rejects.toMatchObject({code:'access_revoked'});
});

async function legacyApproval(nonce='verified:login-one'){
  const id=randomUUID();
  await mockQuery(`INSERT INTO nileframe_project_approvals(id,client_id,client_name,owner,grant_id,scopes,approved_at,security_nonce,expires_at)
    VALUES($1,$2,'Legacy application',$3,$4,$5,now(),$6,now()+interval '1 day')`,[id,clientId,owner,mockIdentity.grantId,mockIdentity.scopes,nonce]);
  return id;
}
it('upgrades only the exact live legacy grant while its original approval policy still validates',async()=>{
  const id=await legacyApproval();
  await expect(projectUser(request())).resolves.toMatchObject({grantId:mockIdentity.grantId});
  expect(await readProjectApproval(id,owner)).toMatchObject({status:'connected',legacyApproval:true,approvalSource:'legacy_grant'});
  await mockQuery("UPDATE auth_users SET login_verification_nonce='verified:new-login'");
  mockIdentity.grantId=randomUUID();
  await expect(projectUser(request())).resolves.toMatchObject({id:owner});
});
it('requires explicit upgrade approval for a legacy grant after its login nonce changed',async()=>{
  const id=await legacyApproval('verified:previous-login');
  await expect(projectUser(request())).rejects.toMatchObject({code:'panel_approval_required'});
  expect(await readProjectApproval(id,owner)).toMatchObject({status:'pending',legacyApproval:true});
  expect((await mockQuery('SELECT * FROM nileframe_project_consents')).rows).toHaveLength(0);
});
it('does not upgrade another legacy grant or resurrect a durable revocation tombstone',async()=>{
  await legacyApproval();mockIdentity.grantId=randomUUID();
  await expect(projectUser(request())).rejects.toMatchObject({code:'panel_approval_required'});
  const id=String((await mockQuery('SELECT id FROM nileframe_project_approvals WHERE grant_id=$1',[mockIdentity.grantId])).rows[0].id);
  await setProjectConsent(id,owner,false);
  const legacy=(await mockQuery('SELECT grant_id FROM nileframe_project_approvals WHERE dashboard_origin IS NULL')).rows[0];
  mockIdentity.grantId=String(legacy.grant_id);
  await expect(projectUser(request())).rejects.toMatchObject({code:'panel_approval_required'});
  expect((await mockQuery('SELECT approved_at FROM nileframe_project_consents')).rows[0].approved_at).toBeNull();
});
it('rejects in-place scope mutation of an existing grant instead of changing an already displayed consent request',async()=>{
  await approved();mockIdentity.scopes=['media:upload','media:metadata'];
  await expect(projectUser(request(),'media:metadata')).rejects.toMatchObject({code:'access_revoked'});
  expect((await mockQuery('SELECT scopes FROM nileframe_project_approvals')).rows[0].scopes).toEqual(['media:upload']);
});
