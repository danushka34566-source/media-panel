const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const storage = require('../storage-transfer.cjs');

async function until(check) {
  for (let i=0;i<500;i++) { if (check()) return; await delay(10); }
  throw new Error('Upload did not reach the expected state.');
}
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(),'nileframe-editing-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const files = [path.join(root,'First.mp4'),path.join(root,'Second.mp4')];
  await Promise.all(files.map(file => writeFile(file,'abcdef')));
  let release;
  const blocked = new Promise(resolve => { release=resolve; });
  const transfers = [];
  t.mock.method(storage,'putPart',async (_grant,_bytes,_checksum,onProgress) => {
    transfers.push(true); onProgress?.(3); await blocked; return 'receipt';
  });
  delete require.cache[require.resolve('../upload-queue.cjs')];
  const { createQueue } = require('../upload-queue.cjs');
  const states = new Map();
  const auto = [];
  const connection = {id:randomUUID(),origin:'https://panel.test',name:'Panel',subject:'subject',accountId:randomUUID(),draftDetails:true};
  const queue = createQueue({app:{getPath:()=>root},safeStorage:{isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>Buffer.from(value),decryptStringAsync:async value=>({result:value.toString()})},
    currentSubject:()=>connection.subject,publish:()=>undefined,selectedProcessor:()=>undefined,
    onRegistered:async id=>{auto.push(id);await queue.consumeAutoEdit(id);},
    requestPanel:async (_connection,route,method,input)=>{
      if(route==='/uploads') {
        const previous=states.get(input.id);
        if(previous) { assert.deepEqual(previous.input,input); return previous.plan; }
        const plan={id:input.id,status:'pending',revision:0,assets:[{name:'source',bytes:6,parts:1,partSize:6}]};
        states.set(input.id,{input,plan});return plan;
      }
      if(route.endsWith('/parts'))return{size:6};
      if(route.endsWith('/registration'))return{mediaId:'media'+states.size,processing:true};
    },
  });
  return {queue,attached:queue.attach(connection),files,release,transfers,states,auto,root};
}

test('edits any queued batch item without transferring its bytes or changing the original upload request', async t=>{
  const f=await fixture(t);
  await f.queue.enqueue(f.attached,f.files,{});
  await until(()=>f.transfers.length===1);
  const jobs=f.queue.snapshot();
  assert.equal(jobs.length,2);assert.equal(jobs[0].batchId,jobs[1].batchId);
  assert.ok(jobs.every(job=>job.editable));
  const second=await f.queue.editor(jobs[1].id);
  assert.equal(second.autoEdit,false);assert.equal(second.state.id,jobs[1].id);
  assert.equal(f.transfers.length,1);
  assert.equal(f.states.get(jobs[1].id).input.originalName,'Second.mp4');
  f.release();await until(()=>f.queue.snapshot().every(job=>Boolean(job.mediaId)));
  assert.deepEqual(f.auto,[]);
});

test('opens only a single selected video after registration and durably consumes automatic navigation',async t=>{
  const f=await fixture(t);await f.queue.enqueue(f.attached,[f.files[0]],{});
  await until(()=>f.transfers.length===1);assert.equal(f.auto.length,0);
  const job=f.queue.snapshot()[0];assert.equal((await f.queue.editor(job.id)).autoEdit,true);
  f.release();await until(()=>f.auto.length===1);
  assert.equal(f.auto[0],job.id);assert.equal(f.queue.snapshot()[0].progress,100);
});

test('folder selection and transfer-only queues never request automatic editing or registration',async t=>{
  const f=await fixture(t);await f.queue.enqueue(f.attached,[f.root],{folders:true,autoRegister:false});
  f.release();await until(()=>f.queue.snapshot().every(job=>job.status==='Awaiting registration'));
  assert.deepEqual(f.auto,[]);assert.ok(f.queue.snapshot().every(job=>!job.mediaId));
});

test('a disconnected or replaced account cannot open another account upload draft',async t=>{
  const f=await fixture(t);await f.queue.enqueue(f.attached,[f.files[0]],{});
  await until(()=>f.transfers.length===1);
  const id=f.queue.snapshot()[0].id;f.queue.detach();
  await assert.rejects(f.queue.editor(id),/Reconnect/);
  f.release();await until(()=>f.queue.snapshot()[0].status==='Paused');
});

test('finishes a confirmed remote upload after a lost completion reply even if the original file was removed',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'nileframe-upload-completed-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=path.join(root,'Uploaded.mp4');await writeFile(file,'abcdef');
  t.mock.method(storage,'putPart',async()=> 'receipt');
  delete require.cache[require.resolve('../upload-queue.cjs')];
  const {createQueue}=require('../upload-queue.cjs');let uploaded=false;let registrations=0;
  const queue=createQueue({app:{getPath:()=>root},safeStorage:{isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>Buffer.from(value)},currentSubject:()=> 'user',publish:()=>undefined,
    selectedProcessor:()=>undefined,requestPanel:async(_connection,route)=>{
      if(route==='/uploads')return {status:uploaded?'uploaded':'pending',assets:[{name:'source',bytes:6,parts:1,partSize:6}]};
      if(route.endsWith('/parts'))return {size:6};
      if(route.endsWith('/completion')){uploaded=true;throw new Error('Completion response was lost');}
      if(route.endsWith('/registration')){registrations++;return {mediaId:'completed',processing:true};}
    },
  });
  await queue.enqueue(queue.attach({id:'panel',origin:'https://panel.test',subject:'user',accountId:'admin',name:'Panel'}),[file],{});
  await until(()=>queue.snapshot()[0].status==='Paused');
  await rm(file);await queue.retry(queue.snapshot()[0].id);
  await until(()=>Boolean(queue.snapshot()[0].mediaId));
  assert.equal(registrations,1);assert.equal(queue.snapshot()[0].mediaId,'completed');
});
