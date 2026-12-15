// A read-only view of panel activity. This module never registers, retries or
// cancels remote uploads; those remain owned by their original uploader.
function createUploadActivity({ queue, requestPanel, allowed, publish, now = Date.now }) {
  const remote = new Map();
  const reports = new Map();
  const hidden = new Set();
  const revoked = new WeakSet();
  let refreshTask;
  let reportTask;
  let reportTime = 0;
  let refreshOffset = 0;
  const key = c => JSON.stringify([c.subject,c.id,c.origin,c.accountId]);
  const permitted = c => allowed(c) && queue.isAttached(c) && !revoked.has(c);
  function snapshot() {
    const local = queue.snapshot().map(item => ({ ...item, local: true }));
    const byId = new Map(local.map(item => [item.id,item]));
    const entries = [...local];
    for (const [binding, state] of remote) {
      if (!permitted(state.connection) || binding !== key(state.connection)) { remote.delete(binding); continue; }
      for (const item of state.entries) {
        if (item.status === 'Cancelled') continue;
        const candidate = byId.get(item.id);
        const native = item.source === 'desktop' && candidate && candidate.panelId === state.connection.id &&
            candidate.origin === state.connection.origin && candidate.accountId === state.connection.accountId && candidate;
        if (native) {
          if (item.mediaId && native.mediaId === item.mediaId && item.processorStatus) native.processorStatus = item.processorStatus;
          if (item.error) native.error = item.error;
          continue;
        }
        const id = 'activity:' + Buffer.from(JSON.stringify([binding,item.source,item.id])).toString('base64url');
        if (hidden.has(id)) continue;
        entries.push({ ...item, error: item.error ?? state.error, id, remoteId: item.id, local: false, panel: state.connection.name,
          panelId: state.connection.id, origin: state.connection.origin, accountId: state.connection.accountId,
          editable: Boolean(item.mediaId), batchId: id });
      }
    }
    return entries;
  }
  const emit = () => publish(snapshot());
  function refresh() {
    return refreshTask ??= (async () => {
      const connections = queue.connections().filter(permitted);
      const batch = Array.from({length:Math.min(connections.length,16)},(_,index)=>connections[(refreshOffset+index)%connections.length]);
      refreshOffset = connections.length ? (refreshOffset+batch.length)%connections.length : 0;
      await Promise.all(batch.map(async connection => {
        try {
          const data = await requestPanel(connection,'/uploads/activity','GET',undefined,8000);
          if (!permitted(connection)) return;
          if (data.accountId !== connection.accountId || !Array.isArray(data.entries)) { remote.delete(key(connection)); return; }
          // Panel payloads cross into a privileged local renderer. Only copy a
          // bounded display DTO, never paths, credentials or arbitrary actions.
          const entries = data.entries.slice(0,300).filter(item => item && typeof item.id === 'string' && item.id.length <= 100 &&
            ['browser','desktop'].includes(item.source) && typeof item.name === 'string' && item.name.length <= 255 &&
            typeof item.status === 'string' && item.status.length <= 80).map(item => ({
            id: item.id, source: item.source, name: item.name, status: item.status,
            progress: Number.isFinite(item.progress) ? Math.min(100,Math.max(0,item.progress)) : 0,
            bytes: Number.isFinite(item.bytes) ? item.bytes : 0,
            createdAt: Number.isFinite(item.createdAt) ? item.createdAt : 0,
            mediaId: typeof item.mediaId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(item.mediaId) ? item.mediaId : undefined,
            processorStatus: ['pending','processing','ready','failed'].includes(item.processorStatus) ? item.processorStatus : undefined,
            error: typeof item.error === 'string' ? item.error.slice(0,300) : undefined,
          }));
          remote.set(key(connection),{connection,entries});
        } catch (error) {
          if ([401,403,404,409].includes(error.status)) { remote.delete(key(connection)); revoked.add(connection); }
          else {
            const previous = remote.get(key(connection));
            if (previous) previous.error = 'Unable to refresh this panel. Retrying automatically.';
          }
          // A transient network failure retains the last known display state.
        }
      }));
      emit();
    })().finally(() => { refreshTask = undefined; });
  }
  function report() {
    return reportTask ??= (async () => {
      const heartbeat = now()-reportTime>20000;
      if (heartbeat) reportTime = now();
      const local = queue.snapshot();
      for (const connection of queue.connections().filter(permitted)) {
        const pending = [];
        for (const job of local.filter(item => item.panelId === connection.id && item.origin === connection.origin && item.accountId === connection.accountId)) {
          const reportKey = key(connection)+job.id;
          const signature = JSON.stringify([job.status,job.progress,job.bytes,job.name]);
          if (reports.get(reportKey) === signature && !(heartbeat && ['Queued','Preparing','Transferring','Registering'].includes(job.status))) continue;
          pending.push({ job, reportKey, signature });
        }
        for (let offset = 0; offset<pending.length; offset+=100) {
          const batch = pending.slice(offset,offset+100);
          try {
            await requestPanel(connection,'/uploads/activity','POST',{entries:batch.map(({job})=>({
              id:job.id, source:'desktop', name:job.name.slice(0,255).replace(/[/\\\x00-\x1f]/g,'_'), status:job.status,
              progress:job.progress, bytes:job.bytes, createdAt:job.createdAt, updatedAt:now(),
            }))},8000);
            if (permitted(connection)) for (const item of batch) reports.set(item.reportKey,item.signature);
          } catch { break; } // Activity failures must never fail byte transfer.
        }
      }
    })().finally(() => { reportTask = undefined; });
  }
  async function dismiss(item) {
    const remoteItem = snapshot().find(entry => entry.id === item.id);
    if (remoteItem?.local === false) hidden.add(item.id);
    const connection = queue.connections().find(c => permitted(c) && c.id === item.panelId && c.origin === item.origin && c.accountId === item.accountId);
    if (connection) {
      hidden.add('activity:' + Buffer.from(JSON.stringify([key(connection),item.source ?? 'desktop',item.remoteId ?? item.id])).toString('base64url'));
      await requestPanel(connection,'/uploads/activity','DELETE', { entries: [{id:item.remoteId ?? item.id,source:item.source ?? 'desktop'}] },8000).catch(() => undefined);
    }
    emit();
  }
  return { snapshot, refresh, report, emit, dismiss, confirm: connection => { revoked.delete(connection); } };
}
module.exports = { createUploadActivity };
