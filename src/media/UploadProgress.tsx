'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppState } from '@/app/AppState';
import { Button } from '@/components/ui/button';
import type { DesktopUploadState } from '@/access/uploads/desktop';
import { aggregateUploadProgress, type ProgressItem } from './upload-progress';
import { useReportUploadActivity } from '@/access/uploads/use-upload-activity';

export default function UploadProgress() {
  useReportUploadActivity();
  const { uploadState, setUploadState, canUpload } = useAppState();
  const router = useRouter();
  const [native, setNative] = useState<DesktopUploadState>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    window.nileframeNavigateEditor = path => {
      if (!/^\/admin\/(uploads\/[0-9a-f-]{36}(?:\?autoEdit=1)?|media\/[A-Za-z0-9_-]{1,64}\/edit)$/.test(path)) return false;
      router.push(path);
      return true;
    };
    return () => { delete window.nileframeNavigateEditor; };
  }, [router]);
  useEffect(() => {
    let alive = true;
    const bridge = window.nileframeDesktopUploads;
    const update = (state: DesktopUploadState) => { if (alive) { setNative(state); setNow(Date.now()); } };
    void bridge?.progress().then(update).catch(() => undefined);
    const unsubscribe = bridge?.subscribe(update);
    return () => { alive = false; unsubscribe?.(); };
  }, []);
  const browser: ProgressItem[] = uploadState.clientUploads.map(item => ({
    id: item.id, batchId: `web:${item.batchId ?? item.createdAt}`, bytes: item.bytes ?? 1,
    progress: item.status === 'finished' ? 1 : item.progress,
    active: ['queued','uploading','processing'].includes(item.status), attention: item.status === 'error',
    completedAt: item.status === 'finished' ? item.updatedAt : undefined,
  }));
  const browserActive = browser.some(item => item.active);
  useEffect(() => {
    void window.nileframeDesktopUploads?.setBrowserUploadActive(browserActive).catch(() => undefined);
  }, [browserActive]);
  const desktop: ProgressItem[] = (native?.jobs ?? []).map(item => ({
    ...item, batchId: `desktop:${item.batchId}`, progress: item.progress / 100,
    active: ['Queued','Preparing','Transferring','Registering'].includes(item.status),
    attention: ['Paused','Awaiting registration'].includes(item.status),
  }));
  const state = aggregateUploadProgress([...browser,...desktop], now);
  useEffect(() => {
    if (!state.visible) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [state.visible]);
  if (!state.visible || (!canUpload && !desktop.length)) return null;
  const label = state.attention ? 'Uploads need attention' : state.active ? 'Uploading' : 'Uploads complete';
  const open = () => {
    if (desktop.some(item => item.active || item.attention) || (!browser.length && desktop.length)) {
      void window.nileframeDesktopUploads?.open().catch(() => undefined);
    } else {
      setUploadState?.({ hideUploadPanel: false });
      router.push('/admin/uploads');
    }
  };
  return <div className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50">
    <Button variant="outline" className="h-auto gap-3 rounded-full p-2 sm:pr-4 shadow-lg" onClick={open}
      aria-label={`${label}: ${state.percent}%, ${state.count} files. Manage uploads`}>
      <span className="relative flex size-10 items-center justify-center">
        <svg viewBox="0 0 44 44" className="absolute size-10 -rotate-90" role="progressbar" aria-label="Overall upload progress"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.percent}>
          <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.15" />
          <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"
            strokeDasharray="119.38" strokeDashoffset={119.38 * (1 - state.percent / 100)} />
        </svg>
        <span className="text-[10px] tabular-nums">{state.percent}%</span>
      </span>
      <span className="hidden flex-col items-start gap-0.5 sm:flex"><span className="text-xs">{label}</span><span className="text-[10px] text-muted-foreground">{state.count} {state.count === 1 ? 'file' : 'files'} · Manage</span></span>
    </Button>
  </div>;
}
