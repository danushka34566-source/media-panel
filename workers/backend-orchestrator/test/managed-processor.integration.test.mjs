import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import orchestrator from '../src/index.ts';
import { processorDeviceSchema } from '../src/device-schema.mjs';

const url = process.env.NILEFRAME_WORKER_TEST_DATABASE_URL;
test('managed processors atomically claim distinct assets and reject stale or substituted writes', { skip: !url }, async () => {
  const parsed = new URL(url);
  assert.equal(parsed.hostname, '127.0.0.1'); assert.match(parsed.pathname, /^\/nfworkers_[a-f0-9]+$/);
  const pool = new Pool({ connectionString: url });
  const originalFetch = global.fetch, deviceA = randomUUID(), deviceB = randomUUID(), owner = randomUUID();
  const env = { POSTGRES_URL: url, DISABLE_POSTGRES_SSL: '1', ORCHESTRATOR_EXECUTOR: 'panel',
    BACKEND_PROCESSOR_SHARED_SECRET: 'fixture-master', BACKEND_ORCHESTRATOR_SHARED_SECRET: 'fixture-orchestrator', R2_ACCOUNT_ID: 'fixture', R2_BUCKET: 'fixture',
    R2_ACCESS_KEY_ID: 'fixture', R2_SECRET_ACCESS_KEY: 'fixture', R2_PUBLIC_BASE_URL: 'https://media.example.test' };
  const work = [];
  const call = async (path, device, method = 'GET', body, job) => {
    const headers = new Headers({ authorization: path === '/status' ? 'Bearer fixture-orchestrator' : 'Bearer fixture-master', 'x-panel-processor-device': device, 'x-panel-managed-processor': '1' });
    if (job) headers.set('x-processor-job', job);
    if (body && !(body instanceof FormData)) { headers.set('content-type', 'application/json'); body = JSON.stringify(body); }
    return orchestrator.fetch(new Request('https://panel-orchestrator.invalid' + path, { method, headers, body }), env, { waitUntil: promise => work.push(promise) });
  };
  const completion = (photoId, base) => { const data = new FormData(); data.set('photoId', photoId); data.set('fileNameBase', base); return data; };
  try {
    await pool.query(processorDeviceSchema);
    await pool.query(`CREATE TABLE media(id text PRIMARY KEY,url text,extension text,media_type text,title text,
      created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),transcode_status text,transcode_error text,
      poster_url text,preview_url text,blur_data text,duration_seconds numeric,frame_rate numeric,media_width integer,
      media_height integer,aspect_ratio numeric);`);
    for (const [id, base] of [['sample-a', 'sample-a'], ['sample-b', 'sample-b']]) await pool.query(
      "INSERT INTO media(id,url,extension,media_type,transcode_status) VALUES($1,$2,'mp4','video','pending')", [id, `https://media.example.test/${base}.mp4`]);
    for (const id of [deviceA, deviceB]) await pool.query(`INSERT INTO nileframe_processor_devices(id,owner,credential_hash,name,expires_at)
      VALUES($1,$2,$3,'Fixture processor',now()+interval '7 hours')`, [id, owner, id]);
    global.fetch = async input => {
      const request = input instanceof Request ? input : new Request(input);
      assert.equal(request.method, 'HEAD', 'No unexpected media write or external API call');
      assert.equal(new URL(request.url).hostname, 'fixture.r2.cloudflarestorage.com');
      return new Response(null, { status: 200, headers: { 'content-length': '1024' } });
    };
    const responses = await Promise.all([call('/jobs/claim?limit=1', deviceA), call('/jobs/claim?limit=1', deviceB)]);
    for (const response of responses) assert.equal(response.status, 200, await response.clone().text());
    const claims = await Promise.all(responses.map(response => response.json()));
    assert.equal(claims[0].jobs.length, 1); assert.equal(claims[1].jobs.length, 1);
    const a = claims[0].jobs[0].photoId, b = claims[1].jobs[0].photoId; assert.notEqual(a, b);
    assert.equal((await pool.query('SELECT device_id FROM nileframe_processor_assignments WHERE media_id=$1', [a])).rows[0].device_id, deviceA);
    assert.equal((await call('/jobs/complete', deviceA, 'POST', completion(b, b), b)).status, 409);
    assert.equal((await call('/jobs/complete', deviceA, 'POST', completion(a, 'another-asset'), a)).status, 400);
    await pool.query('UPDATE nileframe_processor_assignments SET device_id=$2 WHERE media_id=$1', [a, deviceB]);
    assert.equal((await call('/jobs/heartbeat', deviceA, 'POST', { photoId: a }, a)).status, 409);
    assert.equal((await call('/jobs/fail', deviceA, 'POST', { photoId: a, transcodeError: 'fixture failure' }, a)).status, 409);
    await call('/jobs/release', deviceA, 'POST', { photoId: a }, a);
    assert.equal((await pool.query('SELECT transcode_status FROM media WHERE id=$1', [a])).rows[0].transcode_status, 'processing');
    const completed = await call('/jobs/complete', deviceB, 'POST', completion(a, a), a);
    assert.equal(completed.status, 200, await completed.clone().text());
    assert.equal((await pool.query('SELECT transcode_status FROM media WHERE id=$1', [a])).rows[0].transcode_status, 'ready');
    await call('/jobs/release', deviceB, 'POST', { photoId: b }, b);
    assert.equal((await pool.query('SELECT transcode_status FROM media WHERE id=$1', [b])).rows[0].transcode_status, 'pending');
    assert.equal((await pool.query('SELECT * FROM nileframe_processor_assignments WHERE media_id=$1', [b])).rowCount, 0);
    const reclaimed = await (await call('/jobs/claim?limit=1', deviceA)).json();
    assert.equal(reclaimed.jobs[0].photoId, b, 'Rollover must retain the same media identity');
    const status = await call('/status', deviceA);
    assert.equal(status.status, 200, await status.clone().text());
    const counts = await status.json();
    assert.equal(counts.managedPending, 0); assert.equal(counts.managedRegistrations, 0);
    await pool.query(`INSERT INTO worker_registration_status(url,file_name,status,attempt_count,copy_check_count,next_copy_check_at)
      VALUES('https://media.example.test/due-copy.mp4','due-copy.mp4','registering',3,1,now()-interval '1 second')`);
    const due = await call('/status', deviceA);
    assert.equal(due.status, 200, await due.clone().text());
    assert.equal((await due.json()).managedRegistrations, 1, 'A due copy must resume even at its allocation attempt limit');
  } finally { global.fetch = originalFetch; await Promise.allSettled(work); await pool.end(); }
});
