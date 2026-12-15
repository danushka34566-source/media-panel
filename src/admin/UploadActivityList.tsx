'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { File, ArrowUpRight } from 'lucide-react';
import { useUploadActivity } from '@/access/uploads/use-upload-activity';
import { uploadActivityLabel } from '@/access/uploads/activity-types';
import type { DesktopUploadState } from '@/access/uploads/desktop';
import { buttonVariants } from '@/components/ui/button';

export default function UploadActivityList({ localIds, enabled }: { localIds: string[]; enabled: boolean }) {
  const activity = useUploadActivity(enabled);
  const [native, setNative] = useState<DesktopUploadState>();
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const update = (state: DesktopUploadState) => { if (alive) setNative(state); };
    void window.nileframeDesktopUploads?.progress().then(update).catch(() => undefined);
    const unsubscribe = window.nileframeDesktopUploads?.subscribe(update);
    return () => { alive = false; unsubscribe?.(); };
  }, [enabled]);
  if (!enabled) return null;
  const entries = activity?.entries.filter(item => item.status !== 'Cancelled' && !(item.source === 'browser' && localIds.includes(item.id))) ?? [];
  return <div className="space-y-3" aria-label="Synced upload activity">
    {!activity && !localIds.length && <p className="text-sm text-dim">Loading upload activity…</p>}
    {activity && !activity.error && !entries.length && !localIds.length && <p className="text-sm text-dim">No uploads waiting.</p>}
    {activity?.error && <p className="text-sm text-dim" role="status">{activity.error}</p>}
    {entries.map(item => {
      const transfer = item.source === 'desktop' ? native?.jobs.find(job => job.id === item.id) : undefined;
      const status = item.mediaId ? uploadActivityLabel(item) : transfer?.status ?? uploadActivityLabel(item);
      const progress = item.mediaId ? 100 : transfer?.progress ?? item.progress;
      return <div key={`${item.source}:${item.id}`} className="flex items-center gap-3 border-b border-main py-3">
        <File size={20} className="shrink-0 text-dim" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate text-sm" title={item.name}>{item.name}</p>
          <p className="text-xs text-dim">{item.source === 'desktop' ? 'Desktop' : 'Website'} · {status}{status === 'Transferring' ? ` · ${progress}%` : ''}</p>
          {status === 'Transferring' && <progress className="h-1 w-full accent-current" aria-label={`Upload progress for ${item.name}`} max={100} value={progress} />}
          {item.error && <p className="text-xs text-dim">{item.error}</p>}
        </div>
        {item.mediaId && <Link className={buttonVariants({ variant: 'outline', size: 'sm' })} href={`/admin/media/${encodeURIComponent(item.mediaId)}/edit`}>Edit<ArrowUpRight className="size-3" /></Link>}
      </div>;
    })}
  </div>;
}
