const { test } = require('node:test');
const assert = require('node:assert/strict');
const { panelPosition, restoredPosition } = require('../panel-state.cjs');
const origin = 'https://panel.example';
const entry = { id: 'panel-a', origin };
const saved = { ...entry, accountId: 'local-user', position: { path: '/grid?sort=uploaded#media', x: 0, y: 725 } };
const handoff = { nextPath: '/', reusedSession: true, accountId: 'local-user' };

test('restores position only after a verified reused session for the exact panel and account', () => {
  assert.deepEqual(restoredPosition(saved,entry,handoff),saved.position);
  for (const change of [{reusedSession:false},{reusedSession:undefined},{accountId:'other'},{nextPath:'/verify-login'}]) {
    assert.equal(restoredPosition(saved,entry,{...handoff,...change}),undefined);
  }
  assert.equal(restoredPosition(saved,{...entry,origin:'https://other.example'},handoff),undefined);
  assert.equal(restoredPosition(saved,{...entry,id:'panel-b'},handoff),undefined);
});

test('does not restore authentication, API, external, malformed or unbounded positions', () => {
  for (const path of ['/sign-in?callbackUrl=/admin','/api/v1/web/start','/%61pi/v1/uploads','/setup','/verify-login','//other.example/','/\\other.example','https://other.example/','/%','/sign-out','/password-reset']) {
    assert.equal(panelPosition({path,x:0,y:20},origin),undefined,path);
  }
  for (const y of [-1,NaN,Infinity,10_000_001]) assert.equal(panelPosition({path:'/',x:0,y},origin),undefined);
  assert.deepEqual(panelPosition({path:'/album/favorites',x:0,y:240.6},origin),{path:'/album/favorites',x:0,y:241});
});
