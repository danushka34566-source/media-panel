'use client';

import { useEffect, useRef, useState } from 'react';
import { useAppState } from '@/app/AppState';
import { createUploadActivityReporter } from './activity-reporter';
import type { UploadActivity } from './activity-types';

export function useReportUploadActivity() {
  const { userId, canUpload, uploadState: { clientUploads } } = useAppState();
  const reporter = useRef<ReturnType<typeof createUploadActivityReporter> | undefined>(undefined);
  useEffect(() => {
    if (!userId || !canUpload) return;
    const controller = new AbortController();
    const current = createUploadActivityReporter(userId, async entries => {
      const result = await fetch('/api/v1/uploads/activity', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'x-panel-account': userId },
        body: JSON.stringify({ entries }), signal: AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),
      });
      if (!result.ok) throw new Error('Upload activity unavailable');
    });
    reporter.current = current;
    let ticks = 0;
    const interval = setInterval(() => { void current.flush(++ticks % 7 === 0); }, 3000);
    return () => { current.stop(); controller.abort(); clearInterval(interval); if (reporter.current === current) reporter.current = undefined; };
  }, [userId, canUpload]);
  useEffect(() => {
    reporter.current?.observe(clientUploads);
    // Final/cancelled transitions should not wait for the progress heartbeat.
    const timeout = setTimeout(() => { void reporter.current?.flush(); }, 400);
    return () => clearTimeout(timeout);
  }, [clientUploads, userId, canUpload]);
}

export function useUploadActivity(enabled: boolean) {
  const { userId, canUpload } = useAppState();
  const [result, setResult] = useState<{ account: string; entries: UploadActivity[]; error?: string }>();
  useEffect(() => {
    if (!enabled || !userId || !canUpload) return;
    let alive = true;
    let busy = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const response = await fetch('/api/v1/uploads/activity', { credentials: 'same-origin', cache: 'no-store',
          redirect: 'error', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) });
        if ([401,403,409].includes(response.status)) {
          if (alive) setResult({ account: userId, entries: [], error: 'Sign in again to refresh upload activity.' });
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (data.accountId !== userId || !Array.isArray(data.entries)) throw new Error();
        if (alive) setResult({ account: userId, entries: data.entries });
      } catch {
        if (alive) setResult(previous => ({ account: userId, entries: previous?.account === userId ? previous.entries : [],
          error: 'Upload activity could not refresh. Retrying automatically.' }));
      } finally { busy = false; }
    };
    void refresh();
    const interval = setInterval(refresh, 4000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { alive = false; controller.abort(); clearInterval(interval); window.removeEventListener('focus',refresh); document.removeEventListener('visibilitychange',refresh); };
  }, [enabled, userId, canUpload]);
  return enabled && canUpload && result?.account === userId ? result : undefined;
}
