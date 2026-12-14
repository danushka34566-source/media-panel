/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import type { RegistrationResponseJSON, AuthenticationResponseJSON } from 'simplewebauthn-server';
import type { AppUser } from './users';
import {
  ensurePasskeyTables, beginPasskeyRegistration, finishPasskeyRegistration,
  beginPasskeyAuthentication, finishPasskeyAuthentication, getUserPasskeys,
  renamePasskey, removePasskey, limitPasskeyRequests,
} from './passkeys';

let mockDb: PGlite;
let mockTail: Promise<unknown> = Promise.resolve();
let mockVerified = true;
let mockCounter = 1;
const mockQuery = async (text: string, params?: unknown[]) => {
  const result = !params && text.includes(';') ? (await mockDb.exec(text)).at(-1)! : await mockDb.query(text,params);
  return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string,unknown[]?]) => mockQuery(...args),
  withPostgresTransaction: (callback: (client: unknown) => Promise<unknown>) => {
    const task = mockTail.catch(() => undefined).then(async () => {
      await mockDb.exec('BEGIN');
      try { const value = await callback({ query: mockQuery });await mockDb.exec('COMMIT');return value; }
      catch (error) { await mockDb.exec('ROLLBACK');throw error; }
    });
    mockTail = task;return task;
  },
}));
jest.mock('./users', () => ({ ensureAuthTables: async () => undefined }));
jest.mock('simplewebauthn-server', () => ({
  generateRegistrationOptions: jest.fn(async options => ({ ...options, challenge: randomUUID() })),
  generateAuthenticationOptions: jest.fn(async options => ({ ...options, challenge: randomUUID() })),
  verifyRegistrationResponse: jest.fn(async ({ response }) => ({ verified: true, registrationInfo: {
    userVerified: mockVerified, credential: { id: response.id, publicKey: Uint8Array.from([1,2,3]), counter: 0, transports:['internal'] },
    credentialDeviceType:'multiDevice', credentialBackedUp:true,
  } })),
  verifyAuthenticationResponse: jest.fn(async () => ({ verified: true, authenticationInfo: {
    userVerified: mockVerified, newCounter: mockCounter, credentialDeviceType:'multiDevice',credentialBackedUp:true,
  } })),
}));
const owner = randomUUID(), other = randomUUID();
const user = { id:owner,email:'owner@example.test',name:'Test User',status:'active' } as AppUser;
const rp = { origin:'https://panel.example',rpId:'panel.example',name:'Panel' };
const binding = 'fixture-browser-binding';
const response = (id = Buffer.from(randomUUID()).toString('base64url')) => ({
  id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:Buffer.from(JSON.stringify({crossOrigin:false})).toString('base64url')},
}) as RegistrationResponseJSON;
async function register(id?: string) {
  const options=await beginPasskeyRegistration(user,binding,rp);
  const attestation=response(id);
  const key=await finishPasskeyRegistration(owner,binding,rp,{challengeId:options.challengeId,response:attestation,name:'My device'});
  return { key,attestation };
}
async function authentication(credentialId:string, expectedUser?:string) {
  const start=await beginPasskeyAuthentication(binding,rp,expectedUser);
  const assertion={...response(credentialId),response:{clientDataJSON:Buffer.from('{}').toString('base64url'),
    userHandle:createHash('sha256').update(`passkey-user:${owner}`).digest('base64url')}} as AuthenticationResponseJSON;
  return { challengeId:start.challengeId,response:assertion };
}
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await mockDb.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
    ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon,authenticated;
    CREATE TABLE auth_users(id uuid PRIMARY KEY,status text);`);
  await ensurePasskeyTables();
},30000);
beforeEach(async () => {
  mockVerified=true;mockCounter=1;
  await mockDb.exec(`TRUNCATE auth_passkeys,auth_passkey_challenges,auth_passkey_limits,auth_users CASCADE;
    INSERT INTO auth_users VALUES ('${owner}','active'),('${other}','active');`);
});
afterAll(async () => { await mockTail.catch(()=>undefined);await mockDb.close(); });

it('enforces three slots under racing registrations and at the database constraint',async()=>{
  const requests=[];
  for(let i=0;i<4;i++)requests.push(await beginPasskeyRegistration(user,binding,rp));
  const results=await Promise.allSettled(requests.map(start=>finishPasskeyRegistration(owner,binding,rp,{challengeId:start.challengeId,response:response(),name:'A device'})));
  expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(3);
  expect((await getUserPasskeys(owner))).toHaveLength(3);
  await expect(beginPasskeyRegistration(user,binding,rp)).rejects.toMatchObject({status:409});
  await expect(mockQuery(`INSERT INTO auth_passkeys(id,user_id,slot,name,rp_id,credential_id,public_key,device_type)
    VALUES ($1,$2,4,'Fourth','panel.example','another-key',decode('00','hex'),'singleDevice')`,[randomUUID(),owner])).rejects.toMatchObject({code:'23514'});
});
it('binds registration to the browser, purpose, origin and current account and consumes it once',async()=>{
  const start=await beginPasskeyRegistration(user,binding,rp);const data={challengeId:start.challengeId,response:response(),name:'Phone'};
  for(const [id,token,party] of [[other,binding,rp],[owner,'other-browser',rp],[owner,binding,{...rp,origin:'https://other.example'}]] as const){
    await expect(finishPasskeyRegistration(id,token,party,data)).rejects.toMatchObject({status:400});
  }
  await expect(finishPasskeyAuthentication(binding,rp,data as unknown as Parameters<typeof finishPasskeyAuthentication>[2])).rejects.toMatchObject({status:400});
  await finishPasskeyRegistration(owner,binding,rp,data);
  await expect(finishPasskeyRegistration(owner,binding,rp,data)).rejects.toMatchObject({status:400});
});
it('rejects expired challenges, embedded origins, duplicate credentials and missing device verification',async()=>{
  const expired=await beginPasskeyRegistration(user,binding,rp);
  await mockQuery("UPDATE auth_passkey_challenges SET expires_at=now()-interval '1 second' WHERE id=$1",[expired.challengeId]);
  await expect(finishPasskeyRegistration(owner,binding,rp,{challengeId:expired.challengeId,response:response(),name:'Phone'})).rejects.toMatchObject({status:400});
  const embedded=await beginPasskeyRegistration(user,binding,rp);const bad=response();bad.response.clientDataJSON=Buffer.from('{"crossOrigin":true}').toString('base64url');
  await expect(finishPasskeyRegistration(owner,binding,rp,{challengeId:embedded.challengeId,response:bad,name:'Phone'})).rejects.toMatchObject({status:400});
  const {attestation}=await register();await expect(register(attestation.id)).rejects.toMatchObject({status:409});
  mockVerified=false;await expect(register()).rejects.toMatchObject({status:400});
  expect(await getUserPasskeys(owner)).toHaveLength(1);
});
it('authenticates discoverable credentials and records usage without disclosing public keys in the list',async()=>{
  const {attestation,key}=await register();const assertion=await authentication(attestation.id);
  await expect(finishPasskeyAuthentication(binding,rp,assertion)).resolves.toEqual({userId:owner,passkeyId:key.id});
  const listed=await getUserPasskeys(owner);expect(listed[0].lastUsedAt).not.toBeNull();
  expect(listed[0]).not.toHaveProperty('public_key');expect(listed[0]).not.toHaveProperty('credential_id');
  await expect(finishPasskeyAuthentication(binding,rp,assertion)).rejects.toMatchObject({status:400});
});
it('rejects counter replay, the wrong handle/account, revoked keys and disabled accounts',async()=>{
  const {attestation,key}=await register();
  await finishPasskeyAuthentication(binding,rp,await authentication(attestation.id));
  await expect(finishPasskeyAuthentication(binding,rp,await authentication(attestation.id))).rejects.toMatchObject({status:400});
  mockCounter=2;const wrong=await authentication(attestation.id);wrong.response.response.userHandle='another-user';
  await expect(finishPasskeyAuthentication(binding,rp,wrong)).rejects.toMatchObject({status:400});
  await mockQuery(`INSERT INTO auth_passkeys SELECT $1,$2,slot,name,rp_id,credential_id||'other',public_key,0,transports,device_type,backed_up,created_at,last_used_at FROM auth_passkeys WHERE id=$3`,[randomUUID(),other,key.id]);
  await expect(finishPasskeyAuthentication(binding,rp,await authentication(attestation.id,other))).rejects.toMatchObject({status:400});
  await mockQuery("UPDATE auth_users SET status='disabled' WHERE id=$1",[owner]);
  await expect(finishPasskeyAuthentication(binding,rp,await authentication(attestation.id))).rejects.toMatchObject({status:401});
  await mockQuery("UPDATE auth_users SET status='active' WHERE id=$1",[owner]);
  await removePasskey(owner,key.id);
  await expect(finishPasskeyAuthentication(binding,rp,await authentication(attestation.id))).rejects.toMatchObject({status:400});
});
it('permits zero counters from synced passkeys while still requiring single-use challenges',async()=>{
  const {attestation}=await register();mockCounter=0;
  await finishPasskeyAuthentication(binding,rp,await authentication(attestation.id));
  await finishPasskeyAuthentication(binding,rp,await authentication(attestation.id));
});
it('renames/removes only owned passkeys and reuses freed slots',async()=>{
  const {key}=await register();
  await expect(renamePasskey(other,key.id,'Stolen')).rejects.toMatchObject({status:404});
  await expect(removePasskey(other,key.id)).rejects.toMatchObject({status:404});
  await renamePasskey(owner,key.id,'My laptop');expect((await getUserPasskeys(owner))[0].name).toBe('My laptop');
  await removePasskey(owner,key.id);expect(await getUserPasskeys(owner)).toHaveLength(0);
  await register();expect(await getUserPasskeys(owner)).toHaveLength(1);
});
it('rate limits repeated browser ceremonies and resets an expired window',async()=>{
  for(let i=0;i<20;i++)await limitPasskeyRequests(binding);
  await expect(limitPasskeyRequests(binding)).rejects.toMatchObject({status:429});
  await mockDb.exec("UPDATE auth_passkey_limits SET expires_at=now()-interval '1 second'");
  await limitPasskeyRequests(binding);
});

it('keeps credential, challenge and browser-limit tables private under Supabase-style default grants',async()=>{
  for(const table of ['auth_passkeys','auth_passkey_challenges','auth_passkey_limits']){
    const {rows:[row]}=await mockQuery(`SELECT relrowsecurity,
      has_table_privilege('anon',$1,'SELECT') AS anonymous_read,
      has_table_privilege('authenticated',$1,'SELECT') AS browser_read
      FROM pg_class WHERE relname=$1`,[table]);
    expect(row).toEqual({relrowsecurity:true,anonymous_read:false,browser_read:false});
  }
});
