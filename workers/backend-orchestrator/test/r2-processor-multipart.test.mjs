import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldRetryInterruptedJob, uploadR2VideoParts } from '../src/index.ts';

const env = {
  R2_ACCOUNT_ID: 'fixture-account',
  R2_BUCKET: 'fixture-library',
  R2_ACCESS_KEY_ID: 'fixture-key',
  R2_SECRET_ACCESS_KEY: 'fixture-secret',
};
const key = 'desktop/job/fixture clip.mp4';
const uploadId = 'fixture+id/part=&';

test('starts, signs parts, completes, and aborts an R2 video multipart upload', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async request => {
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://fixture-account.r2.cloudflarestorage.com');
    assert.equal(url.pathname, '/fixture-library/desktop/job/fixture%20clip.mp4');
    assert.match(request.headers.get('authorization') ?? '', /^AWS4-HMAC-SHA256 /);
    requests.push([request.method, url.searchParams]);
    if (url.searchParams.has('uploads')) {
      assert.equal(request.headers.get('content-type'), 'video/mp4');
      return new Response('<InitiateMultipartUploadResult><UploadId>fixture+id/part=&amp;</UploadId></InitiateMultipartUploadResult>');
    }
    assert.equal(url.searchParams.get('uploadId'), uploadId);
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    assert.equal(request.headers.get('content-type'), 'application/xml');
    assert.equal(await request.text(), '<CompleteMultipartUpload>' +
      '<Part><PartNumber>1</PartNumber><ETag>"first"</ETag></Part>' +
      '<Part><PartNumber>2</PartNumber><ETag>"second"</ETag></Part>' +
      '</CompleteMultipartUpload>');
    return new Response('<CompleteMultipartUploadResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"/>');
  });

  const started = await uploadR2VideoParts(env, key, 'start', { contentType: 'video/mp4' });
  assert.deepEqual(await started.json(), { uploadId });
  const part = await uploadR2VideoParts(env, key, 'part', { uploadId, partNumber: 2 });
  const grant = new URL((await part.json()).url);
  assert.equal(grant.pathname, '/fixture-library/desktop/job/fixture%20clip.mp4');
  assert.equal(grant.searchParams.get('uploadId'), uploadId);
  assert.equal(grant.searchParams.get('partNumber'), '2');
  assert.equal(grant.searchParams.get('X-Amz-Expires'), '900');
  assert.equal(grant.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.match(grant.searchParams.get('X-Amz-Signature') ?? '', /^[a-f0-9]{64}$/);
  assert.equal(requests.length, 1);

  const completed = await uploadR2VideoParts(env, key, 'complete', {
    uploadId, parts: [{ partNumber: 1, etag: '"first"' }, { partNumber: 2, etag: 'second' }],
  });
  assert.deepEqual(await completed.json(), { ok: true });
  const aborted = await uploadR2VideoParts(env, key, 'abort', { uploadId });
  assert.deepEqual(await aborted.json(), { ok: true });
  assert.deepEqual(requests.map(([method]) => method), ['POST', 'POST', 'DELETE']);
});

test('rejects incomplete receipts and an R2 error in a successful HTTP response', async t => {
  const fixture = t.mock.method(globalThis, 'fetch', async () =>
    new Response('<Error><Code>InternalError</Code></Error>'));
  const invalidPart = await uploadR2VideoParts(env, key, 'part', { uploadId, partNumber: 0 });
  assert.equal(invalidPart.status, 400);
  const invalidCompletion = await uploadR2VideoParts(env, key, 'complete', {
    uploadId, parts: [{ partNumber: 2, etag: 'second' }],
  });
  assert.equal(invalidCompletion.status, 400);
  assert.equal(fixture.mock.callCount(), 0);
  await assert.rejects(uploadR2VideoParts(env, key, 'complete', {
    uploadId, parts: [{ partNumber: 1, etag: 'first' }],
  }), /invalid completion result/);
  assert.equal(fixture.mock.callCount(), 1);
});

test('R2 throttling and server errors remain retryable', () => {
  assert.equal(shouldRetryInterruptedJob('R2 request failed (429 Too Many Requests)'), true);
  assert.equal(shouldRetryInterruptedJob('R2 request failed (503 Service Unavailable)'), true);
  assert.equal(shouldRetryInterruptedJob('R2 request failed (403 Forbidden)'), false);
});
