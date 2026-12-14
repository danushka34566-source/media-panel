const assert = require('node:assert/strict');
const { test } = require('node:test');
const { panelSessionState, switchablePanel } = require('../panel-navigation.cjs');
const response = (body,status=200) => ({ ok: status>=200&&status<300, status, json: async () => body });
const target = { id:'92e4df40-ad7a-4bd6-b996-daa27b2cd5a9',name:'Panel B',origin:'https://b.example',role:'user',current:false };

test('reads only the target panel session and keeps its verified account', async () => {
  const requests=[];
  const state=await panelSessionState({fetch:async(url,options)=>{requests.push({url,options});return response({user:{id:'local-b',status:'active',twoFactorPending:false}});}},target.origin);
  assert.deepEqual(state,{nextPath:'/',reusedSession:true,accountId:'local-b'});
  assert.equal(requests[0].url,'https://b.example/api/auth/state');assert.equal(requests[0].options.credentials,'include');
  assert.equal(requests[0].options.headers,undefined);
});
test('expired sessions use panel sign-in and pending sessions use local verification', async () => {
  assert.equal((await panelSessionState({fetch:async()=>response(null)},target.origin)).nextPath,'/sign-in');
  assert.equal((await panelSessionState({fetch:async()=>response(null,401)},target.origin)).nextPath,'/sign-in');
  assert.equal((await panelSessionState({fetch:async()=>response({user:{id:'b',status:'active',twoFactorPending:true}})},target.origin)).nextPath,'/verify-login');
});
test('outages and malformed sessions do not masquerade as logout', async () => {
  for(const result of [response({},503),response({}),response({user:{id:'b',status:'active'}})]){
    await assert.rejects(()=>panelSessionState({fetch:async()=>result},target.origin));
  }
});
test('validates current linked destinations and sends no dashboard authorization header', async () => {
  let request;
  const result=await switchablePanel({origin:'https://a.example',session:{fetch:async(url,options)=>{request={url,options};return response({status:'ready',panels:[target]});}}},target.origin);
  assert.deepEqual(result,{id:target.id,name:target.name,origin:target.origin,role:'user',requiresLink:false});
  assert.equal(request.url,'https://a.example/api/v1/web/panels?includePanels=1');assert.equal(request.options.headers,undefined);
  for(const panel of [{...target,current:true},{...target,id:'invalid'},{...target,role:'operator'},null]){
    await assert.rejects(()=>switchablePanel({origin:'https://a.example',session:{fetch:async()=>response({status:'ready',panels:[panel]})}},target.origin));
  }
});
test('rejects revoked links and a source session needing sign-in', async () => {
  for(const result of [response({status:'ready',panels:[]}),response({},401),response({},503)]){
    await assert.rejects(()=>switchablePanel({origin:'https://a.example',session:{fetch:async()=>result}},target.origin));
  }
});
