const { createHash, randomUUID } = require('node:crypto');
const { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { canPrepare, prepare } = require('./media-prepare.cjs');
const { putPart } = require('./storage-transfer.cjs');

const activeStates = new Set(['Queued', 'Preparing', 'Transferring', 'Registering']);
const idPattern = /^[0-9a-f-]{36}$/;

function createQueue({ app, safeStorage, currentSubject, publish, requestPanel, selectedProcessor, registrationEnabled = () => true, onRegistered = () => undefined }) {
  const root = path.join(app.getPath('userData'), 'desktop-uploads');
  const journal = path.join(root, 'queue.enc');
  let jobs = [];
  let working;
  let writing = Promise.resolve();
  let processingRefresh;
  let processingOffset = 0;
  const connections = new Map();

  function snapshot() {
    return jobs.filter(job => job.subject === currentSubject()).map(job => ({
      id: job.id, name: path.basename(job.path), panel: job.panelName, status: job.status,
      error: job.error, progress: job.progress, mediaId: job.mediaId,
      processorStatus: job.processorStatus, panelId: job.panel, origin: job.origin, accountId: job.accountId,
      bytes: job.original?.size ?? 0, batchId: job.batchId ?? job.id,
      createdAt: job.createdAt ?? 0, completedAt: job.completedAt,
      editable: Boolean(job.mediaId) || (registrationEnabled() && Boolean(connectionForJob(job)?.draftDetails)),
    }));
  }

  async function save() {
    const contents = JSON.stringify(jobs);
    const task = writing.catch(() => undefined).then(async () => {
      await mkdir(root, { recursive: true });
      if (!await safeStorage.isAsyncEncryptionAvailable()) {
        throw new Error('Windows could not protect the local upload queue.');
      }
      const temp = journal + '.tmp';
      await writeFile(temp, await safeStorage.encryptStringAsync(contents));
      await rename(temp, journal);
    });
    writing = task;
    await task;
    publish(snapshot());
  }

  async function restore() {
    try {
      const { result } = await safeStorage.decryptStringAsync(await readFile(journal));
      const data = JSON.parse(result);
      if (Array.isArray(data)) jobs = data.filter(item => idPattern.test(item.id));
      for (const job of jobs) if (activeStates.has(job.status)) job.status = 'Queued';
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('The local upload queue could not be restored.');
    }
  }

  async function eligiblePaths(paths, folders) {
    const results = [];
    const pending = folders ? [...paths] : [];
    if (!folders) return paths.filter(canPrepare);
    let inspected = 0;
    while (pending.length && results.length < 250 && inspected < 2500) {
      for (const entry of await readdir(pending.pop(), { withFileTypes: true })) {
        if (++inspected > 2500 || results.length >= 250) break;
        const location = path.join(entry.parentPath, entry.name);
        if (entry.isDirectory()) pending.push(location);
        else if (entry.isFile() && canPrepare(location)) results.push(location);
      }
    }
    return results;
  }

  async function enqueue(connection, chosen, { folders = false, hidden = false, autoRegister = true, tags = [], albums = [] }) {
    if (!isAttached(connection)) throw new Error('Reconnect to the panel to add uploads.');
    const files = await eligiblePaths(chosen, folders);
    if (!files.length) throw new Error('No supported photos or videos were selected.');
    if (files.length > 250) throw new Error('Choose fewer files or clear completed jobs.');
    const additions = [];
    const batchId = randomUUID();
    const createdAt = Date.now();
    for (const filename of files) {
      const original = await stat(filename);
      if (!original.isFile() || !original.size) throw new Error('A selected file is empty or unavailable.');
      additions.push({
        id: randomUUID(), path: filename, subject: connection.subject, panel: connection.id,
        origin: connection.origin, panelName: connection.name, accountId: connection.accountId,
        original: { size: original.size, mtime: original.mtimeMs },
        status: 'Queued', hidden, autoRegister, tags, albums, parts: {}, progress: 0,
        batchId, createdAt, inputVersion: 2,
        autoEdit: autoRegister && !folders && files.length === 1 && /\.(mp4|mov|mkv|avi|webm|m4v)$/i.test(filename),
      });
    }
    if (!isAttached(connection)) throw new Error('Reconnect to the panel to add uploads.');
    const freeSlots = 250 - jobs.filter(job => job.subject === connection.subject && job.status !== 'Published').length;
    if (additions.length > freeSlots) throw new Error('Choose fewer files or clear completed jobs.');
    jobs.push(...additions);
    await save();
    void drain();
    return snapshot();
  }

  function connectionKey(subject, panel, origin, accountId) {
    return JSON.stringify([subject, panel, origin, accountId]);
  }

  function isAttached(connection) {
    return Boolean(connection && connection.subject === currentSubject() &&
      connections.get(connectionKey(connection.subject, connection.id, connection.origin, connection.accountId)) === connection);
  }

  function connectionForJob(job) {
    return connections.get(connectionKey(job.subject, job.panel, job.origin, job.accountId));
  }

  function requireAttached(connection) {
    if (!isAttached(connection)) {
      throw new Error('Reconnect to the panel to resume the upload.');
    }
    return connection;
  }

  function attach(connection) {
    if (connection.subject !== currentSubject()) throw new Error('Reconnect your Nileframe account.');
    const key = connectionKey(connection.subject, connection.id, connection.origin, connection.accountId);
    const existing = connections.get(key);
    if (existing && existing.session === connection.session) {
      existing.draftDetails = connection.draftDetails;
      existing.name = connection.name;
      return existing;
    }
    for (const [previousKey, previous] of connections) {
      if (previous.subject === connection.subject && previous.id === connection.id &&
          previous.origin === connection.origin && previousKey !== key) connections.delete(previousKey);
    }
    const attached = { ...connection };
    connections.set(key, attached);
    void drain();
    return attached;
  }

  async function readChunk(file, offset, size) {
    const handle = await open(file.location, 'r');
    try {
      const current = await handle.stat();
      if (current.mtimeMs !== file.mtime || current.size !== file.size) {
        throw new Error('An upload file changed. Cancel the job and select it again.');
      }
      const bytes = Buffer.alloc(size);
      const { bytesRead } = await handle.read(bytes, 0, size, offset);
      if (bytesRead !== size) throw new Error('The upload file ended early.');
      return bytes;
    } finally { await handle.close(); }
  }

  // The request describes immutable bytes, not editable library details.
  async function ensureRemote(job, connection) {
    if (!job.transferInput && !job.mediaId) {
      const original = await stat(job.path);
      if (original.size !== job.original.size || original.mtimeMs !== job.original.mtime) throw new Error('The selected file changed. Cancel the job and select it again.');
      if (!job.prepared) job.prepared = await prepare(job);
      if (job.prepared.files.source.size !== job.original.size || job.prepared.files.source.mtime !== job.original.mtime) throw new Error('The selected file changed. Cancel the job and select it again.');
    }
    if (!job.transferInput) {
      job.transferInput = {
        id: job.id, title: path.parse(job.path).name.slice(0,200) || 'Untitled',
        ...job.prepared.media, hidden: job.hidden, tags: job.tags, albums: job.albums,
        ...(job.inputVersion === 2 && connection.draftDetails ? { originalName: path.basename(job.path).slice(0,255) } : {}),
        source: { size: job.prepared.files.source.size, mime: job.prepared.files.source.mime },
      };
      await save();
    }
    const state = await requestPanel(requireAttached(connection), '/uploads', 'POST', job.transferInput);
    requireAttached(connection);
    job.remoteReady = true;
    return state;
  }

  async function editor(id) {
    const job = find(id);
    if (!registrationEnabled() && !job.mediaId) throw new Error('Enable desktop registration in app settings to edit uploads.');
    const connection = requireAttached(connectionForJob(job));
    const state = job.mediaId
      ? await requestPanel(connection, `/uploads/${job.id}`)
      : await ensureRemote(job, connection);
    requireAttached(connection);
    return { connection, state, autoEdit: job.autoEdit === true };
  }

  async function consumeAutoEdit(id) {
    const job = find(id);
    job.autoEdit = false;
    await save();
  }

  async function run(job) {
    const connection = requireAttached(connectionForJob(job));
    if (!job.prepared) {
      const original = await stat(job.path);
      if (original.size !== job.original.size || original.mtimeMs !== job.original.mtime) {
        throw new Error('The selected file changed. Cancel the job and select it again.');
      }
      job.status = 'Preparing';
      await save();
      job.prepared = await prepare(job);
      await save();
    }
    const plan = await ensureRemote(job, connection);
    if (plan.status === 'cancelled') throw new Error('This job was cancelled on the panel.');
    if (plan.mediaId) {
      await published(job, plan.mediaId, plan.processing);
      return;
    }
    if (plan.status === 'uploaded') {
      await finishTransfer(job, connection);
      return;
    }
    job.status = 'Transferring';
    await save();
    const total = plan.assets.reduce((sum, asset) => sum + asset.bytes, 0);
    let sent = 0;
    for (const asset of plan.assets) {
      const file = job.prepared.files[asset.name];
      if (!file || file.size !== asset.bytes || asset.partSize > 48 * 1024 * 1024 ||
          !Number.isSafeInteger(asset.parts) || !Number.isSafeInteger(asset.partSize) ||
          asset.parts < 1 || asset.partSize < 1 || Math.ceil(file.size / asset.partSize) !== asset.parts) {
        throw new Error('The panel returned an invalid transfer plan.');
      }
      const parts = job.parts[asset.name] ??= [];
      const uploadedParts = new Set(parts.map(part => part.partNumber));
      for (let index = 0; index < asset.parts; index++) {
        requireAttached(connection);
        const number = index + 1;
        const offset = index * asset.partSize;
        const size = Math.min(asset.partSize, file.size - offset);
        sent += size;
        if (uploadedParts.has(number)) continue;

        const chunk = await readChunk(file, offset, size);
        const checksum = plan.partChecksum === 'md5' ? createHash('md5').update(chunk).digest('base64') : undefined;
        const grant = await requestPanel(requireAttached(connection), `/uploads/${job.id}/parts`, 'POST', {
          asset: asset.name, number, checksum,
        });
        if (grant.size !== size) throw new Error('The granted part size did not match the local file.');
        requireAttached(connection);
        let lastProgress = 0;
        const etag = await putPart(grant, chunk, checksum, loaded => {
          if (Date.now() - lastProgress < 150) return;
          lastProgress = Date.now();
          job.progress = Math.min(99, Math.floor(100 * (sent - size + loaded) / total));
          publish(snapshot());
        });
        if (asset.parts > 1 && !etag) throw new Error('Storage did not return a part receipt.');
        parts.push({ partNumber: number, etag: etag || 'single' });
        job.progress = Math.round(100 * sent / total);
        await save();
      }
    }
    job.progress = 100;
    await requestPanel(requireAttached(connection), `/uploads/${job.id}/completion`, 'POST', job.parts);
    await finishTransfer(job, connection);
  }

  async function finishTransfer(job, connection) {
    if (job.autoRegister === false) {
      job.status = 'Awaiting registration';
      await save();
      return;
    }
    await register(job, connection);
  }

  async function register(job, connection) {
    job.status = 'Registering';
    await save();
    const attached = requireAttached(connection);
    const deviceId = job.prepared?.media.type === 'video' ? selectedProcessor(attached) : undefined;
    const registered = await requestPanel(attached, `/uploads/${job.id}/registration`, 'POST', { deviceId });
    if (!registered.mediaId) throw new Error('The panel did not confirm registration.');
    await published(job, registered.mediaId, registered.processing);
  }

  async function published(job, mediaId, processing) {
    job.status = processing ? 'Sent to video processor' : 'Published';
    job.mediaId = mediaId;
    job.error = undefined;
    job.progress = 100;
    job.completedAt = Date.now();
    delete job.prepared;
    await save();
    if (job.autoEdit) void Promise.resolve(onRegistered(job.id)).catch(() => undefined);
  }
  async function drain() {
    if (working) return;
    for (const job of jobs) {
      if (job.status !== 'Queued' || job.subject !== currentSubject()) continue;
      if (!connectionForJob(job)) continue;
      working = job.id;
      try { await run(job); }
      catch (error) {
        job.status = 'Paused';
        job.error = error.message;
        await save().catch(() => publish(snapshot()));
      } finally {
        working = undefined;
      }
    }
  }

  function find(id) {
    const job = jobs.find(item => item.id === id && item.subject === currentSubject());
    if (!job) throw new Error('Upload job not found.');
    return job;
  }

  async function retry(id) {
    const job = find(id);
    if (job.status !== 'Paused') return snapshot();
    job.status = 'Queued';
    job.error = undefined;
    await save();
    void drain();
    return snapshot();
  }

  async function registerNow(id) {
    const job = find(id);
    if (working || job.status !== 'Awaiting registration') throw new Error('This upload is not ready to register.');
    const connection = connectionForJob(job);
    if (!connection) throw new Error('Reconnect to the panel to register this upload.');
    working = id;
    try {
      await register(job, connection);
    } catch (error) {
      job.status = 'Awaiting registration';
      await save();
      throw error;
    } finally {
      working = undefined;
      void drain();
    }
    return snapshot();
  }

  async function remove(id) {
    const job = find(id);
    if (job.id === working) throw new Error('Wait for the active transfer to finish.');
    const connection = connectionForJob(job);
    if (job.status !== 'Published' && job.prepared) {
      if (!connection) throw new Error('Reconnect to the panel to cancel this upload.');
      try { await requestPanel(connection, `/uploads/${job.id}`, 'DELETE'); }
      catch (error) { if (error.status !== 404) throw error; }
    }
    job.status = 'Cancelled';
    jobs = jobs.filter(candidate => candidate !== job);
    await save();
    await rm(path.join(root, job.id), { recursive: true, force: true }).catch(() => undefined);
    return snapshot();
  }

  function detach() { connections.clear(); }

  function reconcile(panels) {
    for (const [key, connection] of connections) {
      if (!panels.some(panel => panel.id === connection.id && panel.origin === connection.origin)) {
        connections.delete(key);
      }
    }
  }

  function refreshProcessing() {
    return processingRefresh ??= refreshProcessingBatch().finally(() => { processingRefresh = undefined; });
  }

  async function refreshProcessingBatch() {
    const subject = currentSubject();
    if (!subject || !connections.size) return;
    const pending = jobs.filter(job => job.subject === subject && job.status === 'Sent to video processor' &&
      !['ready','failed'].includes(job.processorStatus) &&
      connectionForJob(job));
    const count = Math.min(pending.length, 8);
    let changed = false;
    for (let i = 0; i < count; i++) {
      const job = pending[(processingOffset + i) % pending.length];
      if (currentSubject() !== subject) break;
      const connection = connectionForJob(job);
      if (!connection) continue;
      const state = await requestPanel(connection, `/uploads/${job.id}`, 'GET', undefined, 8000).catch(() => undefined);
      if (state && isAttached(connection) && state.processorStatus !== job.processorStatus) {
        job.processorStatus = state.processorStatus;
        changed = true;
      }
    }
    if (count) processingOffset = (processingOffset + count) % pending.length;
    if (changed) await save();
  }

  return { restore, snapshot, editor, consumeAutoEdit, attach, isAttached, connections: () => [...connections.values()].filter(isAttached), enqueue, retry, registerNow, remove, detach, reconcile, refreshProcessing };
}

module.exports = { createQueue };
