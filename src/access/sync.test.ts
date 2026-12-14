/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { syncAccessMembership } from './sync';

let mockDb:PGlite;
let mockMethods:unknown;
let mockSnapshot: { members:{methods:string[]}[]; revision:string };
let mockTail:Promise<unknown>=Promise.resolve();
const mockQuery=async(text:string,params?:unknown[])=>{
  const result=!params&&text.includes(';')?(await mockDb.exec(text)).at(-1)!:await mockDb.query(text,params);
  return {rows:result.rows.map((row:any)=>({...row,...('revision' in row?{revision:String(row.revision)}:{})})),rowCount:result.rows.length||result.affectedRows||0};
};
jest.mock('@/platforms/postgres',()=>({
  withPostgresTransaction:(callback:(client:unknown)=>Promise<unknown>)=>{
    const task=mockTail.catch(()=>undefined).then(async()=>{await mockDb.exec('BEGIN');try{const value=await callback({query:mockQuery});await mockDb.exec('COMMIT');return value;}catch(error){await mockDb.exec('ROLLBACK');throw error;}});
    mockTail=task;return task;
  },
}));
jest.mock('@/auth/users',()=>({ensureAuthTables:async()=>undefined}));
jest.mock('@/auth/passkeys',()=>({ensurePasskeyTables:async()=>undefined}));
jest.mock('@/auth/site-access',()=>({getSiteAccessSettingsForAuthorization:async()=>({loginVerificationRequired:true})}));
jest.mock('./config',()=>({getAccessBootstrapConfig:()=>null}));
jest.mock('./enrollment',()=>({getAccessConfig:async()=>({installationId:'panel',panel:'https://panel.example',dashboard:'https://dashboard.example'})}));
jest.mock('./settings',()=>({ensureConnectorSettingsTable:async()=>undefined,getConnectorSettings:async()=>({syncEnabled:true})}));
jest.mock('./request',()=>({
  readConnectorEnrollment:async()=>({enabled:true,authMethods:mockMethods}),
  accessRequest:async(_config:unknown,_endpoint:unknown,snapshot:typeof mockSnapshot)=>{
    mockSnapshot=snapshot;
    const allowed=['Password','Email',...(Array.isArray(mockMethods)&&mockMethods.includes('Passkey')?['Passkey']:[])];
    const valid=snapshot.members.every(member=>member.methods.every(method=>allowed.includes(method)));
    return new Response(JSON.stringify({ok:valid,revision:snapshot.revision}),{status:valid?200:400});
  },
}));
beforeAll(async()=>{
  mockDb=new(globalThis as unknown as {PGliteTest:typeof PGlite}).PGliteTest();
  await mockDb.exec(`CREATE TABLE auth_users(id uuid PRIMARY KEY,name text,first_name text,last_name text,username text,email text,email_verified boolean,role text,status text,google_linked boolean,google_sub text,password_hash text,mobile_verified boolean,totp_enabled boolean,two_factor_enabled boolean);
    CREATE TABLE auth_passkeys(user_id uuid,public_key text);`);
  const id=randomUUID();
  await mockDb.query(`INSERT INTO auth_users VALUES($1,'Test User','Test','User','test','test@example.test',true,'admin','active',false,null,'fixture',false,false,false)`,[id]);
  await mockDb.query("INSERT INTO auth_passkeys VALUES($1,'fixture-public-key')",[id]);
},30000);
afterAll(async()=>{await mockTail.catch(()=>undefined);await mockDb.close();});
it.each([undefined,[],['Password','Email'],'malformed'])('preserves sync with legacy/unknown method capabilities %j',async methods=>{
  mockMethods=methods;
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockSnapshot.members[0].methods).toEqual(['Password','Email']);
});
it('syncs only the passkey method label after the dashboard advertises support',async()=>{
  mockMethods=['Password','Email','Passkey'];
  await expect(syncAccessMembership()).resolves.toBe('synced');
  expect(mockSnapshot.members[0].methods).toEqual(['Password','Email','Passkey']);
  expect(JSON.stringify(mockSnapshot)).not.toContain('fixture-public-key');
  expect(JSON.stringify(mockSnapshot)).not.toContain('public_key');
});
