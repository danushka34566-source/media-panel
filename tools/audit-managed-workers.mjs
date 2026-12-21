import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile, unlink, copyFile, symlink, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const { Pool } = require('pg');
const folder = join(root, 'scratch', 'managed-worker-audit-' + randomUUID());
const bin = process.env.NILEFRAME_TEST_PG_BIN || '';
const cluster = join(folder, 'pg');
await mkdir(folder, { recursive: true });
const probe = createServer().listen(0, '127.0.0.1'); await once(probe, 'listening');
const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
const password = randomBytes(32).toString('base64url'), passwordFile = join(folder, 'password');
const database = 'nfworkers_' + randomUUID().replaceAll('-', '');
const connectionString = `postgres://sample:${password}@127.0.0.1:${port}/${database}?sslmode=disable`;
let started = false;
async function run(command, args, options = {}) {
  const child = spawn(command, args, { cwd: root, windowsHide: true, stdio: 'pipe', ...options });
  let output = ''; child.stdout?.on('data', chunk => { output += chunk; }); child.stderr?.on('data', chunk => { output += chunk; });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  return { code, output };
}
async function pg(name, args) {
  const result = await run(bin ? join(bin, name + (process.platform === 'win32' ? '.exe' : '')) : name, args,
    name === 'pg_ctl' ? { stdio: 'ignore' } : {});
  assert.equal(result.code, 0, `${name} failed. Inspect the disposable cluster log.`);
}
try {
  await writeFile(passwordFile, password + '\n', { mode: 0o600, flag: 'wx' });
  try { await pg('initdb', ['-D', cluster, '-U', 'sample', '--auth=scram-sha-256', '--pwfile=' + passwordFile, '-E', 'UTF8', '--locale=C', '--no-sync']); }
  finally { await unlink(passwordFile); }
  await pg('pg_ctl', ['-D', cluster, '-o', `-h 127.0.0.1 -p ${port} -c shared_buffers=16MB -c max_connections=40`, '-l', join(folder, 'postgres.log'), '-w', 'start']);
  started = true;
  const admin = new Pool({ connectionString: connectionString.replace('/' + database + '?', '/postgres?') });
  try { await admin.query(`CREATE DATABASE ${database}`); } finally { await admin.end(); }
  const args = ['exec', 'jest', 'src/processing/github/pool.test.ts', 'src/processing/github/policy.test.ts', '--runInBand'];
  const result = await run(process.platform === 'win32' ? 'cmd.exe' : 'pnpm', process.platform === 'win32' ? ['/d', '/c', 'pnpm ' + args.join(' ')] : args,
    { env: { ...process.env, NILEFRAME_WORKER_TEST_DATABASE_URL: connectionString } });
  await writeFile(join(folder, 'tests.log'), result.output);
  console.log(result.output); assert.equal(result.code, 0);
  const processingDatabase = 'nfworkers_' + randomUUID().replaceAll('-', '');
  const processingAdmin = new Pool({ connectionString: connectionString.replace('/' + database + '?', '/postgres?') });
  try { await processingAdmin.query(`CREATE DATABASE ${processingDatabase}`); } finally { await processingAdmin.end(); }
  const processingUrl = connectionString.replace('/' + database + '?', '/' + processingDatabase + '?');
  const processing = await run(process.execPath, ['--experimental-strip-types', '--test', 'workers/backend-orchestrator/test/managed-processor.integration.test.mjs'],
    { env: { ...process.env, NILEFRAME_WORKER_TEST_DATABASE_URL: processingUrl } });
  await writeFile(join(folder, 'processing.log'), processing.output);
  console.log(processing.output); assert.equal(processing.code, 0);
  if (process.argv.includes('--build')) {
    const snapshot = join(folder, 'project'); await mkdir(snapshot);
    const files = await run('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z']);
    assert.equal(files.code, 0);
    for (const file of files.output.split('\0').filter(Boolean)) {
      if (/(^|\/)(?:\.env(?:\..*)?|\.worker-[^/]*|scratch|node_modules|\.next)(?:\/|$)/.test(file)) continue;
      await mkdir(dirname(join(snapshot, file)), { recursive: true }); await copyFile(join(root, file), join(snapshot, file));
    }
    await symlink(join(root, 'node_modules'), join(snapshot, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    // Dependencies remain in the real checkout. Widen only this disposable
    // snapshot's resolver root so Turbopack can follow that node_modules link.
    const config = join(snapshot, 'next.config.ts');
    await writeFile(config, (await readFile(config, 'utf8')).replace('root: __dirname,', `root: ${JSON.stringify(root)},`));
    const buildDatabase = 'nfworkers_' + randomUUID().replaceAll('-', '');
    const admin = new Pool({ connectionString: connectionString.replace('/' + database + '?', '/postgres?') });
    try { await admin.query(`CREATE DATABASE ${buildDatabase}`); } finally { await admin.end(); }
    const buildUrl = connectionString.replace('/' + database + '?', '/' + buildDatabase + '?');
    const env = Object.fromEntries(['SystemRoot','WINDIR','PATH','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','ComSpec','ProgramFiles','ProgramFiles(x86)','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS']
      .filter(key => process.env[key]).map(key => [key, process.env[key]]));
    Object.assign(env, { DATABASE_URL: buildUrl, POSTGRES_URL: buildUrl, DISABLE_POSTGRES_SSL: '1',
      AUTH_SECRET: randomBytes(48).toString('base64url'), NEXT_PUBLIC_DOMAIN: 'http://localhost:3000',
      NILEFRAME_GITHUB_SCHEDULER: '0', MEDIA_PANEL_BUILD_WORKERS: '1', NEXT_TELEMETRY_DISABLED: '1' });
    const built = await run(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'build'], { cwd: snapshot, env });
    const safeOutput = built.output.replaceAll(password, '[redacted]');
    await writeFile(join(folder, 'build.log'), safeOutput); console.log(safeOutput.slice(-12000)); assert.equal(built.code, 0);
    console.log('Production build passed with a disposable database and no deployment credentials.');
  }
  console.log('Real PostgreSQL worker reservation and reconciliation audit passed.');
} finally { if (started) await pg('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']); }
