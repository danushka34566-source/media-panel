import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import WorkersConsole from './src/admin/workers/WorkersConsole';
createRoot(document.getElementById('app')).render(<WorkersConsole configuration={<p>Processing configuration fixture</p>} />);`,
  resolveDir: root, loader: 'tsx' }, bundle: true, write: false, platform: 'browser', jsx: 'automatic',
  tsconfig: join(root, 'tsconfig.json'), plugins: [{ name: 'queue-fixture', setup(builder) {
    builder.onResolve({ filter: /\.\.\/stats\/BackendStats$/ }, () => ({ path: 'queue', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `import React from 'react';export default function Queue(){return React.createElement('section',{'aria-label':'Queue fixture'},'Queue fixture');}`, resolveDir: root }));
  } }] });
const css = await postcss([tailwind({ base: root })]).process(await readFile(join(root, 'tailwind.css'), 'utf8'), { from: join(root, 'tailwind.css') });
const now = new Date().toISOString(), requests = [];
const account = { id: '22', login: 'fixture-administrator-account', enabled: true, worker_limit: 2, error: null,
  checked_at: now, provision_state: 'ready', discovery_page: 1, backoff_until: null };
const repository = { id: '11', account_id: '22', full_name: account.login + '/a-long-renamed-nileframe-copy-with-a-clear-processing-purpose',
  enabled: true, ready_sha: 'a'.repeat(40) };
const inventory = { oauthConfigured: true, accounts: [account], repositories: [repository], runs: [
  { id: '11111111-1111-4111-8111-111111111111', account_id: '22', repository_name: repository.full_name, state: 'in_progress',
    url: 'https://github.com/fixture/nileframe/actions/runs/123', github_run_id: '123', touched_at: now, busy: true, conclusion: null, created_at: now },
  { id: '22222222-2222-4222-8222-222222222222', account_id: '22', repository_name: repository.full_name, state: 'uncertain',
    url: null, busy: false, conclusion: null, created_at: now },
] };
let failRead = false;
const server = createServer(async (req, res) => {
  if (req.url === '/bundle.js') { res.setHeader('content-type', 'text/javascript'); return res.end(bundle.outputFiles[0].text); }
  if (req.url === '/style.css') { res.setHeader('content-type', 'text/css'); return res.end(css.css); }
  if (req.url === '/api/workers') {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST') {
      let body = ''; for await (const chunk of req) body += chunk;
      const data = JSON.parse(body); requests.push(data);
      if (data.action === 'disconnect') { res.statusCode = 409; return res.end(JSON.stringify({ error: 'Disable this account and wait for its active runs to finish.' })); }
      if (data.action === 'configure') { account.worker_limit = data.limit; account.enabled = data.enabled; }
    } else if (failRead) { res.statusCode = 503; return res.end(JSON.stringify({ error: 'Temporary inventory outage' })); }
    return res.end(JSON.stringify(inventory));
  }
  res.setHeader('content-type', 'text/html');
  res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body style="display:block;margin:0"><main id="app" style="max-width:1200px;margin:0 auto;padding:16px"></main><script src="/bundle.js"></script></body></html>');
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin);
  await page.getByRole('tab', { name: 'Accounts' }).click();
  await page.getByRole('heading', { name: account.login }).waitFor();
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 950 });
    await page.waitForTimeout(250);
    if (await page.evaluate(() => document.documentElement.scrollWidth) !== width) console.log(await page.evaluate(() =>
      [...document.querySelectorAll('body *')].filter(element => element.getBoundingClientRect().right > innerWidth)
        .map(element => ({ tag: element.tagName, slot: element.getAttribute('data-slot'), class: element.className,
          width: element.getBoundingClientRect().width, text: element.textContent.slice(0, 90) })).slice(-12)));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `Workers overflow at ${width}px`);
  }
  assert.equal(requests.length, 0, 'Browsing or refreshing inventory must not dispatch workflows');
  const limit = page.getByRole('spinbutton', { name: account.login + ' maximum workers' });
  await limit.fill('6'); assert.equal(await page.getByRole('button', { name: 'Save limit', exact: true }).isDisabled(), true);
  await limit.fill('3'); await page.getByRole('button', { name: 'Save limit', exact: true }).click();
  await page.getByText('Worker settings updated.', { exact: true }).waitFor();
  assert.equal(requests.at(-1).limit, 3);
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Keep current setup' }).click();
  assert.equal(requests.length, 1, 'Dismissal must not disconnect an account');
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByRole('dialog').getByRole('alert').getByText('Disable this account and wait for its active runs to finish.').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Keep current setup' }).click();
  failRead = true; await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByText('Temporary inventory outage', { exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: account.login }).isVisible(), true, 'Transient failure must preserve cards');
  await page.getByRole('tab', { name: 'Configuration', exact: true }).click();
  await page.getByText('Processing configuration fixture').waitFor();
  await page.getByRole('tab', { name: 'Accounts', exact: true }).click();
  failRead = false;
  await page.getByRole('button', { name: 'Reconcile runs', exact: true }).click();
  await page.getByText('Worker settings updated.', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 950 });
  await mkdir(join(root, 'scratch', 'workers-ui'), { recursive: true });
  await page.screenshot({ path: join(root, 'scratch', 'workers-ui', 'workers-390.png'), fullPage: true });
  assert.deepEqual(errors, []);
  console.log('Workers UI passed five viewport widths, limit validation, safe confirmation, retained cards after API failure and configuration navigation. No workflows were dispatched.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
