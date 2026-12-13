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
 const create=()=>createAppSettings({safeStorage:storage,file,now:()=>clock});
 return {create,file,advance:ms=>{clock+=ms;},counter:()=>Math.floor(clock/30000)};
}
test('defaults register files, leave processing off and retain sessions; preferences persist encrypted', async t=>{
 const f=await fixture(t);const a=f.create();await a.load();
 assert.equal(a.snapshot().autoRegister,true);assert.equal(a.snapshot().processorEnabled,false);assert.equal(a.snapshot().retainSessions,true);
 await a.update({autoRegister:false,processorEnabled:true,reauthDays:7,passwordHash:'injected'});
 const b=f.create();await b.load();assert.equal(b.snapshot().autoRegister,false);assert.equal(b.snapshot().processorEnabled,true);assert.equal(b.snapshot().reauthDays,7);assert.equal(b.snapshot().lockEnabled,false);
 assert.equal((await readFile(f.file)).includes(Buffer.from('processorEnabled')),false);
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
