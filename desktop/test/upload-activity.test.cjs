const test = require('node:test');
const assert = require('node:assert/strict');
const { createUploadActivity } = require('../upload-activity.cjs');

function fixture() {
  let permitted = true;
  const connection = { subject:'directory-user',id:'panel',origin:'https://panel.test',accountId:'account',name:'Library' };
  let local = [{id:'native',name:'Native.mp4',panel:'Library',panelId:connection.id,origin:connection.origin,
    accountId:connection.accountId,status:'Transferring',progress:40,bytes:100,createdAt:Date.now()}];
  let entries = [{id:'web',source:'browser',name:'Web.mp4',status:'Transferring',progress:60},
    {id:'native',source:'desktop',name:'Native.mp4',status:'Transferring',progress:20}];
  const calls=[];
  let response;
  const queue={snapshot:()=>local,connections:()=>[connection],isAttached:c=>c===connection&&permitted};
  const requestPanel=async(c,path,method,data)=>{
    calls.push({c,path,method,data});
    if(response)return response(c,path,method,data);
    return {accountId:c.accountId,entries};
  };
  const feed=createUploadActivity({queue,requestPanel,allowed:()=>permitted,publish:()=>{}});
  return {feed,connection,calls,queue,setAllowed:value=>{permitted=value;},setEntries:value=>{entries=value;},
    setResponse:value=>{response=value;},setLocal:value=>{local=value;}};
}
test('merges website and native activity once and keeps remote uploads read-only in both registration modes',async()=>{
  const f=fixture();await f.feed.refresh();
  const jobs=f.feed.snapshot();
  assert.equal(jobs.length,2);
  assert.equal(jobs[0].local,true);
  assert.equal(jobs[0].progress,40);
  assert.equal(jobs[1].local,false);
  assert.equal(jobs[1].remoteId,'web');
  assert.equal(jobs[1].editable,false);
  assert.ok(f.calls.every(call=>call.method==='GET'));
});
test('drops revoked scopes and late responses after sign-out or account changes',async()=>{
  const f=fixture();let finish;
  f.setResponse(()=>new Promise(resolve=>{finish=resolve;}));
  const request=f.feed.refresh();
  assert.equal(f.feed.refresh(),request);
  f.setAllowed(false);finish({accountId:'account',entries:[{id:'secret',source:'browser',name:'Secret.mp4',status:'Published'}]});
  await request;
  assert.equal(f.feed.snapshot().some(x=>x.remoteId==='secret'),false);
  f.setAllowed(true);
  f.setResponse(()=>({accountId:'different',entries:[{id:'foreign',source:'browser',name:'Foreign.mp4',status:'Published'}]}));
  await f.feed.refresh();
  assert.equal(f.feed.snapshot().length,1);
});
test('retains transient network snapshots, clears expired sessions and reauthorizes only on a confirmed connection',async()=>{
  const f=fixture();await f.feed.refresh();
  f.setResponse(()=>{throw new Error('offline');});await f.feed.refresh();
  assert.equal(f.feed.snapshot().length,2);
  f.setResponse(()=>{throw Object.assign(new Error('expired'),{status:401});});await f.feed.refresh();
  assert.equal(f.feed.snapshot().length,1);
  f.setResponse(()=>({accountId:'account',entries:[{id:'web',source:'browser',name:'Web',status:'Uploaded'}]}));
  await f.feed.refresh();assert.equal(f.feed.snapshot().length,1);
  f.feed.confirm(f.connection);await f.feed.refresh();assert.equal(f.feed.snapshot().length,2);
});
test('reports native progress without registration calls, never fails uploads and does not resurrect cleared jobs',async()=>{
  const f=fixture();await f.feed.refresh();await f.feed.report();
  assert.equal(f.calls.find(x=>x.method==='POST').data.entries[0].source,'desktop');
  assert.ok(f.calls.every(x=>x.path==='/uploads/activity'));
  f.setResponse(()=>{throw new Error('offline');});await f.feed.report();
  const native=f.feed.snapshot()[0];f.setLocal([]);await f.feed.dismiss(native);
  assert.equal(f.feed.snapshot().some(x=>x.remoteId==='native'),false);
});
test('does not accept panel-supplied paths, local actions or unsafe media IDs',async()=>{
  const f=fixture();f.setEntries([{id:'web',source:'browser',name:'Clip',status:'Paused',mediaId:'../settings',
    editable:true,local:true,path:'C:\\secret',progress:900,processorStatus:'unknown'}]);
  await f.feed.refresh();const remote=f.feed.snapshot().find(x=>x.local===false);
  assert.equal(remote.editable,false);assert.equal(remote.path,undefined);assert.equal(remote.mediaId,undefined);
  assert.equal(remote.progress,100);assert.equal(remote.processorStatus,undefined);
});
test('refreshes authoritative processing status without modifying the native transfer queue',async()=>{
  const f=fixture();
  const job={...f.queue.snapshot()[0],status:'Sent to video processor',mediaId:'media1',processorStatus:'pending'};
  f.setLocal([job]);f.setEntries([{id:'native',source:'desktop',name:'Native.mp4',status:'Published',mediaId:'media1',processorStatus:'ready'}]);
  await f.feed.refresh();assert.equal(f.feed.snapshot()[0].processorStatus,'ready');
  assert.equal(f.queue.snapshot()[0].processorStatus,'pending');
});
test('rotates bounded discovery batches so later connected panels are never omitted',async()=>{
  const connections=Array.from({length:20},(_,index)=>({subject:'owner',id:'panel'+index,origin:'https://panel'+index+'.test',accountId:'account'+index,name:'Panel '+index}));
  const seen=new Set();
  const feed=createUploadActivity({queue:{snapshot:()=>[],connections:()=>connections,isAttached:c=>connections.includes(c)},allowed:()=>true,publish:()=>{},
    requestPanel:async c=>{seen.add(c.id);return {accountId:c.accountId,entries:[{id:'same-id',source:'browser',name:'File',status:'Uploaded'}]};}});
  await feed.refresh();assert.equal(seen.size,16);await feed.refresh();assert.equal(seen.size,20);
  assert.equal(feed.snapshot().length,20);assert.equal(new Set(feed.snapshot().map(x=>x.id)).size,20);
});
