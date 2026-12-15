import type { ClientUploadItem } from '@/admin/upload';
import type { UploadActivityReport } from './activity-types';
import { isUploadActivityUrl } from './activity-url';

// Reporting is deliberately independent of byte transfer and registration.
export function createUploadActivityReporter(owner: string, send: (entries: UploadActivityReport[]) => Promise<void>) {
  const known = new Map<string, UploadActivityReport>();
  const pending = new Map<string, UploadActivityReport>();
  let running: Promise<void> | undefined;
  let stopped = false;
  let version = 0;
  const stage = (item: UploadActivityReport) => {
    item.updatedAt = version = Math.max(Date.now(), version + 1);
    known.set(item.id, item);
    pending.set(item.id, item);
  };
  function observe(items: ClientUploadItem[]) {
    if (stopped) return;
    const present = new Set<string>();
    for (const item of items) {
      if (item.ownerId !== owner) continue;
      present.add(item.id);
      const status = ({ queued: 'Queued', processing: 'Preparing', uploading: 'Transferring', finished: 'Uploaded', error: 'Paused' } as const)[item.status];
      const next = { id: item.id, source: 'browser' as const, name: item.fileName.slice(0,255).replace(/[/\\\x00-\x1f]/g,'_'),
        status, progress: Math.round(Math.min(1,Math.max(0,item.progress))*100), bytes: item.bytes ?? 0,
        createdAt: item.createdAt, updatedAt: 0,
        url: item.uploadedUrl && isUploadActivityUrl(item.uploadedUrl) ? item.uploadedUrl : undefined };
      const previous = known.get(item.id);
      if (!previous || previous.status !== next.status || previous.progress !== next.progress || previous.url !== next.url || previous.bytes !== next.bytes) stage(next);
    }
    for (const [id, item] of known) {
      if (present.has(id)) continue;
      if (['Uploaded','Cancelled'].includes(item.status)) {
        if (!pending.has(id)) known.delete(id);
        continue;
      }
      // Removed local rows are cancelled, never taken over by another uploader.
      stage({ ...item, status: item.url ? 'Uploaded' : 'Cancelled' });
    }
  }
  function flush(heartbeat = false): Promise<void> {
    if (stopped) return Promise.resolve();
    if (heartbeat) for (const item of known.values()) {
      if (['Queued','Preparing','Transferring'].includes(item.status) && !pending.has(item.id)) stage({ ...item });
    }
    return running ??= (async () => {
      while (!stopped && pending.size) {
        const batch: UploadActivityReport[] = [];
        let characters = 20;
        for (const item of pending.values()) {
          const length = JSON.stringify(item).length;
          // At most four UTF-8 bytes per character; remain below the route's
          // bounded JSON reader even with long international filenames/URLs.
          if (batch.length && (characters+length>24000 || batch.length>=100)) break;
          batch.push(item); characters+=length;
        }
        try { await send(batch); } catch { return; }
        for (const item of batch) if (pending.get(item.id) === item) pending.delete(item.id);
      }
    })().finally(() => { running = undefined; });
  }
  return { observe, flush, stop: () => { stopped = true; pending.clear(); known.clear(); } };
}
