'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import MediaForm from '@/media/form/MediaForm';
import type { MediaFormData } from '@/media/form';
import AdminChildPage from '@/components/AdminChildPage';
import { Button } from '@/components/ui/button';
import usePreventNavigation from '@/utility/usePreventNavigation';
import { uploadDetails, type UploadDetails } from './details';
import type { readJob } from './jobs';

type Job = Awaited<ReturnType<typeof readJob>>;
type Options = Pick<ComponentProps<typeof MediaForm>, 'albums' | 'uniqueTags' | 'uniqueCategories' | 'uniqueStudios' | 'uniquePerformers' | 'uniqueContentTypes'>;

export default function DraftEditor({ id, accountId, initialJob, initialDetails, ...options }: Options & {
  id: string; accountId: string; initialJob: Job; initialDetails: UploadDetails;
}) {
  const router = useRouter();
  const autoOpen = useSearchParams().get('autoEdit') === '1';
  const [job, setJob] = useState(initialJob);
  const [message, setMessage] = useState('Details save automatically while your upload continues.');
  const [dirty, setDirty] = useState(false);
  const [opening, setOpening] = useState(false);
  const [registrationEnabled, setRegistrationEnabled] = useState(true);
  const enabled = useRef(true);
  const valid = useRef(true);
  const desired = useRef(initialDetails);
  const saved = useRef(JSON.stringify(initialDetails));
  const revision = useRef(initialJob.revision);
  const lastEdit = useRef(0);
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const sealed = useRef(false);
  const json = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`/api/v1/uploads/${id}${path}`, {
      method, cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-nileframe-desktop': '1', 'x-panel-account': accountId },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The details could not be saved.');
    return data;
  }, [id, accountId]);

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    if (valid.current && saved.current === JSON.stringify(desired.current)) return inFlight.current ?? Promise.resolve();
    if (!enabled.current) return Promise.reject(new Error('Enable desktop registration in app settings to edit upload details.'));
    if (!valid.current) return Promise.reject(new Error('Check the invalid fields before leaving this editor.'));
    return inFlight.current ??= (async () => {
      while (enabled.current && !sealed.current && saved.current !== JSON.stringify(desired.current)) {
        const details = uploadDetails.parse(desired.current);
        const stamp = JSON.stringify(details);
        if (alive.current) setMessage('Saving details…');
        const updated: Job = await json('', 'PATCH', { revision: revision.current, details });
        revision.current = updated.revision;
        saved.current = stamp;
        if (alive.current) setJob(updated);
      }
      if (!valid.current || !enabled.current) throw new Error('Some details are not saved. Check the fields and registration setting.');
      if (alive.current) { setDirty(false); setMessage('All details saved'); }
    })().catch(error => {
      if (alive.current) setMessage(error.message);
      throw error;
    }).finally(() => { inFlight.current = undefined; });
  }, [json]);

  const onChange = useCallback((form: Partial<MediaFormData>) => {
    if (sealed.current) return;
    const result = uploadDetails.safeParse(form);
    valid.current = result.success;
    if (!result.success) {
      setDirty(true);
      setMessage(result.error.issues[0]?.message || 'Check the details before saving.');
      clearTimeout(timer.current);
      return;
    }
    desired.current = result.data;
    const changed = saved.current !== JSON.stringify(result.data);
    setDirty(changed);
    if (!changed) return;
    lastEdit.current = Date.now();
    clearTimeout(timer.current);
    if (!enabled.current) return;
    timer.current = setTimeout(() => { void flush().catch(() => undefined); }, 450);
  }, [flush]);
  const draft = useMemo(() => ({ onChange, onSave: flush }), [onChange, flush]);
  const openEditor = useCallback(async () => {
    if (sealed.current) return;
    setOpening(true);
    try {
      await flush();
      const target = await json('/editor', 'POST', { revision: revision.current });
      sealed.current = true;
      setDirty(false);
      router.replace(target.path);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Try opening the editor again.');
      setOpening(false);
    }
  }, [flush, json, router]);

  usePreventNavigation(dirty);
  useEffect(() => {
    const bridge = window.nileframeDesktopUploads;
    if (!bridge) return;
    const update = (state: { registrationEnabled: boolean }) => {
      const wasEnabled = enabled.current;
      enabled.current = state.registrationEnabled;
      setRegistrationEnabled(state.registrationEnabled);
      if (!state.registrationEnabled) clearTimeout(timer.current);
      else if (!wasEnabled && valid.current && saved.current !== JSON.stringify(desired.current)) {
        timer.current = setTimeout(() => { void flush().catch(() => undefined); }, 450);
      }
    };
    void bridge.progress().then(update).catch(() => undefined);
    return bridge.subscribe(update);
  }, [flush]);
  useEffect(() => {
    alive.current = true;
    // Native navigation waits for this narrow, page-owned hook before opening another upload.
    window.nileframeUploadDraftFlush = async () => { await flush(); return true; };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!valid.current || saved.current !== JSON.stringify(desired.current)) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      delete window.nileframeUploadDraftFlush;
      window.removeEventListener('beforeunload', beforeUnload);
      void flush().catch(() => undefined);
    };
  }, [flush]);
  useEffect(() => {
    let cancelled = false;
    let polling: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const updated: Job = await json('');
        if (cancelled) return;
        setJob(updated);
        if (autoOpen && enabled.current && valid.current && updated.mediaId && Date.now() - lastEdit.current > 1500) {
          await openEditor();
          return;
        }
      } catch (error) { if (!cancelled) setMessage(error instanceof Error ? error.message : 'Reconnecting…'); }
      if (!cancelled) polling = setTimeout(poll, 2000);
    };
    polling = setTimeout(poll, 1500);
    return () => { cancelled = true; clearTimeout(polling); };
  }, [autoOpen, json, openEditor]);

  return <AdminChildPage backPath="/admin/uploads" breadcrumb="Upload details">
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <div role="status"><p>{job.mediaId ? 'Registered in your library' : 'Uploading in the desktop app'}</p><p className="text-dim">{message}</p></div>
      {job.mediaId && <Button disabled={opening} onClick={openEditor}>Open media editor</Button>}
    </div>
    {!registrationEnabled && <p role="alert">Enable desktop registration in app settings to continue editing. New uploads use the panel's normal upload flow while it is disabled.</p>}
    <fieldset disabled={!registrationEnabled || opening}>
    <MediaForm {...options} type="create" initialMediaForm={{ ...initialDetails, mediaType: initialJob.type }}
      photoAlbumTitles={initialDetails.albums.split(',').filter(Boolean)} uploadDraft={draft}
      visibleSectionNames={'processorStatus' in job && job.processorStatus === 'ready' ? ['text','media'] : ['text']}
      excludeFields={['mediaType','durationSeconds','frameRate','mediaWidth','mediaHeight','transcodeStatus','transcodeError','subtitles']}
    />
    </fieldset>
  </AdminChildPage>;
}
