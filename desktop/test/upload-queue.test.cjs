const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const storage = require('../storage-transfer.cjs');
const entry = require.resolve('../upload-queue.cjs');

test('coalesces processing-status checks and limits work per refresh', async t => {
  const { mkdir } = require('node:fs/promises');
  const { randomUUID } = require('node:crypto');
  const { createQueue } = require(entry);
  const root = await mkdtemp(path.join(tmpdir(), 'nileframe-queue-status-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'desktop-uploads');
  const connection = {
    id: 'panel', subject: 'user', origin: 'https://panel.example.test', name: 'Panel', accountId: 'admin',
  };
  const jobs = Array.from({ length: 10 }, (_, index) => ({
    id: randomUUID(), path: `${index}.mp4`, status: 'Sent to video processor', panel: connection.id,
    panelName: connection.name, subject: connection.subject, origin: connection.origin, accountId: connection.accountId,
  }));
  await mkdir(directory);
  await writeFile(path.join(directory, 'queue.enc'), JSON.stringify(jobs));
  const visited = new Set();
  const queue = createQueue({
    app: { getPath: () => root },
    safeStorage: {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async value => Buffer.from(value),
      decryptStringAsync: async value => ({ result: value.toString() }),
    },
    currentSubject: () => connection.subject,
    publish() {},
    async requestPanel(_connection, route, method, _data, timeout) {
      assert.equal(method, 'GET');
      assert.equal(timeout, 8000);
      assert.ok(!visited.has(route));
      visited.add(route);
      return { processorStatus: 'ready' };
    },
  });
  await queue.restore();
  queue.attach(connection);
  const initial = queue.refreshProcessing();
  assert.equal(queue.refreshProcessing(), initial);
  await initial;
  assert.equal(visited.size, 8);
  await queue.refreshProcessing();
  assert.equal(visited.size, 10);
});

async function fixture(t, transfer, handle) {
  const root = await mkdtemp(path.join(tmpdir(), 'nileframe-queue-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'video.mp4');
  await writeFile(file, 'abcdef');
  const put = t.mock.method(storage, 'putPart', (grant, bytes, checksum) => {
    assert.equal(checksum, createHash('md5').update(bytes).digest('base64'));
    assert.equal(grant.headers['Content-MD5'], checksum);
    return transfer(grant.number, bytes.toString());
  });
  delete require.cache[entry];
  const { createQueue } = require(entry);
  const connection = { id: 'installation', subject: 'user', origin: 'https://panel.example.test', name: 'Panel', accountId: 'admin' };
  const calls = [];
  let notify;
  const queue = () => createQueue({
    app: { getPath: () => root },
    safeStorage: {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async value => Buffer.from(value),
      decryptStringAsync: async value => ({ result: value.toString(), shouldReEncrypt: false }),
    },
    currentSubject: () => connection.subject,
    selectedProcessor: () => 'processor',
    publish: snapshot => notify?.(snapshot),
    requestPanel: async (_destination, route, _method, data) => {
      calls.push({ route, data });
      if (route === '/uploads') return {
        status: 'pending', partChecksum: 'md5',
        assets: [{ name: 'source', bytes: 6, partSize: 3, parts: 2 }],
      };
      if (route.endsWith('/parts')) return { size: 3, number: data.number, headers: { 'Content-MD5': data.checksum } };
      if (route.endsWith('/registration')) return { mediaId: 'media', processing: true };
    },
  });
  const until = status => new Promise(resolve => {
    notify = jobs => {
      if (jobs[0]?.status === status) {
        notify = undefined;
        resolve(jobs[0]);
      }
    };
  });
  await handle({ calls, file, queue, connection, put, until });
}

test('resumes saved multipart receipts after reopening the queue and registers once', { timeout: 10_000 }, async t => {
  let interrupted = false;
  await fixture(t, (number, bytes) => {
    assert.equal(bytes, number === 1 ? 'abc' : 'def');
    if (number === 2 && !interrupted) {
      interrupted = true;
      throw new Error('Network disconnected');
    }
    return `receipt-${number}`;
  }, async ({ calls, file, queue, connection, put, until }) => {
    const initial = queue();
    const interrupted = until('Paused');
    await initial.enqueue(initial.attach(connection), [file], {});
    const { id } = await interrupted;
    const restored = queue();
    await restored.restore();
    assert.equal(restored.snapshot()[0].id,id);
    const published = until('Sent to video processor');
    restored.attach(connection);
    await restored.retry(id);
    assert.equal((await published).mediaId,'media');
    assert.deepEqual(put.mock.calls.map(call => call.arguments[0].number), [1,2,2]);
    assert.deepEqual(calls.filter(call => call.route.endsWith('/completion')).map(call => call.data), [{
      source: [{ partNumber:1,etag:'receipt-1' }, { partNumber:2,etag:'receipt-2' }],
    }]);
    assert.equal(calls.filter(call => call.route.endsWith('/registration')).length,1);
  });
});

test('keeps the final receipt and stops before finalizing if directory access is removed during the transfer', { timeout: 10_000 }, async t => {
  let revoke;
  await fixture(t, number => {
    if (number === 2) revoke();
    return `receipt-${number}`;
  }, async ({ calls, file, queue, connection, put, until }) => {
    const uploads = queue();
    revoke = () => uploads.reconcile([]);
    const interrupted = until('Paused');
    await uploads.enqueue(uploads.attach(connection), [file], {});
    const { id } = await interrupted;
    assert.ok(!calls.some(call => call.route.endsWith('/completion') || call.route.endsWith('/registration')));
    const published = until('Sent to video processor');
    uploads.attach(connection);
    await uploads.retry(id);
    await published;
    assert.deepEqual(put.mock.calls.map(call => call.arguments[0].number), [1,2]);
    assert.equal(calls.filter(call => call.route.endsWith('/registration')).length,1);
  });
});

test('a file picker tied to a disconnected panel cannot queue work after reconnection', async t => {
  await fixture(t, () => assert.fail('A stale selection attempted a transfer.'), async ({ calls, file, queue, connection }) => {
    const uploads = queue();
    const selection = uploads.attach(connection);
    uploads.reconcile([]);
    const reconnected = uploads.attach({ ...connection });
    await assert.rejects(uploads.enqueue(selection, [file], {}), /Reconnect to the panel/);
    assert.notEqual(selection, reconnected);
    assert.equal(uploads.attach({ ...connection }), reconnected);
    assert.deepEqual(uploads.snapshot(), []);
    assert.deepEqual(calls, []);
  });
});

test('a failed file selection leaves the entire batch out of the queue', async t => {
  await fixture(t, () => assert.fail('A partial selection attempted a transfer.'), async ({ calls, file, queue, connection }) => {
    const uploads = queue();
    const active = uploads.attach(connection);
    await assert.rejects(uploads.enqueue(active, [file, path.join(path.dirname(file), 'missing.mp4')], {}));
    assert.deepEqual(uploads.snapshot(), []);
    assert.deepEqual(calls, []);
  });
});

test('a newly confirmed local account replaces only the previous account for its panel', async t => {
  await fixture(t, () => assert.fail('A stale account attempted a transfer.'), async ({ calls, file, queue, connection }) => {
    const uploads = queue();
    const original = uploads.attach(connection);
    const other = uploads.attach({ ...connection, id: 'other-panel' });
    const replacement = uploads.attach({ ...connection, accountId: 'different-admin' });
    await assert.rejects(uploads.enqueue(original, [file], {}), /Reconnect to the panel/);
    assert.ok(uploads.isAttached(other));
    assert.ok(uploads.isAttached(replacement));
    assert.deepEqual(calls, []);
  });
});

test('an upload keeps its receipt and pauses even if the app reconnects before the part returns', { timeout: 10_000 }, async t => {
  let reconnect;
  await fixture(t, number => {
    if (number === 1) reconnect();
    return `receipt-${number}`;
  }, async ({ calls, file, queue, connection, put, until }) => {
    const uploads = queue();
    const original = uploads.attach(connection);
    reconnect = () => {
      uploads.reconcile([]);
      uploads.attach({ ...connection });
    };
    const interrupted = until('Paused');
    await uploads.enqueue(original, [file], {});
    const { id } = await interrupted;
    assert.deepEqual(put.mock.calls.map(call => call.arguments[0].number), [1]);
    const published = until('Sent to video processor');
    await uploads.retry(id);
    await published;
    assert.deepEqual(put.mock.calls.map(call => call.arguments[0].number), [1,2]);
    assert.equal(calls.filter(call => call.route.endsWith('/registration')).length, 1);
  });
});
