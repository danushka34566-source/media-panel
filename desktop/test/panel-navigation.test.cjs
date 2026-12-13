const assert = require('node:assert/strict');
const test = require('node:test');
const { panelSwitchRequest } = require('../panel-navigation.cjs');
test('only recognizes the exact secure panel switch entry point', () => {
  assert.equal(panelSwitchRequest('https://panel.example/api/v1/web/start'), 'https://panel.example');
  for (const url of ['https://panel.example/', 'http://panel.example/api/v1/web/start', 'https://evil@panel.example/api/v1/web/start',
    'https://panel.example/api/v1/web/start?action=link', 'https://panel.example/api/v1/web/start#x', 'javascript:alert(1)', 'broken']) {
    assert.equal(panelSwitchRequest(url), null, url);
  }
});
