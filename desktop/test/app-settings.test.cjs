const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { createAppSettings, totp } = require('../app-settings.cjs');
async function fixture(t) {
 const root = await mkdtemp(join(tmpdir(),'nileframe-app-settings-'));
 t.after(() => rm(root,{recursive:true,force:true}));
 const key=randomBytes(32);
 const storage={ isAsyncEncryptionAvailable:async()=>true,
  encryptStringAsync:async text=>{const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,iv);const body=Buffer.concat([cipher.update(text),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),body]);},
  decryptStringAsync:async data=>{const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));cipher.setAuthTag(data.subarray(12,28));return {result:Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString()};},
 };
 let clock=1700000000000;
 const file=join(root,'settings.enc');
 const create=(passkeys)=>createAppSettings({safeStorage:storage,file,now:()=>clock,passkeys});
 return {create,file,advance:ms=>{clock+=ms;},counter:()=>Math.floor(clock/30000)};
}
test('defaults register files, leave processing off and retain sessions; preferences persist encrypted', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 assert.equal(a.snapshot().autoRegister,true);assert.equal(a.snapshot().processorEnabled,false);assert.equal(a.snapshot().retainSessions,true);
 assert.equal(a.snapshot().reauthDays,30);
 await a.update({autoRegister:false,processorEnabled:true,reauthDays:7,passwordHash:'injected'});
 const b=f.create();await b.load();assert.equal(b.snapshot().autoRegister,false);assert.equal(b.snapshot().processorEnabled,true);assert.equal(b.snapshot().reauthDays,7);assert.equal(b.snapshot().lockEnabled,false);
 assert.equal((await readFile(f.file)).includes(Buffer.from('processorEnabled')),false);
});

test('PIN, password and authenticator independently unlock and survive an encrypted restart', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 const setup=await a.setPin({pin:'876543',confirmPin:'876543'});assert.ok(setup.recovery);
 await assert.rejects(a.setPassword({password:'Desktop password 123',confirmPassword:'Desktop password 123'}),/incorrect/);
 const pin={method:'pin',value:'876543'};
 await a.setPassword({proof:pin,password:'Desktop password 123',confirmPassword:'Desktop password 123'});
 const auth=await a.beginAuthenticator(pin);await a.confirmAuthenticator(totp(auth.secret,f.counter()));
 assert.deepEqual(a.snapshot().methods,['authenticator','pin','password']);
 const b=f.create();await b.load();assert.equal(b.isLocked(),true);
 await b.unlock(pin);b.lock();await b.unlock({method:'password',value:'Desktop password 123'});b.lock();
 await assert.rejects(b.unlock({method:'authenticator',value:totp(auth.secret,f.counter())}),/incorrect/);
 f.advance(30000);await b.unlock({method:'authenticator',value:totp(auth.secret,f.counter())});
 assert.equal(b.isLocked(),false);
});

test('standalone authenticator issues recovery and prevents removing the last method',async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 const auth=await a.beginAuthenticator();const saved=await a.confirmAuthenticator(totp(auth.secret,f.counter()));
 assert.ok(saved.recovery);a.lock();f.advance(30000);
 await a.unlock({method:'authenticator',value:totp(auth.secret,f.counter())});f.advance(30000);
 await assert.rejects(a.removeMethod('authenticator',undefined,{method:'authenticator',value:totp(auth.secret,f.counter())}),/another unlock method/);
 assert.deepEqual(a.snapshot().methods,['authenticator']);a.lock();await a.recover(saved.recovery);assert.equal(a.snapshot().lockEnabled,false);
});

test('app passkeys are capped, take priority and only accept the native verified ceremony',async t=>{
 const f=await fixture(t);let sequence=0,selected;
 const ceremony={register:async()=>({id:'key-'+(++sequence),publicKey:'local-public-key',counter:0}),authenticate:async keys=>({id:selected ?? keys[0].id,counter:sequence++})};
 const a=f.create(ceremony);await a.load();const first=await a.addPasskey();assert.ok(first.recovery);
 const proof={method:'passkey'};await a.addPasskey(proof);await a.addPasskey(proof);
 await assert.rejects(a.addPasskey(proof),/three passkeys/);
 await a.setPin({pin:'876543',confirmPin:'876543',proof});assert.deepEqual(a.snapshot().methods,['passkey','pin']);
 assert.equal('publicKey' in a.snapshot().passkeys[0],false);
 const b=f.create(ceremony);await b.load();selected='forged-key';await assert.rejects(b.unlock(proof),/incorrect/);assert.equal(b.isLocked(),true);
 selected='key-1';await b.unlock(proof);await b.removeMethod('passkey','key-1',proof);
 assert.equal(b.snapshot().passkeys.length,2);
 selected=undefined;await b.addPasskey(proof);
 assert.equal(new Set(b.snapshot().passkeys.map(key=>key.name)).size,3);
});

test('a Windows lock event during an app passkey ceremony prevents unlock',async t=>{
 const f=await fixture(t);let release,started;
 const wait=new Promise(resolve=>started=resolve);
 const ceremony={register:async()=>({id:'local-key',publicKey:'public-key',counter:0}),authenticate:async()=>{started();return new Promise(resolve=>release=resolve);}};
 const a=f.create(ceremony);await a.load();await a.addPasskey();a.lock();
 const attempt=a.unlock({method:'passkey'});await wait;a.lock();release({id:'local-key',counter:1});
 await assert.rejects(attempt,/locked again/);assert.equal(a.isLocked(),true);
});

test('PIN validation and a shared persistent retry limit reject fallback brute forcing',async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 await assert.rejects(a.setPin({pin:'1234',confirmPin:'1234'}),/6 to 12/);
 await a.setPin({pin:'876543',confirmPin:'876543'});a.lock();
 for(let i=0;i<5;i++)await assert.rejects(a.unlock({method:i%2?'password':'pin',value:'wrong'}),/incorrect/);
 const b=f.create();await b.load();await assert.rejects(b.unlock({method:'pin',value:'876543'}),/wait/);
 f.advance(1001);await b.unlock({method:'pin',value:'876543'});assert.equal(b.isLocked(),false);
});
test('lock restores on restart and cannot be bypassed by preference changes or a wrong password', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 const setup=await a.setPassword({password:'Desktop password 123',confirmPassword:'Desktop password 123'});
 assert.ok(setup.recovery);assert.equal('passwordHash' in a.snapshot(),false);
 const b=f.create();await b.load();assert.equal(b.isLocked(),true);
 await assert.rejects(b.update({lockOnLaunch:false}),/Unlock/);
 await assert.rejects(b.unlock('wrong'),/incorrect/);assert.equal(b.isLocked(),true);
 await b.unlock('Desktop password 123');assert.equal(b.isLocked(),false);
 b.lock();await b.recover(setup.recovery);assert.equal(b.snapshot().lockEnabled,false);
 await assert.rejects(b.recover(setup.recovery),/incorrect/);
});
test('authenticator is local, confirmed before use, requires password too and rejects replay', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 await a.setPassword({password:'Desktop password 123',confirmPassword:'Desktop password 123'});
 const setup=await a.beginAuthenticator('Desktop password 123');
 assert.equal(a.snapshot().authenticatorEnabled,false);
 await assert.rejects(a.confirmAuthenticator('invalid'),/six-digit/);
 await a.confirmAuthenticator(totp(setup.secret,f.counter()));
 assert.equal(a.snapshot().authenticatorEnabled,true);assert.equal('totpSecret' in a.snapshot(),false);
 a.lock();await assert.rejects(a.unlock('Desktop password 123',totp(setup.secret,f.counter())),/incorrect/);
 f.advance(30000);await assert.rejects(a.unlock('wrong',totp(setup.secret,f.counter())),/incorrect/);
 await a.unlock('Desktop password 123',totp(setup.secret,f.counter()));assert.equal(a.isLocked(),false);
});
test('failed unlock cooldown survives restart and expires without losing the session preferences', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();await a.setPassword({password:'Desktop password 123',confirmPassword:'Desktop password 123'});a.lock();
 for(let i=0;i<5;i++)await assert.rejects(a.unlock('wrong'),/incorrect/);
 const b=f.create();await b.load();await assert.rejects(b.unlock('Desktop password 123'),/wait/);
 f.advance(1001);await b.unlock('Desktop password 123');assert.equal(b.isLocked(),false);assert.equal(b.snapshot().retainSessions,true);
});
test('overlapping settings updates are serialized without losing choices or corrupting the file', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 await Promise.all([a.update({reauthDays:7}),a.update({autoRegister:false}),a.update({retainSessions:false})]);
 await a.flush();const b=f.create();await b.load();
 assert.equal(b.snapshot().reauthDays,7);assert.equal(b.snapshot().autoRegister,false);assert.equal(b.snapshot().retainSessions,false);
});
test('a queued unlock cannot reopen the app after a new Windows lock event', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();await a.setPassword({password:'Desktop password 123',confirmPassword:'Desktop password 123'});a.lock();
 const unlocking=a.unlock('Desktop password 123');a.lock();
 await assert.rejects(unlocking,/locked again/);assert.equal(a.isLocked(),true);
});
